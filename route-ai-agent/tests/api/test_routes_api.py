from datetime import UTC, datetime

from fastapi.testclient import TestClient

from apps.api.dependencies import get_orchestrator, get_settings
from apps.api.main import create_app
from fen_routing.core.config import Settings
from fen_routing.models.cost import FareQuote, RouteCost
from fen_routing.models.recommendation import Recommendation, RecommendationSet
from fen_routing.models.route import RouteOption, RoutePlanResponse
from fen_routing.models.sources import DataFreshness, VerifiedDataSource


class FakeOrchestrator:
    def __init__(self) -> None:
        self.calls = 0

    async def plan_routes(self, request):  # type: ignore[no-untyped-def]
        self.calls += 1
        cost_amount = 100 if request.modes[0] == "car" else 0
        return RoutePlanResponse(
            routes=[
                RouteOption(
                    mode=request.modes[0],
                    status="available",
                    distance_meters=1000,
                    duration_seconds=600,
                    start_time=request.time.at,
                    end_time=request.time.at,
                    leave_by_time=request.time.at if request.time.mode == "arrive_by" else None,
                    arrival_estimate=request.time.at,
                    cost=RouteCost(
                        status="available",
                        amount_pence=cost_amount,
                        explanation="Fake route cost.",
                        pricing_source="user_supplied" if request.modes[0] == "car" else "not_applicable",
                        confidence="HIGH",
                        freshness=DataFreshness(status="fresh"),
                    ),
                    fare=(
                        FareQuote(
                            status="available",
                            amount_pence=250,
                            source="bods_fares",
                            confidence="HIGH",
                        )
                        if request.modes[0] == "bus"
                        else FareQuote(
                            status="not_loaded",
                            source="train_fares",
                            reason="No train fare provider is loaded.",
                        )
                        if request.modes[0] == "train"
                        else None
                    ),
                    source_metadata=[
                        VerifiedDataSource(
                            name="Fake OTP route",
                            kind="route",
                            status="available",
                            confidence="HIGH",
                            freshness=DataFreshness(status="fresh"),
                        ),
                        VerifiedDataSource(
                            name="Fake pricing",
                            kind="pricing",
                            status="available",
                            confidence="HIGH",
                            freshness=DataFreshness(status="fresh"),
                        ),
                    ],
                    confidence="HIGH",
                )
            ],
            recommendations=RecommendationSet(
                cheapest=Recommendation(
                    kind="cheapest",
                    status="unavailable",
                    reason="No cost in fake response.",
                ),
                fastest=Recommendation(
                    kind="fastest",
                    status="available",
                    route_id="fake",
                    reason="Fake fastest.",
                ),
                best_value=Recommendation(
                    kind="best_value",
                    status="unavailable",
                    reason="No cost in fake response.",
                ),
            ),
            provider={"routing_engine": "opentripplanner", "data_scope": "osm_only"},
            source_metadata=[
                VerifiedDataSource(
                    name="Fake OTP route",
                    kind="route",
                    status="available",
                    confidence="HIGH",
                    freshness=DataFreshness(status="fresh"),
                )
            ],
            confidence="HIGH",
        )


