from fen_routing.costs.engine import CostEngine
from fen_routing.models.common import CostInputs, VehicleProfile
from fen_routing.models.cost import FareQuote
from fen_routing.models.route import RouteOption


def test_petrol_cost_uses_distance_efficiency_and_price() -> None:
    route = RouteOption(mode="car", status="available", distance_meters=10_000)

    cost = CostEngine().calculate(
        route,
        VehicleProfile(fuel_type="petrol", litres_per_100km=6.5),
        CostInputs(petrol_pence_per_litre=150),
    )

    assert cost.status == "available"
    assert cost.amount_pence == 97.5


def test_diesel_cost_uses_diesel_price() -> None:
    route = RouteOption(mode="car", status="available", distance_meters=20_000)

    cost = CostEngine().calculate(
        route,
        VehicleProfile(fuel_type="diesel", litres_per_100km=5),
        CostInputs(diesel_pence_per_litre=160),
    )

    assert cost.status == "available"
    assert cost.amount_pence == 160


def test_ev_cost_uses_kwh_rate() -> None:
    route = RouteOption(mode="car", status="available", distance_meters=50_000)

    cost = CostEngine().calculate(
        route,
        VehicleProfile(fuel_type="ev", kwh_per_100km=18),
        CostInputs(ev_pence_per_kwh=30),
    )

    assert cost.status == "available"
    assert cost.amount_pence == 270


def test_missing_car_inputs_returns_unavailable() -> None:
    route = RouteOption(mode="car", status="available", distance_meters=10_000)

    cost = CostEngine().calculate(route, None, None)

    assert cost.status == "unavailable"
    assert cost.amount_pence is None


def test_walk_cost_is_zero_only_with_verified_route() -> None:
    route = RouteOption(mode="walk", status="available", distance_meters=1_000)

    cost = CostEngine().calculate(route, None, None)

    assert cost.status == "available"
    assert cost.amount_pence == 0


def test_bus_cost_is_unavailable_without_downgrading_verified_route_confidence() -> None:
    route = RouteOption(mode="bus", status="available", distance_meters=1_000)

    cost = CostEngine().calculate(route, None, None)

    assert cost.status == "unavailable"
    assert cost.confidence == "UNAVAILABLE"
    assert cost.warning == "Bus fare support is not loaded."


def test_bus_cost_uses_verified_bods_fare() -> None:
    route = RouteOption(
        mode="bus",
        status="available",
        distance_meters=1_000,
        fare=FareQuote(
            status="available",
            amount_pence=250,
            confidence="HIGH",
            source="bods_fares",
        ),
    )

    cost = CostEngine().calculate(route, None, None)

    assert cost.status == "available"
    assert cost.amount_pence == 250
    assert cost.pricing_source == "bods_fares"


def test_public_transport_cost_is_unavailable_without_fare_support() -> None:
    route = RouteOption(mode="public_transport", status="available", distance_meters=1_000)

    cost = CostEngine().calculate(route, None, None)

    assert cost.status == "unavailable"
    assert cost.confidence == "UNAVAILABLE"
    assert cost.warning == "Public transport fare support is not loaded."


def test_train_cost_is_unavailable_without_fare_support() -> None:
    route = RouteOption(mode="train", status="available", distance_meters=1_000)

    cost = CostEngine().calculate(route, None, None)

    assert cost.status == "unavailable"
    assert cost.confidence == "UNAVAILABLE"
    assert cost.warning == "Train fare support is not loaded."
