from fen_routing.models.cost import RouteCost
from fen_routing.models.route import RouteOption
from fen_routing.recommendations.engine import RecommendationEngine


def test_recommends_cheapest_and_fastest_from_verified_routes() -> None:
    slow_cheap = RouteOption(
        route_id="slow-cheap",
        mode="walk",
        status="available",
        distance_meters=1000,
        duration_seconds=1000,
        cost=RouteCost(status="available", amount_pence=0, explanation="No fuel cost."),
    )
    fast_expensive = RouteOption(
        route_id="fast-expensive",
        mode="car",
        status="available",
        distance_meters=2000,
        duration_seconds=200,
        cost=RouteCost(status="available", amount_pence=500, explanation="Fuel cost."),
    )

    result = RecommendationEngine().recommend([slow_cheap, fast_expensive])

    assert result.cheapest.route_id == "slow-cheap"
    assert result.fastest.route_id == "fast-expensive"
    assert result.best_value.status == "available"


def test_recommendations_unavailable_without_verified_routes() -> None:
    failed = RouteOption(mode="car", status="failed")

    result = RecommendationEngine().recommend([failed])

    assert result.cheapest.status == "unavailable"
    assert result.fastest.status == "unavailable"
    assert result.best_value.status == "unavailable"
