"""Tests dans un vrai cœur Home Assistant."""
import asyncio
import json
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
import yaml
from homeassistant.core import Context
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry, async_capture_events, async_fire_time_changed, async_mock_service,
)

from custom_components.alarme.const import CARD_FILE, VERSION

D = "alarme"
S = "sensor.alarme_etat"
P = "alarm_control_panel.maison"
TZ = ZoneInfo("Europe/Paris")
DOOR, WINDOW = "binary_sensor.porte", "binary_sensor.velux"
OPTIONS = {
    "panel": P, "notify": ["notify.mobile_app_tel"], "openings": [DOOR, WINDOW], "persons": ["person.a", "person.b"],
    "delay": 5, "night": "23:00:00", "ignored_night": [WINDOW],
}


@pytest.fixture(autouse=True)
def _custom(enable_custom_integrations):
    yield


@pytest.fixture
async def ha(hass, freezer):
    await hass.config.async_set_time_zone("Europe/Paris")
    freezer.move_to(datetime(2026, 12, 29, 15, 0, tzinfo=TZ))
    hass.states.async_set(DOOR, "off", {"friendly_name": "Porte"})
    hass.states.async_set(WINDOW, "off", {"friendly_name": "Velux"})
    for p in "ab":
        hass.states.async_set(f"person.{p}", "home")
    return hass


@pytest.fixture
def phone(ha):
    return async_mock_service(ha, "notify", "mobile_app_tel")


async def panel(hass, **extra):
    assert await async_setup_component(hass, "alarm_control_panel", {"alarm_control_panel": {
        "platform": "manual", "name": "Maison", "code_arm_required": False, "arming_time": 0, "delay_time": 0,
        "trigger_time": 120, **extra,
    }})
    await hass.async_block_till_done()


async def setup(hass, **options):
    e = MockConfigEntry(domain=D, title="Alarme", options={**OPTIONS, **options})
    e.add_to_hass(hass)
    assert await hass.config_entries.async_setup(e.entry_id)
    await hass.async_block_till_done()
    return e


async def later(hass, freezer, seconds):
    freezer.tick(timedelta(seconds=seconds))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def call(hass, name, /, context=None, **data):
    await hass.services.async_call(D, name, data, blocking=True, context=context)
    await hass.async_block_till_done()


async def native(hass, name):
    await hass.services.async_call("alarm_control_panel", name, {"entity_id": P}, blocking=True)
    await hass.async_block_till_done()


async def put(hass, entity_id, value):
    old = hass.states.get(entity_id)
    hass.states.async_set(entity_id, value, old.attributes if old else {})
    await hass.async_block_till_done()


async def press(hass, action):
    hass.bus.async_fire("mobile_app_notification_action", {"action": action})
    await hass.async_block_till_done()


def attr(hass, key):
    return hass.states.get(S).attributes[key]


def shown(phone):
    return [c.data for c in phone if c.data["message"] != "clear_notification"]


async def test_arm_disarm_history(ha, phone, hass_admin_user):
    await panel(ha)
    await setup(ha)
    events = async_capture_events(ha, "alarme_evenement")
    assert ha.states.get(S).state == "desarmee" and attr(ha, "history") == []
    assert attr(ha, "modes") == ["away", "night"]
    ctx = Context(user_id=hass_admin_user.id)
    await call(ha, "arm", ctx, mode="away")
    assert ha.states.get(P).state == "armed_away" and ha.states.get(S).state == "absent"
    assert attr(ha, "waiting") is None and attr(ha, "failed") == ""
    await native(ha, "alarm_disarm")
    history = attr(ha, "history")
    assert [h["kind"] for h in history] == ["desarmee", "absent"]
    assert history[1]["by"] == hass_admin_user.name and history[0]["by"] == ""
    assert [e.data["kind"] for e in events] == ["absent", "desarmee"]
    assert shown(phone) == []


