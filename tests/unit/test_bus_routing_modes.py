from dataclasses import replace
from datetime import UTC, datetime

from fen_routing.core.config import Settings
from fen_routing.models.common import Coordinate, TimeSpec
from fen_routing.models.route import RouteLeg
from fen_routing.routing.otp_client import OtpClient


def test_otp_bus_mode_uses_transit_only_bus_payload() -> None:
    payload = _client()._build_payload(
        "bus",
        Coordinate(lat=53.4172, lon=-1.0750),
        Coordinate(lat=53.3038, lon=-1.1246),
        TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
    )

    modes = payload["variables"]["modes"]

    assert modes["transitOnly"] is True
    assert modes["transit"]["access"] == ["WALK"]
    assert modes["transit"]["egress"] == ["WALK"]
    assert modes["transit"]["transfer"] == ["WALK"]
    assert modes["transit"]["transit"] == [{"mode": "BUS"}]


def test_bus_endpoint_can_be_separate_without_changing_direct_modes() -> None:
    original = _client()
    client = OtpClient(replace(original.settings, bus_otp_base_url="http://127.0.0.1:8083/"))
    assert client.graphql_url_for_mode("bus") == "http://127.0.0.1:8083/otp/gtfs/v1"
    for mode in ("walk", "bicycle", "car"):
        assert client.graphql_url_for_mode(mode) == original.graphql_url
    assert original.graphql_url_for_mode("bus") == original.graphql_url


def test_otp_public_transport_uses_combined_pilot_endpoint_and_bus_rail_payload() -> None:
    client = _client()
    payload = client._build_payload(
        "public_transport",
        Coordinate(lat=53.4172, lon=-1.0750),
        Coordinate(lat=53.3038, lon=-1.1246),
        TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
    )

    assert (
        client.graphql_url_for_mode("public_transport")
        == "http://127.0.0.1:8083/otp/gtfs/v1"
    )
    assert payload["variables"]["modes"]["transit"]["transit"] == [
        {"mode": "BUS"},
        {"mode": "RAIL"},
    ]


def test_otp_train_mode_uses_train_pilot_endpoint_and_rail_payload() -> None:
    client = _client()
    payload = client._build_payload(
        "train",
        Coordinate(lat=51.532, lon=-0.1233),
        Coordinate(lat=53.7911, lon=-1.7496),
        TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
    )

    assert client.graphql_url_for_mode("train") == "http://127.0.0.1:8082/otp/gtfs/v1"
    assert payload["variables"]["modes"]["transitOnly"] is True
    assert payload["variables"]["modes"]["transit"]["transit"] == [{"mode": "RAIL"}]
    assert payload["variables"]["modes"]["transit"]["access"] == ["WALK"]


def test_otp_direct_modes_preserve_walk_payload() -> None:
    payload = _client()._build_payload(
        "walk",
        Coordinate(lat=53.4172, lon=-1.0750),
        Coordinate(lat=53.3038, lon=-1.1246),
        TimeSpec(mode="depart_at", at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC)),
    )

    assert payload["variables"]["modes"] == {"direct": ["WALK"], "directOnly": True}


def test_bus_leg_parser_keeps_route_stop_and_realtime_metadata() -> None:
    leg = _client()._parse_leg(
        {
            "mode": "BUS",
            "distance": 1200,
            "duration": 600,
            "start": {"scheduledTime": "2026-06-19T16:05:00Z"},
            "end": {"scheduledTime": "2026-06-19T16:15:00Z"},
            "route": {
                "shortName": "22",
                "longName": "Pilot route",
                "agency": {"name": "Pilot Operator"},
            },
            "trip": {"gtfsId": "trip-1", "serviceId": "weekday"},
            "from": {"stop": {"gtfsId": "stop-a", "name": "Origin Stop"}},
            "to": {"stop": {"gtfsId": "stop-b", "name": "Destination Stop"}},
        },
        datetime(2026, 6, 19, 16, 0, tzinfo=UTC),
    )

    assert isinstance(leg, RouteLeg)
    assert leg.route_short_name == "22"
    assert leg.route_long_name == "Pilot route"
    assert leg.operator == "Pilot Operator"
    assert leg.trip_id == "trip-1"
    assert leg.service_id == "weekday"
    assert leg.from_stop_name == "Origin Stop"
    assert leg.to_stop_id == "stop-b"
    assert leg.realtime_status == "not_included"


def test_rail_leg_parser_keeps_operator_route_trip_and_service_metadata() -> None:
    leg = _client()._parse_leg(
        {
            "mode": "RAIL",
            "distance": 30000,
            "duration": 3600,
            "start": {"scheduledTime": "2026-06-19T16:05:00Z"},
            "end": {"scheduledTime": "2026-06-19T17:05:00Z"},
            "route": {
                "shortName": None,
                "longName": "Train from London Kings Cross to Bradford Interchange",
                "agency": {"name": "London North Eastern Railway"},
            },
            "trip": {"gtfsId": "1:trip-rail", "serviceId": "weekday-rail"},
            "from": {"stop": {"gtfsId": "1:KGX", "name": "London Kings Cross"}},
            "to": {"stop": {"gtfsId": "1:BDI", "name": "Bradford Interchange"}},
        },
        datetime(2026, 6, 19, 16, 0, tzinfo=UTC),
    )

    assert leg.mode == "RAIL"
    assert leg.route_long_name == "Train from London Kings Cross to Bradford Interchange"
    assert leg.operator == "London North Eastern Railway"
    assert leg.trip_id == "1:trip-rail"
    assert leg.service_id == "weekday-rail"
    assert leg.from_stop_name == "London Kings Cross"
    assert leg.to_stop_id == "1:BDI"
    assert leg.realtime_status == "not_included"


def _client() -> OtpClient:
    return OtpClient(
        Settings(
            routing_api_host="127.0.0.1",
            routing_api_port=8000,
            routing_api_base_url="http://127.0.0.1:8000",
            otp_base_url="http://127.0.0.1:8080",
            otp_graphql_path="/otp/gtfs/v1",
            otp_timeout_seconds=1,
            train_otp_base_url="http://127.0.0.1:8082",
            train_otp_graphql_path="/otp/gtfs/v1",
        )
    )
