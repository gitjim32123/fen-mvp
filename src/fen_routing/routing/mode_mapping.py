from fen_routing.models.common import ActiveRouteMode, RouteMode

ACTIVE_MODES: set[RouteMode] = {"walk", "bicycle", "car", "bus", "public_transport", "train"}
PHASE_LATER_MODES: set[RouteMode] = set()

OTP_MODE_MAP: dict[ActiveRouteMode, str] = {
    "walk": "WALK",
    "bicycle": "BICYCLE",
    "car": "CAR",
    "bus": "BUS",
    "public_transport": "BUS",
    "train": "RAIL",
}

TRANSIT_MODES: set[ActiveRouteMode] = {"bus", "public_transport", "train"}
BUS_TRANSIT_MODES: set[ActiveRouteMode] = {"bus"}
TRAIN_TRANSIT_MODES: set[ActiveRouteMode] = {"train"}
PUBLIC_TRANSPORT_MODES: set[ActiveRouteMode] = {"public_transport"}


def is_active_mode(mode: RouteMode) -> bool:
    return mode in ACTIVE_MODES
