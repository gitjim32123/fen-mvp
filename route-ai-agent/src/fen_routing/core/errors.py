class RoutingError(Exception):
    """Base class for deterministic routing failures."""


class UnsupportedModeError(RoutingError):
    """Raised when a requested mode is outside the current phase."""


class OtpUnavailableError(RoutingError):
    """Raised when OTP cannot be reached."""


class OtpResponseError(RoutingError):
    """Raised when OTP returns an error or an unexpected response shape."""


class NoRouteFoundError(RoutingError):
    """Raised when OTP responds successfully but has no route."""
