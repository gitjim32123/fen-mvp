from fen_routing.models.common import CostInputs, VehicleProfile
from fen_routing.models.cost import RouteCost
from fen_routing.models.route import RouteOption
from fen_routing.pricing import PriceSource, PricingSourceResolver


class CostEngine:
    def __init__(self, pricing_resolver: PricingSourceResolver | None = None) -> None:
        self._pricing_resolver = pricing_resolver or PricingSourceResolver()

    def calculate(
        self,
        route: RouteOption,
        vehicle: VehicleProfile | None,
        cost_inputs: CostInputs | None,
    ) -> RouteCost:
        if route.status != "available" or route.distance_meters is None:
            return RouteCost(status="unavailable", explanation="No verified route distance available.")

        if route.mode in {"walk", "bicycle"}:
            price_source = self._pricing_resolver.not_applicable()
            return RouteCost(
                status="available",
                amount_pence=0,
                explanation="No direct fuel cost.",
                pricing_source=price_source.source,
                source_timestamp=price_source.source_timestamp,
                confidence=price_source.confidence,
                freshness=price_source.freshness,
                warning=price_source.warning,
            )

        if route.mode == "bus":
            if (
                route.fare is not None
                and route.fare.status == "available"
                and route.fare.amount_pence is not None
            ):
                return RouteCost(
                    status="available",
                    amount_pence=route.fare.amount_pence,
                    currency=route.fare.currency,
                    explanation="Bus fare verified from official BODS fare data.",
                    pricing_source="bods_fares",
                    confidence=route.fare.confidence,
                    freshness=route.fare.freshness,
                    warning=route.fare.warning,
                )
            reason = (
                route.fare.reason
                if route.fare is not None and route.fare.reason
                else "Bus fare support is not loaded."
            )
            return RouteCost(
                status="unavailable",
                explanation=reason,
                pricing_source="unavailable",
                confidence="UNAVAILABLE",
                freshness=None,
                warning=reason,
            )

        if route.mode == "public_transport":
            return RouteCost(
                status="unavailable",
                explanation=(
                    "Public transport fare support is not loaded; timetable route remains verified."
                ),
                pricing_source="unavailable",
                confidence="UNAVAILABLE",
                freshness=None,
                warning="Public transport fare support is not loaded.",
            )

        if route.mode == "train":
            reason = (
                route.fare.reason
                if route.fare is not None and route.fare.reason
                else "Train fare support is not loaded."
            )
            return RouteCost(
                status="unavailable",
                explanation=reason,
                pricing_source="unavailable",
                confidence="UNAVAILABLE",
                freshness=None,
                warning=reason,
            )

        if route.mode != "car":
            return RouteCost(status="unavailable", explanation="Cost calculation is not active for this mode.")

        if vehicle is None or vehicle.fuel_type is None:
            return RouteCost(
                status="unavailable",
                explanation="Vehicle fuel type and efficiency are required for car cost calculation.",
            )
        distance_km = route.distance_meters / 1000
        price_source = self._pricing_resolver.resolve(vehicle.fuel_type, cost_inputs)
        if price_source.price is None:
            return RouteCost(
                status="unavailable",
                fuel_type=vehicle.fuel_type,
                explanation=price_source.warning or "No verified pricing source is available.",
                pricing_source=price_source.source,
                source_timestamp=price_source.source_timestamp,
                confidence=price_source.confidence,
                freshness=price_source.freshness,
                warning=price_source.warning,
            )

        if vehicle.fuel_type == "petrol":
            return self._liquid_fuel_cost(
                fuel_type="petrol",
                distance_km=distance_km,
                litres_per_100km=vehicle.litres_per_100km,
                price_source=price_source,
            )
        if vehicle.fuel_type == "diesel":
            return self._liquid_fuel_cost(
                fuel_type="diesel",
                distance_km=distance_km,
                litres_per_100km=vehicle.litres_per_100km,
                price_source=price_source,
            )
        if vehicle.fuel_type == "ev":
            if vehicle.kwh_per_100km is None:
                return RouteCost(
                    status="unavailable",
                    fuel_type="ev",
                    explanation="EV kWh/100km is required.",
                    pricing_source=price_source.source,
                    source_timestamp=price_source.source_timestamp,
                    confidence="UNAVAILABLE",
                    freshness=price_source.freshness,
                    warning="EV kWh/100km is required.",
                )
            amount = (distance_km / 100) * vehicle.kwh_per_100km * price_source.price
            return RouteCost(
                status="available",
                fuel_type="ev",
                amount_pence=round(amount, 2),
                explanation="EV cost calculated from route distance, kWh/100km, and resolved pence/kWh.",
                pricing_source=price_source.source,
                source_timestamp=price_source.source_timestamp,
                confidence=price_source.confidence,
                freshness=price_source.freshness,
                warning=price_source.warning,
            )

        return RouteCost(status="unavailable", explanation="Unsupported fuel type.")

    def _liquid_fuel_cost(
        self,
        *,
        fuel_type: str,
        distance_km: float,
        litres_per_100km: float | None,
        price_source: PriceSource,
    ) -> RouteCost:
        if litres_per_100km is None:
            return RouteCost(
                status="unavailable",
                fuel_type=fuel_type,  # type: ignore[arg-type]
                explanation=f"{fuel_type} litres/100km is required.",
                pricing_source=price_source.source,
                source_timestamp=price_source.source_timestamp,
                confidence="UNAVAILABLE",
                freshness=price_source.freshness,
                warning=f"{fuel_type} litres/100km is required.",
            )
        amount = (distance_km / 100) * litres_per_100km * price_source.price
        return RouteCost(
            status="available",
            fuel_type=fuel_type,  # type: ignore[arg-type]
            amount_pence=round(amount, 2),
            explanation=(
                f"{fuel_type} cost calculated from route distance, litres/100km, "
                "and resolved pence/litre."
            ),
            pricing_source=price_source.source,
            source_timestamp=price_source.source_timestamp,
            confidence=price_source.confidence,
            freshness=price_source.freshness,
            warning=price_source.warning,
        )
