"""Recurring payments: sensors, events and calendar."""

from copy import deepcopy
from datetime import date, timedelta
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_capture_events,
    async_fire_time_changed,
)

from custom_components.priperfin.api import CannotConnect
from custom_components.priperfin.const import EVENT_BILL

from .test_config_flow import SUMMARY
from .test_init import SUMMARY_PATH, _setup

BILLS_PATH = "custom_components.priperfin.api.PriPerFinClient.async_get_bills"
CALENDAR = "calendar.priperfin_jose_bills"


def _alert(kind: str, day: str, name: str = "Gym", **extra) -> dict:
    return {
        "key": f"{name}:{kind}:{day}",
        "kind": kind,
        "id": name,
        "name": name,
        "amount": 35,
        "previousAmount": None,
        "date": day,
        **extra,
    }


def _summary(*alerts: dict) -> dict:
    summary = deepcopy(SUMMARY)
    summary["bills"] = {
        "activeCount": 3,
        "monthlyCost": 120.5,
        "dueThisMonth": 47.99,
        "paidThisMonth": 72.51,
        "lateCount": sum(a["kind"] == "late" for a in alerts),
        "next": {"id": "n", "name": "Netflix", "amount": 12.99, "date": "2026-10-12"},
        "alerts": list(alerts),
    }
    return summary


async def _poll(hass: HomeAssistant, freezer: FrozenDateTimeFactory, summary: dict) -> None:
    freezer.tick(timedelta(seconds=61))
    with patch(SUMMARY_PATH, return_value=summary):
        async_fire_time_changed(hass)
        await hass.async_block_till_done()


async def test_sensors(hass: HomeAssistant) -> None:
    """What is due, what it all costs and what is late."""
    await _setup(hass, _summary(_alert("late", "2026-10-02"), _alert("due_soon", "2026-10-12", "Netflix")))

    bill = hass.states.get("sensor.priperfin_jose_next_bill")
    assert bill.state == "2026-10-12"
    assert bill.attributes["bill"] == "Netflix"
    assert bill.attributes["amount"] == 12.99

    due = hass.states.get("sensor.priperfin_jose_bills_due_this_month")
    assert due.state == "47.99"
    assert due.attributes["unit_of_measurement"] == "EUR"
    assert due.attributes["paid"] == 72.51
    assert hass.states.get("sensor.priperfin_jose_recurring_payments_per_month").state == "120.5"

    late = hass.states.get("sensor.priperfin_jose_late_bills")
    assert late.state == "1"
    assert late.attributes["bills"] == ["Gym"]


async def test_nothing_coming_up(hass: HomeAssistant) -> None:
    """No recurring payments: an unknown date and a calendar with no event."""
    summary = _summary()
    summary["bills"]["next"] = None
    await _setup(hass, summary)
    assert hass.states.get("sensor.priperfin_jose_next_bill").state == "unknown"
    assert hass.states.get(CALENDAR).state == "off"


