# Current free bus and train routing

Use the existing Python 3.12 `.venv`, Java and OpenTripPlanner 2.9.0.
No commercial routing API, provider key or paid map service is required.

## Data and coverage

- Bus: Department for Transport BODS aggregate GTFS, filtered with the existing
  South Yorkshire, Nottinghamshire and Derbyshire pilot selection. Complete stop
  sequences are retained for trips touching those regions. This is not UK-wide
  bus coverage. Source: https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/all/
- Train: GB Transit GTFS derived from Rail Delivery Group timetable data, filtered
  to trips touching the same three pilot regions. Complete selected journeys,
  parent stations and valid interchange rules are retained. This is not
  nationwide rail coverage; it keeps the local runtime within practical limits.
  Platforms with identical surveyed coordinates are normalized to station-level
  boarding points, avoiding OTP's enormous platform-pair transfer index. Published
  times, calendars, coordinates and minimum interchange times are preserved.
  These are station-level estimates, not platform boarding instructions.
  Source and licence details: https://planarnetwork.github.io/gb-transit/feeds/using-this-data/
  Preserve the feed's `attributions.txt` and comply with its source licences.
  This is scheduled data, not a live departure or disruption service.
- Streets: the original UK OSM graph remains on port 8080 for walking, cycling
  and driving. Transit uses separate Geofabrik regional OSM extracts for the
  three pilot counties on port 8083. This avoids keeping all UK streets in the
  transit process. OSM source and ODbL attribution: https://download.geofabrik.de/europe/united-kingdom/england/
- Missing fares remain unavailable, not zero. Train routes with unknown fares
  cannot supply a verified net-earnings comparison.

## Refresh and start

Run from the repository root in PowerShell:

```powershell
./scripts/refresh-transit-data.ps1
./scripts/build-current-transit.ps1
./scripts/start-otp.ps1
./scripts/start-current-transit.ps1
```

Run the two start scripts in separate terminals; they are long-running services.
Run `scripts/smoke-test-current-transit.ps1` after starting OTP and the API to
verify real BUS/RAIL legs and a five-mode matching request without creating jobs.

The build validates both GTFS inputs and stages its regional graph under ignored
`otp/transit/`. It preserves old graphs, promoting the new graph only on success.
The optional `-ReuseUkStreets` build switch retains the original large-graph
build path, but is not recommended on memory-constrained PCs.
Stop old OTP processes before starting new graphs on the same ports. Large
graph builds use substantial memory and disk; the heap can be adjusted with
`-JavaHeap`. The builder uses low free-heap retention to release temporary
allocations sooner on memory-constrained machines. Failed builds do not replace
the previous current graph.
The runtime service window covers two days of history and three months ahead;
actual departures still depend on each publisher's unchanged service calendar.

Configure these local `.env` values before starting the API:

```dotenv
OTP_BASE_URL=http://127.0.0.1:8080
BUS_OTP_BASE_URL=http://127.0.0.1:8083
TRAIN_OTP_BASE_URL=http://127.0.0.1:8083
TRAIN_PILOT_GRAPH_DIR=otp/transit/current
PUBLIC_TRANSPORT_OTP_BASE_URL=http://127.0.0.1:8083
PUBLIC_TRANSPORT_PILOT_GRAPH_DIR=otp/transit/current
```

Bus and train share a regional transit process; direct modes retain their UK
street process. Existing isolated pilot scripts and settings remain supported.
Refresh before timetable expiry; downloading feeds
alone does not update a running graph. This procedure creates no subscription
or recurring paid infrastructure. Public deployment still requires adequate
self-hosted computing resources and source-licence compliance.