def test_health() -> None:
    app = create_app()
    client = TestClient(app)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_cors_preflight_allows_fen_localhost_origin() -> None:
    app = create_app()
    client = TestClient(app)

    response = client.options(
        "/v1/routes/plan",
        headers={
            "Origin": "http://localhost:8082",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type,Authorization,apikey,x-client-info",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:8082"
    assert "POST" in response.headers["access-control-allow-methods"]
    assert "OPTIONS" in response.headers["access-control-allow-methods"]


def test_cors_origins_can_be_configured_from_env(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", "http://example.local:3000")

    app = create_app()
    client = TestClient(app)

    response = client.options(
        "/v1/routes/plan",
        headers={
            "Origin": "http://example.local:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://example.local:3000"


def test_capabilities_public_transport_and_train_are_active() -> None:
    app = create_app()
    client = TestClient(app)

    response = client.get("/v1/capabilities")

    assert response.status_code == 200
    modes = {item["mode"]: item["status"] for item in response.json()["modes"]}
    assert modes["walk"] == "active"
    assert modes["bus"] == "active"
    assert modes["public_transport"] == "active"
    assert modes["train"] == "active"


def test_data_sources_status_reports_bus_feed_state_and_planned_train(tmp_path) -> None:  # type: ignore[no-untyped-def]
    app = create_app()
    app.dependency_overrides[get_settings] = lambda: Settings(
        routing_api_host="127.0.0.1",
        routing_api_port=8000,
        routing_api_base_url="http://127.0.0.1:8000",
        otp_base_url="http://127.0.0.1:8080",
        otp_graphql_path="/otp/gtfs/v1",
        otp_timeout_seconds=1,
        bus_pilot_data_dir=str(tmp_path),
        bus_fares_data_dir=str(tmp_path / "missing-fares"),
        train_pilot_graph_dir=str(tmp_path / "missing-train"),
        public_transport_pilot_graph_dir=str(tmp_path / "missing-public-transport"),
    )
    client = TestClient(app)

    response = client.get("/v1/data-sources/status")

    assert response.status_code == 200
    sources = {source["kind"]: source for source in response.json()["sources"]}
    assert sources["osm_graph"]["status"] in {"partial", "not_loaded"}
    assert sources["otp"]["status"] == "partial"
    assert sources["otp"]["confidence"] == "LOW"
    assert sources["fuel_price"]["status"] == "available"
    assert sources["ev_tariff"]["status"] == "available"
    assert sources["bus_provider"]["status"] == "not_loaded"
    assert sources["bus_fares"]["status"] == "not_loaded"
    assert sources["train_provider"]["status"] == "not_loaded"
    assert sources["public_transport_provider"]["status"] == "not_loaded"


def test_plan_route_endpoint_uses_orchestrator_override() -> None:
    app = create_app()
    app.dependency_overrides[get_orchestrator] = lambda: FakeOrchestrator()
    client = TestClient(app)

    response = client.post(
        "/v1/routes/plan",
        json={
            "origin": {"lat": 51.5, "lon": -0.1},
            "destination": {"lat": 51.6, "lon": -0.2},
            "time": {"mode": "depart_at", "at": datetime.now(UTC).isoformat()},
            "modes": ["walk"],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["routes"][0]["status"] == "available"
    assert body["routes"][0]["confidence"] == "HIGH"
    assert body["routes"][0]["source_metadata"]


def test_plan_route_endpoint_accepts_train_mode() -> None:
    app = create_app()
    app.dependency_overrides[get_orchestrator] = lambda: FakeOrchestrator()
    client = TestClient(app)

    response = client.post(
        "/v1/routes/plan",
        json={
            "origin": {"lat": 51.532, "lon": -0.1233},
            "destination": {"lat": 53.7911, "lon": -1.7496},
            "time": {"mode": "depart_at", "at": datetime.now(UTC).isoformat()},
            "modes": ["train"],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["routes"][0]["mode"] == "train"
    assert body["routes"][0]["status"] == "available"


def test_plan_route_endpoint_serializes_train_fare_not_loaded() -> None:
    app = create_app()
    app.dependency_overrides[get_orchestrator] = lambda: FakeOrchestrator()
    client = TestClient(app)

    response = client.post(
        "/v1/routes/plan",
        json={
            "origin": {"lat": 51.532, "lon": -0.1233},
            "destination": {"lat": 53.7911, "lon": -1.7496},
            "time": {"mode": "depart_at", "at": datetime.now(UTC).isoformat()},
            "modes": ["train"],
        },
    )

    assert response.status_code == 200
    fare = response.json()["routes"][0]["fare"]
    assert fare["status"] == "not_loaded"
    assert fare["source"] == "train_fares"
    assert fare["amount_pence"] is None
    assert fare["reason"] == "No train fare provider is loaded."


def test_plan_route_endpoint_accepts_public_transport_mode() -> None:
    app = create_app()
    app.dependency_overrides[get_orchestrator] = lambda: FakeOrchestrator()
    client = TestClient(app)

    response = client.post(
        "/v1/routes/plan",
        json={
            "origin": {"lat": 53.4172, "lon": -1.0750},
            "destination": {"lat": 53.3038, "lon": -1.1246},
            "time": {"mode": "depart_at", "at": datetime.now(UTC).isoformat()},
            "modes": ["public_transport"],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["routes"][0]["mode"] == "public_transport"
    assert body["routes"][0]["status"] == "available"


def test_plan_route_endpoint_serializes_verified_bus_fare() -> None:
    app = create_app()
    app.dependency_overrides[get_orchestrator] = lambda: FakeOrchestrator()
    client = TestClient(app)

    response = client.post(
        "/v1/routes/plan",
        json={
            "origin": {"lat": 53.4172, "lon": -1.0750},
            "destination": {"lat": 53.3038, "lon": -1.1246},
            "time": {"mode": "depart_at", "at": datetime.now(UTC).isoformat()},
            "modes": ["bus"],
        },
    )

    assert response.status_code == 200
    fare = response.json()["routes"][0]["fare"]
    assert fare["status"] == "available"
    assert fare["amount_pence"] == 250
    assert fare["source"] == "bods_fares"
    assert fare["confidence"] == "HIGH"


def test_plan_route_endpoint_serializes_unavailable_bus_fare_reason() -> None:
    class UnavailableFareOrchestrator(FakeOrchestrator):
        async def plan_routes(self, request):  # type: ignore[no-untyped-def]
            response = await super().plan_routes(request)
            response.routes[0].fare = FareQuote(
                status="unavailable",
                source="bods_fares",
                reason="No matching fare product found.",
            )
            return response

    app = create_app()
    app.dependency_overrides[get_orchestrator] = lambda: UnavailableFareOrchestrator()
    client = TestClient(app)

    response = client.post(
        "/v1/routes/plan",
        json={
            "origin": {"lat": 53.4172, "lon": -1.0750},
            "destination": {"lat": 53.3038, "lon": -1.1246},
            "time": {"mode": "depart_at", "at": datetime.now(UTC).isoformat()},
            "modes": ["bus"],
        },
    )

    assert response.status_code == 200
    fare = response.json()["routes"][0]["fare"]
    assert fare["status"] == "unavailable"
    assert fare["reason"] == "No matching fare product found."


def test_profitability_endpoint_uses_orchestrator_override() -> None:
    app = create_app()
    fake_orchestrator = FakeOrchestrator()
    app.dependency_overrides[get_orchestrator] = lambda: fake_orchestrator
    client = TestClient(app)

    response = client.post(
        "/v1/jobs/profitability/analyze",
        json={
            "job": {
                "price_pence": 2000,
                "task_duration_minutes": 30,
                "location": {"lat": 53.3038, "lon": -1.1246},
                "starts_at": "2026-06-19T17:00:00+01:00",
            },
            "worker": {
                "current_location": {"lat": 53.4172, "lon": -1.0750},
                "availability": {
                    "starts_at": "2026-06-19T16:00:00+01:00",
                    "ends_at": "2026-06-19T20:00:00+01:00",
                },
            },
            "travel": {"mode": "car", "return_journey": True},
            "vehicle": {"fuel_type": "petrol", "litres_per_100km": 7.0},
            "cost_inputs": {"petrol_pence_per_litre": 150},
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "available"
    assert body["round_trip_cost_pence"] == 200
    assert body["net_earnings_pence"] == 1800
    assert body["total_time_commitment_seconds"] == 3000
    assert body["confidence"] == "HIGH"
    assert body["source_metadata"]
    assert fake_orchestrator.calls == 2


def test_job_match_endpoint_returns_ranked_jobs_with_reasons() -> None:
    app = create_app()
    fake_orchestrator = FakeOrchestrator()
    app.dependency_overrides[get_orchestrator] = lambda: fake_orchestrator
    client = TestClient(app)

    response = client.post(
        "/v1/jobs/match",
        json={
            "worker": {
                "current_location": {"lat": 53.4172, "lon": -1.0750},
                "availability": {
                    "starts_at": "2026-06-19T16:00:00+01:00",
                    "ends_at": "2026-06-19T20:00:00+01:00",
                },
            },
            "jobs": [
                {
                    "job_id": "job-a",
                    "price_pence": 1500,
                    "task_duration_minutes": 30,
                    "location": {"lat": 53.3038, "lon": -1.1246},
                    "starts_at": "2026-06-19T17:00:00+01:00",
                },
                {
                    "job_id": "job-b",
                    "price_pence": 2000,
                    "task_duration_minutes": 30,
                    "location": {"lat": 53.3000, "lon": -1.1200},
                    "starts_at": "2026-06-19T18:00:00+01:00",
                },
            ],
            "travel": {"modes": ["walk"], "return_journey": True},
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "available"
    assert [job["rank"] for job in body["ranked_jobs"]] == [1, 2]
    assert all(job["reason"] for job in body["ranked_jobs"])
    assert fake_orchestrator.calls == 4


def test_job_match_endpoint_enforces_request_limit() -> None:
    app = create_app()
    client = TestClient(app)

    response = client.post(
        "/v1/jobs/match",
        json={
            "worker": {"current_location": {"lat": 53.4172, "lon": -1.0750}},
            "jobs": [
                {
                    "job_id": f"job-{index}",
                    "price_pence": 1500,
                    "task_duration_minutes": 30,
                    "location": {"lat": 53.3038, "lon": -1.1246},
                    "starts_at": "2026-06-19T17:00:00+01:00",
                }
                for index in range(26)
            ],
            "travel": {"modes": ["walk"], "return_journey": True},
        },
    )

    assert response.status_code == 422


def test_job_match_endpoint_accepts_train_without_inventing_fares() -> None:
    class TrainOrchestrator(FakeOrchestrator):
        async def plan_routes(self, request):  # type: ignore[no-untyped-def]
            response = await super().plan_routes(request)
            response.routes[0].cost = RouteCost(
                status="unavailable", explanation="No train fare provider is loaded."
            )
            return response

    app = create_app()
    app.dependency_overrides[get_orchestrator] = lambda: TrainOrchestrator()
    client = TestClient(app)

    response = client.post(
        "/v1/jobs/match",
        json={
            "worker": {"current_location": {"lat": 53.4172, "lon": -1.0750}},
            "jobs": [
                {
                    "job_id": "job-a",
                    "price_pence": 1500,
                    "task_duration_minutes": 30,
                    "location": {"lat": 53.3038, "lon": -1.1246},
                    "starts_at": "2026-06-19T17:00:00+01:00",
                }
            ],
            "travel": {"modes": ["train"], "return_journey": True},
            "preferences": {"preferred_modes": ["train"]},
        },
    )

    assert response.status_code == 200
    result = response.json()["ranked_jobs"][0]
    assert result["status"] == "partial"
    assert result["score"] == 0
    assert result["profitability"]["net_earnings_pence"] is None
