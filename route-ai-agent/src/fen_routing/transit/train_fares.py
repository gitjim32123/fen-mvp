from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path

from fen_routing.core.config import Settings
from fen_routing.models.cost import TrainFareQuote, TrainFareSource
from fen_routing.models.route import RouteOption
from fen_routing.models.sources import DataFreshness, VerifiedDataSource


@dataclass(frozen=True)
class TrainFareProviderStatus:
    loaded: bool
    status: str
    source: str
    name: str
    freshness: DataFreshness
    warning: str | None = None


class TrainFareProvider(ABC):
    @abstractmethod
    def status(self) -> TrainFareProviderStatus:
        raise NotImplementedError

    @abstractmethod
    def quote_for_route(self, route: RouteOption) -> TrainFareQuote:
        raise NotImplementedError


class NationalRailOjpFareProvider(TrainFareProvider):
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def status(self) -> TrainFareProviderStatus:
        if self._settings.national_rail_ojp_enabled and self._settings.national_rail_ojp_api_key:
            return TrainFareProviderStatus(
                loaded=False,
                status="not_loaded",
                source="national_rail_ojp",
                name="National Rail OJP fares",
                freshness=DataFreshness(status="not_loaded"),
                warning="National Rail OJP fare provider is configured but live calls are not implemented in Phase 5G-A.",
            )
        return TrainFareProviderStatus(
            loaded=False,
            status="not_loaded",
            source="national_rail_ojp",
            name="National Rail OJP fares",
            freshness=DataFreshness(status="not_loaded"),
            warning="National Rail OJP fare provider is not configured.",
        )

    def quote_for_route(self, route: RouteOption) -> TrainFareQuote:
        status = self.status()
        return _not_loaded_quote(
            source="national_rail_ojp",
            name=status.name,
            reason=status.warning or "National Rail OJP fare provider is not loaded.",
            endpoint=self._settings.national_rail_ojp_endpoint,
        )


class RdgStaticFareProvider(TrainFareProvider):
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def status(self) -> TrainFareProviderStatus:
        data_dir = Path(self._settings.rdg_static_fares_data_dir)
        if self._settings.rdg_static_fares_enabled and data_dir.exists():
            return TrainFareProviderStatus(
                loaded=False,
                status="not_loaded",
                source="rdg_static_fares",
                name="RDG static fares",
                freshness=DataFreshness(status="not_loaded"),
                warning="RDG static fare provider is configured but ingestion is not implemented in Phase 5G-A.",
            )
        return TrainFareProviderStatus(
            loaded=False,
            status="not_loaded",
            source="rdg_static_fares",
            name="RDG static fares",
            freshness=DataFreshness(status="not_loaded"),
            warning="RDG static fare data is not configured.",
        )

    def quote_for_route(self, route: RouteOption) -> TrainFareQuote:
        status = self.status()
        return _not_loaded_quote(
            source="rdg_static_fares",
            name=status.name,
            reason=status.warning or "RDG static fare provider is not loaded.",
            dataset_path=self._settings.rdg_static_fares_data_dir,
        )


class TrainFareService:
    def __init__(self, providers: list[TrainFareProvider]) -> None:
        self._providers = providers

    @classmethod
    def from_settings(cls, settings: Settings) -> "TrainFareService":
        return cls(
            [
                NationalRailOjpFareProvider(settings),
                RdgStaticFareProvider(settings),
            ]
        )

    def provider_statuses(self) -> list[TrainFareProviderStatus]:
        return [provider.status() for provider in self._providers]

    def status(self) -> TrainFareProviderStatus:
        statuses = self.provider_statuses()
        if any(status.loaded for status in statuses):
            return TrainFareProviderStatus(
                loaded=True,
                status="available",
                source="train_fares",
                name="Train fares",
                freshness=DataFreshness(status="fresh"),
                warning=None,
            )
        return TrainFareProviderStatus(
            loaded=False,
            status="not_loaded",
            source="train_fares",
            name="Train fares",
            freshness=DataFreshness(status="not_loaded"),
            warning="No train fare provider is loaded.",
        )

    def quote_for_route(self, route: RouteOption) -> TrainFareQuote:
        status = self.status()
        if not status.loaded:
            return _not_loaded_quote(
                source="train_fares",
                name="Train fares",
                reason=status.warning or "Train fare provider is not loaded.",
            )
        return _not_loaded_quote(
            source="train_fares",
            name="Train fares",
            reason="Train fare lookup is not implemented in Phase 5G-A.",
        )


def train_fare_source_metadata(status: TrainFareProviderStatus) -> VerifiedDataSource:
    return VerifiedDataSource(
        name=status.name,
        kind=status.source,  # type: ignore[arg-type]
        status=status.status,  # type: ignore[arg-type]
        confidence="HIGH" if status.loaded else "UNAVAILABLE",
        freshness=status.freshness,
        warning=status.warning,
    )


def _not_loaded_quote(
    *,
    source: str,
    name: str,
    reason: str,
    endpoint: str | None = None,
    dataset_path: str | None = None,
) -> TrainFareQuote:
    freshness = DataFreshness(status="not_loaded")
    return TrainFareQuote(
        status="not_loaded",
        confidence="UNAVAILABLE",
        source=source,
        reason=reason,
        warning=reason,
        freshness=freshness,
        fare_source=TrainFareSource(
            source=source,
            name=name,
            configured=False,
            endpoint=endpoint,
            dataset_path=dataset_path,
        ),
        source_metadata=[
            VerifiedDataSource(
                name=name,
                kind=source,  # type: ignore[arg-type]
                status="not_loaded",
                confidence="UNAVAILABLE",
                freshness=freshness,
                warning=reason,
            )
        ],
    )
