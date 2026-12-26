from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from fen_routing.models.common import (
    ActiveRouteMode,
    Coordinate,
    CostInputs,
    ProviderMetadata,
    VehicleProfile,
    WarningMessage,
)
from fen_routing.models.profitability import (
    JobProfitabilityAnalysis,
    JobProfitabilityWorker,
    ProfitabilityPolicy,
)

MatchStatus = Literal["available", "partial", "unavailable"]
MatchRecommendation = Literal["accept", "borderline", "reject", "unavailable"]


class MatchCandidateJob(BaseModel):
    job_id: str = Field(min_length=1)
    price_pence: int = Field(gt=0)
    task_duration_minutes: int = Field(gt=0)
    location: Coordinate
    starts_at: datetime


class JobMatchTravelOptions(BaseModel):
    modes: list[ActiveRouteMode] = Field(default_factory=lambda: ["walk", "bicycle", "car"])
    return_journey: bool = True
    buffer_minutes: int = Field(default=0, ge=0)

    @field_validator("modes")
    @classmethod
    def validate_modes(cls, value: list[ActiveRouteMode]) -> list[ActiveRouteMode]:
        if not value:
            raise ValueError("At least one active travel mode is required.")
        return list(dict.fromkeys(value))


class WorkerMatchPreferences(BaseModel):
    preferred_modes: list[ActiveRouteMode] = Field(default_factory=list)
    avoid_modes: list[ActiveRouteMode] = Field(default_factory=list)
    maximum_one_way_travel_seconds: int = Field(default=3600, gt=0)
    maximum_total_time_commitment_seconds: int = Field(default=14400, gt=0)
    target_net_earnings_pence: int = Field(default=2000, gt=0)
    earnings_weight: float = Field(default=0.35, ge=0)
    net_earnings_weight: float = Field(default=0.10, ge=0)
    travel_time_weight: float = Field(default=0.30, ge=0)
    availability_weight: float = Field(default=0.15, ge=0)
    preference_weight: float = Field(default=0.10, ge=0)

    @model_validator(mode="after")
    def validate_weights(self) -> "WorkerMatchPreferences":
        total = (
            self.earnings_weight
            + self.net_earnings_weight
            + self.travel_time_weight
            + self.availability_weight
            + self.preference_weight
        )
        if total <= 0:
            raise ValueError("At least one matching score weight must be greater than zero.")
        return self


class JobMatchRequest(BaseModel):
    worker: JobProfitabilityWorker
    jobs: list[MatchCandidateJob] = Field(min_length=1, max_length=25)
    travel: JobMatchTravelOptions = Field(default_factory=JobMatchTravelOptions)
    vehicle: VehicleProfile | None = None
    cost_inputs: CostInputs | None = None
    preferences: WorkerMatchPreferences = Field(default_factory=WorkerMatchPreferences)
    policy: ProfitabilityPolicy = Field(default_factory=ProfitabilityPolicy)

    @field_validator("jobs")
    @classmethod
    def validate_job_ids(cls, value: list[MatchCandidateJob]) -> list[MatchCandidateJob]:
        job_ids = [job.job_id for job in value]
        if len(job_ids) != len(set(job_ids)):
            raise ValueError("Job IDs must be unique.")
        return value


class MatchScoreBreakdown(BaseModel):
    effective_hourly_rate_score: float = 0
    net_earnings_score: float = 0
    travel_efficiency_score: float = 0
    availability_score: float = 0
    preference_fit_score: float = 0
    capped_by_hard_rule: bool = False


class JobMatchResult(BaseModel):
    rank: int
    job_id: str
    status: MatchStatus
    recommendation: MatchRecommendation
    best_mode: ActiveRouteMode | None = None
    score: float = Field(ge=0, le=100)
    score_breakdown: MatchScoreBreakdown
    profitability: JobProfitabilityAnalysis | None = None
    reason: str = Field(min_length=1)
    warnings: list[WarningMessage] = Field(default_factory=list)


class JobMatchResponse(BaseModel):
    status: MatchStatus
    ranked_jobs: list[JobMatchResult]
    warnings: list[WarningMessage] = Field(default_factory=list)
    provider: ProviderMetadata | None = None
