import os
from dataclasses import dataclass

from dotenv import load_dotenv


@dataclass(frozen=True)
class Settings:
    routing_api_host: str
    routing_api_port: int
    routing_api_base_url: str
    otp_base_url: str
    otp_graphql_path: str
    otp_timeout_seconds: float
    osm_graph_path: str = "otp/data/graph/graph.obj"
    bus_pilot_data_dir: str = "otp/data/bus/pilot"
    bus_fares_data_dir: str = "otp/data/bus/pilot/fares"
    train_otp_base_url: str = "http://127.0.0.1:8082"
    train_otp_graphql_path: str = "/otp/gtfs/v1"
    train_pilot_graph_dir: str = "otp/train-pilot/current"
    national_rail_ojp_enabled: bool = False
    national_rail_ojp_endpoint: str | None = None
    national_rail_ojp_api_key: str | None = None
    rdg_static_fares_enabled: bool = False
    rdg_static_fares_data_dir: str = "otp/data/rail/fares/rdg"
    public_transport_otp_base_url: str = "http://127.0.0.1:8083"
    public_transport_otp_graphql_path: str = "/otp/gtfs/v1"
    public_transport_pilot_graph_dir: str = "otp/public-transport-pilot/current"
    cors_allow_origins: tuple[str, ...] = (
        "http://localhost:8081",
        "http://localhost:8082",
        "http://127.0.0.1:8081",
        "http://127.0.0.1:8082",
        "http://localhost:19006",
        "http://127.0.0.1:19006",
    )
    bus_otp_base_url: str | None = None

    @classmethod
    def from_env(cls) -> "Settings":
        load_dotenv()
        return cls(
            routing_api_host=os.getenv("ROUTING_API_HOST", "127.0.0.1"),
            routing_api_port=int(os.getenv("ROUTING_API_PORT", "8000")),
            routing_api_base_url=os.getenv("ROUTING_API_BASE_URL", "http://127.0.0.1:8000"),
            otp_base_url=os.getenv("OTP_BASE_URL", "http://127.0.0.1:8080").rstrip("/"),
            otp_graphql_path=os.getenv("OTP_GRAPHQL_PATH", "/otp/gtfs/v1"),
            otp_timeout_seconds=float(os.getenv("OTP_TIMEOUT_SECONDS", "30")),
            osm_graph_path=os.getenv("OSM_GRAPH_PATH", "otp/data/graph/graph.obj"),
            bus_pilot_data_dir=os.getenv("BUS_PILOT_DATA_DIR", "otp/data/bus/pilot"),
            bus_otp_base_url=os.getenv("BUS_OTP_BASE_URL"),
            bus_fares_data_dir=os.getenv(
                "BUS_FARES_DATA_DIR", "otp/data/bus/pilot/fares"
            ),
            train_otp_base_url=os.getenv("TRAIN_OTP_BASE_URL", "http://127.0.0.1:8082").rstrip(
                "/"
            ),
            train_otp_graphql_path=os.getenv("TRAIN_OTP_GRAPHQL_PATH", "/otp/gtfs/v1"),
            train_pilot_graph_dir=os.getenv(
                "TRAIN_PILOT_GRAPH_DIR", "otp/train-pilot/current"
            ),
            national_rail_ojp_enabled=_env_bool("NATIONAL_RAIL_OJP_ENABLED", False),
            national_rail_ojp_endpoint=os.getenv("NATIONAL_RAIL_OJP_ENDPOINT"),
            national_rail_ojp_api_key=os.getenv("NATIONAL_RAIL_OJP_API_KEY"),
            rdg_static_fares_enabled=_env_bool("RDG_STATIC_FARES_ENABLED", False),
            rdg_static_fares_data_dir=os.getenv(
                "RDG_STATIC_FARES_DATA_DIR", "otp/data/rail/fares/rdg"
            ),
            public_transport_otp_base_url=os.getenv(
                "PUBLIC_TRANSPORT_OTP_BASE_URL", "http://127.0.0.1:8083"
            ).rstrip("/"),
            public_transport_otp_graphql_path=os.getenv(
                "PUBLIC_TRANSPORT_OTP_GRAPHQL_PATH", "/otp/gtfs/v1"
            ),
            public_transport_pilot_graph_dir=os.getenv(
                "PUBLIC_TRANSPORT_PILOT_GRAPH_DIR", "otp/public-transport-pilot/current"
            ),
            cors_allow_origins=_env_list(
                "CORS_ALLOW_ORIGINS",
                (
                    "http://localhost:8081",
                    "http://localhost:8082",
                    "http://127.0.0.1:8081",
                    "http://127.0.0.1:8082",
                    "http://localhost:19006",
                    "http://127.0.0.1:19006",
                ),
            ),
        )


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _env_list(name: str, default: tuple[str, ...]) -> tuple[str, ...]:
    value = os.getenv(name)
    if value is None:
        return default
    parsed = tuple(item.strip() for item in value.split(",") if item.strip())
    return parsed or default
