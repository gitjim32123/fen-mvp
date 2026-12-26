from datetime import UTC, datetime

import pytest

from fen_routing.core.config import Settings
from fen_routing.models.route import RouteLeg, RouteOption, RoutePlanRequest
from fen_routing.models.sources import DataFreshness, VerifiedDataSource
from fen_routing.routing.orchestrator import RouteOrchestrator
from fen_routing.routing.otp_client import OtpClient
from fen_routing.transit import TrainPilotGraphRepository


class FakeTrainOtpClient(OtpClient):
    def __init__(self) -> None:
        super().__init__(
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

    async def plan_route(self, *, mode, origin, destination, time):  # type: ignore[no-untyped-def]
        assert mode == "train"
        return RouteOption(
            mode="train",
            status="available",
            distance_meters=30_000,
            duration_seconds=3600,
            start_time=time.at,
            end_time=time.at,
            legs=[
                RouteLeg(
                    mode="RAIL",
                    distance_meters=30_000,
                    duration_seconds=3600,
                    route_long_name="Train from London Kings Cross to Bradford Interchange",
                    operator="London North Eastern Railway",
                    trip_id="1:trip-rail",
                    service_id="weekday-rail",
                    from_stop_id="1:KGX",
                    from_stop_name="London Kings Cross",
                    to_stop_id="1:BDI",
                    to_stop_name="Bradford Interchange",
                    realtime_status="not_included",
                )
            ],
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
async def test_train_route_acceptance_metadata_and_confidence(tmp_path) -> None:  # type: ignore[no-untyped-def]
    _write_loaded_train_graph(tmp_path)
    request = RoutePlanRequest(
        origin={"lat": 51.532, "lon": -0.1233},
        destination={"lat": 53.7911, "lon": -1.7496},
        time={"mode": "depart_at", "at": datetime(2026, 6, 20, 10, 0, tzinfo=UTC)},
        modes=["train"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeTrainOtpClient(),
        train_data_repository=TrainPilotGraphRepository(tmp_path),
    ).plan_routes(request)

    route = response.routes[0]
    leg = route.legs[0]

    assert route.status == "available"
    assert route.mode == "train"
    assert route.confidence == "HIGH"
    assert response.confidence == "MEDIUM"
    assert route.fare is not None
    assert route.fare.status == "not_loaded"
    assert route.fare.source == "train_fares"
    assert route.fare.amount_pence is None
    assert route.cost is not None
    assert route.cost.status == "unavailable"
    assert leg.mode == "RAIL"
    assert leg.operator == "London North Eastern Railway"
    assert leg.route_long_name == "Train from London Kings Cross to Bradford Interchange"
    assert leg.trip_id == "1:trip-rail"
    assert leg.service_id == "weekday-rail"
    assert leg.realtime_status == "not_included"
    assert any(source.kind == "train_provider" for source in route.source_metadata)
    assert any(warning.code == "scheduled_train_only" for warning in route.warnings)


def _write_loaded_train_graph(path) -> None:  # type: ignore[no-untyped-def]
    graph_dir = path / "data" / "graph"
    graph_dir.mkdir(parents=True)
    (graph_dir / "graph.obj").write_bytes(b"graph")
    (path / "build-metadata.json").write_text(
        '{"status":"success","build_completed_at":"2026-06-20T10:20:23+00:00"}',
        encoding="utf-8",
    )
