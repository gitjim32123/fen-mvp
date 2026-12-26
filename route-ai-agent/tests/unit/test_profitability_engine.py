from datetime import UTC, datetime, timedelta

import pytest

from fen_routing.models.cost import FareQuote, RouteCost
from fen_routing.models.profitability import (
    JobProfitabilityJob,
    JobProfitabilityRequest,
    JobProfitabilityTravel,
    JobProfitabilityWorker,
    ProfitabilityPolicy,
    WorkerAvailabilityWindow,
)
from fen_routing.models.recommendation import Recommendation, RecommendationSet
from fen_routing.models.route import RouteOption, RoutePlanResponse
from fen_routing.profitability import JobProfitabilityEngine


class FakeRouteOrchestrator:
    def __init__(self, responses: list[RouteOption]) -> None:
        self.responses = responses
        self.requests = []

    async def plan_routes(self, request):  # type: ignore[no-untyped-def]
        self.requests.append(request)
        route = self.responses.pop(0)
        return RoutePlanResponse(
            routes=[route],
            recommendations=RecommendationSet(
                cheapest=Recommendation(kind="cheapest", status="unavailable", reason="not used"),
                fastest=Recommendation(kind="fastest", status="unavailable", reason="not used"),
                best_value=Recommendation(kind="best_value", status="unavailable", reason="not used"),
            ),
            provider={"routing_engine": "opentripplanner", "data_scope": "osm_only"},
        )


@pytest.mark.asyncio
async def test_profitability_engine_calculates_round_trip_effective_hourly_rate() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    orchestrator = FakeRouteOrchestrator(
        [
            _route(
                mode="car",
                duration_seconds=600,
                cost_pence=100,
                start_time=starts_at - timedelta(minutes=10),
                end_time=starts_at,
            ),
            _route(
                mode="car",
                duration_seconds=600,
                cost_pence=100,
                start_time=starts_at + timedelta(minutes=30),
                end_time=starts_at + timedelta(minutes=40),
            ),
        ]
    )

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(
            starts_at=starts_at,
            price_pence=2000,
            task_duration_minutes=30,
            policy=ProfitabilityPolicy(
                minimum_hourly_rate_pence=1500,
                borderline_hourly_rate_pence=1000,
            ),
        )
    )

    assert analysis.status == "available"
    assert analysis.recommendation == "accept"
    assert analysis.round_trip_cost_pence == 200
    assert analysis.net_earnings_pence == 1800
    assert analysis.total_time_commitment_seconds == 3000
    assert analysis.effective_hourly_rate_pence == 2160
    assert orchestrator.requests[0].time.mode == "arrive_by"
    assert orchestrator.requests[0].time.at == starts_at
    assert orchestrator.requests[1].time.mode == "depart_at"
    assert orchestrator.requests[1].time.at == starts_at + timedelta(minutes=30)


@pytest.mark.asyncio
async def test_profitability_engine_includes_configured_buffer() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    orchestrator = FakeRouteOrchestrator(
        [
            _route("walk", 600, 0, starts_at - timedelta(minutes=10), starts_at),
            _route(
                "walk",
                600,
                0,
                starts_at + timedelta(minutes=40),
                starts_at + timedelta(minutes=50),
            ),
        ]
    )

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(
            starts_at=starts_at,
            price_pence=2000,
            task_duration_minutes=30,
            travel=JobProfitabilityTravel(mode="walk", return_journey=True, buffer_minutes=10),
        )
    )

    assert analysis.buffer_seconds == 600
    assert analysis.total_time_commitment_seconds == 3600
    assert analysis.effective_hourly_rate_pence == 2000
    assert orchestrator.requests[1].time.at == starts_at + timedelta(minutes=40)


@pytest.mark.asyncio
async def test_profitability_engine_returns_partial_when_return_route_unavailable() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    orchestrator = FakeRouteOrchestrator(
        [
            _route("walk", 600, 0, starts_at - timedelta(minutes=10), starts_at),
            RouteOption(
                mode="walk",
                status="failed",
                error={"code": "route_unavailable", "message": "No return route."},
            ),
        ]
    )

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(starts_at=starts_at, travel=JobProfitabilityTravel(mode="walk", return_journey=True))
    )

    assert analysis.status == "partial"
    assert analysis.recommendation == "unavailable"
    assert analysis.round_trip_cost_pence is None
    assert analysis.error is not None
    assert analysis.error.code == "return_journey_unavailable"