async def test_openings_block(ha, phone):
    await panel(ha)
    await setup(ha)
    await put(ha, WINDOW, "on")
    assert ha.states.get("binary_sensor.alarme_ouvertures").state == "on"
    with pytest.raises(ServiceValidationError, match="Velux"):
        await call(ha, "arm", mode="away")
    assert ha.states.get(P).state == "disarmed"
    await call(ha, "arm", mode="night")  # le Velux a le droit de rester ouvert la nuit
    assert ha.states.get(S).state == "nuit"
    await call(ha, "disarm")
    await put(ha, DOOR, "on")
    with pytest.raises(ServiceValidationError, match="Porte$"):
        await call(ha, "arm", mode="night")
    await call(ha, "arm", mode="away", force=True)
    assert attr(ha, "history")[0]["open"] == ["Porte", "Velux"]
    await put(ha, DOOR, "unavailable")
    assert [o["silent"] for o in attr(ha, "openings")] == [True, False]


async def test_departure(ha, phone, freezer):
    await panel(ha)
    await setup(ha)
    await put(ha, "person.a", "not_home")
    await later(ha, freezer, 400)
    assert shown(phone) == []
    await put(ha, "person.b", "Travail")
    await later(ha, freezer, 200)
    assert shown(phone) == []
    await later(ha, freezer, 110)
    [n] = shown(phone)
    assert "pas armée" in n["title"]
    assert n["data"]["actions"][0]["action"] == "ALARME_ARMER|away"
    await later(ha, freezer, 4000)
    assert len(shown(phone)) == 1  # une seule fois par départ
    await press(ha, "ALARME_ARMER|away")
    assert ha.states.get(P).state == "armed_away"
    assert "armée" in shown(phone)[-1]["title"] and "Absent" in shown(phone)[-1]["message"]


async def test_departure_cancelled_and_stale(ha, phone, freezer):
    await panel(ha)
    await setup(ha)
    for p in "ab":
        await put(ha, f"person.{p}", "not_home")
    await later(ha, freezer, 200)
    await put(ha, "person.a", "home")
    await later(ha, freezer, 400)
    assert shown(phone) == []
    await press(ha, "ALARME_ARMER|away")  # vieille notification alors que quelqu'un est là
    assert ha.states.get(P).state == "disarmed"
    await put(ha, "person.a", "unknown")
    await later(ha, freezer, 400)
    assert shown(phone) == []  # on ne sait pas où est a


async def test_departure_with_open_door(ha, phone, freezer):
    await panel(ha)
    await setup(ha)
    await put(ha, DOOR, "on")
    for p in "ab":
        await put(ha, f"person.{p}", "not_home")
    await later(ha, freezer, 301)
    n = shown(phone)[-1]
    assert "Porte" in n["message"] and n["data"]["actions"][0]["action"] == "ALARME_FORCER|away"
    await press(ha, "ALARME_ARMER|away")
    assert ha.states.get(P).state == "disarmed" and "Porte" in shown(phone)[-1]["message"]
    await press(ha, "ALARME_FORCER|away")
    assert ha.states.get(P).state == "armed_away"


async def test_night(ha, phone, freezer):
    await panel(ha)
    await setup(ha)
    freezer.move_to(datetime(2026, 12, 29, 23, 0, tzinfo=TZ))
    async_fire_time_changed(ha)
    await ha.async_block_till_done()
    assert shown(phone)[-1]["data"]["actions"][0]["action"] == "ALARME_ARMER|night"
    await press(ha, "ALARME_ARMER|night")
    assert ha.states.get(S).state == "nuit"
    count = len(shown(phone))
    freezer.move_to(datetime(2026, 12, 30, 23, 0, tzinfo=TZ))
    async_fire_time_changed(ha)
    await ha.async_block_till_done()
    assert len(shown(phone)) == count  # déjà armée


