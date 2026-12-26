from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel

from fen_routing.models.common import CostInputs, FuelType
from fen_routing.models.sources import ConfidenceLevel, DataFreshness, PricingSourceType

PriceKind = Literal["petrol", "diesel", "ev"]


class PriceSource(BaseModel):
    price: float | None
    source: PricingSourceType
    source_timestamp: datetime | None = None
    confidence: ConfidenceLevel
    freshness: DataFreshness
    warning: str | None = None


class PricingSourceResolver:
    def resolve(self, fuel_type: FuelType, cost_inputs: CostInputs | None) -> PriceSource:
        if cost_inputs is None:
            return self._unavailable("Cost inputs are required.")
        if fuel_type == "petrol":
            return self._resolve_liquid(
                user_price=cost_inputs.petrol_pence_per_litre,
                worker_price=cost_inputs.worker_petrol_pence_per_litre,
                gov_price=cost_inputs.gov_petrol_pence_per_litre,
                worker_timestamp=cost_inputs.worker_price_timestamp,
                gov_timestamp=cost_inputs.gov_fuel_price_timestamp,
                fuel_name="petrol",
            )
        if fuel_type == "diesel":
            return self._resolve_liquid(
                user_price=cost_inputs.diesel_pence_per_litre,
                worker_price=cost_inputs.worker_diesel_pence_per_litre,
                gov_price=cost_inputs.gov_diesel_pence_per_litre,
                worker_timestamp=cost_inputs.worker_price_timestamp,
                gov_timestamp=cost_inputs.gov_fuel_price_timestamp,
                fuel_name="diesel",
            )
        if fuel_type == "ev":
            return self._resolve_ev(cost_inputs)
        return self._unavailable("Unsupported fuel type.")

    def not_applicable(self) -> PriceSource:
        return PriceSource(
            price=0,
            source="not_applicable",
            confidence="HIGH",
            freshness=DataFreshness(status="fresh", retrieved_at=datetime.now(UTC)),
        )

    def _resolve_liquid(
        self,
        *,
        user_price: float | None,
        worker_price: float | None,
        gov_price: float | None,
        worker_timestamp: datetime | None,
        gov_timestamp: datetime | None,
        fuel_name: str,
    ) -> PriceSource:
        if user_price is not None:
            return self._available(
                price=user_price,
                source="user_supplied",
                confidence="HIGH",
                source_timestamp=None,
                warning=f"{fuel_name} price was supplied in the request.",
            )
        if worker_price is not None:
            return self._available(
                price=worker_price,
                source="worker_configured",
                confidence="MEDIUM",
                source_timestamp=worker_timestamp,
                warning=f"{fuel_name} price uses worker configured pricing, not a live pump price.",
            )
        if gov_price is not None:
            return self._available(
                price=gov_price,
                source="gov_weekly_average",
                confidence="HIGH",
                source_timestamp=gov_timestamp,
                warning=f"{fuel_name} price uses GOV weekly average pricing, not a live pump price.",
            )
        return self._unavailable(f"No verified {fuel_name} price source is available.")

    def _resolve_ev(self, cost_inputs: CostInputs) -> PriceSource:
        if cost_inputs.ev_pence_per_kwh is not None:
            return self._available(
                price=cost_inputs.ev_pence_per_kwh,
                source="user_supplied",
                confidence="HIGH",
                source_timestamp=None,
                warning="EV tariff was supplied in the request.",
            )
        if cost_inputs.worker_ev_pence_per_kwh is not None:
            return self._available(
                price=cost_inputs.worker_ev_pence_per_kwh,
                source="worker_configured",
                confidence="MEDIUM",
                source_timestamp=cost_inputs.worker_price_timestamp,
                warning="EV tariff uses worker configured pricing, not live charger pricing.",
            )
        if cost_inputs.policy_default_ev_pence_per_kwh is not None:
            return self._available(
                price=cost_inputs.policy_default_ev_pence_per_kwh,
                source="policy_default",
                confidence="MEDIUM",
                source_timestamp=cost_inputs.policy_default_price_timestamp,
                warning="EV tariff uses a configured policy default, not live charger pricing.",
            )
        return self._unavailable("No verified EV tariff source is available.")

    def _available(
        self,
        *,
        price: float,
        source: PricingSourceType,
        confidence: ConfidenceLevel,
        source_timestamp: datetime | None,
        warning: str,
    ) -> PriceSource:
        return PriceSource(
            price=price,
            source=source,
            source_timestamp=source_timestamp,
            confidence=confidence,
            freshness=DataFreshness(
                status="fresh" if source_timestamp else "unknown",
                source_timestamp=source_timestamp,
                retrieved_at=datetime.now(UTC),
                warning=None if source_timestamp else "Source timestamp was not supplied.",
            ),
            warning=warning,
        )

    def _unavailable(self, warning: str) -> PriceSource:
        return PriceSource(
            price=None,
            source="unavailable",
            confidence="UNAVAILABLE",
            freshness=DataFreshness(status="unknown", warning=warning),
            warning=warning,
        )
