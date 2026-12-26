import os
from datetime import UTC, datetime

import pytest

from fen_routing.core.config import Settings
from fen_routing.models.common import Coordinate, TimeSpec
from fen_routing.routing.otp_client import OtpClient


@pytest.mark.asyncio
@pytest.mark.skipif(
    os.getenv("RUN_OTP_INTEGRATION") != "1",
    reason="Requires a running OTP instance with a built graph.",
)
async def test_otp_client_live_walk_route() -> None:
    client = OtpClient(Settings.from_env())

    route = await client.plan_route(
        mode="walk",
        origin=Coordinate(lat=51.5074, lon=-0.1278),
        destination=Coordinate(lat=51.5155, lon=-0.1410),
        time=TimeSpec(mode="depart_at", at=datetime.now(UTC)),
    )

    assert route.status == "available"
    assert route.duration_seconds is not None
    assert route.distance_meters is not None
