from datetime import UTC, datetime

import pytest

from fen_routing.matching import JobMatchingEngine
from fen_routing.models.matching import (
    JobMatchRequest,
    JobMatchTravelOptions,
    MatchCandidateJob,
    WorkerMatchPreferences,
)
from fen_routing.models.profitability import (
    AvailabilityResult,
    JobProfitabilityAnalysis,
    JobProfitabilityWorker,
    ProfitabilityPolicy,
    WorkerAvailabilityWindow,
)


class FakeProfitabilityEngine:
    def __init__(self, analyses: list[JobProfitabilityAnalysis]) -> None:
        self.analyses = analyses
        self.requests = []

    async def analyze(self, request):  # type: ignore[no-untyped-def]
        self.requests.append(request)
        return self.analyses.pop(0)


@pytest.mark.asyncio
async def test_matching_engine_ranks_jobs_by_verified_profitability() -> None:
    engine = JobMatchingEngine(
        profitability_engine=FakeProfitabilityEngine(
            [
                _analysis(job_price=1500, net=1500, hourly=1800, total=3000, outbound=300),
                _analysis(job_price=3000, net=2500, hourly=1200, total=7500, outbound=2400),
                _analysis(job_price=1200, net=1200, hourly=3600, total=1200, outbound=120),
            ]
        )
    )

    response = await engine.match(_request(["job-a", "job-b", "job-c"]))

    assert [job.job_id for job in response.ranked_jobs] == ["job-c", "job-a", "job-b"]
    assert all(job.reason for job in response.ranked_jobs)
    assert response.ranked_jobs[0].score > response.ranked_jobs[1].score
    assert response.ranked_jobs[0].best_mode == "walk"


@pytest.mark.asyncio
async def test_matching_engine_puts_unavailable_jobs_last() -> None:
    engine = JobMatchingEngine(
        profitability_engine=FakeProfitabilityEngine(
            [
                _unavailable("OTP did not return a route."),
                _analysis(job_price=1500, net=1500, hourly=1800, total=3000, outbound=300),
            ]
        )
    )

    response = await engine.match(_request(["job-a", "job-b"]))

    assert [job.job_id for job in response.ranked_jobs] == ["job-b", "job-a"]
    assert response.ranked_jobs[1].status == "unavailable"
    assert response.ranked_jobs[1].score == 0
    assert "unavailable" in response.ranked_jobs[1].reason


@pytest.mark.asyncio
async def test_matching_engine_includes_partial_bus_profitability_with_clear_reason() -> None:
    engine = JobMatchingEngine(
        profitability_engine=FakeProfitabilityEngine(
            [
                _partial("Outbound bus route is verified, but bus fare support is not loaded."),
                _analysis(job_price=1500, net=1500, hourly=1800, total=3000, outbound=300),
            ]
        )
    )

    response = await engine.match(_request(["bus-partial", "walk-available"]))

    assert [job.job_id for job in response.ranked_jobs] == ["walk-available", "bus-partial"]
    assert response.ranked_jobs[1].status == "partial"
    assert response.ranked_jobs[1].score == 0
    assert "partial" in response.ranked_jobs[1].reason


@pytest.mark.asyncio
async def test_matching_engine_caps_availability_failures_below_feasible_jobs() -> None:
    engine = JobMatchingEngine(
        profitability_engine=FakeProfitabilityEngine(
            [
                _analysis(
                    job_price=10000,
                    net=10000,
                    hourly=8000,
                    total=4500,
                    outbound=600,
                    can_complete=False,
                ),
                _analysis(job_price=1500, net=1500, hourly=1400, total=3900, outbound=600),
            ]
        )
    )

    response = await engine.match(_request(["high-price-infeasible", "lower-price-feasible"]))

    assert [job.job_id for job in response.ranked_jobs] == [
        "lower-price-feasible",
        "high-price-infeasible",
    ]
    assert response.ranked_jobs[1].score_breakdown.capped_by_hard_rule is True
    assert response.ranked_jobs[1].score <= 10


@pytest.mark.asyncio
async def test_matching_engine_tests_each_requested_mode_and_selects_best_mode() -> None:
    fake = FakeProfitabilityEngine(
        [
            _analysis(job_price=2000, net=2000, hourly=1200, total=6000, outbound=1800),
            _analysis(job_price=2000, net=1900, hourly=2600, total=2600, outbound=600),
        ]
    )
    engine = JobMatchingEngine(profitability_engine=fake)

    response = await engine.match(
        _request(["job-a"], modes=JobMatchTravelOptions(modes=["walk", "bicycle"]))
    )

    assert response.ranked_jobs[0].best_mode == "bicycle"
    assert [request.travel.mode for request in fake.requests] == ["walk", "bicycle"]


