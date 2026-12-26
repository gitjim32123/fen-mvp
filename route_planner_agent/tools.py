import json
from typing import Any

import httpx

from fen_routing.core.config import Settings


def plan_verified_routes(
    origin_lat: float,
    origin_lon: float,
    destination_lat: float,
    destination_lon: float,
    travel_time_iso: str,
    time_mode: str = "depart_at",
    modes_csv: str = "walk,bicycle,car",
    fuel_type: str | None = None,
    litres_per_100km: float | None = None,
    kwh_per_100km: float | None = None,
    petrol_pence_per_litre: float | None = None,
    diesel_pence_per_litre: float | None = None,
    ev_pence_per_kwh: float | None = None,
) -> dict[str, Any]:
    """Call the Routing Intelligence API for deterministic route results.

    Time semantics:
    - Use time_mode="depart_at" when travel_time_iso is the user's departure time. Do not
      describe this as a deadline and do not calculate a leave-by time from it.
    - Use time_mode="arrive_by" when travel_time_iso is an arrival deadline or task start time.
      In this case, route start_time/leave_by_time is the latest verified departure returned by
      OTP for arriving by that deadline.
    - Returned route start, end, arrival, and leave-by timestamps are normalized to the timezone
      offset in travel_time_iso. Present those returned local-offset times to the user.

    The tool does not estimate route times. If the API or OTP cannot route, it returns the
    structured failure from the service.
    """
    settings = Settings.from_env()
    modes = [mode.strip() for mode in modes_csv.split(",") if mode.strip()]
    payload: dict[str, Any] = {
        "origin": {"lat": origin_lat, "lon": origin_lon},
        "destination": {"lat": destination_lat, "lon": destination_lon},
        "time": {"mode": time_mode, "at": travel_time_iso},
        "modes": modes,
    }

    if fuel_type:
        payload["vehicle"] = {
            "fuel_type": fuel_type,
            "litres_per_100km": litres_per_100km,
            "kwh_per_100km": kwh_per_100km,
        }
    if any(
        value is not None
        for value in [petrol_pence_per_litre, diesel_pence_per_litre, ev_pence_per_kwh]
    ):
        payload["cost_inputs"] = {
            "petrol_pence_per_litre": petrol_pence_per_litre,
            "diesel_pence_per_litre": diesel_pence_per_litre,
            "ev_pence_per_kwh": ev_pence_per_kwh,
        }

    try:
        with httpx.Client(timeout=30) as client:
            response = client.post(
                f"{settings.routing_api_base_url.rstrip('/')}/v1/routes/plan",
                json=payload,
            )
            response.raise_for_status()
            return response.json()
    except httpx.HTTPError as exc:
        return {
            "status": "failed",
            "error": {
                "code": "routing_api_unavailable",
                "message": f"Routing Intelligence API call failed: {exc}",
            },
        }


def analyze_job_profitability(
    worker_lat: float,
    worker_lon: float,
    job_lat: float,
    job_lon: float,
    job_starts_at_iso: str,
    job_price_pence: int,
    task_duration_minutes: int,
    travel_mode: str = "car",
    return_journey: bool = True,
    buffer_minutes: int = 0,
    availability_starts_at_iso: str | None = None,
    availability_ends_at_iso: str | None = None,
    fuel_type: str | None = None,
    litres_per_100km: float | None = None,
    kwh_per_100km: float | None = None,
    petrol_pence_per_litre: float | None = None,
    diesel_pence_per_litre: float | None = None,
    ev_pence_per_kwh: float | None = None,
    minimum_hourly_rate_pence: int | None = None,
    borderline_hourly_rate_pence: int | None = None,
    max_travel_cost_ratio: float | None = None,
) -> dict[str, Any]:
    """Call the Routing Intelligence API for deterministic job profitability analysis.

    The API, not the agent, calculates route time, distance, travel cost, net earnings, total
    time commitment, and effective hourly rate. Job price is gross income. Net earnings are job
    price minus verified travel costs. Effective hourly rate is net earnings divided by total
    time commitment.

    Do not estimate missing route, cost, earnings, or hourly-rate fields. If the API returns
    partial or unavailable, present that status and reason to the user.
    """
    settings = Settings.from_env()
    payload: dict[str, Any] = {
        "job": {
            "price_pence": job_price_pence,
            "task_duration_minutes": task_duration_minutes,
            "location": {"lat": job_lat, "lon": job_lon},
            "starts_at": job_starts_at_iso,
        },
        "worker": {
            "current_location": {"lat": worker_lat, "lon": worker_lon},
        },
        "travel": {
            "mode": travel_mode,
            "return_journey": return_journey,
            "buffer_minutes": buffer_minutes,
        },
    }

    availability = {
        "starts_at": availability_starts_at_iso,
        "ends_at": availability_ends_at_iso,
    }
    if any(value is not None for value in availability.values()):
        payload["worker"]["availability"] = availability

    if fuel_type:
        payload["vehicle"] = {
            "fuel_type": fuel_type,
            "litres_per_100km": litres_per_100km,
            "kwh_per_100km": kwh_per_100km,
        }
    if any(
        value is not None
        for value in [petrol_pence_per_litre, diesel_pence_per_litre, ev_pence_per_kwh]
    ):
        payload["cost_inputs"] = {
            "petrol_pence_per_litre": petrol_pence_per_litre,
            "diesel_pence_per_litre": diesel_pence_per_litre,
            "ev_pence_per_kwh": ev_pence_per_kwh,
        }

    policy: dict[str, Any] = {}
    if minimum_hourly_rate_pence is not None:
        policy["minimum_hourly_rate_pence"] = minimum_hourly_rate_pence
    if borderline_hourly_rate_pence is not None:
        policy["borderline_hourly_rate_pence"] = borderline_hourly_rate_pence
    if max_travel_cost_ratio is not None:
        policy["max_travel_cost_ratio"] = max_travel_cost_ratio
    if policy:
        payload["policy"] = policy

    try:
        with httpx.Client(timeout=30) as client:
            response = client.post(
                f"{settings.routing_api_base_url.rstrip('/')}/v1/jobs/profitability/analyze",
                json=payload,
            )
            response.raise_for_status()
            return response.json()
    except httpx.HTTPError as exc:
        return {
            "status": "unavailable",
            "recommendation": "unavailable",
            "error": {
                "code": "routing_api_unavailable",
                "message": f"Routing Intelligence API call failed: {exc}",
            },
        }


