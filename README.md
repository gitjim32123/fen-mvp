# FEN Routing Intelligence Platform

Routing service for the FEN app in the sibling `../app` directory. This is the authoritative backend within `C:\Dev\FEN-MASTER`; original directories are recovery references.

The service keeps route calculation deterministic. OpenTripPlanner provides route data, the API calculates costs and recommendations from verified route results, and the ADK agent only explains or compares those results.

## Current Scope

- FastAPI Routing Intelligence API.
- OpenTripPlanner 2.9.0 integration with a base OSM graph and separate transit pilot graphs.
- Walking, cycling, and driving route requests.
- Petrol, diesel, and EV cost calculations from caller-supplied rates and vehicle efficiency.
- Cheapest, fastest, and best-value recommendations.
- ADK tool that calls the routing API.
- PowerShell scripts for local graph build, OTP start, API start, and developer guidance.

- Current regional bus and rail routing uses `otp/transit/current` on port 8083,
  with regional streets for access and egress. Direct modes keep the UK road
  graph on port 8080. See [current free transit](docs/current-free-transit.md).
  The older isolated pilot graphs are preserved as historical references.
- Bus fares are returned only where validated local fare data supports the journey; train fares remain unavailable unless a verified provider is configured.
- The app exposes walk, bicycle, car, bus and train. API capabilities describe
  implemented support, not live readiness. Transit coverage is the South
  Yorkshire, Nottinghamshire and Derbyshire pilot, not nationwide coverage.

Not provided:

- GTFS-RT.
- Darwin.
- Realtime data.
- Supabase persistence.
- AI fallback estimates.

## Safety Rules

- Never invent route times.
- Never estimate travel time with AI.
- If OTP fails, route status is `failed` or `unavailable`.
- Missing engines, data or itineraries produce typed failures, never invented routes or fares.
- Keep exact coordinates out of logs and do not persist them in Phase 1.
- Keep `.env`, OTP jars, OSM data, graph files, logs, and secrets out of git.

## Setup

Use Python 3.12 and Java 25. A tested dependency snapshot is in `requirements-dev.lock.txt`; `pyproject.toml` alone uses open lower bounds and can resolve different versions later.

Install project dependencies when needed:

```powershell
& 'C:\Users\james\AppData\Local\Programs\Python\Python312\python.exe' -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.lock.txt
.\.venv\Scripts\python.exe -m pip install -e . --no-deps
```

Create local environment settings from the example:

```powershell
Copy-Item .env.example .env
```

Do not commit `.env`.

## OTP

Existing local files expected:

```text
otp\otp.jar
otp\data\osm\uk.osm.pbf
```

Build the graph only when ready:

```powershell
.\scripts\build-otp-graph.ps1
```

Start OTP after a graph exists:

```powershell
.\scripts\start-otp.ps1
```

The start script expects:

```text
otp\data\graph\graph.obj
```

## API

Start the API:

```powershell
.\scripts\start-api.ps1
```

Health check:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
```

Capabilities:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/v1/capabilities
```

## Tests

Run unit and API tests:

```powershell
.\.venv\Scripts\python.exe -m pytest
```

Run the live OTP integration test only after building a graph and starting OTP:

```powershell
$env:RUN_OTP_INTEGRATION = "1"
.\.venv\Scripts\python.exe -m pytest tests\integration
```

## Local Development

Print the local workflow:

```powershell
.\scripts\dev.ps1
```

Recommended terminal split:

1. OTP server: `.\scripts\start-otp.ps1`
2. API server: `.\scripts\start-api.ps1`
3. Tests: `.\.venv\Scripts\python.exe -m pytest`

## API Contract

Primary endpoint:

```http
POST /v1/routes/plan
```

Example request:

```json
{
  "origin": { "lat": 51.5074, "lon": -0.1278 },
  "destination": { "lat": 51.5155, "lon": -0.1410 },
  "time": { "mode": "depart_at", "at": "2026-06-12T09:00:00+01:00" },
  "modes": ["walk", "bicycle", "car"],
  "vehicle": {
    "fuel_type": "petrol",
    "litres_per_100km": 6.5
  },
  "cost_inputs": {
    "petrol_pence_per_litre": 145.0
  }
}
```

Public transport modes require the corresponding running pilot engine and suitable scheduled data. `/health` checks API liveness only. `/v1/data-sources/status` does not probe live OTP availability.

## Next Phases

- Add Supabase schema and RLS.
- Add feed ingestion framework.
- Refresh and validate regional timetables before their actual service expiry.
- Add realtime enrichment.
- Add route request audit persistence.
