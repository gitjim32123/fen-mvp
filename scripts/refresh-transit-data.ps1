param([string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path)
$ErrorActionPreference = "Stop"
Set-Location $ProjectRoot
$Python = Join-Path $ProjectRoot ".venv/Scripts/python.exe"
if (-not (Test-Path $Python)) { throw "The project's Python 3.12 virtual environment is required." }
$env:PATH = "$(Join-Path $ProjectRoot '.venv/Scripts');$env:PATH"
$env:PYTHONPATH = "$ProjectRoot\src;$ProjectRoot"
& "$PSScriptRoot/download-bods-gtfs.ps1" -ProjectRoot $ProjectRoot
if ($LASTEXITCODE -ne 0) { throw "BODS download failed." }
& "$PSScriptRoot/validate-filter-bods-gtfs.ps1" -ProjectRoot $ProjectRoot
if ($LASTEXITCODE -ne 0) { throw "BODS validation/filtering failed." }
$RailRoot = Join-Path $ProjectRoot "otp/data/rail/pilot"
New-Item -ItemType Directory -Force -Path "$RailRoot/source", "$RailRoot/validation" | Out-Null
$Url = "https://github.com/planarnetwork/gb-transit/releases/latest/download/gtfs-national-rail-only.zip"
$Download = Join-Path $RailRoot "source/gb-transit-download.zip"
& curl.exe --location --fail --silent --show-error --output $Download $Url
if ($LASTEXITCODE -ne 0) { throw "Rail timetable download failed; previous feed preserved." }
& $Python -m fen_routing.transit.gtfs_pipeline validate --input $Download --report "$RailRoot/validation/gb-transit-full.json"
if ($LASTEXITCODE -ne 0) { throw "Rail timetable validation failed; previous feed preserved." }
Move-Item -LiteralPath $Download -Destination "$RailRoot/source/gb-transit-latest.zip" -Force
& $Python -m fen_routing.transit.gtfs_pipeline filter --input "$RailRoot/source/gb-transit-latest.zip" --output "$RailRoot/gtfs/gb-transit-pilot.zip" --metadata "$RailRoot/gtfs/pilot-metadata.json" --validation-report "$RailRoot/validation/gb-transit-pilot.json"
if ($LASTEXITCODE -ne 0) { throw "Rail pilot filtering/validation failed." }
& $Python -m fen_routing.transit.gtfs_pipeline stationize --input "$RailRoot/gtfs/gb-transit-pilot.zip" --output "$RailRoot/gtfs/gb-transit-pilot-stations.zip" --report "$RailRoot/validation/station-normalization.json"
if ($LASTEXITCODE -ne 0) { throw "Rail station normalization failed." }
$OsmDir = Join-Path $ProjectRoot "otp/data/osm/pilot"
New-Item -ItemType Directory -Force -Path $OsmDir | Out-Null
foreach ($Region in @("derbyshire", "nottinghamshire", "south-yorkshire")) {
    & curl.exe --location --fail --silent --show-error --output "$OsmDir/$Region.osm.pbf" "https://download.geofabrik.de/europe/united-kingdom/england/$Region/$Region-latest.osm.pbf"
    if ($LASTEXITCODE -ne 0) { throw "Regional OSM download failed: $Region" }
}
Write-Host "Current free timetable inputs are ready. Run scripts/build-current-transit.ps1 next."
