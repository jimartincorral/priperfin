"""Calendar of a PriPerFin profile's recurring payments."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import dt as dt_util

from . import PriPerFinConfigEntry
from .api import PriPerFinError
from .coordinator import PriPerFinCoordinator
from .entity import PriPerFinEntity

# The server answers for at most two years at a time.
MAX_RANGE = timedelta(days=730)


async def async_setup_entry(
    hass: HomeAssistant, entry: PriPerFinConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    """Create the calendar once the server sends bills."""
    coordinator = entry.runtime_data

    @callback
    def _add() -> None:
        async_add_entities([BillsCalendar(coordinator)])

    coordinator.async_when_sent("bills", _add)


class BillsCalendar(PriPerFinEntity, CalendarEntity):
    """Recurring payments as all-day events; those already made carry a tick."""

    _attr_translation_key = "bills"
    _attr_icon = "mdi:calendar-sync"

    def __init__(self, coordinator: PriPerFinCoordinator) -> None:
        super().__init__(coordinator, "bills")

    def _event(self, bill: dict[str, Any]) -> CalendarEvent:
        day = date.fromisoformat(bill["date"])
        return CalendarEvent(
            start=day,
            end=day + timedelta(days=1),
            summary=f"✓ {bill['name']}" if bill.get("paid") else bill["name"],
            description=f"{bill['amount']:.2f} {self.currency}",
            uid=f"{bill['id']}-{bill['date']}",
        )

    @property
    def event(self) -> CalendarEvent | None:
        """The next payment due."""
        bill = self.coordinator.data["bills"]["next"]
        return self._event(bill) if bill else None

    async def async_get_events(
        self, hass: HomeAssistant, start_date: datetime, end_date: datetime
    ) -> list[CalendarEvent]:
        """Payments made or due in a date range; the end is not included."""
        first = dt_util.as_local(start_date).date()
        last = dt_util.as_local(end_date - timedelta(microseconds=1)).date()
        last = min(last, first + MAX_RANGE)
        try:
            bills = await self.coordinator.client.async_get_bills(first, max(first, last))
        except PriPerFinError as err:
            raise HomeAssistantError(f"Could not read the bills from PriPerFin: {err}") from err
        return [self._event(bill) for bill in bills]
