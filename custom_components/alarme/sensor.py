"""État de l'alarme ; porte aussi toutes les données lues par la carte."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.const import MATCH_ALL
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import AlarmConfigEntry
from .const import CONF_CRITICAL, CONF_DELAY, CONF_EVERY, CONF_MORNING, CONF_NIGHT, CONF_NOTIFY, CONF_PERSONS, DOMAIN, STAGES, UNAVAILABLE
from .entity import AlarmEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: AlarmConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities([StageSensor(entry.runtime_data, "stage", "sensor.alarme_etat")])


class StageSensor(AlarmEntity, SensorEntity):
    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = [*STAGES.values(), UNAVAILABLE]
    _unrecorded_attributes = frozenset({MATCH_ALL})

    @property
    def native_value(self) -> str:
        return self.manager.stage

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        m = self.manager
        return {
            "integration": DOMAIN,
            "panel": m.panel,
            "modes": m.modes,
            "missing": m.missing,
            "openings": m.openings(),
            "waiting": m.waiting,
            "failed": m.failed,
            "alert": m.alert["at"] if m.alert else None,
            "needs_code": m.needs_code,
            "siren": bool(m.siren),
            "siren_lost": m.siren_lost,
            "history": m.history,
            "phones": len(m.option(CONF_NOTIFY)),
            "persons": len(m.option(CONF_PERSONS)),
            "delay": int(m.option(CONF_DELAY)),
            "night": m.option(CONF_NIGHT)[:5],
            "morning": m.option(CONF_MORNING)[:5],
            "every": int(m.option(CONF_EVERY)),
            "critical": m.option(CONF_CRITICAL),
        }
