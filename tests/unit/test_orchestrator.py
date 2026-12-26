from datetime import UTC, datetime

import pytest

from fen_routing.core.config import Settings
from fen_routing.core.errors import NoRouteFoundError
from fen_routing.models.common import ProviderMetadata
from fen_routing.models.route import RouteLeg, RouteOption, RoutePlanRequest
from fen_routing.routing.orchestrator import RouteOrchestrator
from fen_routing.routing.otp_client import OtpClient
from fen_routing.transit import (
    BusFareRepository,
    BusPilotDataRepository,
    PublicTransportPilotGraphRepository,
    TrainPilotGraphRepository,
)


class FakeOtpClient(OtpClient):
    def __init__(self) -> None:
        super().__init__(
            Settings(
                routing_api_host="127.0.0.1",
                routing_api_port=8000,
                routing_api_base_url="http://127.0.0.1:8000",
                otp_base_url="http://127.0.0.1:8080",
                otp_graphql_path="/otp/gtfs/v1",
                otp_timeout_seconds=1,
            )
        )

    async def plan_route(self, *, mode, origin, destination, time):  # type: ignore[no-untyped-def]
        if mode == "car":
            raise NoRouteFoundError("No car route.")
        legs = []
        if mode == "bus":
            legs = [
                RouteLeg(
                    mode="BUS",
                    operator="Pilot Operator",
                    route_short_name="22",
                    from_stop_id="stop-a",
                    to_stop_id="stop-b",
                    realtime_status="not_included",
                )
            ]
        return RouteOption(
            mode=mode,
            status="available",
            distance_meters=1000,
            duration_seconds=600,
            legs=legs,
            provider=ProviderMetadata(
                routing_engine="opentripplanner",
                otp_version="2.9.0",
                data_scope="osm_only",
                endpoint=self.graphql_url_for_mode(mode),
            ),
        )


