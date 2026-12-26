from unittest.mock import Mock, patch

from route_planner_agent.agent import root_agent
from route_planner_agent.tools import (
    analyze_job_profitability,
    match_jobs_for_worker,
    plan_verified_routes,
)


def test_adk_tool_calls_routing_api() -> None:
    mock_response = Mock()
    mock_response.json.return_value = {"routes": []}
    mock_response.raise_for_status.return_value = None

    with patch("httpx.Client") as client_cls:
        client_cls.return_value.__enter__.return_value.post.return_value = mock_response

        result = plan_verified_routes(
            origin_lat=51.5,
            origin_lon=-0.1,
            destination_lat=51.6,
            destination_lon=-0.2,
            travel_time_iso="2026-06-12T09:00:00+01:00",
        )

    assert result == {"routes": []}
    client_cls.return_value.__enter__.return_value.post.assert_called_once()


def test_adk_tool_default_depart_at_payload_keeps_departure_time() -> None:
    mock_response = Mock()
    mock_response.json.return_value = {"routes": []}
    mock_response.raise_for_status.return_value = None

    with patch("httpx.Client") as client_cls:
        post = client_cls.return_value.__enter__.return_value.post
        post.return_value = mock_response

        plan_verified_routes(
            origin_lat=51.5,
            origin_lon=-0.1,
            destination_lat=51.6,
            destination_lon=-0.2,
            travel_time_iso="2026-06-19T16:00:00+01:00",
        )

    payload = post.call_args.kwargs["json"]
    assert payload["time"] == {
        "mode": "depart_at",
        "at": "2026-06-19T16:00:00+01:00",
    }


def test_adk_tool_arrive_by_payload_for_deadline() -> None:
    mock_response = Mock()
    mock_response.json.return_value = {"routes": []}
    mock_response.raise_for_status.return_value = None

    with patch("httpx.Client") as client_cls:
        post = client_cls.return_value.__enter__.return_value.post
        post.return_value = mock_response

        plan_verified_routes(
            origin_lat=51.5,
            origin_lon=-0.1,
            destination_lat=51.6,
            destination_lon=-0.2,
            travel_time_iso="2026-06-19T16:00:00+01:00",
            time_mode="arrive_by",
        )

    payload = post.call_args.kwargs["json"]
    assert payload["time"] == {
        "mode": "arrive_by",
        "at": "2026-06-19T16:00:00+01:00",
    }


def test_adk_wording_distinguishes_departure_from_arrival_deadline() -> None:
    tool_doc = plan_verified_routes.__doc__ or ""
    instruction = root_agent.instruction

    assert "departure time, not an arrival deadline" in instruction
    assert "do not calculate or mention a leave-by time" in instruction
    assert "timezone offset returned by the tool" in instruction
    assert 'time_mode="depart_at"' in tool_doc
    assert 'time_mode="arrive_by"' in tool_doc
    assert "task start time" in tool_doc
    assert "normalized to the timezone" in tool_doc


def test_adk_profitability_tool_calls_profitability_api() -> None:
    mock_response = Mock()
    mock_response.json.return_value = {"status": "available", "recommendation": "accept"}
    mock_response.raise_for_status.return_value = None

    with patch("httpx.Client") as client_cls:
        post = client_cls.return_value.__enter__.return_value.post
        post.return_value = mock_response

        result = analyze_job_profitability(
            worker_lat=53.4172,
            worker_lon=-1.0750,
            job_lat=53.3038,
            job_lon=-1.1246,
            job_starts_at_iso="2026-06-19T17:00:00+01:00",
            job_price_pence=2000,
            task_duration_minutes=30,
            travel_mode="car",
            fuel_type="petrol",
            litres_per_100km=7.0,
            petrol_pence_per_litre=150,
        )

    assert result == {"status": "available", "recommendation": "accept"}
    url = post.call_args.args[0]
    payload = post.call_args.kwargs["json"]
    assert url.endswith("/v1/jobs/profitability/analyze")
    assert payload["job"]["price_pence"] == 2000
    assert payload["job"]["starts_at"] == "2026-06-19T17:00:00+01:00"
    assert payload["travel"]["mode"] == "car"
    assert payload["travel"]["return_journey"] is True
    assert payload["vehicle"]["fuel_type"] == "petrol"
    assert payload["cost_inputs"]["petrol_pence_per_litre"] == 150


def test_adk_profitability_wording_forbids_model_side_calculation() -> None:
    tool_doc = analyze_job_profitability.__doc__ or ""
    instruction = root_agent.instruction

    assert "use analyze_job_profitability" in instruction
    assert "Never calculate route time, distance" in instruction
    assert "effective hourly rate yourself" in instruction
    assert "API, not the agent, calculates route time" in tool_doc
    assert "Do not estimate missing route, cost, earnings, or hourly-rate fields" in tool_doc


def test_adk_match_jobs_tool_calls_matching_api() -> None:
    mock_response = Mock()
    mock_response.json.return_value = {"status": "available", "ranked_jobs": []}
    mock_response.raise_for_status.return_value = None

    jobs_json = """
    [
      {
        "job_id": "job-a",
        "price_pence": 1500,
        "task_duration_minutes": 30,
        "location": {"lat": 53.3038, "lon": -1.1246},
        "starts_at": "2026-06-19T17:00:00+01:00"
      }
    ]
    """

    with patch("httpx.Client") as client_cls:
        post = client_cls.return_value.__enter__.return_value.post
        post.return_value = mock_response

        result = match_jobs_for_worker(
            worker_lat=53.4172,
            worker_lon=-1.0750,
            jobs_json=jobs_json,
            travel_modes_csv="walk,bicycle",
            preferred_modes_csv="walk",
        )

    assert result == {"status": "available", "ranked_jobs": []}
    url = post.call_args.args[0]
    payload = post.call_args.kwargs["json"]
    assert url.endswith("/v1/jobs/match")
    assert payload["jobs"][0]["job_id"] == "job-a"
    assert payload["travel"]["modes"] == ["walk", "bicycle"]
    assert payload["preferences"]["preferred_modes"] == ["walk"]


def test_adk_match_jobs_tool_rejects_invalid_jobs_json() -> None:
    result = match_jobs_for_worker(
        worker_lat=53.4172,
        worker_lon=-1.0750,
        jobs_json="not json",
    )

    assert result["status"] == "unavailable"
    assert result["error"]["code"] == "invalid_jobs_json"


def test_adk_match_jobs_wording_forbids_model_side_ranking() -> None:
    tool_doc = match_jobs_for_worker.__doc__ or ""
    instruction = root_agent.instruction

    assert "use match_jobs_for_worker" in instruction
    assert "Never calculate matching scores" in instruction
    assert "Every job recommendation or ranking must include the tool-returned reason" in instruction
    assert "API, not the agent, calculates route times" in tool_doc
    assert "match scores" in tool_doc
