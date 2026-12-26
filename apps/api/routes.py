from typing import Annotated

from fastapi import APIRouter, Depends

from apps.api.dependencies import get_orchestrator, get_settings
from fen_routing.core.config import Settings
from fen_routing.matching import JobMatchingEngine
from fen_routing.models.common import (
    CapabilitiesResponse,
    Capability,
    HealthResponse,
)
from fen_routing.models.matching import JobMatchRequest, JobMatchResponse
from fen_routing.models.profitability import (
    JobProfitabilityAnalysis,
    JobProfitabilityRequest,
)
from fen_routing.models.route import (
    RoutePlanRequest,
    RoutePlanResponse,
)
from fen_routing.models.sources import SourceStatusResponse
from fen_routing.profitability import JobProfitabilityEngine
from fen_routing.routing.orchestrator import RouteOrchestrator
from fen_routing.sources import SourceStatusService

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
def health(settings: Annotated[Settings, Depends(get_settings)]) -> HealthResponse:
    return HealthResponse(status="ok", otp_base_url=settings.otp_base_url)


@router.get("/v1/capabilities", response_model=CapabilitiesResponse)
def capabilities() -> CapabilitiesResponse:
    return CapabilitiesResponse(
        modes=[
            Capability(mode="walk", status="active"),
            Capability(mode="bicycle", status="active"),
            Capability(mode="car", status="active"),
            Capability(mode="public_transport", status="active"),
            Capability(mode="bus", status="active"),
            Capability(mode="train", status="active"),
        ],
        notes=[
            "Active indicates implemented support, not live engine or timetable readiness.",
            "Walk, bicycle, and car use the base OTP graph; bus requires a bus-enabled graph.",
            "Public transport routing uses the combined bus+train pilot OTP graph when loaded.",
            "Train routing uses the configured rail-enabled OTP graph and scheduled timetable data.",
            "Fares and realtime/Darwin are not active.",
            "The API never estimates route times without a routing engine result.",
        ],
    )


@router.get("/v1/data-sources/status", response_model=SourceStatusResponse)
def data_sources_status(settings: Annotated[Settings, Depends(get_settings)]) -> SourceStatusResponse:
    return SourceStatusService(settings).status()


@router.post("/v1/routes/plan", response_model=RoutePlanResponse)
async def plan_route(
    request: RoutePlanRequest,
    orchestrator: Annotated[RouteOrchestrator, Depends(get_orchestrator)],
) -> RoutePlanResponse:
    return await orchestrator.plan_routes(request)


@router.post("/v1/jobs/profitability/analyze", response_model=JobProfitabilityAnalysis)
async def analyze_job_profitability(
    request: JobProfitabilityRequest,
    orchestrator: Annotated[RouteOrchestrator, Depends(get_orchestrator)],
) -> JobProfitabilityAnalysis:
    engine = JobProfitabilityEngine(route_orchestrator=orchestrator)
    return await engine.analyze(request)


@router.post("/v1/jobs/match", response_model=JobMatchResponse)
async def match_jobs(
    request: JobMatchRequest,
    orchestrator: Annotated[RouteOrchestrator, Depends(get_orchestrator)],
) -> JobMatchResponse:
    profitability_engine = JobProfitabilityEngine(route_orchestrator=orchestrator)
    matching_engine = JobMatchingEngine(profitability_engine=profitability_engine)
    return await matching_engine.match(request)
