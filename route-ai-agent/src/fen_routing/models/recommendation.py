from typing import Literal

from pydantic import BaseModel

RecommendationKind = Literal["cheapest", "fastest", "best_value"]
RecommendationStatus = Literal["available", "unavailable"]


class Recommendation(BaseModel):
    kind: RecommendationKind
    status: RecommendationStatus
    route_id: str | None = None
    reason: str


class RecommendationSet(BaseModel):
    cheapest: Recommendation
    fastest: Recommendation
    best_value: Recommendation