async def at(hass, freezer, day, hour, minute):
    freezer.move_to(datetime(2026, 12, day, hour, minute, tzinfo=TZ))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def test_night_repeats(ha, phone, freezer):
    await panel(ha)
    e = await setup(ha, night="21:30:00")
    for n, (h, m) in enumerate([(21, 30), (21, 45), (22, 0)], 1):
        await at(ha, freezer, 29, h, m)
        assert len(shown(phone)) == n
    await at(ha, freezer, 29, 22, 7)
    assert len(shown(phone)) == 3  # entre deux rappels
    await native(ha, "alarm_arm_night")
    await at(ha, freezer, 29, 22, 15)
    assert len(shown(phone)) == 3  # armée
    await native(ha, "alarm_disarm")
    await at(ha, freezer, 29, 22, 30)
    assert len(shown(phone)) == 4
    await press(ha, "ALARME_PAUSE|soir")
    assert phone[-1].data["message"] == "clear_notification"
    await ha.config_entries.async_reload(e.entry_id)  # retenu après un redémarrage
    await at(ha, freezer, 29, 23, 45)
    await at(ha, freezer, 30, 0, 15)
    assert len(shown(phone)) == 4
    await at(ha, freezer, 30, 21, 30)
    assert len(shown(phone)) == 5  # le lendemain, de nouveau
    await at(ha, freezer, 31, 0, 0)
    assert len(shown(phone)) == 6  # passe minuit
    await at(ha, freezer, 31, 3, 30)
    assert len(shown(phone)) == 6  # six heures au plus
    await put(ha, "person.a", "not_home")
    await put(ha, "person.b", "not_home")
    await at(ha, freezer, 31, 21, 30)
    assert [n["message"] for n in shown(phone)[6:]] == ["Tout le monde est parti."]  # maison vide : rien de plus


async def test_night_once(ha, phone, freezer):
    await panel(ha)
    await setup(ha, night="21:30:00", every=0)
    await at(ha, freezer, 29, 21, 30)
    await at(ha, freezer, 29, 21, 45)
    assert len(shown(phone)) == 1 and len(shown(phone)[0]["data"]["actions"]) == 1


async def test_morning(ha, phone, freezer):
    await panel(ha)
    await setup(ha, night="", morning="07:00:00")
    await at(ha, freezer, 30, 7, 0)
    assert not shown(phone)  # désarmée
    await native(ha, "alarm_arm_night")
    await at(ha, freezer, 30, 7, 15)
    await at(ha, freezer, 30, 7, 30)
    assert len(shown(phone)) == 2 and "encore armée" in shown(phone)[-1]["title"]
    disarm, pause = shown(phone)[-1]["data"]["actions"]
    assert disarm["authenticationRequired"] and pause["action"] == "ALARME_PAUSE|matin"
    await press(ha, disarm["action"])
    assert ha.states.get(S).state == "desarmee" and "désarmée" in shown(phone)[-1]["title"]
    await native(ha, "alarm_arm_night")
    await at(ha, freezer, 30, 22, 0)
    await press(ha, disarm["action"])
    assert ha.states.get(S).state == "nuit"  # notification du matin, touchée le soir
    await at(ha, freezer, 31, 7, 0)
    count = len(shown(phone))
    await press(ha, pause["action"])
    await at(ha, freezer, 31, 7, 15)
    assert len(shown(phone)) == count
    await native(ha, "alarm_disarm")
    assert phone[-1].data["message"] == "clear_notification"
    await native(ha, "alarm_arm_away")
    freezer.move_to(datetime(2027, 1, 1, 7, 0, tzinfo=TZ))
    async_fire_time_changed(ha)
    await ha.async_block_till_done()
    assert len(shown(phone)) == count  # Absent : jamais de rappel du matin


@pytest.mark.parametrize("expected_lingering_timers", [True])  # minuterie de l'alarme de démonstration
async def test_trigger(ha, phone):
    await panel(ha)
    await setup(ha)
    await press(ha, "ALARME_DESARMER")
    await call(ha, "arm", mode="away")
    await press(ha, "ALARME_DESARMER")  # bouton périmé : sans effet hors déclenchement
    assert ha.states.get(P).state == "armed_away"
    await put(ha, DOOR, "on")
    await native(ha, "alarm_trigger")
    n = shown(phone)[-1]
    assert "déclenchée" in n["title"] and "Porte" in n["message"]
    assert n["data"]["push"]["interruption-level"] == "critical" and n["data"]["push"]["sound"]["critical"] == 1
    assert n["data"]["actions"][0]["authenticationRequired"] is True
    await press(ha, "ALARME_DESARMER")
    assert ha.states.get(S).state == "desarmee" and "arrêtée" in shown(phone)[-1]["title"]


