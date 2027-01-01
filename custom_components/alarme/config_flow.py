"""Installation et options."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components.alarm_control_panel import DOMAIN as PANEL_DOMAIN
from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import HomeAssistant, callback
from homeassistant.data_entry_flow import section
from homeassistant.helpers import selector as sel

from .const import (
    CONF_CODE, CONF_CRITICAL, CONF_DELAY, CONF_EVERY, CONF_IGNORED, CONF_MODES, CONF_MORNING, CONF_NIGHT, CONF_NOTIFY,
    CONF_OPENINGS, CONF_PANEL, CONF_PERSONS, CONF_SIREN, DEFAULTS, DOMAIN, MODES, SECTION_MORE,
)


def _phones(hass: HomeAssistant) -> sel.SelectSelector:
    hidden = {"notify", "send_message", "persistent_notification"}
    targets = sorted(f"notify.{s}" for s in hass.services.async_services_for_domain("notify") if s not in hidden)
    return sel.SelectSelector(
        sel.SelectSelectorConfig(options=targets, multiple=True, custom_value=True, mode=sel.SelectSelectorMode.DROPDOWN)
    )


def _schema(hass: HomeAssistant, current: dict[str, Any]) -> vol.Schema:
    values = {**DEFAULTS, **current}
    panels = hass.states.async_entity_ids(PANEL_DOMAIN)
    panel = current.get(CONF_PANEL) or (panels[0] if len(panels) == 1 else vol.UNDEFINED)
    openings = sel.EntitySelector(sel.EntitySelectorConfig(multiple=True, filter=[sel.EntityFilterSelectorConfig(
        domain="binary_sensor", device_class=["door", "window", "opening", "garage_door"],
    )]))

    def optional(key: str) -> vol.Optional:
        return vol.Optional(key, description={"suggested_value": values[key] or None})

    return vol.Schema({
        vol.Required(CONF_PANEL, default=panel): sel.EntitySelector(sel.EntitySelectorConfig(domain=PANEL_DOMAIN)),
        vol.Optional(CONF_OPENINGS, default=values[CONF_OPENINGS]): openings,
        vol.Optional(CONF_NOTIFY, default=values[CONF_NOTIFY]): _phones(hass),
        vol.Optional(CONF_PERSONS, default=values[CONF_PERSONS]): sel.EntitySelector(
            sel.EntitySelectorConfig(domain="person", multiple=True)
        ),
        vol.Required(SECTION_MORE): section(vol.Schema({
            vol.Required(CONF_MODES, default=values[CONF_MODES]): sel.SelectSelector(
                sel.SelectSelectorConfig(options=list(MODES), multiple=True, translation_key=CONF_MODES)
            ),
            vol.Optional(CONF_IGNORED, default=values[CONF_IGNORED]): openings,
            vol.Required(CONF_DELAY, default=values[CONF_DELAY]): sel.NumberSelector(
                sel.NumberSelectorConfig(min=1, max=60, step=1, unit_of_measurement="min", mode=sel.NumberSelectorMode.BOX)
            ),
            optional(CONF_NIGHT): sel.TimeSelector(),
            optional(CONF_MORNING): sel.TimeSelector(),
            vol.Required(CONF_EVERY, default=values[CONF_EVERY]): sel.NumberSelector(
                sel.NumberSelectorConfig(min=0, max=60, step=5, unit_of_measurement="min", mode=sel.NumberSelectorMode.BOX)
            ),
            vol.Required(CONF_CRITICAL, default=values[CONF_CRITICAL]): sel.BooleanSelector(),
            optional(CONF_SIREN): sel.EntitySelector(
                sel.EntitySelectorConfig(domain=[PANEL_DOMAIN, "binary_sensor"])
            ),
            optional(CONF_CODE): sel.TextSelector(sel.TextSelectorConfig(type=sel.TextSelectorType.PASSWORD)),
        }), {"collapsed": True}),
    })


def _flat(user_input: dict[str, Any]) -> dict[str, Any]:
    """Sort les champs de la section repliable. Un champ vidé n'est pas renvoyé par le formulaire."""
    more = user_input.pop(SECTION_MORE, {})
    return {CONF_NIGHT: "", CONF_MORNING: "", CONF_CODE: "", CONF_SIREN: "", **user_input, **more}


class AlarmConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if not self.hass.states.async_entity_ids(PANEL_DOMAIN):
            return self.async_abort(reason="no_panel")
        if user_input is not None:
            return self.async_create_entry(title="Alarme", data={}, options=_flat(user_input))
        persons = self.hass.states.async_entity_ids("person")
        return self.async_show_form(step_id="user", data_schema=_schema(self.hass, {CONF_PERSONS: persons}))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return AlarmOptionsFlow()


class AlarmOptionsFlow(OptionsFlow):
    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=_flat(user_input))
        return self.async_show_form(step_id="init", data_schema=_schema(self.hass, dict(self.config_entry.options)))
