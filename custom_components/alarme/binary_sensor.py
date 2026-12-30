"""Au moins une ouverture est-elle ouverte ?"""

from __future__ import annotations

from typing import Any

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import AlarmConfigEntry
from .entity import AlarmEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: AlarmConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities([AnyOpen(entry.runtime_data, "openings", "binary_sensor.alarme_ouvertures")])


class AnyOpen(AlarmEntity, BinarySensorEntity):
    _attr_device_class = BinarySensorDeviceClass.OPENING

    @property
    def is_on(self) -> bool:
        return bool(self.manager.open_names())

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"noms": self.manager.open_names()}
