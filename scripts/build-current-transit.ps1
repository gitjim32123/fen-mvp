param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$BusGtfsPath,
    [string]$RailGtfsPath = "otp/data/rail/pilot/gtfs/gb-transit-pilot-stations.zip",
    [string]$StreetGraphPath = "otp/data/graph/graph.obj",
    [string]$JavaHeap = "6G",
    [switch]$ReuseUkStreets,
    [string[]]$OsmPaths = @(
        "otp/data/osm/pilot/derbyshire.osm.pbf",
        "otp/data/osm/pilot/nottinghamshire.osm.pbf",
        "otp/data/osm/pilot/south-yorkshire.osm.pbf"
    )
)

$ErrorActionPreference = "Stop"
Set-Location $ProjectRoot
$Python = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
$env:PYTHONPATH = "$ProjectRoot\src;$ProjectRoot"
$Root = Join-Path $ProjectRoot "otp\transit"
$Build = Join-Path $Root ("build-" + (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss"))
if ([string]::IsNullOrWhiteSpace($BusGtfsPath)) {
    $BusGtfsPath = (Get-ChildItem "otp/data/bus/pilot/gtfs/bods-pilot-filtered-*.zip" |
        Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1).FullName
}
$Inputs = @($Python, $BusGtfsPath, $RailGtfsPath, "otp/otp.jar")
if ($ReuseUkStreets) { $Inputs += $StreetGraphPath } else { $Inputs += $OsmPaths }
foreach ($Path in $Inputs) {
    if ([string]::IsNullOrWhiteSpace($Path) -or -not (Test-Path -LiteralPath $Path)) {
        throw "Required input is missing: $Path"
    }
}

New-Item -ItemType Directory -Force -Path (Join-Path $Build "data/graph") | Out-Null
function Write-Json([object]$Value, [string]$Path) {
    [IO.File]::WriteAllText($Path, ($Value | ConvertTo-Json -Depth 12), [Text.UTF8Encoding]::new($false))
}
function File-Uri([string]$Path) {
    return ([Uri][IO.Path]::GetFullPath($Path)).AbsoluteUri
}

# Only reuse a same-version OSM-only graph, never a graph containing old transit.
# OTP 2.9 serializes street and complete graphs through SerializedGraphObject.
if ($ReuseUkStreets) {
    Copy-Item -LiteralPath $StreetGraphPath -Destination (Join-Path $Build "streetGraph.obj")
}
Copy-Item -LiteralPath $BusGtfsPath -Destination (Join-Path $Build "bods.gtfs.zip")
Copy-Item -LiteralPath $RailGtfsPath -Destination (Join-Path $Build "rail.gtfs.zip")
Copy-Item "otp/otp-config.json", "otp/router-config.json" -Destination $Build

foreach ($Feed in @("bods", "rail")) {
    & $Python -m fen_routing.transit.gtfs_pipeline validate --input (Join-Path $Build "$Feed.gtfs.zip") --report (Join-Path $Build "$Feed-validation.json")
    if ($LASTEXITCODE -ne 0) { throw "$Feed GTFS failed validation; existing graphs were not changed." }
}

$GraphPath = Join-Path $Build "data/graph/graph.obj"
$Config = @{
    configVersion = "current-free-transit"
    graph = File-Uri $GraphPath
    dataImportReport = $true
    buildReportDir = File-Uri (Join-Path $Build "report")
    transitServiceStart = "-P2D"
    transitServiceEnd = "P3M"
}
if ($ReuseUkStreets) {
    $Config.streetGraph = File-Uri (Join-Path $Build "streetGraph.obj")
} else {
    $Config.osm = @($OsmPaths | ForEach-Object {
        @{source = File-Uri $_; osmTagMapping = "uk"; timeZone = "Europe/London"}
    })
}
Write-Json $Config (Join-Path $Build "build-config.json")
$Metadata = [ordered]@{
    status = "running"
    build_started_at = (Get-Date).ToUniversalTime().ToString("o")
    build_completed_at = $null
    otp_version = "2.9.0"
    bus_gtfs_source = [IO.Path]::GetFullPath($BusGtfsPath)
    rail_gtfs_source = [IO.Path]::GetFullPath($RailGtfsPath)
    rail_publisher = "GB Transit / Planar Network, derived from Rail Delivery Group timetable data"
    rail_licence_details = "https://planarnetwork.github.io/gb-transit/feeds/using-this-data/"
    bus_sha256 = (Get-FileHash $BusGtfsPath -Algorithm SHA256).Hash
    rail_sha256 = (Get-FileHash $RailGtfsPath -Algorithm SHA256).Hash
    street_graph_source = if ($ReuseUkStreets) { [IO.Path]::GetFullPath($StreetGraphPath) } else { $null }
    osm_sources = if ($ReuseUkStreets) { @() } else { @($OsmPaths | ForEach-Object { [IO.Path]::GetFullPath($_) }) }
    scope = "Regional transit graph for South Yorkshire, Nottinghamshire and Derbyshire. Complete selected journeys and valid interchange rules; three-month service window. Original UK road graph served separately."
}
Write-Json $Metadata (Join-Path $Build "build-metadata.json")
$BuildMode = if ($ReuseUkStreets) { "--loadStreet" } else { "--build" }
& java "-Xmx$JavaHeap" -XX:MinHeapFreeRatio=5 -XX:MaxHeapFreeRatio=15 -jar "otp/otp.jar" $BuildMode --save $Build
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $GraphPath)) {
    $Metadata.status = "failed"
    Write-Json $Metadata (Join-Path $Build "build-metadata.json")
    throw "OTP transit build failed. Existing graphs were preserved in place."
}
$Metadata.status = "success"
$Metadata.build_completed_at = (Get-Date).ToUniversalTime().ToString("o")
Write-Json $Metadata (Join-Path $Build "build-metadata.json")

# Keep every previous graph; only change the current pointer after a successful build.
$Current = Join-Path $Root "current"
if (Test-Path -LiteralPath $Current) {
    $Resolved = [IO.Path]::GetFullPath($Current)
    if ($Resolved -ne [IO.Path]::GetFullPath((Join-Path $ProjectRoot "otp/transit/current"))) {
        throw "Refusing to move an unexpected current graph path."
    }
    Move-Item -LiteralPath $Current -Destination (Join-Path $Root ("previous-" + (Get-Date).ToString("yyyyMMdd-HHmmss")))
}
Move-Item -LiteralPath $Build -Destination $Current
$Config.graph = File-Uri (Join-Path $Current "data/graph/graph.obj")
if ($ReuseUkStreets) { $Config.streetGraph = File-Uri (Join-Path $Current "streetGraph.obj") }
$Config.buildReportDir = File-Uri (Join-Path $Current "report")
Write-Json $Config (Join-Path $Current "build-config.json")
Write-Host "Current transit graph: $Current"
