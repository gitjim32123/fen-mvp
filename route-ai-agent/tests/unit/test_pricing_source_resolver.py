from datetime import UTC, datetime

from fen_routing.costs.engine import CostEngine
from fen_routing.models.common import CostInputs, VehicleProfile
from fen_routing.models.route import RouteOption
from fen_routing.pricing import PricingSourceResolver


def test_petrol_source_priority_prefers_user_supplied() -> None:
    source = PricingSourceResolver().resolve(
        "petrol",
        CostInputs(
            petrol_pence_per_litre=150,
            worker_petrol_pence_per_litre=145,
            gov_petrol_pence_per_litre=140,
        ),
    )

    assert source.price == 150
    assert source.source == "user_supplied"
    assert source.confidence == "HIGH"


def test_diesel_source_priority_uses_worker_before_gov() -> None:
    timestamp = datetime(2026, 6, 19, tzinfo=UTC)
    source = PricingSourceResolver().resolve(
        "diesel",
        CostInputs(
            worker_diesel_pence_per_litre=155,
            gov_diesel_pence_per_litre=150,
            worker_price_timestamp=timestamp,
        ),
    )

    assert source.price == 155
    assert source.source == "worker_configured"
    assert source.confidence == "MEDIUM"
    assert source.source_timestamp == timestamp
    assert source.freshness.status == "fresh"
    assert source.warning is not None
    assert "not a live pump price" in source.warning


def test_petrol_source_uses_gov_weekly_average_when_no_user_or_worker_price() -> None:
    timestamp = datetime(2026, 6, 15, tzinfo=UTC)
    source = PricingSourceResolver().resolve(
        "petrol",
        CostInputs(gov_petrol_pence_per_litre=143, gov_fuel_price_timestamp=timestamp),
    )

    assert source.price == 143
    assert source.source == "gov_weekly_average"
    assert source.confidence == "HIGH"
    assert source.source_timestamp == timestamp


def test_ev_source_priority_uses_policy_default_after_user_and_worker() -> None:
    source = PricingSourceResolver().resolve(
        "ev",
        CostInputs(policy_default_ev_pence_per_kwh=35),
    )

    assert source.price == 35
    assert source.source == "policy_default"
    assert source.confidence == "MEDIUM"
    assert source.warning is not None
    assert "policy default" in source.warning


def test_pricing_source_unavailable_when_required_price_missing() -> None:
    source = PricingSourceResolver().resolve("petrol", CostInputs())

    assert source.price is None
    assert source.source == "unavailable"
    assert source.confidence == "UNAVAILABLE"


def test_cost_engine_adds_source_metadata_and_default_warning() -> None:
    cost = CostEngine().calculate(
        RouteOption(mode="car", status="available", distance_meters=10_000),
        VehicleProfile(fuel_type="ev", kwh_per_100km=20),
        CostInputs(policy_default_ev_pence_per_kwh=30),
    )

    assert cost.status == "available"
    assert cost.amount_pence == 60
    assert cost.pricing_source == "policy_default"
    assert cost.confidence == "MEDIUM"
    assert cost.warning is not None
    assert "policy default" in cost.warning


def test_cost_engine_unavailable_pricing_when_no_source_exists() -> None:
    cost = CostEngine().calculate(
        RouteOption(mode="car", status="available", distance_meters=10_000),
        VehicleProfile(fuel_type="petrol", litres_per_100km=6),
        CostInputs(),
    )

    assert cost.status == "unavailable"
    assert cost.amount_pence is None
    assert cost.pricing_source == "unavailable"
    assert cost.confidence == "UNAVAILABLE"
