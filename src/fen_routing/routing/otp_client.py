from datetime import datetime, timedelta
from typing import Any, cast

import httpx

from fen_routing.core.config import Settings
from fen_routing.core.errors import NoRouteFoundError, OtpResponseError, OtpUnavailableError
from fen_routing.models.common import ActiveRouteMode, Coordinate, ProviderMetadata, TimeSpec
from fen_routing.models.route import RouteLeg, RouteOption
from fen_routing.models.sources import DataFreshness, VerifiedDataSource
from fen_routing.routing.mode_mapping import OTP_MODE_MAP, TRANSIT_MODES


class OtpClient:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @property
    def graphql_url(self) -> str:
        return f"{self._settings.otp_base_url}{self._settings.otp_graphql_path}"

    def graphql_url_for_mode(self, mode: ActiveRouteMode) -> str:
        if mode == "bus" and self._settings.bus_otp_base_url:
            return (
                f"{self._settings.bus_otp_base_url.rstrip('/')}"
                f"{self._settings.otp_graphql_path}"
            )
        if mode == "public_transport":
            return (
                f"{self._settings.public_transport_otp_base_url}"
                f"{self._settings.public_transport_otp_graphql_path}"
            )
        if mode == "train":
            return f"{self._settings.train_otp_base_url}{self._settings.train_otp_graphql_path}"
        return self.graphql_url

    @property
    def settings(self) -> Settings:
        return self._settings

    async def plan_route(
        self,
        *,
        mode: ActiveRouteMode,
        origin: Coordinate,
        destination: Coordinate,
        time: TimeSpec,
    ) -> RouteOption:
        payload = self._build_payload(mode, origin, destination, time)
        try:
            async with httpx.AsyncClient(timeout=self._settings.otp_timeout_seconds) as client:
                response = await client.post(self.graphql_url_for_mode(mode), json=payload)
                response.raise_for_status()
        except httpx.HTTPError as exc:
            raise OtpUnavailableError(f"OTP request failed: {exc}") from exc

        try:
            body = response.json()
        except ValueError as exc:
            raise OtpResponseError("OTP returned non-JSON response.") from exc

        if body.get("errors"):
            raise OtpResponseError(f"OTP GraphQL error: {body['errors']}")

        return self._parse_plan_response(mode, time, body)

    def _build_payload(
        self,
        mode: ActiveRouteMode,
        origin: Coordinate,
        destination: Coordinate,
        time: TimeSpec,
    ) -> dict[str, Any]:
        query = """
        query PlanRoute(
          $origin: PlanLabeledLocationInput!,
          $destination: PlanLabeledLocationInput!,
          $dateTime: PlanDateTimeInput,
          $modes: PlanModesInput
        ) {
          planConnection(
            origin: $origin,
            destination: $destination,
            dateTime: $dateTime,
            modes: $modes,
            first: 1
          ) {
            routingErrors {
              code
              description
              inputField
            }
            edges {
              node {
                start
                end
                duration
                walkDistance
                legs {
                  mode
                  distance
                  duration
                  start {
                    scheduledTime
                  }
                  end {
                    scheduledTime
                  }
                  legGeometry {
                    points
                  }
                  route {
                    gtfsId
                    shortName
                    longName
                    agency {
                      name
                    }
                  }
                  trip {
                    gtfsId
                    serviceId
                  }
                  from {
                    stop {
                      gtfsId
                      name
                    }
                  }
                  to {
                    stop {
                      gtfsId
                      name
                    }
                  }
                }
              }
            }
          }
        }
        """
        at = time.at
        return {
            "query": query,
            "operationName": "PlanRoute",
            "variables": {
                "origin": {
                    "location": {
                        "coordinate": {"latitude": origin.lat, "longitude": origin.lon}
                    }
                },
                "destination": {
                    "location": {
                        "coordinate": {"latitude": destination.lat, "longitude": destination.lon}
                    }
                },
                "dateTime": {
                    (
                        "latestArrival" if time.mode == "arrive_by" else "earliestDeparture"
                    ): at.replace(microsecond=0).isoformat()
                },
                "modes": self._otp_modes(mode),
            },
        }

    def _otp_modes(self, mode: ActiveRouteMode) -> dict[str, Any]:
        if mode in TRANSIT_MODES:
            return {
                "transitOnly": True,
                "transit": {
                    "access": ["WALK"],
                    "egress": ["WALK"],
                    "transfer": ["WALK"],
                    "transit": [{"mode": otp_mode} for otp_mode in self._transit_modes(mode)],
                },
            }
        return {"direct": [OTP_MODE_MAP[mode]], "directOnly": True}

    def _transit_modes(self, mode: ActiveRouteMode) -> list[str]:
        if mode == "public_transport":
            return ["BUS", "RAIL"]
        return [OTP_MODE_MAP[mode]]

    def _parse_plan_response(
        self, mode: ActiveRouteMode, time: TimeSpec, body: dict[str, Any]
    ) -> RouteOption:
        plan = body.get("data", {}).get("planConnection")
        if not plan:
            raise OtpResponseError("OTP response did not include a planConnection object.")

        edges = plan.get("edges") or []
        if not edges:
            errors = plan.get("routingErrors") or []
            if errors:
                raise NoRouteFoundError(f"OTP returned no itineraries: {errors}")
            raise NoRouteFoundError("OTP returned no itineraries for this mode.")

        itinerary = edges[0].get("node")
        if not itinerary:
            raise OtpResponseError("OTP planConnection edge did not include an itinerary node.")
        legs = [self._parse_leg(leg, time.at) for leg in itinerary.get("legs", [])]
        distance = sum((leg.distance_meters or 0) for leg in legs) or itinerary.get("walkDistance")

        start_time = self._parse_otp_time(itinerary.get("start"), time.at)
        end_time = self._parse_otp_time(itinerary.get("end"), time.at)
        duration = itinerary.get("duration")

        if time.mode == "depart_at":
            start_time = time.at.replace(microsecond=0)
            if mode in TRANSIT_MODES and end_time is not None:
                # Include waiting for the first service, not only time aboard the itinerary.
                duration = (end_time - start_time).total_seconds()
                if duration < 0:
                    raise OtpResponseError("OTP transit arrival precedes the requested departure.")
            computed_arrival = self._arrival_from_duration(start_time, duration)
            if computed_arrival and (
                end_time is None
                or self._is_before(end_time, start_time)
                or self._is_before(end_time, computed_arrival)
            ):
                end_time = computed_arrival

        return RouteOption(
            mode=mode,
            status="available",
            distance_meters=distance,
            duration_seconds=duration,
            start_time=start_time,
            end_time=end_time,
            leave_by_time=start_time if time.mode == "arrive_by" else None,
            arrival_estimate=end_time,
            legs=legs,
            provider=ProviderMetadata(
                routing_engine="opentripplanner",
                otp_version="2.9.0",
                data_scope=self._data_scope(mode),
                endpoint=self.graphql_url_for_mode(mode),
            ),
            source_metadata=[
                VerifiedDataSource(
                    name="OpenTripPlanner route",
                    kind="route",
                    status="available",
                    confidence="HIGH",
                    freshness=DataFreshness(status="fresh"),
                    warning="Route time and distance are verified by OTP.",
                )
            ],
            confidence="HIGH",
        )

    def _data_scope(self, mode: ActiveRouteMode) -> str:
        if mode == "public_transport":
            return "combined_bus_train_pilot"
        if mode == "train":
            return "network_rail_train_pilot"
        return "osm_only"

    def _parse_leg(self, leg: dict[str, Any], request_time: datetime) -> RouteLeg:
        geometry = None
        if isinstance(leg.get("legGeometry"), dict):
            geometry = leg["legGeometry"].get("points")
        return RouteLeg(
            mode=str(leg.get("mode", "UNKNOWN")),
            distance_meters=leg.get("distance"),
            duration_seconds=leg.get("duration"),
            start_time=self._parse_otp_time(self._leg_scheduled_time(leg.get("start")), request_time),
            end_time=self._parse_otp_time(self._leg_scheduled_time(leg.get("end")), request_time),
            geometry=geometry,
            route_id=self._route_value(leg, "gtfsId"),
            route_short_name=self._route_value(leg, "shortName"),
            route_long_name=self._route_value(leg, "longName"),
            operator=self._agency_name(leg),
            trip_id=self._trip_value(leg, "gtfsId"),
            service_id=self._trip_value(leg, "serviceId"),
            from_stop_id=self._stop_value(leg, "from", "gtfsId"),
            from_stop_name=self._stop_value(leg, "from", "name"),
            to_stop_id=self._stop_value(leg, "to", "gtfsId"),
            to_stop_name=self._stop_value(leg, "to", "name"),
            realtime_status="not_included" if leg.get("mode") in {"BUS", "RAIL"} else None,
        )

    def _route_value(self, leg: dict[str, Any], key: str) -> str | None:
        route = leg.get("route")
        if isinstance(route, dict):
            value = route.get(key)
            return str(value) if value is not None else None
        return None

    def _agency_name(self, leg: dict[str, Any]) -> str | None:
        route = leg.get("route")
        if isinstance(route, dict) and isinstance(route.get("agency"), dict):
            value = route["agency"].get("name")
            return str(value) if value is not None else None
        return None

    def _trip_value(self, leg: dict[str, Any], key: str) -> str | None:
        trip = leg.get("trip")
        if isinstance(trip, dict):
            value = trip.get(key)
            return str(value) if value is not None else None
        return None

    def _stop_value(self, leg: dict[str, Any], place_key: str, stop_key: str) -> str | None:
        place = leg.get(place_key)
        if isinstance(place, dict) and isinstance(place.get("stop"), dict):
            value = place["stop"].get(stop_key)
            return str(value) if value is not None else None
        return None

    def _leg_scheduled_time(self, value: Any) -> Any:
        if isinstance(value, dict):
            return value.get("scheduledTime")
        return value

    def _arrival_from_duration(self, start_time: datetime, duration: Any) -> datetime | None:
        if isinstance(duration, (int, float)):
            return start_time + timedelta(seconds=duration)
        return None

    def _is_before(self, left: datetime, right: datetime) -> bool:
        try:
            return left < right
        except TypeError:
            return left.replace(tzinfo=None) < right.replace(tzinfo=None)

    def _parse_otp_time(self, value: Any, request_time: datetime | None = None) -> datetime | None:
        if value is None:
            return None
        if isinstance(value, (int, float)):
            timestamp = value / 1000 if value > 10_000_000_000 else value
            parsed = datetime.fromtimestamp(timestamp).astimezone()
            return self._to_request_timezone(parsed, request_time)
        if isinstance(value, str):
            normalized = value.replace("Z", "+00:00")
            parsed = datetime.fromisoformat(normalized)
            return self._to_request_timezone(parsed, request_time)
        return cast(datetime | None, None)

    def _to_request_timezone(
        self, parsed: datetime, request_time: datetime | None
    ) -> datetime:
        if request_time is None or request_time.tzinfo is None:
            return parsed
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=request_time.tzinfo)
        return parsed.astimezone(request_time.tzinfo)