@pytest.mark.asyncio
async def test_orchestrator_plans_public_transport_with_combined_source_metadata(
    tmp_path,
) -> None:  # type: ignore[no-untyped-def]
    _write_loaded_public_transport_graph(tmp_path)
    request = RoutePlanRequest(
        origin={"lat": 53.4172, "lon": -1.0750},
        destination={"lat": 53.3038, "lon": -1.1246},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["public_transport"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeOtpClient(),
        public_transport_data_repository=PublicTransportPilotGraphRepository(tmp_path),
    ).plan_routes(request)

    route = response.routes[0]
    assert route.status == "available"
    assert route.mode == "public_transport"
    assert route.confidence == "HIGH"
    assert route.cost is not None
    assert route.cost.status == "unavailable"
    assert route.cost.warning == "Public transport fare support is not loaded."
    assert route.fare is not None
    assert route.fare.status == "not_loaded"
    assert route.provider is not None
    assert route.provider.data_scope == "combined_bus_train_pilot"
    assert any(source.kind == "public_transport_provider" for source in route.source_metadata)
    assert any(warning.code == "scheduled_public_transport_only" for warning in route.warnings)
    assert response.confidence == "MEDIUM"
    assert response.provider.data_scope == "combined_bus_train_pilot"
    assert response.provider.endpoint == "http://127.0.0.1:8083/otp/gtfs/v1"


@pytest.mark.asyncio
async def test_orchestrator_requires_loaded_combined_graph_for_public_transport(
    tmp_path,
) -> None:  # type: ignore[no-untyped-def]
    request = RoutePlanRequest(
        origin={"lat": 53.4172, "lon": -1.0750},
        destination={"lat": 53.3038, "lon": -1.1246},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["public_transport"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeOtpClient(),
        public_transport_data_repository=PublicTransportPilotGraphRepository(tmp_path),
    ).plan_routes(request)

    route = response.routes[0]
    assert route.status == "failed"
    assert route.error is not None
    assert route.error.code == "public_transport_graph_not_loaded"
    assert route.provider is not None
    assert route.provider.data_scope == "combined_bus_train_pilot"
    assert any(source.kind == "public_transport_provider" for source in route.source_metadata)


@pytest.mark.asyncio
async def test_orchestrator_plans_train_with_train_source_metadata(tmp_path) -> None:  # type: ignore[no-untyped-def]
    _write_loaded_train_graph(tmp_path)
    request = RoutePlanRequest(
        origin={"lat": 51.5, "lon": -0.1},
        destination={"lat": 51.6, "lon": -0.2},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["walk", "train"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeOtpClient(),
        train_data_repository=TrainPilotGraphRepository(tmp_path),
    ).plan_routes(request)

    assert response.routes[0].status == "available"
    train = response.routes[1]
    assert train.status == "available"
    assert train.mode == "train"
    assert train.confidence == "HIGH"
    assert train.fare is not None
    assert train.fare.status == "not_loaded"
    assert train.fare.source == "train_fares"
    assert train.cost is not None
    assert train.cost.status == "unavailable"
    assert train.cost.warning == "No train fare provider is loaded."
    assert any(source.kind == "train_provider" for source in train.source_metadata)
    assert any(source.kind == "train_fares" for source in train.source_metadata)
    assert any(warning.code == "scheduled_train_only" for warning in train.warnings)
    assert response.confidence == "MEDIUM"
    assert response.provider.data_scope == "network_rail_train_pilot"


@pytest.mark.asyncio
async def test_orchestrator_requires_loaded_train_graph_for_train_mode(tmp_path) -> None:  # type: ignore[no-untyped-def]
    request = RoutePlanRequest(
        origin={"lat": 51.5, "lon": -0.1},
        destination={"lat": 51.6, "lon": -0.2},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["train"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeOtpClient(),
        train_data_repository=TrainPilotGraphRepository(tmp_path),
    ).plan_routes(request)

    assert response.routes[0].status == "failed"
    assert response.routes[0].error.code == "train_graph_not_loaded"
    assert response.routes[0].fare is not None
    assert response.routes[0].fare.status == "not_loaded"
    assert any(source.kind == "train_provider" for source in response.routes[0].source_metadata)


@pytest.mark.asyncio
async def test_orchestrator_requires_loaded_bus_feed_for_bus_mode(tmp_path) -> None:  # type: ignore[no-untyped-def]
    request = RoutePlanRequest(
        origin={"lat": 51.5, "lon": -0.1},
        destination={"lat": 51.6, "lon": -0.2},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["bus"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeOtpClient(),
        bus_data_repository=BusPilotDataRepository(tmp_path),
    ).plan_routes(request)

    assert response.routes[0].status == "failed"
    assert response.routes[0].error.code == "bus_feed_not_loaded"
    assert response.routes[0].fare is not None
    assert response.routes[0].fare.status == "not_loaded"


@pytest.mark.asyncio
async def test_orchestrator_keeps_verified_bus_route_high_but_response_medium_for_missing_fare(
    tmp_path,
) -> None:  # type: ignore[no-untyped-def]
    _write_loaded_bus_feed(tmp_path)
    request = RoutePlanRequest(
        origin={"lat": 53.4172, "lon": -1.0750},
        destination={"lat": 53.3038, "lon": -1.1246},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["bus"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeOtpClient(),
        bus_data_repository=BusPilotDataRepository(tmp_path),
    ).plan_routes(request)

    route = response.routes[0]
    assert route.status == "available"
    assert route.confidence == "HIGH"
    assert route.fare is not None
    assert route.fare.status == "not_loaded"
    assert route.fare.confidence == "UNAVAILABLE"
    assert route.cost is not None
    assert route.cost.status == "unavailable"
    assert route.cost.confidence == "UNAVAILABLE"
    assert response.confidence == "MEDIUM"


@pytest.mark.asyncio
async def test_orchestrator_uses_verified_bods_bus_fare_for_cost(tmp_path) -> None:  # type: ignore[no-untyped-def]
    bus_dir = tmp_path / "bus"
    fares_dir = tmp_path / "fares"
    _write_loaded_bus_feed(bus_dir)
    _write_loaded_bus_fares(fares_dir)
    request = RoutePlanRequest(
        origin={"lat": 53.4172, "lon": -1.0750},
        destination={"lat": 53.3038, "lon": -1.1246},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["bus"],
    )

    response = await RouteOrchestrator(
        otp_client=FakeOtpClient(),
        bus_data_repository=BusPilotDataRepository(bus_dir),
        bus_fare_repository=BusFareRepository(fares_dir),
    ).plan_routes(request)

    route = response.routes[0]
    assert route.status == "available"
    assert route.fare is not None
    assert route.fare.status == "available"
    assert route.fare.amount_pence == 250
    assert route.cost is not None
    assert route.cost.status == "available"
    assert route.cost.amount_pence == 250
    assert route.cost.pricing_source == "bods_fares"
    assert response.confidence == "HIGH"
    assert any(source.kind == "bus_fares" for source in route.source_metadata)


@pytest.mark.asyncio
async def test_orchestrator_keeps_otp_failure_as_failed_route() -> None:
    request = RoutePlanRequest(
        origin={"lat": 51.5, "lon": -0.1},
        destination={"lat": 51.6, "lon": -0.2},
        time={"mode": "depart_at", "at": datetime.now(UTC)},
        modes=["car"],
    )

    response = await RouteOrchestrator(otp_client=FakeOtpClient()).plan_routes(request)

    assert response.routes[0].status == "failed"
    assert response.routes[0].error.code == "route_unavailable"


def _write_loaded_bus_feed(path) -> None:  # type: ignore[no-untyped-def]
    gtfs_dir = path / "gtfs"
    gtfs_dir.mkdir(parents=True)
    for name in [
        "agency.txt",
        "routes.txt",
        "trips.txt",
        "stop_times.txt",
        "stops.txt",
        "calendar_dates.txt",
    ]:
        (gtfs_dir / name).write_text("", encoding="utf-8")


def _write_loaded_train_graph(path) -> None:  # type: ignore[no-untyped-def]
    graph_dir = path / "data" / "graph"
    graph_dir.mkdir(parents=True)
    (graph_dir / "graph.obj").write_bytes(b"graph")
    (path / "build-metadata.json").write_text(
        '{"status":"success","build_completed_at":"2026-06-20T10:20:23+00:00"}',
        encoding="utf-8",
    )


def _write_loaded_bus_fares(path) -> None:  # type: ignore[no-untyped-def]
    path.mkdir()
    (path / "fares-index.json").write_text(
        """
{
  "schema_version": "phase-5f-bods-fares-v1",
  "fares": [
    {
      "fare_id": "fare-22-a-b",
      "amount_pence": 250,
      "currency": "GBP",
      "fare_product": "adult-single",
      "product_name": "Adult Single",
      "product_type": "single",
      "operator": "Pilot Operator",
      "route_short_name": "22",
      "origin_stop_id": "stop-a",
      "destination_stop_id": "stop-b"
    }
  ]
}
""",
        encoding="utf-8",
    )
    (path / "metadata.json").write_text(
        """
{
  "source": "BODS fares",
  "source_url": "https://data.bus-data.dft.gov.uk/fares/download/",
  "source_sha256": "abc123",
  "retrieved_at": "2026-06-20T12:00:00Z",
  "dataset_timestamp": "2026-06-20T12:00:00Z",
  "licence": "UK Open Government Licence",
  "validation_status": "available",
  "status": "available"
}
""",
        encoding="utf-8",
    )


def _write_loaded_public_transport_graph(path) -> None:  # type: ignore[no-untyped-def]
    graph_dir = path / "data" / "graph"
    graph_dir.mkdir(parents=True)
    (graph_dir / "graph.obj").write_bytes(b"graph")
    (path / "build-metadata.json").write_text(
        '{"status":"success","build_completed_at":"2026-06-20T12:20:23+00:00"}',
        encoding="utf-8",
    )
