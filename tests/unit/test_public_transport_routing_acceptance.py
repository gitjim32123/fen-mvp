from datetime import UTC, datetime

import pytest

from fen_routing.core.config import Settings
from fen_routing.models.common import ProviderMetadata
from fen_routing.models.route import RouteLeg, RouteOption, RoutePlanRequest
from fen_routing.models.sources import DataFreshness, VerifiedDataSource
from fen_routing.routing.orchestrator import RouteOrchestrator
from fen_routing.routing.otp_client import OtpClient
from fen_routing.transit import PublicTransportPilotGraphRepository


class FakePublicTransportOtpClient(OtpClient):
    def __init__(self) -> None:
        super().__init__(
            Settings(
                routing_api_host="127.0.0.1",
                routing_api_port=8000,
                routing_api_base_url="http://127.0.0.1:8000",
                otp_base_url="http://127.0.0.1:8080",
                otp_graphql_path="/otp/gtfs/v1",
                otp_timeout_seconds=1,
                public_transport_otp_base_url="http://127.0.0.1:8083",
                public_transport_otp_graphql_path="/otp/gtfs/v1",
            )
        )

    async def plan_route(self, *, mode, origin, destination, time):  # type: ignore[no-untyped-def]
        assert mode == "public_transport"
        return RouteOption(
            mode="public_transport",
            status="available",
            distance_meters=45_000,
            duration_seconds=5400,
            start_time=time.at,
            end_time=time.at,
            legs=[
                RouteLeg(
                    mode="BUS",
                    distance_meters=5_000,
                    duration_seconds=1200,
                    route_short_name="22",
                    route_long_name="Pilot bus route",
                    operator="Pilot Bus Operator",
                    trip_id="bus-trip-1",
                    service_id="bus-weekday",
                    from_stop_name="Origin Bus Stop",
                    to_stop_name="Rail Station",
                    realtime_status="not_included",
                ),
                RouteLeg(
                    mode="RAIL",
                    distance_meters=40_000,
                    duration_seconds=4200,
                    route_long_name="Train from Pilot Origin to Pilot Destination",
                    operator="Network Rail Pilot Operator",
                    trip_id="rail-trip-1",
                    service_id="rail-weekday",
                    from_stop_name="Pilot Origin",
                    to_stop_name="Pilot Destination",
                    realtime_status="not_included",
                ),
            ],
            provider=ProviderMetadata(
                routing_engine="opentripplanner",
                otp_version="2.9.0",
                data_scope="combined_bus_train_pilot",
                endpoint=self.graphql_url_for_mode("public_transport"),
            ),
            source_metadata=[
                VerifiedDataSource(
                    name="OpenTripPlanner route",
                    kind="route",
                    status="available",
                    confidence="HIGH",
                    freshness=DataFreshness(status="fresh"),
                )
            ],
            confidence="HIGH",
        )


@pytest.mark.asyncio
async def test_public_transport_route_acceptance_metadata_and_confidence(
    tmp_path,
) -> None:  # type: ignore[no-untyped-def]
    _write_loaded_public_transport_graph(tmp_path)
    request = RoutePlanRequest(
        origin={"lat": 53.4172, "lon": -1.0750},
        destination={"lat": 53.3038, "lon": -1.1246},
        time={"mode": "depart_at", "at": datetime(2026, 6, 20, 12, 0, tzinfo=UTC)},
        modes=["public_transport"],
    )

    response = await RouteOrchestrator(
        otp_client=FakePublicTransportOtpClient(),
        public_transport_data_repository=PublicTransportPilotGraphRepository(tmp_path),
    ).plan_routes(request)

    route = response.routes[0]

    assert route.status == "available"
    assert route.mode == "public_transport"
    assert route.confidence == "HIGH"
    assert response.confidence == "MEDIUM"
    assert route.cost is not None
    assert route.cost.status == "unavailable"
    assert route.fare is not None
    assert route.fare.status == "not_loaded"
    assert [leg.mode for leg in route.legs] == ["BUS", "RAIL"]
    assert route.legs[0].operator == "Pilot Bus Operator"
    assert route.legs[1].operator == "Network Rail Pilot Operator"
    assert all(leg.realtime_status == "not_included" for leg in route.legs)
    assert any(source.kind == "public_transport_provider" for source in route.source_metadata)
    assert any(warning.code == "scheduled_public_transport_only" for warning in route.warnings)


def _write_loaded_public_transport_graph(path) -> None:  # type: ignore[no-untyped-def]
    graph_dir = path / "data" / "graph"
    graph_dir.mkdir(parents=True)
    (graph_dir / "graph.obj").write_bytes(b"graph")
    (path / "build-metadata.json").write_text(
        '{"status":"success","build_completed_at":"2026-06-20T12:20:23+00:00"}',
        encoding="utf-8",
    )
