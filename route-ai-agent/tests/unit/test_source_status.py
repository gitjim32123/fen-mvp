from fen_routing.core.config import Settings
from fen_routing.sources import SourceStatusService


def test_source_status_reports_core_and_planned_sources(tmp_path) -> None:  # type: ignore[no-untyped-def]
    response = SourceStatusService(
        Settings(
            routing_api_host="127.0.0.1",
            routing_api_port=8000,
            routing_api_base_url="http://127.0.0.1:8000",
            otp_base_url="http://127.0.0.1:8080",
            otp_graphql_path="/otp/gtfs/v1",
            otp_timeout_seconds=1,
            osm_graph_path=str(tmp_path / "missing-graph.obj"),
            bus_pilot_data_dir=str(tmp_path),
            bus_fares_data_dir=str(tmp_path / "missing-fares"),
            train_pilot_graph_dir=str(tmp_path / "missing-train"),
            public_transport_pilot_graph_dir=str(tmp_path / "missing-public-transport"),
        )
    ).status()

    sources = {source.kind: source for source in response.sources}

    assert sources["osm_graph"].status == "not_loaded"
    assert sources["osm_graph"].confidence == "UNAVAILABLE"
    assert sources["otp"].status == "partial"
    assert sources["otp"].freshness.status == "unknown"
    assert sources["otp"].freshness.retrieved_at is None
    assert sources["fuel_price"].status == "available"
    assert sources["ev_tariff"].status == "available"
    assert sources["bus_provider"].status == "not_loaded"
    assert sources["bus_provider"].freshness.status == "not_loaded"
    assert sources["bus_fares"].status == "not_loaded"
    assert sources["bus_fares"].freshness.status == "not_loaded"
    assert sources["train_provider"].status == "not_loaded"
    assert sources["train_provider"].confidence == "UNAVAILABLE"
    assert sources["train_fares"].status == "not_loaded"
    assert sources["national_rail_ojp"].status == "not_loaded"
    assert sources["rdg_static_fares"].status == "not_loaded"
    assert sources["public_transport_provider"].status == "not_loaded"
    assert sources["public_transport_provider"].confidence == "UNAVAILABLE"


def test_source_status_does_not_claim_file_presence_proves_live_routing(tmp_path) -> None:
    graph = tmp_path / "graph.obj"
    graph.write_bytes(b"not-a-validated-graph")
    settings = Settings(
        routing_api_host="127.0.0.1", routing_api_port=8000,
        routing_api_base_url="http://127.0.0.1:8000", otp_base_url="http://127.0.0.1:8080",
        otp_graphql_path="/otp/gtfs/v1", otp_timeout_seconds=1,
        osm_graph_path=str(graph),
    )
    sources = {source.kind: source for source in SourceStatusService(settings).status().sources}
    assert sources["osm_graph"].status == "partial"
    assert sources["osm_graph"].confidence == "LOW"
    assert sources["otp"].status == "partial"


def test_source_status_reports_loaded_train_pilot_graph(tmp_path) -> None:  # type: ignore[no-untyped-def]
    train_dir = tmp_path / "train"
    graph_dir = train_dir / "data" / "graph"
    graph_dir.mkdir(parents=True)
    (graph_dir / "graph.obj").write_bytes(b"graph")
    (train_dir / "build-metadata.json").write_text(
        '{"status":"success","build_completed_at":"2026-06-20T10:20:23+00:00"}',
        encoding="utf-8",
    )

    response = SourceStatusService(
        Settings(
            routing_api_host="127.0.0.1",
            routing_api_port=8000,
            routing_api_base_url="http://127.0.0.1:8000",
            otp_base_url="http://127.0.0.1:8080",
            otp_graphql_path="/otp/gtfs/v1",
            otp_timeout_seconds=1,
            bus_pilot_data_dir=str(tmp_path / "bus"),
            train_pilot_graph_dir=str(train_dir),
        )
    ).status()

    sources = {source.kind: source for source in response.sources}

    assert sources["train_provider"].status == "available"
    assert sources["train_provider"].confidence == "HIGH"
    assert "Realtime/Darwin" in (sources["train_provider"].warning or "")


def test_source_status_reports_loaded_bus_fares(tmp_path) -> None:  # type: ignore[no-untyped-def]
    fares_dir = tmp_path / "fares"
    fares_dir.mkdir()
    (fares_dir / "fares-index.json").write_text('{"fares":[]}', encoding="utf-8")
    (fares_dir / "metadata.json").write_text(
        """
{
  "status": "available",
  "validation_status": "available",
  "retrieved_at": "2026-06-20T12:00:00Z",
  "dataset_timestamp": "2026-06-20T12:00:00Z"
}
""",
        encoding="utf-8",
    )

    response = SourceStatusService(
        Settings(
            routing_api_host="127.0.0.1",
            routing_api_port=8000,
            routing_api_base_url="http://127.0.0.1:8000",
            otp_base_url="http://127.0.0.1:8080",
            otp_graphql_path="/otp/gtfs/v1",
            otp_timeout_seconds=1,
            bus_pilot_data_dir=str(tmp_path / "bus"),
            bus_fares_data_dir=str(fares_dir),
            train_pilot_graph_dir=str(tmp_path / "train"),
        )
    ).status()

    sources = {source.kind: source for source in response.sources}

    assert sources["bus_fares"].status == "available"
    assert sources["bus_fares"].confidence == "HIGH"
    assert sources["bus_fares"].freshness.source_timestamp is not None


def test_source_status_reports_loaded_public_transport_pilot_graph(tmp_path) -> None:  # type: ignore[no-untyped-def]
    public_transport_dir = tmp_path / "public-transport"
    graph_dir = public_transport_dir / "data" / "graph"
    graph_dir.mkdir(parents=True)
    (graph_dir / "graph.obj").write_bytes(b"graph")
    (public_transport_dir / "build-metadata.json").write_text(
        '{"status":"success","build_completed_at":"2026-06-20T12:20:23+00:00"}',
        encoding="utf-8",
    )

    response = SourceStatusService(
        Settings(
            routing_api_host="127.0.0.1",
            routing_api_port=8000,
            routing_api_base_url="http://127.0.0.1:8000",
            otp_base_url="http://127.0.0.1:8080",
            otp_graphql_path="/otp/gtfs/v1",
            otp_timeout_seconds=1,
            bus_pilot_data_dir=str(tmp_path / "bus"),
            train_pilot_graph_dir=str(tmp_path / "train"),
            public_transport_pilot_graph_dir=str(public_transport_dir),
        )
    ).status()

    sources = {source.kind: source for source in response.sources}

    assert sources["public_transport_provider"].status == "available"
    assert sources["public_transport_provider"].confidence == "HIGH"
    assert "BODS bus and rail" in (
        sources["public_transport_provider"].warning or ""
    )