@pytest.mark.asyncio
async def test_profitability_engine_returns_unavailable_when_outbound_route_fails() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    orchestrator = FakeRouteOrchestrator(
        [
            RouteOption(
                mode="car",
                status="failed",
                error={"code": "route_unavailable", "message": "No outbound route."},
            )
        ]
    )

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(starts_at=starts_at)
    )

    assert analysis.status == "unavailable"
    assert analysis.recommendation == "unavailable"
    assert analysis.effective_hourly_rate_pence is None
    assert analysis.error is not None
    assert analysis.error.code == "outbound_route_unavailable"


@pytest.mark.asyncio
async def test_profitability_engine_returns_partial_for_verified_bus_without_fare() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    orchestrator = FakeRouteOrchestrator(
        [
            RouteOption(
                mode="bus",
                status="available",
                distance_meters=10000,
                duration_seconds=1800,
                start_time=starts_at - timedelta(minutes=30),
                end_time=starts_at,
                leave_by_time=starts_at - timedelta(minutes=30),
                arrival_estimate=starts_at,
                cost=RouteCost(
                    status="unavailable",
                    explanation="Bus fare support is not loaded.",
                    pricing_source="unavailable",
                    confidence="UNAVAILABLE",
                    warning="Bus fare support is not loaded.",
                ),
            )
        ]
    )

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(starts_at=starts_at, travel=JobProfitabilityTravel(mode="bus", return_journey=True))
    )

    assert analysis.status == "partial"
    assert analysis.recommendation == "unavailable"
    assert analysis.outbound_travel_seconds == 1800
    assert analysis.effective_hourly_rate_pence is None
    assert analysis.error is not None
    assert analysis.error.code == "bus_fare_not_loaded"
    assert analysis.confidence == "MEDIUM"


@pytest.mark.asyncio
async def test_profitability_engine_uses_verified_bus_fare_cost() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    orchestrator = FakeRouteOrchestrator(
        [
            _bus_route_with_fare(starts_at, 250),
            _bus_route_with_fare(starts_at + timedelta(minutes=30), 250),
        ]
    )

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(starts_at=starts_at, travel=JobProfitabilityTravel(mode="bus", return_journey=True))
    )

    assert analysis.status == "available"
    assert analysis.travel_cost_pence == 250
    assert analysis.round_trip_cost_pence == 500
    assert analysis.net_earnings_pence == 1500
    assert analysis.effective_hourly_rate_pence is not None


@pytest.mark.asyncio
async def test_profitability_engine_returns_partial_for_unmatched_bus_fare() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    route = _bus_route_with_unavailable_fare(starts_at)
    orchestrator = FakeRouteOrchestrator([route])

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(starts_at=starts_at, travel=JobProfitabilityTravel(mode="bus", return_journey=False))
    )

    assert analysis.status == "partial"
    assert analysis.error is not None
    assert analysis.error.code == "bus_fare_unavailable"
    assert analysis.reason == "No matching fare product found."


@pytest.mark.asyncio
async def test_profitability_engine_returns_partial_for_train_fare_not_loaded() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    route = _train_route_with_not_loaded_fare(starts_at)
    orchestrator = FakeRouteOrchestrator([route])

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(starts_at=starts_at, travel=JobProfitabilityTravel(mode="train", return_journey=False))
    )

    assert analysis.status == "partial"
    assert analysis.effective_hourly_rate_pence is None
    assert analysis.net_earnings_pence is None
    assert analysis.error is not None
    assert analysis.error.code == "train_fare_not_loaded"
    assert analysis.reason == "No train fare provider is loaded."


@pytest.mark.asyncio
async def test_profitability_engine_returns_partial_for_public_transport_missing_fare() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    route = _public_transport_route_with_not_loaded_fare(starts_at)
    orchestrator = FakeRouteOrchestrator([route])

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(
            starts_at=starts_at,
            travel=JobProfitabilityTravel(mode="public_transport", return_journey=False),
        )
    )

    assert analysis.status == "partial"
    assert analysis.effective_hourly_rate_pence is None
    assert analysis.error is not None
    assert analysis.error.code == "bus_fare_not_loaded"
    assert analysis.reason == "Public transport fare support is not loaded."


@pytest.mark.asyncio
async def test_profitability_engine_rejects_jobs_outside_availability() -> None:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    orchestrator = FakeRouteOrchestrator(
        [
            _route("walk", 600, 0, starts_at - timedelta(minutes=10), starts_at),
            _route(
                "walk",
                600,
                0,
                starts_at + timedelta(minutes=30),
                starts_at + timedelta(minutes=40),
            ),
        ]
    )

    analysis = await JobProfitabilityEngine(route_orchestrator=orchestrator).analyze(
        _request(
            starts_at=starts_at,
            travel=JobProfitabilityTravel(mode="walk", return_journey=True),
            availability=WorkerAvailabilityWindow(
                starts_at=starts_at - timedelta(hours=1),
                ends_at=starts_at + timedelta(minutes=35),
            ),
        )
    )

    assert analysis.status == "available"
    assert analysis.recommendation == "reject"
    assert analysis.availability.can_complete_within_window is False


