from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from fen_routing.models.common import CostStatus, FuelType
from fen_routing.models.sources import (
    ConfidenceLevel,
    DataFreshness,
    PricingSourceType,
    VerifiedDataSource,
)


class RouteCost(BaseModel):
    status: CostStatus
    fuel_type: FuelType | None = None
    amount_pence: float | None = None
    currency: str = "GBP"
    explanation: str
    pricing_source: PricingSourceType | None = None
    source_timestamp: datetime | None = None
    confidence: ConfidenceLevel = "UNAVAILABLE"
    freshness: DataFreshness | None = None
    warning: str | None = None


FareStatus = Literal["available", "partial", "unavailable", "not_loaded", "not_applicable"]
TrainFareStatus = FareStatus


class FareSource(BaseModel):
    source: str = "bods_fares"
    name: str = "BODS bus fares"
    dataset_id: str | None = None
    dataset_path: str | None = None
    source_url: str | None = None
    source_sha256: str | None = None
    licence: str | None = None


class FareMetadata(BaseModel):
    fare_id: str | None = None
    operator: str | None = None
    route_id: str | None = None
    route_short_name: str | None = None
    route_long_name: str | None = None
    origin_stop_id: str | None = None
    origin_stop_name: str | None = None
    destination_stop_id: str | None = None
    destination_stop_name: str | None = None
    fare_product: str | None = None
    product_name: str | None = None
    product_type: str | None = None
    valid_from: datetime | None = None
    valid_until: datetime | None = None
    matched_criteria: list[str] = Field(default_factory=list)
    validation_status: str | None = None


class FareQuote(BaseModel):
    status: FareStatus
    amount_pence: float | None = None
    currency: str = "GBP"
    confidence: ConfidenceLevel = "UNAVAILABLE"
    source: str | None = None
    reason: str | None = None
    warning: str | None = None
    freshness: DataFreshness | None = None
    fare_source: FareSource | None = None
    metadata: FareMetadata | None = None
    source_metadata: list[VerifiedDataSource] = Field(default_factory=list)


class TrainFareSource(BaseModel):
    source: str
    name: str
    licence_required: bool = True
    configured: bool = False
    endpoint: str | None = None
    dataset_path: str | None = None
    dataset_id: str | None = None
    source_timestamp: datetime | None = None


class TrainFareMetadata(BaseModel):
    fare_id: str | None = None
    ticket_type: str | None = None
    ticket_name: str | None = None
    origin_crs: str | None = None
    destination_crs: str | None = None
    operator: str | None = None
    trip_id: str | None = None
    service_id: str | None = None
    restriction_code: str | None = None
    operator_restriction: str | None = None
    route_restriction: str | None = None
    railcard_code: str | None = None
    matched_criteria: list[str] = Field(default_factory=list)
    validation_status: str | None = None


class TrainFareQuote(BaseModel):
    status: TrainFareStatus
    amount_pence: float | None = None
    currency: str = "GBP"
    confidence: ConfidenceLevel = "UNAVAILABLE"
    source: str | None = None
    reason: str | None = None
    warning: str | None = None
    freshness: DataFreshness | None = None
    fare_source: TrainFareSource | None = None
    metadata: TrainFareMetadata | None = None
    source_metadata: list[VerifiedDataSource] = Field(default_factory=list)

    def as_fare_quote(self) -> FareQuote:
        return FareQuote(
            status=self.status,
            amount_pence=self.amount_pence,
            currency=self.currency,
            confidence=self.confidence,
            source=self.source,
            reason=self.reason,
            warning=self.warning,
            freshness=self.freshness,
            metadata=FareMetadata(
                fare_id=self.metadata.fare_id,
                operator=self.metadata.operator,
                origin_stop_id=self.metadata.origin_crs,
                destination_stop_id=self.metadata.destination_crs,
                fare_product=self.metadata.ticket_type,
                product_name=self.metadata.ticket_name,
                product_type=self.metadata.ticket_type,
                matched_criteria=self.metadata.matched_criteria,
                validation_status=self.metadata.validation_status,
            )
            if self.metadata is not None
            else None,
            source_metadata=self.source_metadata,
        )
