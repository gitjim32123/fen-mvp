from fen_routing.matching.scoring import JobMatchScorer, ScoredProfitability
from fen_routing.models.common import ActiveRouteMode, ProviderMetadata, WarningMessage
from fen_routing.models.matching import (
    JobMatchRequest,
    JobMatchResponse,
    JobMatchResult,
    MatchCandidateJob,
)
from fen_routing.models.profitability import (
    JobProfitabilityAnalysis,
    JobProfitabilityJob,
    JobProfitabilityRequest,
    JobProfitabilityTravel,
)
from fen_routing.profitability import JobProfitabilityEngine


class JobMatchingEngine:
    def __init__(
        self,
        *,
        profitability_engine: JobProfitabilityEngine,
        scorer: JobMatchScorer | None = None,
    ) -> None:
        self._profitability_engine = profitability_engine
        self._scorer = scorer or JobMatchScorer()

    async def match(self, request: JobMatchRequest) -> JobMatchResponse:
        results = [await self._match_job(request, job) for job in request.jobs]
        ranked = sorted(results, key=self._sort_key)
        for index, result in enumerate(ranked, start=1):
            result.rank = index

        return JobMatchResponse(
            status=self._response_status(ranked),
            ranked_jobs=ranked,
            warnings=self._warnings(ranked),
            provider=self._provider(ranked),
        )

    async def _match_job(
        self,
        request: JobMatchRequest,
        job: MatchCandidateJob,
    ) -> JobMatchResult:
        candidates: list[tuple[ActiveRouteMode, JobProfitabilityAnalysis, ScoredProfitability]] = []
        for mode in request.travel.modes:
            analysis = await self._profitability_engine.analyze(
                JobProfitabilityRequest(
                    job=JobProfitabilityJob(
                        price_pence=job.price_pence,
                        task_duration_minutes=job.task_duration_minutes,
                        location=job.location,
                        starts_at=job.starts_at,
                    ),
                    worker=request.worker,
                    travel=JobProfitabilityTravel(
                        mode=mode,
                        return_journey=request.travel.return_journey,
                        buffer_minutes=request.travel.buffer_minutes,
                    ),
                    vehicle=request.vehicle,
                    cost_inputs=request.cost_inputs,
                    policy=request.policy,
                )
            )
            scored = self._scorer.score(
                analysis,
                mode=mode,
                preferences=request.preferences,
                target_hourly_rate_pence=request.policy.minimum_hourly_rate_pence,
            )
            candidates.append((mode, analysis, scored))

        mode, analysis, scored = max(candidates, key=self._candidate_key)
        reason = self._job_reason(job.job_id, mode, analysis, scored)
        return JobMatchResult(
            rank=0,
            job_id=job.job_id,
            status=analysis.status,
            recommendation=analysis.recommendation,
            best_mode=mode if analysis.status != "unavailable" else None,
            score=scored.score,
            score_breakdown=scored.breakdown,
            profitability=analysis,
            reason=reason,
            warnings=analysis.warnings,
        )

    def _candidate_key(
        self,
        candidate: tuple[ActiveRouteMode, JobProfitabilityAnalysis, ScoredProfitability],
    ) -> tuple[int, float, float, float, int]:
        mode, analysis, scored = candidate
        return (
            self._recommendation_rank(analysis.recommendation),
            scored.score,
            analysis.effective_hourly_rate_pence or -1,
            analysis.net_earnings_pence or -1,
            -self._mode_rank(mode),
        )

    def _sort_key(self, result: JobMatchResult) -> tuple[int, float, float, float, int, int, str]:
        analysis = result.profitability
        return (
            -self._recommendation_rank(result.recommendation),
            -result.score,
            -(analysis.effective_hourly_rate_pence or -1) if analysis else 1,
            -(analysis.net_earnings_pence or -1) if analysis else 1,
            analysis.total_time_commitment_seconds or 999_999 if analysis else 999_999,
            analysis.outbound_travel_seconds or 999_999 if analysis else 999_999,
            result.job_id,
        )

    def _recommendation_rank(self, recommendation: str) -> int:
        return {"accept": 3, "borderline": 2, "reject": 1, "unavailable": 0}.get(
            recommendation, 0
        )

    def _mode_rank(self, mode: ActiveRouteMode) -> int:
        return {
            "walk": 0, "bicycle": 1, "bus": 2, "train": 2, "public_transport": 2, "car": 3
        }[mode]

    def _job_reason(
        self,
        job_id: str,
        mode: ActiveRouteMode,
        analysis: JobProfitabilityAnalysis,
        scored: ScoredProfitability,
    ) -> str:
        if analysis.status == "unavailable":
            return f"{job_id} is unavailable because {analysis.reason}"
        return f"{job_id} ranked with {mode}: {scored.reason}"

    def _response_status(self, results: list[JobMatchResult]) -> str:
        if all(result.status == "unavailable" for result in results):
            return "unavailable"
        if any(result.status in {"available", "partial"} for result in results):
            return "available"
        return "partial"

    def _warnings(self, results: list[JobMatchResult]) -> list[WarningMessage]:
        if all(result.status == "unavailable" for result in results):
            return [
                WarningMessage(
                    code="no_matchable_jobs",
                    message="No candidate job returned verified profitability data.",
                )
            ]
        return []

    def _provider(self, results: list[JobMatchResult]) -> ProviderMetadata | None:
        for result in results:
            if result.profitability and result.profitability.provider:
                return result.profitability.provider
        return None
