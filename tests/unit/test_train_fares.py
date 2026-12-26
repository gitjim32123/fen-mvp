from fen_routing.core.config import Settings
from fen_routing.models.route import RouteOption
from fen_routing.transit import (
    NationalRailOjpFareProvider,
    RdgStaticFareProvider,
    TrainFareService,
)


def test_national_rail_ojp_fare_provider_defaults_not_loaded() -> None:
    provider = NationalRailOjpFareProvider(_settings())

    status = provider.status()
    quote = provider.quote_for_route(RouteOption(mode="train", status="available"))

    assert status.status == "not_loaded"
    assert status.loaded is False
    assert quote.status == "not_loaded"
    assert quote.source == "national_rail_ojp"
    assert quote.amount_pence is None


def test_rdg_static_fare_provider_defaults_not_loaded() -> None:
    provider = RdgStaticFareProvider(_settings())

    status = provider.status()
    quote = provider.quote_for_route(RouteOption(mode="train", status="available"))

    assert status.status == "not_loaded"
    assert status.loaded is False
    assert quote.status == "not_loaded"
    assert quote.source == "rdg_static_fares"
    assert quote.amount_pence is None


def test_train_fare_service_returns_not_loaded_without_configured_provider() -> None:
    service = TrainFareService.from_settings(_settings())

    status = service.status()
    quote = service.quote_for_route(RouteOption(mode="train", status="available"))

    assert status.status == "not_loaded"
    assert quote.status == "not_loaded"
    assert quote.reason == "No train fare provider is loaded."


def _settings() -> Settings:
    return Settings(
        routing_api_host="127.0.0.1",
        routing_api_port=8000,
        routing_api_base_url="http://127.0.0.1:8000",
        otp_base_url="http://127.0.0.1:8080",
        otp_graphql_path="/otp/gtfs/v1",
        otp_timeout_seconds=1,
    )
