from datetime import UTC, datetime
from pathlib import Path

from fen_routing.core.config import Settings
from fen_routing.models.sources import DataFreshness, SourceStatusResponse, VerifiedDataSource
from fen_routing.transit import (
    BusFareRepository,
    BusPilotDataRepository,
    PublicTransportPilotGraphRepository,
    TrainFareService,
    TrainPilotGraphRepository,
    train_fare_source_metadata,
)


class SourceStatusService:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def status(self) -> SourceStatusResponse:
        now = datetime.now(UTC)
        bus_status = BusPilotDataRepository(self._settings.bus_pilot_data_dir).status()
        bus_fare_status = BusFareRepository(self._settings.bus_fares_data_dir).status()
        train_status = TrainPilotGraphRepository(self._settings.train_pilot_graph_dir).status()
        train_fare_service = TrainFareService.from_settings(self._settings)
        train_fare_status = train_fare_service.status()
        train_fare_provider_statuses = train_fare_service.provider_statuses()
        public_transport_status = PublicTransportPilotGraphRepository(
            self._settings.public_transport_pilot_graph_dir
        ).status()
        osm_graph_present = Path(self._settings.osm_graph_path).is_file()
        return SourceStatusResponse(
            generated_at=now,
            sources=[
                VerifiedDataSource(
                    name="England OSM graph",
                    kind="osm_graph",
                    status="partial" if osm_graph_present else "not_loaded",
                    confidence="LOW" if osm_graph_present else "UNAVAILABLE",
                    freshness=DataFreshness(status="unknown"),
                    warning=(
                        "Local graph file exists; coverage, age, and live loading are unverified."
                        if osm_graph_present else "Configured local base graph file is missing."
                    ),
                ),
                VerifiedDataSource(
                    name="OpenTripPlanner",
                    kind="otp",
                    status="partial",
                    confidence="LOW",
                    freshness=DataFreshness(status="unknown"),
                    warning=(
                        f"Configured GraphQL endpoint: {self._settings.otp_graphql_path}. "
                        "Live availability is not checked by this endpoint."
                    ),
                ),
                VerifiedDataSource(
                    name="Fuel price inputs",
                    kind="fuel_price",
                    status="available",
                    confidence="MEDIUM",
                    freshness=DataFreshness(status="unknown"),
                    warning=(
                        "Fuel pricing supports user supplied, worker configured, and GOV weekly "
                        "average inputs. No live station price feed is configured."
                    ),
                ),
                VerifiedDataSource(
                    name="EV tariff inputs",
                    kind="ev_tariff",
                    status="available",
                    confidence="MEDIUM",
                    freshness=DataFreshness(status="unknown"),
                    warning=(
                        "EV pricing supports user supplied, worker configured, and policy default "
                        "tariffs. Public charger pricing is not configured."
                    ),
                ),
                VerifiedDataSource(
                    name="Bus provider",
                    kind="bus_provider",
                    status=bus_status.status,  # type: ignore[arg-type]
                    confidence="HIGH" if bus_status.loaded else "UNAVAILABLE",
                    freshness=bus_status.freshness,
                    warning=bus_status.warning,
                ),
                VerifiedDataSource(
                    name="BODS bus fares",
                    kind="bus_fares",
                    status=bus_fare_status.status,  # type: ignore[arg-type]
                    confidence="HIGH" if bus_fare_status.loaded else "UNAVAILABLE",
                    freshness=bus_fare_status.freshness,
                    warning=bus_fare_status.warning
                    or f"Validation status: {bus_fare_status.validation_status or 'unknown'}",
                ),
                VerifiedDataSource(
                    name="Train provider",
                    kind="train_provider",
                    status=train_status.status,  # type: ignore[arg-type]
                    confidence="HIGH" if train_status.loaded else "UNAVAILABLE",
                    freshness=train_status.freshness,
                    warning=train_status.warning,
                ),
                train_fare_source_metadata(train_fare_status),
                *[
                    train_fare_source_metadata(provider_status)
                    for provider_status in train_fare_provider_statuses
                ],
                VerifiedDataSource(
                    name="Combined public transport provider",
                    kind="public_transport_provider",
                    status=public_transport_status.status,  # type: ignore[arg-type]
                    confidence="HIGH" if public_transport_status.loaded else "UNAVAILABLE",
                    freshness=public_transport_status.freshness,
                    warning=public_transport_status.warning,
                ),
            ],
        )