async def test_older_server(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    """A server without bills works as before; they appear once it is updated."""
    events = async_capture_events(hass, EVENT_BILL)
    await _setup(hass, SUMMARY)
    assert hass.states.get("sensor.priperfin_jose_income_this_month").state == "3000"
    assert hass.states.get("sensor.priperfin_jose_next_bill") is None
    assert hass.states.get(CALENDAR) is None

    await _poll(hass, freezer, _summary(_alert("late", "2026-10-02")))
    assert hass.states.get("sensor.priperfin_jose_next_bill").state == "2026-10-12"
    assert hass.states.get(CALENDAR) is not None
    assert events == []


async def test_event_once_per_alert(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    """New alerts fire one event each; the ones there at first do not."""
    freezer.move_to("2026-10-09T12:00:00+00:00")
    events = async_capture_events(hass, EVENT_BILL)
    late = _alert("late", "2026-10-02")
    await _setup(hass, _summary(late))
    assert events == []

    price = _alert("price_change", "2026-10-05", "Netflix", amount=14.99, previousAmount=12.99)
    await _poll(hass, freezer, _summary(late, price))
    assert [e.data for e in events] == [
        {
            "profile_id": "profile-1",
            "profile_name": "Jose",
            "kind": "price_change",
            "name": "Netflix",
            "amount": 14.99,
            "previous_amount": 12.99,
            "date": "2026-10-05",
        }
    ]

    # Still there, gone, and back again: nothing new to say.
    await _poll(hass, freezer, _summary(late, price))
    await _poll(hass, freezer, _summary())
    await _poll(hass, freezer, _summary(late, price))
    assert len(events) == 1


async def test_alerts_survive_a_restart(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    """After a restart only what was raised meanwhile is sent."""
    freezer.move_to("2026-10-09T12:00:00+00:00")
    late = _alert("late", "2026-10-02")
    entry = await _setup(hass, _summary(late))
    events = async_capture_events(hass, EVENT_BILL)

    soon = _alert("due_soon", "2026-10-12", "Netflix")
    with patch(SUMMARY_PATH, return_value=_summary(late, soon)):
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
    assert [(e.data["kind"], e.data["name"]) for e in events] == [("due_soon", "Netflix")]


async def test_removing_the_profile_forgets_its_alerts(hass: HomeAssistant, hass_storage: dict) -> None:
    """Nothing stays in storage."""
    entry: MockConfigEntry = await _setup(hass, _summary(_alert("late", "2026-10-02")))
    key = f"priperfin.{entry.entry_id}.bills"
    assert hass_storage[key]["data"]["sent"] == ["Gym:late:2026-10-02"]
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert key not in hass_storage


async def _events(hass: HomeAssistant, start: str, end: str) -> list[dict]:
    response = await hass.services.async_call(
        "calendar",
        "get_events",
        {"entity_id": CALENDAR, "start_date_time": start, "end_date_time": end},
        blocking=True,
        return_response=True,
    )
    return response[CALENDAR]["events"]


async def test_calendar(hass: HomeAssistant) -> None:
    """The next payment is the current event; a range lists paid and due ones."""
    await hass.config.async_set_time_zone("Europe/Madrid")
    await _setup(hass, _summary())
    state = hass.states.get(CALENDAR)
    assert state.attributes["message"] == "Netflix"
    assert state.attributes["all_day"] is True

    bills = [
        {"id": "g", "name": "Gym", "date": "2026-10-02", "amount": 35, "paid": True},
        {"id": "n", "name": "Netflix", "date": "2026-10-12", "amount": 12.99, "paid": False},
    ]
    with patch(BILLS_PATH, return_value=bills) as get_bills:
        events = await _events(hass, "2026-10-01T00:00:00+02:00", "2026-11-01T00:00:00+01:00")
    get_bills.assert_awaited_once_with(date(2026, 10, 1), date(2026, 10, 31))
    assert events == [
        {"start": "2026-10-02", "end": "2026-10-03", "summary": "✓ Gym", "description": "35.00 EUR"},
        {"start": "2026-10-12", "end": "2026-10-13", "summary": "Netflix", "description": "12.99 EUR"},
    ]


async def test_calendar_asks_for_two_years_at_most(hass: HomeAssistant) -> None:
    """The server turns longer ranges down."""
    await _setup(hass, _summary())
    with patch(BILLS_PATH, return_value=[]) as get_bills:
        await _events(hass, "2026-01-01T00:00:00+00:00", "2036-01-01T00:00:00+00:00")
    start, end = get_bills.await_args.args
    assert end - start <= timedelta(days=730)


async def test_calendar_error(hass: HomeAssistant) -> None:
    """A server that is down is an error, not an empty month."""
    await _setup(hass, _summary())
    with patch(BILLS_PATH, side_effect=CannotConnect("down")), pytest.raises(HomeAssistantError):
        await _events(hass, "2026-10-01T00:00:00+00:00", "2026-11-01T00:00:00+00:00")