@pytest.mark.asyncio
async def test_matching_engine_accepts_bus_mode_for_partial_profitability() -> None:
    fake = FakeProfitabilityEngine(
        [_partial("Outbound bus route is verified, but bus fare support is not loaded.")]
    )
    engine = JobMatchingEngine(profitability_engine=fake)

    response = await engine.match(
        _request(["bus-partial"], modes=JobMatchTravelOptions(modes=["bus"]))
    )

    assert response.status == "available"
    assert response.ranked_jobs[0].status == "partial"
    assert response.ranked_jobs[0].best_mode == "bus"
    assert response.ranked_jobs[0].reason


@pytest.mark.asyncio
async def test_matching_engine_ranks_fully_costed_bus_above_partial_bus() -> None:
    engine = JobMatchingEngine(
        profitability_engine=FakeProfitabilityEngine(
            [
                _partial("No matching fare product found."),
                _analysis(job_price=1500, net=1250, hourly=1500, total=3000, outbound=600),
            ]
        )
    )

    response = await engine.match(
        _request(["partial-bus", "fully-costed-bus"], modes=JobMatchTravelOptions(modes=["bus"]))
    )

    assert [job.job_id for job in response.ranked_jobs] == [
        "fully-costed-bus",
        "partial-bus",
    ]
    assert response.ranked_jobs[0].status == "available"
    assert response.ranked_jobs[1].status == "partial"


def test_match_request_rejects_duplicate_job_ids() -> None:
    with pytest.raises(ValueError, match="Job IDs must be unique"):
        _request(["job-a", "job-a"])


def _request(
    job_ids: list[str],
    *,
    modes: JobMatchTravelOptions | None = None,
) -> JobMatchRequest:
    starts_at = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
    return JobMatchRequest(
        worker=JobProfitabilityWorker(
            current_location={"lat": 53.4172, "lon": -1.0750},
            availability=WorkerAvailabilityWindow(
                starts_at=datetime(2026, 6, 19, 16, 0, tzinfo=UTC),
                ends_at=datetime(2026, 6, 19, 21, 0, tzinfo=UTC),
            ),
        ),
        jobs=[
            MatchCandidateJob(
                job_id=job_id,
                price_pence=1500,
                task_duration_minutes=30,
                location={"lat": 53.3038, "lon": -1.1246},
                starts_at=starts_at,
            )
            for job_id in job_ids
        ],
        travel=modes or JobMatchTravelOptions(modes=["walk"], return_journey=True),
        preferences=WorkerMatchPreferences(
            target_net_earnings_pence=2000,
            maximum_one_way_travel_seconds=3600,
            maximum_total_time_commitment_seconds=14400,
        ),
        policy=ProfitabilityPolicy(
            minimum_hourly_rate_pence=1500,
            borderline_hourly_rate_pence=800,
        ),
    )


def _analysis(
    *,
    job_price: int,
    net: float,
    hourly: float,
    total: int,
    outbound: int,
    can_complete: bool | None = True,
) -> JobProfitabilityAnalysis:
    return JobProfitabilityAnalysis(
        status="available",
        recommendation="accept" if can_complete is not False and hourly >= 1500 else "reject",
        job_price_pence=job_price,
        travel_cost_pence=0,
        round_trip_cost_pence=0,
        net_earnings_pence=net,
        task_duration_seconds=1800,
        outbound_travel_seconds=outbound,
        return_travel_seconds=outbound,
        total_time_commitment_seconds=total,
        effective_hourly_rate_pence=hourly,
        availability=AvailabilityResult(
            can_leave_on_time=True,
            can_complete_within_window=can_complete,
        ),
        provider={"routing_engine": "opentripplanner", "data_scope": "osm_only"},
        reason="Verified profitability test result.",
    )


def _unavailable(reason: str) -> JobProfitabilityAnalysis:
    return JobProfitabilityAnalysis(
        status="unavailable",
        recommendation="unavailable",
        job_price_pence=1500,
        task_duration_seconds=1800,
        availability=AvailabilityResult(),
        error={"code": "route_unavailable", "message": reason},
        provider={"routing_engine": "opentripplanner", "data_scope": "osm_only"},
        reason=reason,
    )


def _partial(reason: str) -> JobProfitabilityAnalysis:
    return JobProfitabilityAnalysis(
        status="partial",
        recommendation="unavailable",
        job_price_pence=1500,
        task_duration_seconds=1800,
        outbound_travel_seconds=1200,
        availability=AvailabilityResult(),
        error={"code": "bus_fare_not_loaded", "message": reason},
        provider={"routing_engine": "opentripplanner", "data_scope": "osm_only"},
        reason=reason,
    )
