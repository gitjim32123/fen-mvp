import json

from fen_routing.models.route import RouteLeg, RouteOption
from fen_routing.transit.bus_fares import BusFareRepository


def test_bus_fare_repository_returns_verified_exact_stop_pair_fare(tmp_path) -> None:  # type: ignore[no-untyped-def]
    _write_fare_index(tmp_path)
    route = _bus_route("Pilot Operator", "22", "stop-a", "stop-b")

    quote = BusFareRepository(tmp_path).quote_for_route(route)

    assert quote.status == "available"
    assert quote.amount_pence == 250
    assert quote.source == "bods_fares"
    assert quote.confidence == "HIGH"
    assert quote.metadata is not None
    assert quote.metadata.fare_id == "fare-22-a-b"
    assert quote.metadata.matched_criteria == [
        "operator",
        "route",
        "fare_product",
        "origin_stop",
        "destination_stop",
    ]
    assert quote.fare_source is not None
    assert quote.fare_source.source_url == "https://data.bus-data.dft.gov.uk/fares/download/"


def test_bus_fare_repository_returns_unavailable_for_unmatched_fare(tmp_path) -> None:  # type: ignore[no-untyped-def]
    _write_fare_index(tmp_path)
    route = _bus_route("Pilot Operator", "99", "stop-a", "stop-b")

    quote = BusFareRepository(tmp_path).quote_for_route(route)

    assert quote.status == "unavailable"
    assert quote.amount_pence is None
    assert quote.reason == "No matching fare product found."


def test_bus_fare_repository_reports_not_loaded(tmp_path) -> None:  # type: ignore[no-untyped-def]
    repository = BusFareRepository(tmp_path)

    status = repository.status()
    quote = repository.quote_for_route(_bus_route("Pilot Operator", "22", "stop-a", "stop-b"))

    assert status.status == "not_loaded"
    assert status.loaded is False
    assert quote.status == "not_loaded"
    assert quote.reason == "BODS bus fare data is not loaded."


def _bus_route(
    operator: str,
    route_short_name: str,
    origin_stop_id: str,
    destination_stop_id: str,
) -> RouteOption:
    return RouteOption(
        mode="bus",
        status="available",
        distance_meters=1000,
        duration_seconds=600,
        legs=[
            RouteLeg(
                mode="BUS",
                operator=operator,
                route_short_name=route_short_name,
                from_stop_id=origin_stop_id,
                from_stop_name="Origin",
                to_stop_id=destination_stop_id,
                to_stop_name="Destination",
            )
        ],
    )


def _write_fare_index(path) -> None:  # type: ignore[no-untyped-def]
    (path / "fares-index.json").write_text(
        json.dumps(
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
                        "destination_stop_id": "stop-b",
                        "source_dataset_id": "dataset-pilot",
                        "source_file": "fare.xml",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (path / "metadata.json").write_text(
        json.dumps(
            {
                "source": "BODS fares",
                "source_url": "https://data.bus-data.dft.gov.uk/fares/download/",
                "source_sha256": "abc123",
                "retrieved_at": "2026-06-20T12:00:00Z",
                "dataset_timestamp": "2026-06-20T12:00:00Z",
                "licence": "UK Open Government Licence",
                "validation_status": "available",
                "status": "available",
            }
        ),
        encoding="utf-8",
    )
