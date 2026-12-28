"""Polling coordinator that also fires events for imports and bills."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .api import CannotConnect, InvalidAuth, PriPerFinClient
from .const import (
    CONF_SCAN_INTERVAL,
    DEFAULT_SCAN_INTERVAL,
    DOMAIN,
    EVENT_BILL,
    EVENT_IMPORT,
)

_LOGGER = logging.getLogger(__name__)

# How long an alert that went away is remembered, so it is not sent again if it
# comes back (a payment deleted and imported anew, for example).
REMEMBER_ALERTS = timedelta(days=60)


def bill_store(hass: HomeAssistant, entry: ConfigEntry) -> Store[dict[str, Any]]:
    """Where the bill alerts already sent are kept across restarts."""
    return Store(hass, 1, f"{DOMAIN}.{entry.entry_id}.bills")


class PriPerFinCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Fetches the profile summary on a schedule."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, client: PriPerFinClient) -> None:
        interval = entry.options.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL)
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"{DOMAIN} {entry.title}",
            update_interval=timedelta(seconds=interval),
        )
        self.client = client
        self._last_import_at: str | None = None
        self._seen_first_update = False
        self._bill_store = bill_store(hass, entry)
        self._sent_alerts: set[str] | None = None

    async def _async_setup(self) -> None:
        """Recall the bill alerts sent before a restart."""
        if stored := await self._bill_store.async_load():
            self._sent_alerts = set(stored.get("sent", []))

    @callback
    def async_when_sent(self, field: str, add: Callable[[], None]) -> None:
        """Call add once the server sends a field: now, or after it is updated."""
        done = False

        @callback
        def _check() -> None:
            nonlocal done
            if not done and field in self.data:
                done = True
                add()

        _check()
        if not done:
            self.config_entry.async_on_unload(self.async_add_listener(_check))

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            data = await self.client.async_get_summary()
        except InvalidAuth as err:
            raise ConfigEntryAuthFailed from err
        except CannotConnect as err:
            raise UpdateFailed(str(err)) from err

        self._maybe_fire_import_event(data)
        await self._async_fire_bill_events(data)
        return data

    async def _async_fire_bill_events(self, data: dict[str, Any]) -> None:
        """Fire priperfin_bill once for each new alert about a recurring payment.

        What was sent is stored, so an alert raised while Home Assistant was
        down is still sent, once. The very first poll of a profile only records
        what is there. Servers older than 1.34 send no bills.
        """
        if "bills" not in data:
            return
        alerts = {alert["key"]: alert for alert in data["bills"].get("alerts", [])}
        sent = self._sent_alerts
        if sent is not None:
            profile = data.get("profile") or {}
            for key, alert in alerts.items():
                if key in sent:
                    continue
                self.hass.bus.async_fire(
                    EVENT_BILL,
                    {
                        "profile_id": profile.get("id"),
                        "profile_name": profile.get("name"),
                        "kind": alert["kind"],
                        "name": alert["name"],
                        "amount": alert["amount"],
                        "previous_amount": alert.get("previousAmount"),
                        "date": alert["date"],
                    },
                )
        # The keys end in the day the alert is about.
        oldest = (dt_util.now().date() - REMEMBER_ALERTS).isoformat()
        remembered = set(alerts) | {k for k in sent or () if k[-10:] >= oldest}
        if remembered != sent:
            self._sent_alerts = remembered
            await self._bill_store.async_save({"sent": sorted(remembered)})

    def _maybe_fire_import_event(self, data: dict[str, Any]) -> None:
        """Fire priperfin_import when the server's last-import marker changes.

        The first successful poll only records the marker, so a restart never
        replays an import that happened while Home Assistant was down.
        """
        last_import = data.get("lastImport") or {}
        at = last_import.get("at")
        if not self._seen_first_update:
            self._seen_first_update = True
            self._last_import_at = at
            return
        if at and at != self._last_import_at:
            profile = data.get("profile") or {}
            self.hass.bus.async_fire(
                EVENT_IMPORT,
                {
                    "profile_id": profile.get("id"),
                    "profile_name": profile.get("name"),
                    "at": at,
                    "new_count": last_import.get("newCount", 0),
                    "uncategorized_count": last_import.get("uncategorizedCount", 0),
                },
            )
        self._last_import_at = at
