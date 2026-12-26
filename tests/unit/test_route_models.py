from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from fen_routing.models.route import RoutePlanRequest


def test_route_plan_requires_modes() -> None:
    with pytest.raises(ValidationError):
        RoutePlanRequest(
            origin={"lat": 51.5, "lon": -0.1},
            destination={"lat": 51.6, "lon": -0.2},
            time={"mode": "depart_at", "at": datetime.now(UTC)},
            modes=[],
        )


def test_route_plan_accepts_all_active_transport_modes() -> None:
    request = RoutePlanRequest(
        origin={"lat": 51.5, "lon": -0.1},
        destination={"lat": 51.6, "lon": -0.2},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["walk", "bicycle", "car", "bus", "train", "public_transport"],
    )

    assert request.modes == ["walk", "bicycle", "car", "bus", "train", "public_transport"]
