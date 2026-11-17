from unittest.mock import MagicMock, patch

import requests

from app.services import weather_service as ws

ROUTE = [[0, 0], [10, 0], [20, 0]]


def _resp(winds):
    r = MagicMock()
    r.raise_for_status = lambda: None
    r.json.return_value = [{"current": {"wind_speed_10m": w}} for w in winds]
    return r


def test_speed_factor_curve():
    assert ws.weather_speed_factor(10) == 1.0 and ws.weather_speed_factor(20) == 1.0
    assert abs(ws.weather_speed_factor(40) - 0.9) < 1e-9
    assert ws.weather_speed_factor(500) == 0.75  # capped at 25% loss
    assert ws.speed_made_good(20, 0.9) == 18


def test_one_batched_request_and_segment_weighted_factor():
    winds = [20, 20, 20, 60]  # last quarter: 60 km/h => factor 0.8
    with patch.object(ws.requests, "get", return_value=_resp(winds)) as get:
        w = ws.fetch_route_weather(ROUTE, 1000.0, n_samples=4)
    assert get.call_count == 1 and len(get.call_args.kwargs["params"]["latitude"].split(",")) == 4
    # harmonic mean over equal segments: 1000 / (3*250/1 + 250/0.8)
    assert w["available"] and abs(w["speed_factor"] - 1000 / (750 + 312.5)) < 1e-3
    assert w["max_wind_speed_kmh"] == 60 and len(w["samples"]) == 4


def test_fails_soft_to_calm_seas():
    with patch.object(ws.requests, "get", side_effect=requests.ConnectionError("down")):
        w = ws.fetch_route_weather(ROUTE, 1000.0, n_samples=4)
    assert w["available"] is False and w["speed_factor"] == 1.0 and w["samples"] == []


def test_wrong_number_of_locations_fails_soft():
    with patch.object(ws.requests, "get", return_value=_resp([10, 10])):
        assert ws.fetch_route_weather(ROUTE, 1000.0, n_samples=4)["available"] is False