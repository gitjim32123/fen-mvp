from fen_routing.models.recommendation import Recommendation, RecommendationSet
from fen_routing.models.route import RouteOption


class RecommendationEngine:
    def recommend(self, routes: list[RouteOption]) -> RecommendationSet:
        available = [route for route in routes if route.status == "available"]

        cheapest = self._cheapest(available)
        fastest = self._fastest(available)
        best_value = self._best_value(available)

        return RecommendationSet(cheapest=cheapest, fastest=fastest, best_value=best_value)

    def _cheapest(self, routes: list[RouteOption]) -> Recommendation:
        candidates = [
            route
            for route in routes
            if route.cost and route.cost.status == "available" and route.cost.amount_pence is not None
        ]
        if not candidates:
            return Recommendation(
                kind="cheapest",
                status="unavailable",
                reason="No route has a complete verified cost calculation.",
            )
        selected = min(candidates, key=lambda route: route.cost.amount_pence or 0)
        return Recommendation(
            kind="cheapest",
            status="available",
            route_id=selected.route_id,
            reason=f"Lowest calculated cost: {selected.cost.amount_pence} pence.",
        )

    def _fastest(self, routes: list[RouteOption]) -> Recommendation:
        candidates = [route for route in routes if route.duration_seconds is not None]
        if not candidates:
            return Recommendation(
                kind="fastest",
                status="unavailable",
                reason="No route has a verified duration from OTP.",
            )
        selected = min(candidates, key=lambda route: route.duration_seconds or 0)
        return Recommendation(
            kind="fastest",
            status="available",
            route_id=selected.route_id,
            reason=f"Shortest verified duration: {selected.duration_seconds} seconds.",
        )

    def _best_value(self, routes: list[RouteOption]) -> Recommendation:
        candidates = [
            route
            for route in routes
            if route.duration_seconds is not None
            and route.cost
            and route.cost.status == "available"
            and route.cost.amount_pence is not None
        ]
        if not candidates:
            return Recommendation(
                kind="best_value",
                status="unavailable",
                reason="Best value requires both verified duration and calculated cost.",
            )

        costs = [route.cost.amount_pence or 0 for route in candidates]
        durations = [route.duration_seconds or 0 for route in candidates]
        min_cost, max_cost = min(costs), max(costs)
        min_duration, max_duration = min(durations), max(durations)

        def normalize(value: float, minimum: float, maximum: float) -> float:
            if maximum == minimum:
                return 0
            return (value - minimum) / (maximum - minimum)

        def score(route: RouteOption) -> float:
            cost_score = normalize(route.cost.amount_pence or 0, min_cost, max_cost)
            duration_score = normalize(route.duration_seconds or 0, min_duration, max_duration)
            return (0.6 * cost_score) + (0.4 * duration_score)

        selected = min(candidates, key=score)
        return Recommendation(
            kind="best_value",
            status="available",
            route_id=selected.route_id,
            reason="Lowest weighted score using 60% cost and 40% verified duration.",
        )
