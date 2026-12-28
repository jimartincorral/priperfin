"""The net worth sensor."""

from copy import deepcopy

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant

from .test_bills import _poll
from .test_config_flow import SUMMARY
from .test_init import _setup

NET_WORTH = "sensor.priperfin_jose_net_worth"


def _summary() -> dict:
    summary = deepcopy(SUMMARY)
    summary["netWorth"] = {
        "total": 5900.5,
        "accounts": 1500,
        "cards": -200,
        "other": -14.7,
        "investments": 4615.2,
    }
    return summary


async def test_net_worth_with_its_parts(hass: HomeAssistant) -> None:
    """The total is the state; what it is made of is in the attributes."""
    await _setup(hass, _summary())
    state = hass.states.get(NET_WORTH)
    assert state.state == "5900.5"
    assert state.attributes["unit_of_measurement"] == "EUR"
    assert {k: state.attributes[k] for k in ("accounts", "cards", "investments", "no_account")} == {
        "accounts": 1500,
        "cards": -200,
        "investments": 4615.2,
        "no_account": -14.7,
    }
    # This server is too old to know of them
    assert "valuables" not in state.attributes
    assert "loans" not in state.attributes


async def test_net_worth_with_a_home_and_its_loan(hass: HomeAssistant) -> None:
    """Servers from 1.40 on count them too."""
    summary = _summary()
    summary["netWorth"] |= {"total": 80900.5, "assets": 180000, "loans": -105000}
    await _setup(hass, summary)
    state = hass.states.get(NET_WORTH)
    assert state.state == "80900.5"
    assert state.attributes["valuables"] == 180000
    assert state.attributes["loans"] == -105000


async def test_net_worth_waits_for_the_server(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    """An older server does not send it; it appears once the server is updated."""
    await _setup(hass, deepcopy(SUMMARY))
    assert hass.states.get(NET_WORTH) is None
    await _poll(hass, freezer, _summary())
    assert hass.states.get(NET_WORTH).state == "5900.5"
    await _poll(hass, freezer, _summary())
    assert len([s for s in hass.states.async_entity_ids("sensor") if "net_worth" in s]) == 1