@pytest.mark.parametrize("expected_lingering_timers", [True])  # minuterie de l'alarme de démonstration
async def test_trigger_not_critical(ha, phone):
    await panel(ha)
    await setup(ha, critical=False)
    await native(ha, "alarm_trigger")
    assert shown(phone)[-1]["data"]["push"] == {"interruption-level": "time-sensitive"}


async def test_unconfirmed(ha, phone, freezer):
    ha.states.async_set(P, "disarmed", {"supported_features": 6})
    calls = async_mock_service(ha, "alarm_control_panel", "alarm_arm_away")
    await setup(ha)
    await call(ha, "arm", mode="away")
    assert len(calls) == 1 and attr(ha, "waiting") == "away"
    await later(ha, freezer, 61)
    assert attr(ha, "waiting") is None and "pas confirmé" in attr(ha, "failed")
    # armement interrompu par l'alarme elle-même
    await call(ha, "arm", mode="away")
    assert attr(ha, "failed") == ""
    await put(ha, P, "arming")
    assert ha.states.get(S).state == "armement" and attr(ha, "waiting") is None and attr(ha, "failed") == ""
    await put(ha, P, "disarmed")
    assert "interrompu" in attr(ha, "failed") and attr(ha, "history") == []
    await put(ha, P, "armed_away")
    assert attr(ha, "failed") == ""


async def test_refused(ha, phone):
    ha.states.async_set(P, "disarmed", {"supported_features": 2})

    async def refuse(_):
        raise HomeAssistantError("porte ouverte")

    ha.services.async_register("alarm_control_panel", "alarm_arm_away", refuse)
    await setup(ha)
    assert attr(ha, "missing") == ["night"] and attr(ha, "modes") == ["away"]
    with pytest.raises(HomeAssistantError):
        await call(ha, "arm", mode="away")
    assert attr(ha, "waiting") is None
    for p in "ab":
        await put(ha, f"person.{p}", "not_home")
    await press(ha, "ALARME_ARMER|away")
    assert "porte ouverte" in shown(phone)[-1]["message"]


async def test_optimistic_revert(ha, phone):
    """La centrale refuse après que l'intégration a déjà affiché « armée »."""
    ha.states.async_set(P, "disarmed", {"supported_features": 6})
    seen = []

    async def arm(_):
        await put_now("armed_away")
        seen.append((attr(ha, "waiting"), attr(ha, "history")))
        await put_now("disarmed")
        raise HomeAssistantError("centrale hors ligne")

    async def put_now(value):
        ha.states.async_set(P, value, {"supported_features": 6})
        await asyncio.sleep(0)

    ha.services.async_register("alarm_control_panel", "alarm_arm_away", arm)
    await setup(ha)
    for p in "ab":
        await put(ha, f"person.{p}", "not_home")
    await press(ha, "ALARME_ARMER|away")
    assert seen == [("away", [])] and attr(ha, "history") == []
    assert not any("🔒" in n["title"] for n in shown(phone)) and "hors ligne" in shown(phone)[-1]["message"]


async def test_ajax_force(ha, phone):
    er.async_get(ha).async_get_or_create("alarm_control_panel", "ajax", "x_alarm_1", suggested_object_id="maison")
    ha.states.async_set(P, "disarmed", {"supported_features": 6})
    forced = async_mock_service(ha, "ajax", "force_arm")
    night = async_mock_service(ha, "ajax", "force_arm_night")
    normal = async_mock_service(ha, "alarm_control_panel", "alarm_arm_away")
    await setup(ha)
    await call(ha, "arm", mode="away")
    assert len(normal) == 1 and not forced
    await put(ha, DOOR, "on")
    await call(ha, "arm", mode="away", force=True)
    await call(ha, "arm", mode="night", force=True)
    assert len(normal) == 1 and forced[0].data == {"entity_id": P} and len(night) == 1
    await put(ha, P, "armed_night")
    assert attr(ha, "waiting") is None and attr(ha, "history")[0]["kind"] == "nuit"


