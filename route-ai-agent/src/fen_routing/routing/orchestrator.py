from fen_routing.core.errors import NoRouteFoundError, OtpResponseError, OtpUnavailableError
from fen_routing.costs.engine import CostEngine
from fen_routing.models.common import (
    ActiveRouteMode,
    ErrorMessage,
    ProviderMetadata,
    WarningMessage,
)
from fen_routing.models.cost import FareQuote
from fen_routing.models.route import RouteOption, RoutePlanRequest, RoutePlanResponse
from fen_routing.models.sources import DataFreshness, VerifiedDataSource
from fen_routing.recommendations.engine import RecommendationEngine
from fen_routing.routing.mode_mapping import (
    BUS_TRANSIT_MODES,
    PUBLIC_TRANSPORT_MODES,
    TRAIN_TRANSIT_MODES,
    TRANSIT_MODES,
    is_active_mode,
)
from fen_routing.routing.otp_client import OtpClient
from fen_routing.transit import (
    BusFareRepository,
    BusPilotDataRepository,
    PublicTransportPilotGraphRepository,
    TrainFareService,
    TrainPilotGraphRepository,
)


class RouteOrchestrator:
    def __init__(
        self,
        *,
        otp_client: OtpClient,
        cost_engine: CostEngine | None = None,
        recommendation_engine: RecommendationEngine | None = None,
        bus_data_repository: BusPilotDataRepository | None = None,
        bus_fare_repository: BusFareRepository | None = None,
        train_data_repository: TrainPilotGraphRepository | None = None,
        train_fare_service: TrainFareService | None = None,
        public_transport_data_repository: PublicTransportPilotGraphRepository | None = None,
    ) -> None:
        self._otp_client = otp_client
        self._cost_engine = cost_engine or CostEngine()
        self._recommendation_engine = recommendation_engine or RecommendationEngine()
        self._bus_data_repository = bus_data_repository or BusPilotDataRepository(
            otp_client.settings.bus_pilot_data_dir
        )
        self._bus_fare_repository = bus_fare_repository or BusFareRepository(
            otp_client.settings.bus_fares_data_dir
        )
        self._train_data_repository = train_data_repository or TrainPilotGraphRepository(
            otp_client.settings.train_pilot_graph_dir
        )
        self._train_fare_service = train_fare_service or TrainFareService.from_settings(
            otp_client.settings
        )
        self._public_transport_data_repository = (
            public_transport_data_repository
            or PublicTransportPilotGraphRepository(
                otp_client.settings.public_transport_pilot_graph_dir
            )
        )

    async def plan_routes(self, request: RoutePlanRequest) -> RoutePlanResponse:
        routes: list[RouteOption] = []
        warnings: list[WarningMessage] = []

        for mode in request.modes:
            if not is_active_mode(mode):
                routes.append(
                    RouteOption(
                        mode=mode,
                        status="unsupported",
                        error=ErrorMessage(
                            code="unsupported_phase",
                            message=f"{mode} routing requires future public transport feed phases.",
                        ),
                    )
                )
                continue

            if mode in BUS_TRANSIT_MODES and not self._bus_data_repository.status().loaded:
                route = self._failed_route(
                    cast_active_mode(mode),
                    "bus_feed_not_loaded",
                    "BODS pilot GTFS timetable data is not loaded.",
                )
                self._mark_bus_provider_scope(route)
                route.source_metadata.append(self._bus_source())
                route.fare = self._fare_quote(route)
                route.cost = self._cost_engine.calculate(route, request.vehicle, request.cost_inputs)
                route.source_metadata = self._route_sources(route)
                route.confidence = self._route_confidence(route)
                routes.append(route)
                continue

            if mode in TRAIN_TRANSIT_MODES and not self._train_data_repository.status().loaded:
                route = self._failed_route(
                    cast_active_mode(mode),
                    "train_graph_not_loaded",
                    "Train-pilot OTP graph is not loaded.",
                )
                self._mark_train_provider_scope(route)
                route.source_metadata.append(self._train_source())
                route.fare = self._fare_quote(route)
                route.cost = self._cost_engine.calculate(route, request.vehicle, request.cost_inputs)
                route.source_metadata = self._route_sources(route)
                route.confidence = self._route_confidence(route)
                routes.append(route)
                continue

            if (
                mode in PUBLIC_TRANSPORT_MODES
                and not self._public_transport_data_repository.status().loaded
            ):
                route = self._failed_route(
                    cast_active_mode(mode),
                    "public_transport_graph_not_loaded",
                    "Combined public-transport pilot OTP graph is not loaded.",
                )
                self._mark_public_transport_provider_scope(route)
                route.source_metadata.append(self._public_transport_source())
                route.fare = self._fare_quote(route)
                route.cost = self._cost_engine.calculate(route, request.vehicle, request.cost_inputs)
                route.source_metadata = self._route_sources(route)
                route.confidence = self._route_confidence(route)
                routes.append(route)
                continue

            try:
                route = await self._otp_client.plan_route(
                    mode=mode,  # type: ignore[arg-type]
                    origin=request.origin,
                    destination=request.destination,
                    time=request.time,
                )
            except NoRouteFoundError as exc:
                route = self._failed_route(cast_active_mode(mode), "route_unavailable", str(exc))
            except OtpUnavailableError as exc:
                route = self._failed_route(cast_active_mode(mode), "otp_unavailable", str(exc))
            except OtpResponseError as exc:
                route = self._failed_route(cast_active_mode(mode), "otp_response_error", str(exc))

            route.fare = self._fare_quote(route)
            route.cost = self._cost_engine.calculate(route, request.vehicle, request.cost_inputs)
            if mode in BUS_TRANSIT_MODES:
                self._mark_bus_provider_scope(route)
                route.source_metadata.append(self._bus_source())
                route.warnings.append(
                    WarningMessage(
                        code="scheduled_bus_only",
                        message="Bus routing uses scheduled timetable data. Realtime bus locations are not included.",
                    )
                )
            if mode in TRAIN_TRANSIT_MODES:
                self._mark_train_provider_scope(route)
                route.source_metadata.append(self._train_source())
                route.warnings.append(
                    WarningMessage(
                        code="scheduled_train_only",
                        message=(
                            "Train routing uses scheduled rail timetable data from the configured "
                            "graph. Realtime/Darwin and fares are not included."
                        ),
                    )
                )
            if mode in PUBLIC_TRANSPORT_MODES:
                self._mark_public_transport_provider_scope(route)
                route.source_metadata.append(self._public_transport_source())
                route.warnings.append(
                    WarningMessage(
                        code="scheduled_public_transport_only",
                        message=(
                            "Public transport routing uses scheduled BODS bus and rail "
                            "timetable data from the combined graph. Realtime/Darwin "
                            "and fares are not included."
                        ),
                    )
                )
            route.source_metadata = self._route_sources(route)
            route.confidence = self._route_confidence(route)
            routes.append(route)

        recommendations = self._recommendation_engine.recommend(routes)
        if all(route.status != "available" for route in routes):
            warnings.append(
                WarningMessage(
                    code="no_available_routes",
                    message="No requested route mode returned a verified route from OTP.",
                )
            )

        return RoutePlanResponse(
            routes=routes,
            recommendations=recommendations,
            warnings=warnings,
            provider=ProviderMetadata(
                routing_engine="opentripplanner",
                otp_version="2.9.0",
                data_scope=self._provider_scope(routes),
                endpoint=self._provider_endpoint(routes),
            ),
            source_metadata=self._response_sources(routes),
            confidence=self._response_confidence(routes),
        )

    def _failed_route(self, mode: ActiveRouteMode, code: str, message: str) -> RouteOption:
        return RouteOption(
            mode=mode,
            status="failed",
            error=ErrorMessage(code=code, message=message),
            provider=ProviderMetadata(
                routing_engine="opentripplanner",
                otp_version="2.9.0",
                data_scope="osm_only",
                endpoint=self._otp_client.graphql_url_for_mode(mode),
            ),
            source_metadata=[
                VerifiedDataSource(
                    name="OpenTripPlanner route",
                    kind="route",
                    status="unavailable",
                    confidence="UNAVAILABLE",
                    freshness=DataFreshness(status="unknown"),
                    warning=message,
                )
            ],
            confidence="UNAVAILABLE",
        )

    def _route_sources(self, route: RouteOption) -> list[VerifiedDataSource]:
        sources = list(route.source_metadata)
        if route.cost is not None:
            sources.append(
                VerifiedDataSource(
                    name="Travel pricing",
                    kind="pricing",
                    status="available" if route.cost.status == "available" else "unavailable",
                    confidence=route.cost.confidence,
                    freshness=route.cost.freshness or DataFreshness(status="unknown"),
                    warning=route.cost.warning,
                )
            )
        if route.fare is not None:
            sources.extend(route.fare.source_metadata)
        return sources

    def _route_confidence(self, route: RouteOption) -> str:
        if route.status != "available":
            return "UNAVAILABLE"
        if route.mode in TRANSIT_MODES:
            return self._verified_route_confidence(route)
        if route.cost is None:
            return "LOW"
        if route.cost.status != "available":
            return "LOW"
        if route.cost.confidence == "HIGH":
            return "HIGH"
        return "MEDIUM"

    def _verified_route_confidence(self, route: RouteOption) -> str:
        route_sources = [
            source.confidence
            for source in route.source_metadata
            if source.kind
            in {"route", "bus_provider", "train_provider", "public_transport_provider"}
        ]
        if any(confidence == "UNAVAILABLE" for confidence in route_sources):
            return "UNAVAILABLE"
        if any(confidence == "LOW" for confidence in route_sources):
            return "LOW"
        if any(confidence == "MEDIUM" for confidence in route_sources):
            return "MEDIUM"
        return "HIGH"

    def _response_sources(self, routes: list[RouteOption]) -> list[VerifiedDataSource]:
        sources: list[VerifiedDataSource] = []
        for route in routes:
            sources.extend(route.source_metadata)
        return sources

    def _response_confidence(self, routes: list[RouteOption]) -> str:
        if not routes or all(route.confidence == "UNAVAILABLE" for route in routes):
            return "UNAVAILABLE"
        if any(self._has_verified_route_with_missing_price(route) for route in routes):
            return "MEDIUM"
        if any(route.confidence == "LOW" for route in routes):
            return "LOW"
        if any(route.confidence == "MEDIUM" for route in routes):
            return "MEDIUM"
        return "HIGH"

    def _has_verified_route_with_missing_price(self, route: RouteOption) -> bool:
        if route.status != "available" or route.mode not in TRANSIT_MODES:
            return False
        return (
            route.cost is None
            or route.cost.status != "available"
            or route.fare is None
            or route.fare.status != "available"
        )

    def _fare_quote(self, route: RouteOption) -> FareQuote | None:
        if route.mode not in TRANSIT_MODES:
            return FareQuote(
                status="not_applicable",
                confidence="HIGH",
                source="not_applicable",
                freshness=DataFreshness(status="fresh"),
            )
        if route.mode in TRAIN_TRANSIT_MODES:
            return self._train_fare_service.quote_for_route(route).as_fare_quote()
        if route.mode in PUBLIC_TRANSPORT_MODES:
            source = VerifiedDataSource(
                name="Public transport fares",
                kind="pricing",
                status="not_loaded",
                confidence="UNAVAILABLE",
                freshness=DataFreshness(status="not_loaded"),
                warning=(
                    "Public transport fare support is not loaded; timetable routing remains "
                    "verified."
                ),
            )
            return FareQuote(
                status="not_loaded",
                confidence="UNAVAILABLE",
                source="public_transport_fares",
                warning="Public transport fare support is not loaded.",
                freshness=DataFreshness(status="not_loaded"),
                source_metadata=[source],
            )
        return self._bus_fare_repository.quote_for_route(route)

    def _public_transport_source(self) -> VerifiedDataSource:
        public_transport_status = self._public_transport_data_repository.status()
        return VerifiedDataSource(
            name="Combined public-transport pilot timetable",
            kind="public_transport_provider",
            status=public_transport_status.status,  # type: ignore[arg-type]
            confidence="HIGH" if public_transport_status.loaded else "UNAVAILABLE",
            freshness=public_transport_status.freshness,
            warning=public_transport_status.warning,
        )

    def _bus_source(self) -> VerifiedDataSource:
        bus_status = self._bus_data_repository.status()
        return VerifiedDataSource(
            name="BODS pilot bus timetable",
            kind="bus_provider",
            status=bus_status.status,  # type: ignore[arg-type]
            confidence="HIGH" if bus_status.loaded else "UNAVAILABLE",
            freshness=bus_status.freshness,
            warning=bus_status.warning,
        )

    def _train_source(self) -> VerifiedDataSource:
        train_status = self._train_data_repository.status()
        return VerifiedDataSource(
            name="Scheduled rail timetable",
            kind="train_provider",
            status=train_status.status,  # type: ignore[arg-type]
            confidence="HIGH" if train_status.loaded else "UNAVAILABLE",
            freshness=train_status.freshness,
            warning=train_status.warning
            or (
                "Train routing uses scheduled rail timetable data. "
                "Realtime/Darwin and fares are not included."
            ),
        )

    def _mark_bus_provider_scope(self, route: RouteOption) -> None:
        if route.provider is None:
            return
        route.provider.data_scope = "osm_bods_bus_pilot"

    def _mark_train_provider_scope(self, route: RouteOption) -> None:
        if route.provider is None:
            return
        route.provider.data_scope = "network_rail_train_pilot"

    def _mark_public_transport_provider_scope(self, route: RouteOption) -> None:
        if route.provider is None:
            return
        route.provider.data_scope = "combined_bus_train_pilot"

    def _provider_scope(self, routes: list[RouteOption]) -> str:
        has_bus = any(route.mode in BUS_TRANSIT_MODES for route in routes)
        has_train = any(route.mode in TRAIN_TRANSIT_MODES for route in routes)
        has_public_transport = any(route.mode in PUBLIC_TRANSPORT_MODES for route in routes)
        if has_public_transport:
            return "combined_bus_train_pilot"
        if has_bus and has_train:
            return "mixed_bus_train_pilot"
        if has_train:
            return "network_rail_train_pilot"
        if has_bus:
            return "osm_bods_bus_pilot"
        return "osm_only"

    def _provider_endpoint(self, routes: list[RouteOption]) -> str:
        has_public_transport = any(route.mode in PUBLIC_TRANSPORT_MODES for route in routes)
        if has_public_transport:
            return self._otp_client.graphql_url_for_mode("public_transport")
        has_train = any(route.mode in TRAIN_TRANSIT_MODES for route in routes)
        has_bus = any(route.mode in BUS_TRANSIT_MODES for route in routes)
        if has_train and not has_bus:
            return self._otp_client.graphql_url_for_mode("train")
        return self._otp_client.graphql_url


def cast_active_mode(mode: object) -> ActiveRouteMode:
    if mode not in {"walk", "bicycle", "car", "bus", "public_transport", "train"}:
        raise ValueError(f"Mode is not active in Phase 5E: {mode}")
    return mode  # type: ignore[return-value]
