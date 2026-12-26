import json

from fen_routing.models.route import RouteLeg, RouteOption
from fen_routing.transit.bus_fares import BusFareRepository


def test_known_pilot_route_exact_fare_lookup(tmp_path) -> None:  # type: ignore[no-untyped-def]
    _write_index(tmp_path)

    quote = BusFareRepository(tmp_path).quote_for_route(
        RouteOption(
            mode="bus",
            status="available",
            distance_meters=1000,
            duration_seconds=600,
            legs=[
                RouteLeg(
                    mode="BUS",
                    operator="Pilot Operator",
                    route_short_name="22",
                    from_stop_id="stop-a",
                    to_stop_id="stop-b",
                )
            ],
        )
    )

    assert quote.status == "available"
    assert quote.amount_pence == 250
    assert quote.metadata is not None
    assert quote.metadata.fare_product == "adult-single"


def test_known_pilot_route_unmatched_fare_case(tmp_path) -> None:  # type: ignore[no-untyped-def]
    _write_index(tmp_path)

    quote = BusFareRepository(tmp_path).quote_for_route(
        RouteOption(
            mode="bus",
            status="available",
            distance_meters=1000,
            duration_seconds=600,
            legs=[
                RouteLeg(
                    mode="BUS",
                    operator="Pilot Operator",
                    route_short_name="22",
                    from_stop_id="unknown-origin",
                    to_stop_id="unknown-destination",
                )
            ],
        )
    )

    assert quote.status == "unavailable"
    assert quote.reason == "No matching fare product found."


def _write_index(path) -> None:  # type: ignore[no-untyped-def]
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
                "retrieved_at": "2026-06-20T12:00:00Z",
                "dataset_timestamp": "2026-06-20T12:00:00Z",
                "validation_status": "available",
                "status": "available",
            }
        ),
        encoding="utf-8",
    )
