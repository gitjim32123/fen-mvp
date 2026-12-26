from functools import lru_cache

from fen_routing.core.config import Settings
from fen_routing.routing.orchestrator import RouteOrchestrator
from fen_routing.routing.otp_client import OtpClient


@lru_cache
def get_settings() -> Settings:
    return Settings.from_env()


@lru_cache
def get_orchestrator() -> RouteOrchestrator:
    settings = get_settings()
    return RouteOrchestrator(otp_client=OtpClient(settings=settings))
