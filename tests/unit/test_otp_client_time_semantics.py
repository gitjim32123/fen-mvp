from datetime import UTC, datetime, timedelta, timezone

import pytest

from fen_routing.core.config import Settings
from fen_routing.core.errors import OtpResponseError
from fen_routing.models.common import Coordinate, TimeSpec
from fen_routing.routing.otp_client import OtpClient


def test_depart_at_route_has_arrival_estimate_but_no_leave_by_time() -> None:
    client = OtpClient(_settings())
    route = client._parse_plan_response(
        "walk",
        TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
        _plan_body(),
    )

    assert route.start_time == datetime(2026, 6, 19, 16, 0, tzinfo=UTC)
    assert route.arrival_estimate == datetime(2026, 6, 19, 16, 20, tzinfo=UTC)
    assert route.leave_by_time is None


def test_depart_at_transit_duration_includes_wait_for_first_service() -> None:
    client = OtpClient(_settings())
    for mode in ("bus", "train", "public_transport"):
        route = client._parse_plan_response(
            mode,
            TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
            _plan_body(start="2026-06-19T16:10:00Z", end="2026-06-19T16:30:00Z", duration=1200),
        )
        assert route.duration_seconds == 1800
        assert route.arrival_estimate == datetime(2026, 6, 19, 16, 30, tzinfo=UTC)


def test_depart_at_rejects_transit_arrival_before_request() -> None:
    client = OtpClient(_settings())
    with pytest.raises(OtpResponseError, match="precedes"):
        client._parse_plan_response(
            "train",
            TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 17, 0, tzinfo=UTC)),
            _plan_body(),
        )


def test_arrive_by_route_sets_leave_by_time_from_verified_route_start() -> None:
    client = OtpClient(_settings())
    route = client._parse_plan_response(
        "walk",
        TimeSpec(mode="arrive_by", at=datetime(2026, 6, 19, 16, 20, tzinfo=UTC)),
        _plan_body(),
    )

    assert route.leave_by_time == datetime(2026, 6, 19, 16, 0, tzinfo=UTC)
    assert route.arrival_estimate == datetime(2026, 6, 19, 16, 20, tzinfo=UTC)


def test_otp_payload_uses_earliest_departure_for_depart_at() -> None:
    client = OtpClient(_settings())
    payload = client._build_payload(
        "walk",
        origin=Coordinate(lat=51.5, lon=-0.1),
        destination=Coordinate(lat=51.6, lon=-0.2),
        time=TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
    )

    assert payload["variables"]["dateTime"] == {"earliestDeparture": "2026-06-19T16:00:00+00:00"}


def test_otp_payload_uses_latest_arrival_for_arrive_by() -> None:
    client = OtpClient(_settings())
    payload = client._build_payload(
        "walk",
        origin=Coordinate(lat=51.5, lon=-0.1),
        destination=Coordinate(lat=51.6, lon=-0.2),
        time=TimeSpec(mode="arrive_by", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
    )

    assert payload["variables"]["dateTime"] == {"latestArrival": "2026-06-19T16:00:00+00:00"}


def test_depart_at_normalizes_utc_otp_arrival_to_request_timezone() -> None:
    client = OtpClient(_settings())
    request_timezone = timezone(timedelta(hours=1))
    route = client._parse_plan_response(
        "bicycle",
        TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=request_timezone)),
        _plan_body(
            start="2026-06-19T15:00:00Z",
            end="2026-06-19T15:57:00Z",
            duration=3420,
            leg_mode="BICYCLE",
        ),
    )

    assert route.start_time == datetime(2026, 6, 19, 16, 0, tzinfo=request_timezone)
    assert route.end_time == datetime(2026, 6, 19, 16, 57, tzinfo=request_timezone)
    assert route.arrival_estimate == datetime(2026, 6, 19, 16, 57, tzinfo=request_timezone)
    assert route.legs[0].end_time == datetime(2026, 6, 19, 16, 57, tzinfo=request_timezone)


def test_depart_at_arrival_cannot_be_earlier_than_departure() -> None:
    client = OtpClient(_settings())
    request_timezone = timezone(timedelta(hours=1))
    route = client._parse_plan_response(
        "bicycle",
        TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=request_timezone)),
        _plan_body(
            start="2026-06-19T15:00:00Z",
            end="2026-06-19T14:57:00Z",
            duration=3420,
            leg_mode="BICYCLE",
        ),
    )

    assert route.arrival_estimate == datetime(2026, 6, 19, 16, 57, tzinfo=request_timezone)
    assert route.arrival_estimate >= route.start_time


def _settings() -> Settings:
    return Settings(
        routing_api_host="127.0.0.1",
        routing_api_port=8000,
        routing_api_base_url="http://127.0.0.1:8000",
        otp_base_url="http://127.0.0.1:8080",
        otp_graphql_path="/otp/gtfs/v1",
        otp_timeout_seconds=1,
    )


def _plan_body(
    *,
    start: str = "2026-06-19T16:00:00Z",
    end: str = "2026-06-19T16:20:00Z",
    duration: int = 1200,
    leg_mode: str = "WALK",
) -> dict[str, object]:
    return {
        "data": {
            "planConnection": {
                "routingErrors": [],
                "edges": [
                    {
                        "node": {
                            "start": start,
                            "end": end,
                            "duration": duration,
                            "walkDistance": 1000.0,
                            "legs": [
                                {
                                    "mode": leg_mode,
                                    "distance": 1000.0,
                                    "duration": duration,
                                    "start": {"scheduledTime": start},
                                    "end": {"scheduledTime": end},
                                    "legGeometry": {"points": "encoded"},
                                }
                            ],
                        }
                    }
                ],
            }
        }
    }