@pytest.mark.parametrize("expected_lingering_timers", [True])  # répétition de l'alerte
async def test_unavailable(ha, phone):
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    await setup(ha)
    await put(ha, P, "unavailable")
    assert ha.states.get(S).state == "indisponible"
    with pytest.raises(ServiceValidationError, match="ne répond pas"):
        await call(ha, "disarm")
    await put(ha, P, "armed_away")
    assert attr(ha, "history") == []
    await put(ha, P, "unavailable")
    await put(ha, P, "triggered")
    assert "déclenchée" in shown(phone)[-1]["title"]


async def test_code(ha, phone):
    await panel(ha, code="1234", code_arm_required=True)
    e = await setup(ha)
    assert attr(ha, "needs_code") is True
    with pytest.raises(ServiceValidationError, match="code"):
        await call(ha, "arm", mode="away")
    ha.config_entries.async_update_entry(e, options={**e.options, "panel_code": "1234"})
    await ha.async_block_till_done()
    assert attr(ha, "needs_code") is False and "1234" not in str(ha.states.get(S).as_dict())
    await call(ha, "arm", mode="away")
    await call(ha, "disarm")
    assert ha.states.get(S).state == "desarmee"


@pytest.mark.parametrize("expected_lingering_timers", [True])  # minuterie de l'alarme de démonstration
async def test_reload_catches_trigger(ha, phone):
    await panel(ha)
    e = await setup(ha)
    await call(ha, "arm", mode="away")
    await ha.config_entries.async_unload(e.entry_id)
    await native(ha, "alarm_trigger")
    assert shown(phone) == []
    await ha.config_entries.async_setup(e.entry_id)
    await ha.async_block_till_done()
    assert "déclenchée" in shown(phone)[-1]["title"]
    assert [h["kind"] for h in attr(ha, "history")] == ["declenchee", "absent"]


async def test_test_notification(ha, phone):
    await panel(ha)
    await setup(ha)
    await ha.services.async_call("button", "press", {"entity_id": "button.alarme_tester_l_alerte"}, blocking=True)
    assert "test" in phone[-1].data["message"] and ha.states.get(P).state == "disarmed"


async def test_flow(ha):
    r = await ha.config_entries.flow.async_init(D, context={"source": "user"})
    assert r["reason"] == "no_panel"
    await panel(ha)
    r = await ha.config_entries.flow.async_init(D, context={"source": "user"})
    r = await ha.config_entries.flow.async_configure(r["flow_id"], {"panel": P, "more": {"night": "23:00:00"}})
    assert r["type"] == "create_entry"
    await ha.async_block_till_done()
    e = ha.config_entries.async_entries(D)[0]
    assert sorted(e.options["persons"]) == ["person.a", "person.b"] and e.options["critical"] is True
    r = await ha.config_entries.options.async_init(e.entry_id)
    r = await ha.config_entries.options.async_configure(r["flow_id"], {"panel": P, "persons": [], "more": {}})
    await ha.async_block_till_done()
    assert e.options["night"] == e.options["morning"] == "" and e.options["every"] == 15 and attr(ha, "persons") == 0
    assert await ha.config_entries.async_remove(e.entry_id)
    await ha.async_block_till_done()
    assert ha.states.get(S) is None


@pytest.mark.parametrize("expected_lingering_timers", [True])
async def test_alert_repeats(ha, phone, freezer, hass_admin_user):
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    e = await setup(ha)
    await put(ha, DOOR, "on")
    await put(ha, P, "triggered")
    await later(ha, freezer, 61)
    await later(ha, freezer, 61)
    alerts = [n for n in shown(phone) if "🚨" in n["title"]]
    assert len(alerts) == 3 and all(n["message"] == alerts[0]["message"] for n in alerts)
    assert alerts[2]["data"]["push"]["interruption-level"] == "critical"
    await put(ha, P, "armed_away")  # la sirène s'arrête seule : personne n'a encore vu l'alerte
    assert attr(ha, "alert")
    await later(ha, freezer, 61)
    assert len(shown(phone)) == 4
    assert await ha.config_entries.async_reload(e.entry_id)  # survit à un redémarrage
    await ha.async_block_till_done()
    await later(ha, freezer, 61)
    assert len(shown(phone)) == 5
    ha.bus.async_fire("mobile_app_notification_action", {"action": "ALARME_VU"}, context=Context(user_id=hass_admin_user.id))
    await ha.async_block_till_done()
    assert hass_admin_user.name in shown(phone)[-1]["message"] and attr(ha, "alert") is None
    await later(ha, freezer, 300)
    assert len(shown(phone)) == 6 and ha.states.get(P).state == "armed_away"
    await put(ha, P, "triggered")  # un nouveau déclenchement relance tout
    await put(ha, P, "disarmed")
    await later(ha, freezer, 300)
    assert len(shown(phone)) == 8 and "arrêtée" in shown(phone)[-1]["title"]


