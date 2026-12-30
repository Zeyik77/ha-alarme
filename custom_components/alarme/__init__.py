"""Alarme : armer, désarmer, ouvertures, historique et alertes, autour d'une alarme déjà dans Home Assistant."""

from __future__ import annotations

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType

from .const import DOMAIN, MODES, PLATFORMS
from .frontend import async_remove_card, async_setup_card
from .manager import AlarmManager

type AlarmConfigEntry = ConfigEntry[AlarmManager]

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Déclare les actions."""

    def manager() -> AlarmManager:
        entries = hass.config_entries.async_loaded_entries(DOMAIN)
        if not entries:
            raise ServiceValidationError("L'intégration Alarme n'est pas chargée")
        return entries[0].runtime_data

    async def arm(call: ServiceCall) -> None:
        await manager().async_arm(call.data["mode"], call.data["force"], call.context)

    async def disarm(call: ServiceCall) -> None:
        await manager().async_disarm(call.context)

    async def acknowledge(call: ServiceCall) -> None:
        await manager().async_acknowledge(call.context)

    async def test(call: ServiceCall) -> None:
        await manager().async_test()

    hass.services.async_register(DOMAIN, "arm", arm, vol.Schema({
        vol.Required("mode"): vol.In(list(MODES)), vol.Optional("force", default=False): cv.boolean,
    }))
    hass.services.async_register(DOMAIN, "disarm", disarm, vol.Schema({}))
    hass.services.async_register(DOMAIN, "acknowledge", acknowledge, vol.Schema({}))
    hass.services.async_register(DOMAIN, "test_notification", test, vol.Schema({}))
    return True


async def async_setup_entry(hass: HomeAssistant, entry: AlarmConfigEntry) -> bool:
    manager = AlarmManager(hass, entry)
    await manager.async_load()
    entry.runtime_data = manager
    await async_setup_card(hass)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    manager.async_start()
    entry.async_on_unload(manager.async_stop)
    entry.async_on_unload(entry.add_update_listener(_async_reload))
    return True


async def _async_reload(hass: HomeAssistant, entry: AlarmConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: AlarmConfigEntry) -> bool:
    if unloaded := await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        await entry.runtime_data.store.async_save(entry.runtime_data.data())
    return unloaded


async def async_remove_entry(hass: HomeAssistant, entry: AlarmConfigEntry) -> None:
    await Store(hass, 1, f"{DOMAIN}.{entry.entry_id}").async_remove()
    await async_remove_card(hass)