def match_jobs_for_worker(
    worker_lat: float,
    worker_lon: float,
    jobs_json: str,
    travel_modes_csv: str = "walk,bicycle,car",
    return_journey: bool = True,
    buffer_minutes: int = 0,
    availability_starts_at_iso: str | None = None,
    availability_ends_at_iso: str | None = None,
    preferred_modes_csv: str = "",
    avoid_modes_csv: str = "",
    fuel_type: str | None = None,
    litres_per_100km: float | None = None,
    kwh_per_100km: float | None = None,
    petrol_pence_per_litre: float | None = None,
    diesel_pence_per_litre: float | None = None,
    ev_pence_per_kwh: float | None = None,
    minimum_hourly_rate_pence: int | None = None,
    borderline_hourly_rate_pence: int | None = None,
    max_travel_cost_ratio: float | None = None,
) -> dict[str, Any]:
    """Call the Routing Intelligence API to rank jobs by deterministic matching score.

    The API, not the agent, calculates route times, route distances, route costs, profitability,
    effective hourly rate, and match scores. The agent must present returned rankings, scores,
    recommendations, and reasons without inventing missing values.

    jobs_json must be a JSON array of candidate jobs with job_id, price_pence,
    task_duration_minutes, location, and starts_at.
    """
    settings = Settings.from_env()
    try:
        jobs = json.loads(jobs_json)
    except json.JSONDecodeError as exc:
        return {
            "status": "unavailable",
            "error": {
                "code": "invalid_jobs_json",
                "message": f"jobs_json must be valid JSON: {exc}",
            },
        }

    payload: dict[str, Any] = {
        "worker": {
            "current_location": {"lat": worker_lat, "lon": worker_lon},
        },
        "jobs": jobs,
        "travel": {
            "modes": _csv_values(travel_modes_csv),
            "return_journey": return_journey,
            "buffer_minutes": buffer_minutes,
        },
        "preferences": {
            "preferred_modes": _csv_values(preferred_modes_csv),
            "avoid_modes": _csv_values(avoid_modes_csv),
        },
    }

    availability = {
        "starts_at": availability_starts_at_iso,
        "ends_at": availability_ends_at_iso,
    }
    if any(value is not None for value in availability.values()):
        payload["worker"]["availability"] = availability

    if fuel_type:
        payload["vehicle"] = {
            "fuel_type": fuel_type,
            "litres_per_100km": litres_per_100km,
            "kwh_per_100km": kwh_per_100km,
        }
    if any(
        value is not None
        for value in [petrol_pence_per_litre, diesel_pence_per_litre, ev_pence_per_kwh]
    ):
        payload["cost_inputs"] = {
            "petrol_pence_per_litre": petrol_pence_per_litre,
            "diesel_pence_per_litre": diesel_pence_per_litre,
            "ev_pence_per_kwh": ev_pence_per_kwh,
        }

    policy: dict[str, Any] = {}
    if minimum_hourly_rate_pence is not None:
        policy["minimum_hourly_rate_pence"] = minimum_hourly_rate_pence
    if borderline_hourly_rate_pence is not None:
        policy["borderline_hourly_rate_pence"] = borderline_hourly_rate_pence
    if max_travel_cost_ratio is not None:
        policy["max_travel_cost_ratio"] = max_travel_cost_ratio
    if policy:
        payload["policy"] = policy

    try:
        with httpx.Client(timeout=30) as client:
            response = client.post(
                f"{settings.routing_api_base_url.rstrip('/')}/v1/jobs/match",
                json=payload,
            )
            response.raise_for_status()
            return response.json()
    except httpx.HTTPError as exc:
        return {
            "status": "unavailable",
            "error": {
                "code": "routing_api_unavailable",
                "message": f"Routing Intelligence API call failed: {exc}",
            },
        }


def _csv_values(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]
