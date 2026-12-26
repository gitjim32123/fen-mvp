from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from fen_routing.models.common import (
    ActiveRouteMode,
    Coordinate,
    CostInputs,
    ErrorMessage,
    ProviderMetadata,
    VehicleProfile,
    WarningMessage,
)
from fen_routing.models.route import RouteOption
from fen_routing.models.sources import ConfidenceLevel, VerifiedDataSource

ProfitabilityStatus = Literal["available", "partial", "unavailable"]
ProfitabilityRecommendation = Literal["accept", "borderline", "reject", "unavailable"]


class JobProfitabilityJob(BaseModel):
    price_pence: int = Field(gt=0)
    task_duration_minutes: int = Field(gt=0)
    location: Coordinate
    starts_at: datetime

    @property
    def task_duration(self) -> timedelta:
        return timedelta(minutes=self.task_duration_minutes)


class WorkerAvailabilityWindow(BaseModel):
    starts_at: datetime | None = None
    ends_at: datetime | None = None

    @model_validator(mode="after")
    def validate_window(self) -> "WorkerAvailabilityWindow":
        if self.starts_at is not None and self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("Availability end must be after availability start.")
        return self


class JobProfitabilityWorker(BaseModel):
    current_location: Coordinate
    availability: WorkerAvailabilityWindow | None = None


class JobProfitabilityTravel(BaseModel):
    mode: ActiveRouteMode = "car"
    return_journey: bool = True
    buffer_minutes: int = Field(default=0, ge=0)

    @property
    def buffer_duration(self) -> timedelta:
        return timedelta(minutes=self.buffer_minutes)


class ProfitabilityPolicy(BaseModel):
    minimum_hourly_rate_pence: int = Field(default=1500, ge=0)
    borderline_hourly_rate_pence: int = Field(default=1000, ge=0)
    max_travel_cost_ratio: float = Field(default=0.35, ge=0)

    @model_validator(mode="after")
    def validate_thresholds(self) -> "ProfitabilityPolicy":
        if self.borderline_hourly_rate_pence > self.minimum_hourly_rate_pence:
            raise ValueError("Borderline hourly rate cannot exceed minimum hourly rate.")
        return self


class JobProfitabilityRequest(BaseModel):
    job: JobProfitabilityJob
    worker: JobProfitabilityWorker
    travel: JobProfitabilityTravel = Field(default_factory=JobProfitabilityTravel)
    vehicle: VehicleProfile | None = None
    cost_inputs: CostInputs | None = None
    policy: ProfitabilityPolicy = Field(default_factory=ProfitabilityPolicy)


class AvailabilityResult(BaseModel):
    can_leave_on_time: bool | None = None
    can_complete_within_window: bool | None = None
    latest_leave_time: datetime | None = None
    estimated_arrival_time: datetime | None = None
    estimated_task_end_time: datetime | None = None
    estimated_return_time: datetime | None = None


class JobProfitabilityAnalysis(BaseModel):
    status: ProfitabilityStatus
    recommendation: ProfitabilityRecommendation
    job_price_pence: int
    travel_cost_pence: float | None = None
    round_trip_cost_pence: float | None = None
    net_earnings_pence: float | None = None
    task_duration_seconds: int
    outbound_travel_seconds: int | None = None
    return_travel_seconds: int | None = None
    buffer_seconds: int = 0
    total_time_commitment_seconds: int | None = None
    effective_hourly_rate_pence: float | None = None
    availability: AvailabilityResult
    outbound_route: RouteOption | None = None
    return_route: RouteOption | None = None
    warnings: list[WarningMessage] = Field(default_factory=list)
    error: ErrorMessage | None = None
    provider: ProviderMetadata | None = None
    source_metadata: list[VerifiedDataSource] = Field(default_factory=list)
    confidence: ConfidenceLevel = "UNAVAILABLE"
    reason: str

    @field_validator(
        "travel_cost_pence",
        "round_trip_cost_pence",
        "net_earnings_pence",
        "effective_hourly_rate_pence",
        mode="before",
    )
    @classmethod
    def round_money(cls, value: object) -> object:
        if isinstance(value, float):
            return round(value, 2)
        return value