def _request(
    *,
    starts_at: datetime,
    price_pence: int = 2000,
    task_duration_minutes: int = 30,
    travel: JobProfitabilityTravel | None = None,
    availability: WorkerAvailabilityWindow | None = None,
    policy: ProfitabilityPolicy | None = None,
) -> JobProfitabilityRequest:
    return JobProfitabilityRequest(
        job=JobProfitabilityJob(
            price_pence=price_pence,
            task_duration_minutes=task_duration_minutes,
            location={"lat": 53.3038, "lon": -1.1246},
            starts_at=starts_at,
        ),
        worker=JobProfitabilityWorker(
            current_location={"lat": 53.4172, "lon": -1.0750},
            availability=availability,
        ),
        travel=travel or JobProfitabilityTravel(mode="car", return_journey=True),
        policy=policy or ProfitabilityPolicy(),
    )


def _route(
    mode: str,
    duration_seconds: int,
    cost_pence: float,
    start_time: datetime,
    end_time: datetime,
) -> RouteOption:
    return RouteOption(
        mode=mode,  # type: ignore[arg-type]
        status="available",
        distance_meters=10000,
        duration_seconds=duration_seconds,
        start_time=start_time,
        end_time=end_time,
        leave_by_time=start_time,
        arrival_estimate=end_time,
        cost=RouteCost(status="available", amount_pence=cost_pence, explanation="test cost"),
    )


def _bus_route_with_fare(start_time: datetime, fare_pence: float) -> RouteOption:
    return RouteOption(
        mode="bus",
        status="available",
        distance_meters=10000,
        duration_seconds=1800,
        start_time=start_time - timedelta(minutes=30),
        end_time=start_time,
        leave_by_time=start_time - timedelta(minutes=30),
        arrival_estimate=start_time,
        fare=FareQuote(
            status="available",
            amount_pence=fare_pence,
            source="bods_fares",
            confidence="HIGH",
        ),
        cost=RouteCost(
            status="available",
            amount_pence=fare_pence,
            explanation="Bus fare verified from official BODS fare data.",
            pricing_source="bods_fares",
            confidence="HIGH",
        ),
    )


def _bus_route_with_unavailable_fare(start_time: datetime) -> RouteOption:
    return RouteOption(
        mode="bus",
        status="available",
        distance_meters=10000,
        duration_seconds=1800,
        start_time=start_time - timedelta(minutes=30),
        end_time=start_time,
        leave_by_time=start_time - timedelta(minutes=30),
        arrival_estimate=start_time,
        fare=FareQuote(
            status="unavailable",
            source="bods_fares",
            reason="No matching fare product found.",
        ),
        cost=RouteCost(
            status="unavailable",
            explanation="No matching fare product found.",
            pricing_source="unavailable",
            confidence="UNAVAILABLE",
            warning="No matching fare product found.",
        ),
    )


def _train_route_with_not_loaded_fare(start_time: datetime) -> RouteOption:
    return RouteOption(
        mode="train",
        status="available",
        distance_meters=30000,
        duration_seconds=3600,
        start_time=start_time - timedelta(hours=1),
        end_time=start_time,
        leave_by_time=start_time - timedelta(hours=1),
        arrival_estimate=start_time,
        fare=FareQuote(
            status="not_loaded",
            source="train_fares",
            reason="No train fare provider is loaded.",
        ),
        cost=RouteCost(
            status="unavailable",
            explanation="No train fare provider is loaded.",
            pricing_source="unavailable",
            confidence="UNAVAILABLE",
            warning="No train fare provider is loaded.",
        ),
    )


def _public_transport_route_with_not_loaded_fare(start_time: datetime) -> RouteOption:
    return RouteOption(
        mode="public_transport",
        status="available",
        distance_meters=30000,
        duration_seconds=3600,
        start_time=start_time - timedelta(hours=1),
        end_time=start_time,
        leave_by_time=start_time - timedelta(hours=1),
        arrival_estimate=start_time,
        fare=FareQuote(
            status="not_loaded",
            source="public_transport_fares",
            reason="Public transport fare support is not loaded.",
        ),
        cost=RouteCost(
            status="unavailable",
            explanation="Public transport fare support is not loaded.",
            pricing_source="unavailable",
            confidence="UNAVAILABLE",
            warning="Public transport fare support is not loaded.",
        ),
    )
