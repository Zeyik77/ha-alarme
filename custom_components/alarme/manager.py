"""Suivi de l'alarme : commandes, ouvertures, historique et notifications."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from homeassistant.components.alarm_control_panel import DOMAIN as PANEL_DOMAIN
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_SUPPORTED_FEATURES, STATE_HOME, STATE_ON, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import CALLBACK_TYPE, Context, Event, HomeAssistant, State, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_state_change_event, async_track_time_change
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import (
    ACTION_ARM, ACTION_DISARM, ACTION_FORCE, ACTION_PAUSE, ACTION_SEEN, CONF_CODE, CONF_CRITICAL, CONF_DELAY, CONF_EVERY,
    CONF_IGNORED, CONF_MODES, CONF_MORNING, CONF_NIGHT, CONF_NOTIFY, CONF_OPENINGS, CONF_PANEL, CONF_PERSONS, CONF_SIREN, CONFIRM_SECONDS, DEFAULTS, DOMAIN,
    EVENT, HISTORY, MODES, OFFLINE_SECONDS, REMIND_MINUTES, REPEAT_MAX, REPEAT_SECONDS, SEEN_SECONDS, STABLE, STAGES, TAMPER_CODES,
    UNAVAILABLE,
)

_LOGGER = logging.getLogger(__name__)
_SILENT = (STATE_UNAVAILABLE, STATE_UNKNOWN)
_REMINDER = f"{DOMAIN}_rappel"
_ALERT = f"{DOMAIN}_alerte"
_LINK = f"{DOMAIN}_connexion"
_EVENING, _MORNING = "soir", "matin"


def join(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} et {names[-1]}"


class AlarmManager:
    """Source unique de vérité, partagée par les entités, les actions et la carte."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.panel: str = entry.options[CONF_PANEL]
        siren = self.option(CONF_SIREN)
        self.siren: str = "" if siren == self.panel else siren
        self.sounding = False  # déclenchement signalé par `siren`, retenu jusqu'au désarmement
        self._mark: str | None = None  # dernier signal de `siren` déjà traité
        self._seen_at: str | None = None
        self.store: Store[dict[str, Any]] = Store(hass, 1, f"{DOMAIN}.{entry.entry_id}")
        self.history: list[dict[str, Any]] = []  # du plus récent au plus ancien
        self.last: str | None = None  # dernier état stable connu, y compris avant un redémarrage
        self.reminded = False  # l'oubli en partant n'est signalé qu'une fois par départ
        self.paused: dict[str, str] = {}  # « Pas ce soir », « Pas ce matin » : rappels arrêtés jusqu'à cette date
        self.waiting: str | None = None  # commande envoyée, pas encore confirmée : un mode ou "disarm"
        self.failed = ""
        self.alert: dict[str, Any] | None = None  # déclenchement que personne n'a encore vu : répété sur les téléphones
        self.offline: str | None = None  # début de la coupure, une fois signalée
        self._running = False  # commande en cours d'envoi
        self._request: dict[str, Any] | None = None  # dernière commande passée par l'intégration
        self._listeners: list[Callable[[], None]] = []
        self._unsubs: list[CALLBACK_TYPE] = []
        self._departure: CALLBACK_TYPE | None = None
        self._confirm: CALLBACK_TYPE | None = None
        self._repeat: CALLBACK_TYPE | None = None
        self._link: CALLBACK_TYPE | None = None
        self._lost_at: datetime | None = None

    # --- cycle de vie -------------------------------------------------------------------------------------------

    async def async_load(self) -> None:
        data = await self.store.async_load()
        if data and data["panel"] == self.panel:
            self.history, self.last, self.reminded = data["history"], data["last"], data["reminded"]
            self.alert, self.offline = data.get("alert"), data.get("offline")
            self._seen_at, self.paused = data.get("seen_at"), data.get("paused", {})
            if data.get("siren") == self.siren:
                self.sounding, self._mark = data.get("sounding", False), data.get("mark")

    @callback
    def async_start(self) -> None:
        self._unsubs += [
            async_track_state_change_event(self.hass, [self.panel], self._on_panel),
            async_track_state_change_event(self.hass, [self.siren] if self.siren else [], self._on_siren),
            async_track_state_change_event(self.hass, self.option(CONF_OPENINGS), self._on_opening),
            async_track_state_change_event(self.hass, self.option(CONF_PERSONS), self._on_person),
            self.hass.bus.async_listen("mobile_app_notification_action", self._on_action),
            async_at_started(self.hass, self._on_started),
        ]
        if self.option(CONF_NIGHT) or self.option(CONF_MORNING):
            self._unsubs.append(async_track_time_change(self.hass, self._on_minute, second=0))

    async def _on_started(self, _: HomeAssistant) -> None:
        """Rattrape ce qui a changé pendant l'arrêt."""
        if state := self.hass.states.get(self.panel):
            await self._changed(None, state)
        state = self.hass.states.get(self.siren) if self.siren else None
        if self._mark is None:  # réglage tout neuf : un déclenchement déjà affiché est du passé
            self._mark = self._signal(state) if state else ""
        elif state:
            self._read_siren(state)
        self._schedule_repeat()
        self._watch_link()
        self._watch_departure()
        self._refresh()

    @callback
    def async_stop(self) -> None:
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        self._stop_departure()
        self._stop_confirm()
        self._stop_repeat()
        self._stop_link()

    @callback
    def async_listen(self, listener: Callable[[], None]) -> CALLBACK_TYPE:
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    @callback
    def _refresh(self) -> None:
        for listener in list(self._listeners):
            listener()

    def data(self) -> dict[str, Any]:
        return {
            "panel": self.panel, "history": self.history, "last": self.last, "reminded": self.reminded,
            "alert": self.alert, "offline": self.offline, "seen_at": self._seen_at, "paused": self.paused,
            "siren": self.siren, "sounding": self.sounding, "mark": self._mark,
        }

    def _save(self) -> None:
        self.store.async_delay_save(self.data, 1)

    def option(self, key: str) -> Any:
        value = self.entry.options.get(key)
        return DEFAULTS[key] if value is None else value

    # --- état ---------------------------------------------------------------------------------------------------

    @property
    def stage(self) -> str:
        return "declenchee" if self.sounding else self.panel_stage

    @property
    def panel_stage(self) -> str:
        """État de l'alarme elle-même, sans le signal de l'autre entité."""
        state = self.hass.states.get(self.panel)
        return STAGES.get(state.state, UNAVAILABLE) if state else UNAVAILABLE

    def _supported(self) -> list[str]:
        state = self.hass.states.get(self.panel)
        features = state.attributes.get(ATTR_SUPPORTED_FEATURES, 0) if state else 0
        return [mode for mode, (_, feature, _s) in MODES.items() if features & feature]

    @property
    def modes(self) -> list[str]:
        """Modes choisis que l'alarme sait faire ; à défaut, tous ceux qu'elle sait faire."""
        supported = self._supported()
        return [m for m in supported if m in self.option(CONF_MODES)] or supported

    @property
    def missing(self) -> list[str]:
        """Modes choisis que l'alarme ne propose pas."""
        supported = self._supported()
        return [m for m in self.option(CONF_MODES) if m not in supported] if supported else []

    def openings(self) -> list[dict[str, Any]]:
        found = []
        for entity_id in self.option(CONF_OPENINGS):
            state = self.hass.states.get(entity_id)
            found.append({
                "id": entity_id, "name": state.name if state else entity_id,
                "kind": "window" if state and state.attributes.get("device_class") == "window" else "door",
                "open": bool(state and state.state == STATE_ON),
                "silent": not state or state.state in _SILENT,
                "night_ok": entity_id in self.option(CONF_IGNORED),
            })
        return found

    def open_names(self, mode: str | None = None) -> list[str]:
        """Ouvertures ouvertes ; en mode Nuit, sans celles qui ont le droit de le rester."""
        return [o["name"] for o in self.openings() if o["open"] and not (mode == "night" and o["night_ok"])]

    @property
    def needs_code(self) -> bool:
        """L'alarme demande un code et aucun n'est enregistré."""
        state = self.hass.states.get(self.panel)
        if not state or not state.attributes.get("code_format") or self.option(CONF_CODE):
            return False
        registered = er.async_get(self.hass).async_get(self.panel)
        return not (registered and registered.options.get(PANEL_DOMAIN, {}).get("default_code"))

    # --- commandes ----------------------------------------------------------------------------------------------

    async def async_arm(self, mode: str, force: bool = False, context: Context | None = None, phone: bool = False) -> None:
        if mode not in self._supported() and self.panel_stage != UNAVAILABLE:
            raise ServiceValidationError(f"L'alarme ne propose pas le mode {MODES[mode][0]}")
        if not force and (names := self.open_names(mode)):
            raise ServiceValidationError(f"Encore ouvert : {join(names)}")
        domain, service = self._force_service(mode) if force else (PANEL_DOMAIN, MODES[mode][2])
        await self._command(mode, service, context, phone, domain)

    def _force_service(self, mode: str) -> tuple[str, str]:
        """Les intégrations Ajax ont une action à part pour armer malgré une ouverture."""
        registered = er.async_get(self.hass).async_get(self.panel)
        service = {"away": "force_arm", "night": "force_arm_night"}.get(mode)
        if registered and service and self.hass.services.has_service(registered.platform, service):
            return registered.platform, service
        return PANEL_DOMAIN, MODES[mode][2]

    async def async_disarm(self, context: Context | None = None, phone: bool = False) -> None:
        await self._command("disarm", "alarm_disarm", context, phone)

    async def _command(
        self, what: str, service: str, context: Context | None, phone: bool, domain: str = PANEL_DOMAIN
    ) -> None:
        if self.panel_stage == UNAVAILABLE:
            raise ServiceValidationError("L'alarme ne répond pas")
        if self.needs_code:
            raise ServiceValidationError("L'alarme demande un code : ajoute-le dans les réglages de l'intégration")
        user_id = context.user_id if context else None
        self._request = {
            "what": what, "at": dt_util.utcnow(), "by": await self._user(user_id), "phone": phone,
        }
        self.failed = ""
        self.waiting = what
        self._stop_confirm()
        self._confirm = async_call_later(self.hass, CONFIRM_SECONDS, self._unanswered)
        self._refresh()
        data = {"entity_id": self.panel}
        if code := self.option(CONF_CODE):
            data["code"] = code
        before = self.panel_stage
        self._running = True
        try:
            await self.hass.services.async_call(domain, service, data, blocking=True, context=context)
        except Exception:
            self._running = False
            self._settled()
            await self._catch_up(before)
            raise
        self._running = False
        wanted = "desarmee" if what == "disarm" else STAGES[f"armed_{what}"]
        if self.panel_stage == wanted:
            self._settled()
        await self._catch_up(before)
        if what == "disarm" and self.sounding and self.panel_stage == "desarmee":
            self._disarmed(self._request["by"] if self._request else "")  # signal reçu alors que l'alarme était désarmée
            self._save()
            self._refresh()

    async def _catch_up(self, before: str) -> None:
        """Prend en compte l'état une fois la commande terminée."""
        if self.panel_stage != before and (state := self.hass.states.get(self.panel)):
            await self._changed(None, state)
        self._watch_departure()
        self._refresh()

    @callback
    def _unanswered(self, _: datetime) -> None:
        self._confirm = None
        self.waiting = None
        self._fail("L'alarme n'a pas confirmé la demande. Vérifie son état.")

    @callback
    def _fail(self, message: str) -> None:
        self.failed = message
        if self._request and self._request["phone"]:
            self._notify("⚠️ Alarme à vérifier", message, _REMINDER)
        self._refresh()

    @callback
    def _settled(self) -> None:
        self.waiting = None
        self._stop_confirm()

    def _stop_confirm(self) -> None:
        if self._confirm:
            self._confirm()
            self._confirm = None

    async def _user(self, user_id: str | None) -> str:
        user = await self.hass.auth.async_get_user(user_id) if user_id else None
        return (user.name or "") if user else ""

    # --- changements d'état -------------------------------------------------------------------------------------

    async def _on_panel(self, event: Event) -> None:
        old, new = event.data["old_state"], event.data["new_state"]
        # Certaines intégrations (Ajax) affichent le nouvel état avant la réponse de la centrale, quitte à revenir en
        # arrière : pendant l'envoi d'une commande, seul un déclenchement est pris en compte tout de suite.
        hold = self._running and new and new.state != "triggered"
        if new and not hold and (not old or old.state != new.state):
            await self._changed(old, new)
            self._watch_departure()
        self._watch_link()
        self._refresh()

    async def _changed(self, old: State | None, new: State) -> None:
        stage = STAGES.get(new.state)
        if not stage:
            return  # indisponible : le dernier état connu reste la référence
        request = self._request
        if request and (dt_util.utcnow() - request["at"]).total_seconds() > CONFIRM_SECONDS * 3:
            request = None  # trop ancienne pour expliquer ce changement
        disarmed = stage == "desarmee"
        if old and old.state in _SILENT and stage == self.last:
            return  # simple retour de connexion
        self._settled()
        if old and old.state == "arming" and disarmed and request and request["what"] != "disarm":
            self._fail("L'armement a été interrompu : l'alarme est désarmée.")
        elif stage != "armement":
            self.failed = ""
        if stage not in STABLE or stage == self.last:
            return
        previous, self.last = self.last, stage
        if previous is None:
            self._save()
            return  # première installation : rien ne vient de se passer
        names = self.open_names()
        by = "" if stage == "declenchee" else await self._author(previous, stage, new, request)
        if stage != "declenchee":
            self._record(stage, by, [] if disarmed else names)
        elif not self.sounding:  # sinon, déjà signalé par l'autre entité
            self._triggered()
        if disarmed and (previous == "declenchee" or self.alert or self.sounding):
            self._disarmed(by)
        elif disarmed and request and request["phone"]:
            self._notify("🔓 Alarme désarmée", f"À {self._clock()}.", _REMINDER, quiet=True)
        elif disarmed and self.option(CONF_MORNING):
            self._clear(_REMINDER)
        if not disarmed:
            self.reminded = False
            self._clear(_REMINDER)
            if request and request["phone"] and stage != "declenchee":
                label = next((n for m, (n, *_r) in MODES.items() if STAGES[f"armed_{m}"] == stage), "")
                self._notify("🔒 Alarme armée", f"Mode {label}, à {self._clock()}.", _REMINDER, quiet=True)
        self._request = None
        self._save()

    @callback
    def _record(self, stage: str, by: str, names: list[str]) -> None:
        self.history = [
            {"at": dt_util.utcnow().isoformat(), "kind": stage, "by": by, "open": names}, *self.history,
        ][:HISTORY]
        self.hass.bus.async_fire(EVENT, {"kind": stage, "by": by, "open": names})

    @callback
    def _triggered(self) -> None:
        names = self.open_names()
        self._record("declenchee", "", names)
        self.alert = {"at": dt_util.utcnow().isoformat(), "open": names, "count": 0}
        self._send(self._alert_payload())
        self._schedule_repeat()

    @callback
    def _disarmed(self, by: str) -> None:
        """Fin d'un déclenchement."""
        self.sounding = False
        self._seen_at = None
        self._stop_alert()
        self._notify("✅ Alarme arrêtée", f"Désarmée{f' par {by}' if by else ''} à {self._clock()}.", _ALERT)

    # --- déclenchement signalé par une autre entité (SIA) -----------------------------------------------------------

    @callback
    def _on_siren(self, event: Event) -> None:
        if new := event.data["new_state"]:
            self._read_siren(new)
        self._watch_link()
        self._refresh()

    @staticmethod
    def _signal(state: State) -> str:
        """Identifie un signal. Un second détecteur ne change pas l'état, seulement l'heure du message."""
        if state.state not in ("triggered", STATE_ON):
            return ""
        return f"{state.attributes.get('last_timestamp')}|{state.attributes.get('last_id')}"

    @callback
    def _read_siren(self, state: State) -> None:
        if state.state in _SILENT:
            return  # coupure : le dernier signal traité reste la référence
        mark = self._signal(state)
        if mark and self._mark and not state.attributes.get("last_timestamp"):
            return  # état rendu après un redémarrage, sans l'heure du message : déjà traité
        known, self._mark = mark == self._mark, mark
        self._save()
        if known or not mark:
            return
        off = self.panel_stage == "desarmee"
        if off and state.attributes.get("last_code") in TAMPER_CODES:
            return
        if self.sounding or self.panel_stage == "declenchee":
            return
        seen = dt_util.parse_datetime(self._seen_at) if self._seen_at else None
        if seen and (dt_util.utcnow() - seen).total_seconds() < SEEN_SECONDS:
            return
        self.sounding = True
        self._triggered()
        self._save()

    async def _author(self, previous: str, stage: str, state: State, request: dict[str, Any] | None) -> str:
        if previous == "declenchee" and stage != "desarmee":
            return "Retour automatique"
        wanted = "desarmee" if request and request["what"] == "disarm" else request and STAGES[f"armed_{request['what']}"]
        if request and wanted == stage and request["by"]:
            return request["by"]
        if name := await self._user(state.context.user_id):
            return name
        if state.context.parent_id:
            return "Automatisation"
        return str(state.attributes.get("changed_by") or "")

    @callback
    def _on_opening(self, _: Event) -> None:
        self._refresh()

    # --- déclenchement : répété jusqu'au désarmement ou à « J'ai vu » ---------------------------------------------

    @callback
    def _schedule_repeat(self) -> None:
        self._stop_repeat()
        if self.alert and self.alert["count"] < REPEAT_MAX:
            self._repeat = async_call_later(self.hass, REPEAT_SECONDS, self._alert_again)

    @callback
    def _alert_again(self, _: datetime) -> None:
        self._repeat = None
        if not self.alert:
            return
        self.alert = {**self.alert, "count": self.alert["count"] + 1}
        self._send(self._alert_payload())
        self._save()
        self._schedule_repeat()

    def _stop_repeat(self) -> None:
        if self._repeat:
            self._repeat()
            self._repeat = None

    @callback
    def _stop_alert(self) -> None:
        self.alert = None
        self._stop_repeat()

    async def async_acknowledge(self, context: Context | None = None) -> None:
        """« J'ai vu » : arrête les alertes sur tous les téléphones, sans désarmer."""
        if not self.alert:
            return
        at = self._clock(self.alert["at"])
        self._stop_alert()
        self.sounding = False
        self._seen_at = dt_util.utcnow().isoformat()
        self._save()
        self._refresh()
        by = await self._user(context.user_id if context else None)
        self._notify(
            "🚨 Alarme déclenchée", f"Déclenchée à {at}. Vu{f' par {by}' if by else ''}, sans désarmer.",
            _ALERT, quiet=True,
        )

    # --- connexion avec l'alarme ----------------------------------------------------------------------------------

    @property
    def siren_lost(self) -> bool:
        """L'autre entité est coupée. « Inconnu » est normal tant qu'elle n'a encore rien reçu."""
        state = self.hass.states.get(self.siren) if self.siren else None
        return bool(self.siren) and (not state or state.state == STATE_UNAVAILABLE)

    @callback
    def _watch_link(self) -> None:
        if self.panel_stage != UNAVAILABLE and not self.siren_lost:
            self._stop_link()
            if self.offline:
                since, self.offline = self.offline, None
                label = self._label(self.panel_stage)
                self._notify(
                    "📡 Alarme de nouveau joignable", f"Coupure de {self._clock(since)} à {self._clock()}. État : {label}.",
                    _LINK, quiet=True,
                )
                self._save()
        elif not self.offline and not self._link:
            self._lost_at = dt_util.utcnow()
            self._link = async_call_later(self.hass, OFFLINE_SECONDS, self._link_lost)

    @callback
    def _link_lost(self, _: datetime) -> None:
        self._link = None
        self.offline = (self._lost_at or dt_util.utcnow()).isoformat()
        if self.panel_stage != UNAVAILABLE:
            self._notify(
                "📡 Liaison avec la centrale coupée",
                f"Plus aucun message depuis {self._clock(self.offline)} : un déclenchement ne serait pas signalé ici."
                " Vérifie l'application de l'alarme.",
                _LINK,
            )
            self._save()
            return
        known = f" Dernier état connu : {self._label(self.last)}." if self.last else ""
        self._notify(
            "📡 L'alarme ne répond plus",
            f"Home Assistant n'a plus de nouvelles depuis {self._clock(self.offline)}.{known} Vérifie l'application de l'alarme.",
            _LINK,
        )
        self._save()

    def _stop_link(self) -> None:
        if self._link:
            self._link()
            self._link = None

    @staticmethod
    def _label(stage: str) -> str:
        names = {
            "desarmee": "désarmée", "declenchee": "déclenchée", "armement": "armement en cours",
            "desarmement": "désarmement en cours", "entree": "entrée détectée", "personnalise": "armée",
        }
        return names.get(stage) or next(f"armée, {n}" for m, (n, *_r) in MODES.items() if STAGES[f"armed_{m}"] == stage)

    # --- rappels ------------------------------------------------------------------------------------------------

    def _presence(self) -> tuple[bool, bool]:
        """(quelqu'un est à la maison, tout le monde est parti) ; ni l'un ni l'autre si on ne sait pas."""
        states = [self.hass.states.get(p) for p in self.option(CONF_PERSONS)]
        home = any(s and s.state == STATE_HOME for s in states)
        known = all(s and s.state not in _SILENT for s in states)
        return home, bool(states) and known and not home

    @callback
    def _on_person(self, event: Event) -> None:
        old, new = event.data["old_state"], event.data["new_state"]
        if not old or not new or old.state != new.state:
            self._watch_departure()

    def _stop_departure(self) -> None:
        if self._departure:
            self._departure()
            self._departure = None

    @callback
    def _watch_departure(self) -> None:
        home, gone = self._presence()
        if home and self.reminded:
            self.reminded = False
            self._clear(_REMINDER)
            self._save()
        if not gone or self.reminded or self.stage != "desarmee":
            self._stop_departure()
        elif not self._departure:
            self._departure = async_call_later(self.hass, int(self.option(CONF_DELAY)) * 60, self._remind_departure)

    @callback
    def _remind_departure(self, _: datetime) -> None:
        self._departure = None
        if not self._presence()[1] or self.stage != "desarmee":
            return
        self.reminded = True
        self._save()
        self._propose("away", "🔓 Alarme pas armée", "Tout le monde est parti.")

    def _elapsed(self, kind: str) -> int | None:
        """Minutes depuis l'heure du rappel ; rien en dehors des six heures qui suivent."""
        at = dt_util.parse_time(self.option(CONF_NIGHT if kind == _EVENING else CONF_MORNING) or "")
        if not at:
            return None
        now = dt_util.now()
        minutes = (now.hour * 60 + now.minute - at.hour * 60 - at.minute) % 1440
        return minutes if minutes < REMIND_MINUTES else None

    @callback
    def _on_minute(self, _: datetime) -> None:
        every = int(self.option(CONF_EVERY))
        for kind, remind in ((_EVENING, self._remind_night), (_MORNING, self._remind_morning)):
            minutes = self._elapsed(kind)
            if minutes is None or (minutes % every if every else minutes):
                continue
            until = dt_util.parse_datetime(self.paused.get(kind, ""))
            if not until or dt_util.utcnow() >= until:
                remind()

    def _pause_action(self, kind: str) -> list[dict[str, Any]]:
        return [{"action": f"{ACTION_PAUSE}|{kind}", "title": f"Pas ce {kind}"}] if self.option(CONF_EVERY) else []

    @callback
    def _pause(self, kind: str) -> None:
        if (minutes := self._elapsed(kind)) is None:
            return  # notification périmée
        until = dt_util.utcnow() + timedelta(minutes=REMIND_MINUTES - minutes)
        self.paused = {**self.paused, kind: until.isoformat()}
        self._clear(_REMINDER)
        self._save()

    @callback
    def _remind_night(self) -> None:
        if self.stage == "desarmee" and not self._presence()[1]:
            self._propose(
                "night", "🌙 Alarme pas armée", "Tu peux passer en mode Nuit.", self._pause_action(_EVENING)
            )

    @callback
    def _remind_morning(self) -> None:
        """Seulement en mode Nuit ou Présent : en Absent, l'alarme est armée parce que la maison est vide."""
        if self.stage not in ("nuit", "present") or self._presence()[1]:
            return
        self._notify("☀️ Alarme encore armée", f"Mode {'Nuit' if self.stage == 'nuit' else 'Présent'}.", _REMINDER, [
            {"action": f"{ACTION_DISARM}|{_MORNING}", "title": "Désarmer", "authenticationRequired": True},
            *self._pause_action(_MORNING),
        ])

    @callback
    def _propose(self, mode: str, title: str, message: str, more: list[dict[str, Any]] | None = None) -> None:
        if mode not in (modes := self.modes):
            mode = "home" if mode == "night" and "home" in modes else (modes or [""])[0]
        names = self.open_names(mode)
        if names:
            message = f"{message}\nEncore ouvert : {join(names)}."
        action, label = (ACTION_FORCE, "Armer quand même") if names else (ACTION_ARM, "Armer")
        actions = [{"action": f"{action}|{mode}", "title": f"{label} ({MODES[mode][0]})"}] if mode else []
        self._notify(title, message, _REMINDER, actions + (more or []))

    @callback
    def _on_action(self, event: Event) -> None:
        action, _, mode = str(event.data.get("action", "")).partition("|")
        if action == ACTION_SEEN:
            self.hass.async_create_task(self.async_acknowledge(event.context))
        elif action == ACTION_PAUSE and mode in (_EVENING, _MORNING):
            self._pause(mode)
        elif action == ACTION_DISARM and (
            self.alert or self.stage in ("declenchee", "entree")
            or (mode == _MORNING and self.stage in ("nuit", "present") and self._elapsed(_MORNING) is not None)
        ):
            self.hass.async_create_task(self._from_phone(self.async_disarm(event.context, phone=True)))
        elif action in (ACTION_ARM, ACTION_FORCE) and mode in MODES and self.stage == "desarmee":
            home, _gone = self._presence()
            if mode == "away" and home:
                return  # notification périmée : quelqu'un est rentré depuis
            if action == ACTION_ARM and self.open_names(mode):
                self._propose(mode, "🔓 Alarme pas armée", "Une ouverture a changé depuis le rappel.")
                return
            force = action == ACTION_FORCE
            self.hass.async_create_task(self._from_phone(self.async_arm(mode, force, event.context, phone=True)))

    async def _from_phone(self, command: Any) -> None:
        try:
            await command
        except HomeAssistantError as err:
            self._notify("⚠️ Alarme à vérifier", f"La commande a été refusée : {err}", _REMINDER)

    # --- notifications ------------------------------------------------------------------------------------------

    @staticmethod
    def _clock(iso: str | None = None) -> str:
        when = dt_util.parse_datetime(iso) if iso else None
        return dt_util.as_local(when or dt_util.utcnow()).strftime("%H:%M")

    def _alert_payload(self, test: bool = False) -> dict[str, Any]:
        alert = None if test else self.alert
        names = alert["open"] if alert else []
        message = f"Déclenchée à {self._clock(alert['at'] if alert else None)}."
        if names:
            message += f" Ouvert : {join(names)}."
        push: dict[str, Any] = {"interruption-level": "time-sensitive"}
        extra: dict[str, Any] = {}
        if self.option(CONF_CRITICAL):  # sonne à plein volume, même en silencieux ou en mode Concentration
            push = {"interruption-level": "critical", "sound": {"name": "default", "critical": 1, "volume": 1.0}}
            extra = {"channel": "alarm_stream"}  # Android
        return {
            "title": "🚨 Alarme déclenchée !", "message": f"{message}\n(Ceci est un test.)" if test else message,
            "data": {
                "tag": f"{DOMAIN}_test" if test else _ALERT, "ttl": 0, "priority": "high", "color": "#f44336",
                "notification_icon": "mdi:alarm-light", "push": push, **extra,
                "actions": [
                    {
                        "action": "ALARME_TEST" if test else ACTION_DISARM, "title": "Désarmer",
                        "authenticationRequired": True, "destructive": True,  # iPhone : déverrouillage exigé
                    },
                    {"action": "ALARME_TEST" if test else ACTION_SEEN, "title": "J'ai vu, arrêter les alertes"},
                ],
            },
        }

    @callback
    def _notify(
        self, title: str, message: str, tag: str, actions: list[dict[str, Any]] | None = None, quiet: bool = False
    ) -> None:
        self._send({"title": title, "message": message, "data": {
            "tag": tag, "ttl": 0, "priority": "high", "notification_icon": "mdi:shield-home", "actions": actions or [],
            "push": {"interruption-level": "active" if quiet else "time-sensitive"},
        }})

    def _clear(self, tag: str) -> None:
        self._send({"message": "clear_notification", "data": {"tag": tag}}, phones_only=True)

    def _send(self, payload: dict[str, Any], phones_only: bool = False) -> None:
        for target in self.option(CONF_NOTIFY):
            service = target.removeprefix("notify.")
            if phones_only and not service.startswith("mobile_app_"):
                continue
            if self.hass.services.has_service("notify", service):
                self.hass.async_create_task(self._async_send(service, payload))
            else:
                _LOGGER.warning("Service notify.%s introuvable, notification non envoyée", service)

    async def _async_send(self, service: str, payload: dict[str, Any]) -> None:
        try:
            await self.hass.services.async_call("notify", service, payload, blocking=True)
        except Exception:  # noqa: BLE001 - un téléphone injoignable ne doit pas bloquer les autres
            _LOGGER.exception("Échec de la notification via notify.%s", service)

    async def async_test(self) -> None:
        """Envoie l'alerte de déclenchement, sans toucher à l'alarme."""
        targets = [t.removeprefix("notify.") for t in self.option(CONF_NOTIFY)]
        if not targets:
            raise ServiceValidationError("Aucun téléphone choisi dans les réglages de l'intégration")
        if missing := [t for t in targets if not self.hass.services.has_service("notify", t)]:
            raise ServiceValidationError(f"Téléphone introuvable : {', '.join(missing)}")
        payload = self._alert_payload(test=True)
        for target in targets:
            await self.hass.services.async_call("notify", target, payload, blocking=True)
