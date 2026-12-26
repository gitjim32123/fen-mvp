from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field

ConfidenceLevel = Literal["HIGH", "MEDIUM", "LOW", "UNAVAILABLE"]
FreshnessStatus = Literal["fresh", "stale", "unknown", "not_loaded", "planned"]
SourceAvailabilityStatus = Literal["available", "partial", "planned", "not_loaded", "unavailable"]
VerifiedSourceKind = Literal[
    "osm_graph",
    "otp",
    "fuel_price",
    "ev_tariff",
    "bus_provider",
    "bus_fares",
    "train_provider",
    "train_fares",
    "national_rail_ojp",
    "rdg_static_fares",
    "public_transport_provider",
    "route",
    "pricing",
]
PricingSourceType = Literal[
    "user_supplied",
    "worker_configured",
    "gov_weekly_average",
    "policy_default",
    "not_applicable",
    "bods_fares",
    "national_rail_ojp",
    "rdg_static_fares",
    "unavailable",
]


class DataFreshness(BaseModel):
    status: FreshnessStatus = "unknown"
    retrieved_at: datetime | None = None
    source_timestamp: datetime | None = None
    valid_until: datetime | None = None
    warning: str | None = None


class VerifiedDataSource(BaseModel):
    name: str
    kind: VerifiedSourceKind
    status: SourceAvailabilityStatus
    confidence: ConfidenceLevel
    freshness: DataFreshness = Field(default_factory=DataFreshness)
    warning: str | None = None


class SourceStatusResponse(BaseModel):
    generated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    sources: list[VerifiedDataSource]
