from datetime import datetime

from fen_routing.models.common import ErrorMessage, ProviderMetadata, TimeSpec, WarningMessage
from fen_routing.models.profitability import (
    AvailabilityResult,
    JobProfitabilityAnalysis,
    JobProfitabilityRequest,
    ProfitabilityRecommendation,
)
from fen_routing.models.route import RouteOption, RoutePlanRequest, RoutePlanResponse
from fen_routing.models.sources import VerifiedDataSource
from fen_routing.routing.mode_mapping import TRANSIT_MODES
from fen_routing.routing.orchestrator import RouteOrchestrator


class JobProfitabilityEngine:
    def __init__(self, *, route_orchestrator: RouteOrchestrator) -> None:
        self._route_orchestrator = route_orchestrator

    async def analyze(self, request: JobProfitabilityRequest) -> JobProfitabilityAnalysis:
        outbound_response = await self._route_orchestrator.plan_routes(
            RoutePlanRequest(
                origin=request.worker.current_location,
                destination=request.job.location,
                time=TimeSpec(mode="arrive_by", at=request.job.starts_at),
                modes=[request.travel.mode],
                vehicle=request.vehicle,
                cost_inputs=request.cost_inputs,
            )
        )
        outbound_route = self._single_route(outbound_response)

        if outbound_route.status != "available":
            return self._unavailable(
                request,
                outbound_response.provider,
                outbound_route=outbound_route,
                code="outbound_route_unavailable",
                message=self._route_error_message(outbound_route),
            )

        outbound_cost = self._route_cost(outbound_route)
        if outbound_cost is None:
            if outbound_route.mode in TRANSIT_MODES:
                return self._partial(
                    request,
                    provider=outbound_response.provider,
                    outbound_route=outbound_route,
                    return_route=None,
                    outbound_cost=0.0,
                    code=self._fare_error_code(outbound_route),
                    reason=self._fare_error_reason(
                        outbound_route,
                        f"Outbound {outbound_route.mode} route is verified, but a verified fare is unavailable.",
                    ),
                )
            return self._unavailable(
                request,
                outbound_response.provider,
                outbound_route=outbound_route,
                code="outbound_cost_unavailable",
                message=self._cost_error_message(outbound_route),
            )

        task_end_time = request.job.starts_at + request.job.task_duration + request.travel.buffer_duration
        return_route: RouteOption | None = None
        return_cost = 0.0
        return_provider = outbound_response.provider

        if request.travel.return_journey:
            return_response = await self._route_orchestrator.plan_routes(
                RoutePlanRequest(
                    origin=request.job.location,
                    destination=request.worker.current_location,
                    time=TimeSpec(mode="depart_at", at=task_end_time),
                    modes=[request.travel.mode],
                    vehicle=request.vehicle,
                    cost_inputs=request.cost_inputs,
                )
            )
            return_provider = return_response.provider
            return_route = self._single_route(return_response)
            if return_route.status != "available":
                return self._partial(
                    request,
                    provider=return_provider,
                    outbound_route=outbound_route,
                    return_route=return_route,
                    outbound_cost=outbound_cost,
                    reason="Outbound route is available, but OTP could not verify the return journey.",
                )

            maybe_return_cost = self._route_cost(return_route)
            if maybe_return_cost is None:
                if return_route.mode in TRANSIT_MODES:
                    return self._partial(
                        request,
                        provider=return_provider,
                        outbound_route=outbound_route,
                        return_route=return_route,
                        outbound_cost=outbound_cost,
                        code=self._fare_error_code(return_route),
                        reason=self._fare_error_reason(
                            return_route,
                            f"Outbound and return {return_route.mode} routes are verified, but a verified return fare is unavailable.",
                        ),
                    )
                return self._partial(
                    request,
                    provider=return_provider,
                    outbound_route=outbound_route,
                    return_route=return_route,
                    outbound_cost=outbound_cost,
                    code="return_travel_cost_unavailable",
                    reason="Outbound route is available, but return travel cost could not be calculated.",
                )
            return_cost = maybe_return_cost

        outbound_seconds = outbound_route.duration_seconds
        return_seconds = return_route.duration_seconds if return_route else 0
        if outbound_seconds is None or return_seconds is None:
            return self._unavailable(
                request,
                return_provider,
                outbound_route=outbound_route,
                return_route=return_route,
                code="route_duration_unavailable",
                message="Verified route duration is required for profitability analysis.",
            )

        task_seconds = request.job.task_duration_minutes * 60
        buffer_seconds = request.travel.buffer_minutes * 60
        total_seconds = outbound_seconds + task_seconds + return_seconds + buffer_seconds
        round_trip_cost = outbound_cost + return_cost
        net_earnings = request.job.price_pence - round_trip_cost
        effective_hourly_rate = (net_earnings / total_seconds) * 3600 if total_seconds else None
        recommendation = self._recommendation(request, net_earnings, effective_hourly_rate, round_trip_cost)
        availability = self._availability(request, outbound_route, return_route, task_end_time)

        if availability.can_leave_on_time is False or availability.can_complete_within_window is False:
            recommendation = "reject"

        return JobProfitabilityAnalysis(
            status="available",
            recommendation=recommendation,
            job_price_pence=request.job.price_pence,
            travel_cost_pence=outbound_cost,
            round_trip_cost_pence=round_trip_cost,
            net_earnings_pence=net_earnings,
            task_duration_seconds=task_seconds,
            outbound_travel_seconds=outbound_seconds,
            return_travel_seconds=return_seconds if request.travel.return_journey else None,
            buffer_seconds=buffer_seconds,
            total_time_commitment_seconds=total_seconds,
            effective_hourly_rate_pence=effective_hourly_rate,
            availability=availability,
            outbound_route=outbound_route,
            return_route=return_route,
            warnings=self._warnings(request, net_earnings, effective_hourly_rate, round_trip_cost),
            provider=return_provider,
            source_metadata=self._sources(outbound_route, return_route),
            confidence=self._confidence(outbound_route, return_route),
            reason=self._reason(recommendation),
        )

    def _single_route(self, response: RoutePlanResponse) -> RouteOption:
        if not response.routes:
            raise ValueError("Route response did not include any routes.")
        return response.routes[0]

    def _route_cost(self, route: RouteOption) -> float | None:
        if route.cost is None or route.cost.status != "available":
            return None
        return route.cost.amount_pence if route.cost.amount_pence is not None else 0.0

    def _fare_error_code(self, route: RouteOption) -> str:
        if route.mode == "train":
            if route.fare is None or route.fare.status == "not_loaded":
                return "train_fare_not_loaded"
            return "train_fare_unavailable"
        if route.fare is None or route.fare.status == "not_loaded":
            return "bus_fare_not_loaded"
        return "bus_fare_unavailable"

    def _fare_error_reason(self, route: RouteOption, fallback: str) -> str:
        if route.fare is not None and route.fare.reason:
            return route.fare.reason
        if route.cost is not None and route.cost.warning:
            return route.cost.warning
        return fallback

    def _route_error_message(self, route: RouteOption) -> str:
        if route.error:
            return route.error.message
        return "OTP did not return a verified route."

    def _cost_error_message(self, route: RouteOption) -> str:
        if route.cost:
            return route.cost.explanation
        return "Travel cost could not be calculated from the verified route."

    def _unavailable(
        self,
        request: JobProfitabilityRequest,
        provider: ProviderMetadata,
        *,
        outbound_route: RouteOption | None = None,
        return_route: RouteOption | None = None,
        code: str,
        message: str,
    ) -> JobProfitabilityAnalysis:
        return JobProfitabilityAnalysis(
            status="unavailable",
            recommendation="unavailable",
            job_price_pence=request.job.price_pence,
            task_duration_seconds=request.job.task_duration_minutes * 60,
            buffer_seconds=request.travel.buffer_minutes * 60,
            availability=AvailabilityResult(),
            outbound_route=outbound_route,
            return_route=return_route,
            error=ErrorMessage(code=code, message=message),
            provider=provider,
            source_metadata=self._sources(outbound_route, return_route),
            confidence="UNAVAILABLE",
            reason=message,
        )

    def _partial(
        self,
        request: JobProfitabilityRequest,
        *,
        provider: ProviderMetadata,
        outbound_route: RouteOption,
        return_route: RouteOption | None,
        outbound_cost: float,
        code: str = "return_journey_unavailable",
        reason: str,
    ) -> JobProfitabilityAnalysis:
        return JobProfitabilityAnalysis(
            status="partial",
            recommendation="unavailable",
            job_price_pence=request.job.price_pence,
            travel_cost_pence=outbound_cost,
            task_duration_seconds=request.job.task_duration_minutes * 60,
            outbound_travel_seconds=outbound_route.duration_seconds,
            buffer_seconds=request.travel.buffer_minutes * 60,
            availability=AvailabilityResult(
                latest_leave_time=outbound_route.leave_by_time,
                estimated_arrival_time=outbound_route.arrival_estimate,
            ),
            outbound_route=outbound_route,
            return_route=return_route,
            warnings=[
                WarningMessage(
                    code="profitability_partial",
                    message=reason,
                )
            ],
            error=ErrorMessage(code=code, message=reason),
            provider=provider,
            source_metadata=self._sources(outbound_route, return_route),
            confidence=self._partial_confidence(outbound_route, return_route),
            reason=reason,
        )

    def _sources(
        self,
        outbound_route: RouteOption | None,
        return_route: RouteOption | None,
    ) -> list[VerifiedDataSource]:
        sources: list[VerifiedDataSource] = []
        if outbound_route is not None:
            sources.extend(outbound_route.source_metadata)
        if return_route is not None:
            sources.extend(return_route.source_metadata)
        return sources

    def _confidence(
        self,
        outbound_route: RouteOption,
        return_route: RouteOption | None,
    ) -> str:
        route_confidences = [outbound_route.confidence]
        if return_route is not None:
            route_confidences.append(return_route.confidence)
        if any(confidence == "UNAVAILABLE" for confidence in route_confidences):
            return "UNAVAILABLE"
        if any(confidence == "LOW" for confidence in route_confidences):
            return "LOW"
        if any(confidence == "MEDIUM" for confidence in route_confidences):
            return "MEDIUM"
        return "HIGH"

    def _partial_confidence(
        self,
        outbound_route: RouteOption,
        return_route: RouteOption | None,
    ) -> str:
        if (
            outbound_route.mode in TRANSIT_MODES
            and outbound_route.status == "available"
            and (return_route is None or return_route.status == "available")
        ):
            return "MEDIUM"
        return "LOW"

    def _availability(
        self,
        request: JobProfitabilityRequest,
        outbound_route: RouteOption,
        return_route: RouteOption | None,
        task_end_time: datetime,
    ) -> AvailabilityResult:
        window = request.worker.availability
        latest_leave = outbound_route.leave_by_time or outbound_route.start_time
        estimated_return = return_route.arrival_estimate if return_route else None

        can_leave = None
        can_complete = None
        if window and window.starts_at and latest_leave:
            can_leave = latest_leave >= window.starts_at
        if window and window.ends_at:
            completion_time = estimated_return if request.travel.return_journey else task_end_time
            can_complete = completion_time <= window.ends_at if completion_time else None

        return AvailabilityResult(
            can_leave_on_time=can_leave,
            can_complete_within_window=can_complete,
            latest_leave_time=latest_leave,
            estimated_arrival_time=outbound_route.arrival_estimate,
            estimated_task_end_time=task_end_time,
            estimated_return_time=estimated_return,
        )

    def _recommendation(
        self,
        request: JobProfitabilityRequest,
        net_earnings: float,
        effective_hourly_rate: float | None,
        round_trip_cost: float,
    ) -> ProfitabilityRecommendation:
        if effective_hourly_rate is None or net_earnings <= 0:
            return "reject"
        if effective_hourly_rate < request.policy.borderline_hourly_rate_pence:
            return "reject"
        cost_ratio = round_trip_cost / request.job.price_pence
        if (
            effective_hourly_rate < request.policy.minimum_hourly_rate_pence
            or cost_ratio > request.policy.max_travel_cost_ratio
        ):
            return "borderline"
        return "accept"

    def _warnings(
        self,
        request: JobProfitabilityRequest,
        net_earnings: float,
        effective_hourly_rate: float | None,
        round_trip_cost: float,
    ) -> list[WarningMessage]:
        warnings: list[WarningMessage] = []
        if net_earnings <= 0:
            warnings.append(
                WarningMessage(
                    code="non_positive_net_earnings",
                    message="Travel costs are greater than or equal to the job price.",
                )
            )
        if (
            effective_hourly_rate is not None
            and effective_hourly_rate < request.policy.minimum_hourly_rate_pence
        ):
            warnings.append(
                WarningMessage(
                    code="low_effective_hourly_rate",
                    message="Effective hourly rate is below the configured target.",
                )
            )
        if round_trip_cost / request.job.price_pence > request.policy.max_travel_cost_ratio:
            warnings.append(
                WarningMessage(
                    code="high_travel_cost_ratio",
                    message="Travel cost consumes a high share of the job price.",
                )
            )
        return warnings

    def _reason(self, recommendation: ProfitabilityRecommendation) -> str:
        if recommendation == "accept":
            return "Effective hourly rate and travel cost are within the configured thresholds."
        if recommendation == "borderline":
            return "Travel cost or travel time reduces the effective earnings for this job."
        if recommendation == "reject":
            return "The job does not meet the configured profitability or availability thresholds."
        return "Profitability could not be determined from verified route and cost data."
