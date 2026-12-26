from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

RouteMode = Literal["walk", "bicycle", "car", "public_transport", "bus", "train"]
ActiveRouteMode = Literal["walk", "bicycle", "car", "bus", "public_transport", "train"]
RouteStatus = Literal["available", "unavailable", "failed", "unsupported"]
CostStatus = Literal["available", "unavailable"]
FuelType = Literal["petrol", "diesel", "ev"]


class Coordinate(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class TimeSpec(BaseModel):
    mode: Literal["depart_at", "arrive_by"] = "depart_at"
    at: datetime


class ProviderMetadata(BaseModel):
    routing_engine: str = "opentripplanner"
    otp_version: str | None = None
    data_scope: str = "osm_only"
    endpoint: str | None = None


class VehicleProfile(BaseModel):
    fuel_type: FuelType | None = None
    litres_per_100km: float | None = Field(default=None, gt=0)
    kwh_per_100km: float | None = Field(default=None, gt=0)


class CostInputs(BaseModel):
    petrol_pence_per_litre: float | None = Field(default=None, ge=0)
    diesel_pence_per_litre: float | None = Field(default=None, ge=0)
    ev_pence_per_kwh: float | None = Field(default=None, ge=0)
    worker_petrol_pence_per_litre: float | None = Field(default=None, ge=0)
    worker_diesel_pence_per_litre: float | None = Field(default=None, ge=0)
    worker_ev_pence_per_kwh: float | None = Field(default=None, ge=0)
    gov_petrol_pence_per_litre: float | None = Field(default=None, ge=0)
    gov_diesel_pence_per_litre: float | None = Field(default=None, ge=0)
    policy_default_ev_pence_per_kwh: float | None = Field(default=None, ge=0)
    gov_fuel_price_timestamp: datetime | None = None
    worker_price_timestamp: datetime | None = None
    policy_default_price_timestamp: datetime | None = None


class WarningMessage(BaseModel):
    code: str
    message: str


class ErrorMessage(BaseModel):
    code: str
    message: str


class Capability(BaseModel):
    mode: RouteMode
    status: Literal["active", "planned_later"]


class HealthResponse(BaseModel):
    status: Literal["ok"]
    otp_base_url: str


class CapabilitiesResponse(BaseModel):
    modes: list[Capability]
    notes: list[str] = Field(default_factory=list)


class DistanceDurationMixin(BaseModel):
    distance_meters: float | None = Field(default=None, ge=0)
    duration_seconds: int | None = Field(default=None, ge=0)

    @field_validator("duration_seconds", mode="before")
    @classmethod
    def coerce_duration(cls, value: object) -> object:
        if isinstance(value, float):
            return round(value)
        return value
