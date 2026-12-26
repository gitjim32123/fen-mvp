from datetime import datetime
from uuid import uuid4

from pydantic import BaseModel, Field, model_validator

from fen_routing.models.common import (
    Capability,
    Coordinate,
    CostInputs,
    DistanceDurationMixin,
    ErrorMessage,
    ProviderMetadata,
    RouteMode,
    RouteStatus,
    TimeSpec,
    VehicleProfile,
    WarningMessage,
)
from fen_routing.models.cost import FareQuote, RouteCost
from fen_routing.models.recommendation import RecommendationSet
from fen_routing.models.sources import ConfidenceLevel, VerifiedDataSource


class RouteLeg(DistanceDurationMixin):
    mode: str
    start_time: datetime | None = None
    end_time: datetime | None = None
    geometry: str | None = None
    route_id: str | None = None
    route_short_name: str | None = None
    route_long_name: str | None = None
    operator: str | None = None
    trip_id: str | None = None
    service_id: str | None = None
    from_stop_id: str | None = None
    from_stop_name: str | None = None
    to_stop_id: str | None = None
    to_stop_name: str | None = None
    realtime_status: str | None = None


class RouteOption(DistanceDurationMixin):
    route_id: str = Field(default_factory=lambda: str(uuid4()))
    mode: RouteMode
    status: RouteStatus
    start_time: datetime | None = None
    end_time: datetime | None = None
    leave_by_time: datetime | None = None
    arrival_estimate: datetime | None = None
    legs: list[RouteLeg] = Field(default_factory=list)
    cost: RouteCost | None = None
    fare: FareQuote | None = None
    warnings: list[WarningMessage] = Field(default_factory=list)
    error: ErrorMessage | None = None
    provider: ProviderMetadata | None = None
    source_metadata: list[VerifiedDataSource] = Field(default_factory=list)
    confidence: ConfidenceLevel = "UNAVAILABLE"


class RoutePlanRequest(BaseModel):
    origin: Coordinate
    destination: Coordinate
    time: TimeSpec
    modes: list[RouteMode] = Field(default_factory=lambda: ["walk", "bicycle", "car"])
    vehicle: VehicleProfile | None = None
    cost_inputs: CostInputs | None = None

    @model_validator(mode="after")
    def validate_modes(self) -> "RoutePlanRequest":
        if not self.modes:
            raise ValueError("At least one route mode must be requested.")
        return self


class RoutePlanResponse(BaseModel):
    request_id: str = Field(default_factory=lambda: str(uuid4()))
    routes: list[RouteOption]
    recommendations: RecommendationSet
    warnings: list[WarningMessage] = Field(default_factory=list)
    provider: ProviderMetadata
    source_metadata: list[VerifiedDataSource] = Field(default_factory=list)
    confidence: ConfidenceLevel = "UNAVAILABLE"


class CapabilityResponse(BaseModel):
    modes: list[Capability]