async def test_alert_limit(ha, phone, freezer):
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    await setup(ha)
    await put(ha, P, "triggered")
    for _ in range(70):
        await later(ha, freezer, 61)
    assert len(shown(phone)) == 61


async def test_link_lost(ha, phone, freezer):
    ha.states.async_set(P, "armed_night", {"supported_features": 6})
    await setup(ha)
    await put(ha, P, "unavailable")
    await later(ha, freezer, 200)
    await put(ha, P, "armed_night")  # petite coupure : rien
    await later(ha, freezer, 400)
    assert shown(phone) == []
    await put(ha, P, "unavailable")
    await put(ha, P, "unknown")
    await later(ha, freezer, 301)
    await later(ha, freezer, 4000)
    [n] = shown(phone)
    assert "ne répond plus" in n["title"] and "armée, Nuit" in n["message"]
    await put(ha, P, "disarmed")
    assert "joignable" in shown(phone)[1]["title"] and "désarmée" in shown(phone)[1]["message"] and len(shown(phone)) == 2


async def test_link_removed(ha, phone, freezer):
    ha.states.async_set(P, "disarmed", {"supported_features": 6})
    await setup(ha)
    ha.states.async_remove(P)
    await ha.async_block_till_done()
    await later(ha, freezer, 301)
    assert "ne répond plus" in shown(phone)[0]["title"]


SIA = "alarm_control_panel.sia"


async def sia(hass, state, n=0, code="BA"):
    hass.states.async_set(SIA, state, {"last_timestamp": f"t{n}", "last_id": "1", "last_code": code} if n else {})
    await hass.async_block_till_done()


@pytest.mark.parametrize("expected_lingering_timers", [True])
async def test_siren(ha, phone, freezer):
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    await sia(ha, "unknown")
    e = await setup(ha, siren=SIA)
    await sia(ha, "armed_away", 1, "CL")
    assert shown(phone) == [] and attr(ha, "siren_lost") is False
    await put(ha, DOOR, "on")
    await sia(ha, "triggered", 2)
    assert ha.states.get(S).state == "declenchee"
    assert "Porte" in shown(phone)[0]["message"] and shown(phone)[0]["data"]["push"]["interruption-level"] == "critical"
    await sia(ha, "triggered", 3)  # second détecteur, puis fin du mouvement : même incident
    await sia(ha, "armed_away", 4, "BR")
    assert ha.states.get(S).state == "declenchee" and len(shown(phone)) == 1
    await later(ha, freezer, 61)
    assert len(shown(phone)) == 2
    assert await ha.config_entries.async_reload(e.entry_id)
    await ha.async_block_till_done()
    assert ha.states.get(S).state == "declenchee"
    await put(ha, P, "disarmed")
    assert ha.states.get(S).state == "desarmee" and "arrêtée" in shown(phone)[-1]["title"]
    assert [h["kind"] for h in attr(ha, "history")] == ["desarmee", "declenchee"]


@pytest.mark.parametrize("expected_lingering_timers", [True])
async def test_siren_seen_then_again(ha, phone, freezer):
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    await sia(ha, "armed_away", 1, "CL")
    await setup(ha, siren=SIA)
    await sia(ha, "triggered", 2)
    await press(ha, "ALARME_VU")
    assert ha.states.get(S).state == "absent" and attr(ha, "alert") is None
    count = len(shown(phone))
    await sia(ha, "triggered", 3)
    assert len(shown(phone)) == count
    await later(ha, freezer, 700)
    await sia(ha, "unavailable")
    await sia(ha, "triggered", 3)  # retour de connexion : même message
    assert len(shown(phone)) == count
    await sia(ha, "triggered", 4)  # plus tard, nouvel incident
    assert len(shown(phone)) == count + 1 and ha.states.get(S).state == "declenchee"


