"""Minimal client for the PriPerFin Home Assistant endpoints."""

from __future__ import annotations

import asyncio
from datetime import date
from typing import Any

import aiohttp

SUMMARY_PATH = "/api/ha/summary"
BILLS_PATH = "/api/ha/bills"
TIMEOUT = aiohttp.ClientTimeout(total=20)


class PriPerFinError(Exception):
    """Base error."""


class CannotConnect(PriPerFinError):
    """The server could not be reached or answered unexpectedly."""


class InvalidAuth(PriPerFinError):
    """The API token was rejected."""


class PriPerFinClient:
    """Reads one profile's summary with a long-lived API token."""

    def __init__(self, session: aiohttp.ClientSession, base_url: str, token: str) -> None:
        self._session = session
        self._base_url = base_url.rstrip("/")
        self._token = token

    @property
    def base_url(self) -> str:
        """The server address, without a trailing slash."""
        return self._base_url

    async def _async_get(self, path: str, params: dict[str, str] | None = None) -> Any:
        """Fetch one endpoint's JSON."""
        try:
            async with self._session.get(
                f"{self._base_url}{path}",
                params=params,
                headers={"Authorization": f"Bearer {self._token}"},
                timeout=TIMEOUT,
            ) as response:
                if response.status in (401, 403):
                    raise InvalidAuth("API token rejected")
                if response.status != 200:
                    raise CannotConnect(f"Unexpected status {response.status}")
                return await response.json(content_type=None)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as err:
            raise CannotConnect(str(err)) from err

    async def async_get_summary(self) -> dict[str, Any]:
        """Fetch the profile's figures."""
        data = await self._async_get(SUMMARY_PATH)
        if not isinstance(data, dict) or "profile" not in data:
            raise CannotConnect("Unexpected response body")
        return data

    async def async_get_bills(self, start: date, end: date) -> list[dict[str, Any]]:
        """Fetch the recurring payments made or due from start to end, both included."""
        data = await self._async_get(
            BILLS_PATH, {"from": start.isoformat(), "to": end.isoformat()}
        )
        if not isinstance(data, list):
            raise CannotConnect("Unexpected response body")
        return data
