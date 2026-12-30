"""Essai de l'alerte."""

from homeassistant.components.button import ButtonEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import AlarmConfigEntry
from .entity import AlarmEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: AlarmConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities([TestButton(entry.runtime_data, "test", "button.alarme_tester_l_alerte")])


class TestButton(AlarmEntity, ButtonEntity):
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    async def async_press(self) -> None:
        await self.manager.async_test()
