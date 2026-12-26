from dataclasses import dataclass

from fen_routing.models.common import ActiveRouteMode
from fen_routing.models.matching import MatchScoreBreakdown, WorkerMatchPreferences
from fen_routing.models.profitability import JobProfitabilityAnalysis


@dataclass(frozen=True)
class ScoredProfitability:
    score: float
    breakdown: MatchScoreBreakdown
    reason: str


class JobMatchScorer:
    def score(
        self,
        analysis: JobProfitabilityAnalysis,
        *,
        mode: ActiveRouteMode,
        preferences: WorkerMatchPreferences,
        target_hourly_rate_pence: int,
    ) -> ScoredProfitability:
        if analysis.status != "available" or analysis.effective_hourly_rate_pence is None:
            availability = "partial" if analysis.status == "partial" else "unavailable"
            return ScoredProfitability(
                score=0,
                breakdown=MatchScoreBreakdown(capped_by_hard_rule=True),
                reason=f"Profitability {availability}: {analysis.reason}",
            )

        weight_total = self._weight_total(preferences)
        hourly_score = self._ratio_score(
            analysis.effective_hourly_rate_pence, target_hourly_rate_pence
        )
        net_score = self._ratio_score(
            analysis.net_earnings_pence, preferences.target_net_earnings_pence
        )
        travel_score = self._travel_score(analysis, preferences)
        availability_score = self._availability_score(analysis)
        preference_score = self._preference_score(mode, preferences)

        score = (
            hourly_score * preferences.earnings_weight
            + net_score * preferences.net_earnings_weight
            + travel_score * preferences.travel_time_weight
            + availability_score * preferences.availability_weight
            + preference_score * preferences.preference_weight
        ) / weight_total

        capped_by_hard_rule = False
        if analysis.recommendation == "reject":
            score = min(score, 20)
            capped_by_hard_rule = True
        if (
            analysis.availability.can_leave_on_time is False
            or analysis.availability.can_complete_within_window is False
        ):
            score = min(score, 10)
            capped_by_hard_rule = True

        breakdown = MatchScoreBreakdown(
            effective_hourly_rate_score=round(hourly_score, 2),
            net_earnings_score=round(net_score, 2),
            travel_efficiency_score=round(travel_score, 2),
            availability_score=round(availability_score, 2),
            preference_fit_score=round(preference_score, 2),
            capped_by_hard_rule=capped_by_hard_rule,
        )
        return ScoredProfitability(
            score=round(score, 2),
            breakdown=breakdown,
            reason=self._reason(analysis, mode, capped_by_hard_rule),
        )

    def _ratio_score(self, value: float | None, target: int) -> float:
        if value is None:
            return 0
        return max(0, min(value / target, 1)) * 100

    def _travel_score(
        self,
        analysis: JobProfitabilityAnalysis,
        preferences: WorkerMatchPreferences,
    ) -> float:
        outbound = analysis.outbound_travel_seconds
        total = analysis.total_time_commitment_seconds
        if outbound is None or total is None:
            return 0
        one_way_ratio = min(outbound / preferences.maximum_one_way_travel_seconds, 1)
        total_ratio = min(total / preferences.maximum_total_time_commitment_seconds, 1)
        return max(0, 100 - (one_way_ratio * 50 + total_ratio * 50))

    def _availability_score(self, analysis: JobProfitabilityAnalysis) -> float:
        if (
            analysis.availability.can_leave_on_time is False
            or analysis.availability.can_complete_within_window is False
        ):
            return 0
        if (
            analysis.availability.can_leave_on_time is None
            and analysis.availability.can_complete_within_window is None
        ):
            return 75
        return 100

    def _preference_score(
        self,
        mode: ActiveRouteMode,
        preferences: WorkerMatchPreferences,
    ) -> float:
        if mode in preferences.avoid_modes:
            return 0
        if mode in preferences.preferred_modes:
            return 100
        return 70

    def _weight_total(self, preferences: WorkerMatchPreferences) -> float:
        return (
            preferences.earnings_weight
            + preferences.net_earnings_weight
            + preferences.travel_time_weight
            + preferences.availability_weight
            + preferences.preference_weight
        )

    def _reason(
        self,
        analysis: JobProfitabilityAnalysis,
        mode: ActiveRouteMode,
        capped_by_hard_rule: bool,
    ) -> str:
        if capped_by_hard_rule and (
            analysis.availability.can_leave_on_time is False
            or analysis.availability.can_complete_within_window is False
        ):
            return f"{mode} is rejected because the job does not fit the worker availability window."
        if analysis.recommendation == "accept":
            return f"{mode} ranks well because verified earnings and travel time meet the thresholds."
        if analysis.recommendation == "borderline":
            return f"{mode} is borderline because verified travel time or cost reduces earnings."
        if analysis.recommendation == "reject":
            return f"{mode} is rejected by the verified profitability thresholds."
        return analysis.reason