async def test_siren_while_disarmed(ha, phone):
    ha.states.async_set(P, "disarmed", {"supported_features": 6})
    calls = async_mock_service(ha, "alarm_control_panel", "alarm_disarm")
    await sia(ha, "triggered", 1)  # vieux signal, d'avant l'installation
    await setup(ha, siren=SIA)
    assert ha.states.get(S).state == "desarmee"
    await sia(ha, "triggered", 2, "TA")  # changement de pile
    assert ha.states.get(S).state == "desarmee" and shown(phone) == []
    await sia(ha, "triggered", 3, "PA")  # bouton panique
    assert ha.states.get(S).state == "declenchee"
    await press(ha, "ALARME_DESARMER")
    assert len(calls) == 1 and ha.states.get(S).state == "desarmee" and attr(ha, "alert") is None


@pytest.mark.parametrize("expected_lingering_timers", [True])
async def test_siren_and_panel(ha, phone):
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    await sia(ha, "armed_away", 1, "CL")
    await setup(ha, siren=SIA)
    await sia(ha, "triggered", 2)
    await put(ha, P, "triggered")  # l'alarme le signale aussi : une seule alerte
    assert len(shown(phone)) == 1 and len(attr(ha, "history")) == 1
    await put(ha, P, "disarmed")
    assert ha.states.get(S).state == "desarmee" and len(shown(phone)) == 2


@pytest.mark.parametrize("expected_lingering_timers", [True])
async def test_siren_first_message(ha, phone):
    """Le tout premier message reçu est un déclenchement."""
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    await sia(ha, "unknown")
    await setup(ha, siren=SIA)
    await sia(ha, "triggered", 1)
    assert ha.states.get(S).state == "declenchee" and len(shown(phone)) == 1


@pytest.mark.parametrize("expected_lingering_timers", [True])
async def test_siren_after_restart(ha, phone, freezer):
    """Après un redémarrage, SIA rend son dernier état sans l'heure ni le numéro du message."""
    ha.states.async_set(P, "armed_away", {"supported_features": 6})
    await sia(ha, "armed_away", 1, "CL")
    e = await setup(ha, siren=SIA)
    await sia(ha, "triggered", 2)
    await press(ha, "ALARME_VU")
    await later(ha, freezer, 3600)
    count = len(shown(phone))
    await ha.config_entries.async_unload(e.entry_id)
    await sia(ha, "triggered")
    await ha.config_entries.async_setup(e.entry_id)
    await ha.async_block_till_done()
    assert len(shown(phone)) == count and ha.states.get(S).state == "absent"
    await sia(ha, "triggered", 3)  # vrai nouveau déclenchement
    assert len(shown(phone)) == count + 1


async def test_siren_lost(ha, phone, freezer):
    ha.states.async_set(P, "disarmed", {"supported_features": 6})
    await sia(ha, "unknown")
    await setup(ha, siren=SIA)
    await later(ha, freezer, 400)
    assert shown(phone) == []
    await sia(ha, "unavailable")
    assert attr(ha, "siren_lost") is True and ha.states.get(S).state == "desarmee"
    await later(ha, freezer, 301)
    assert "Liaison" in shown(phone)[0]["title"]
    await sia(ha, "disarmed", 1, "OP")
    assert "joignable" in shown(phone)[1]["title"] and attr(ha, "siren_lost") is False


def test_files():
    root = Path(__file__).parents[1] / "custom_components" / D
    assert json.loads((root / "manifest.json").read_text())["version"] == VERSION
    assert f'VERSION = "{VERSION}"' in (root / "frontend" / CARD_FILE).read_text()
    assert f"## {VERSION}\n" in (root.parents[1] / "CHANGELOG.md").read_text()
    fr, en = (json.loads((root / "translations" / f"{x}.json").read_text()) for x in ("fr", "en"))

    def keys(d, p=""):
        return {q for k, v in d.items() for q in (keys(v, f"{p}{k}.") if isinstance(v, dict) else {p + k})}

    assert keys(fr) == keys(en)
    assert set(yaml.safe_load((root / "services.yaml").read_text())) == set(fr["services"])
