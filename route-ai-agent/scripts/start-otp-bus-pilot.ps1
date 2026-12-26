param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "8G",
    [int]$Port = 8081
)

$ErrorActionPreference = "Stop"

$OtpJar = Join-Path $ProjectRoot "otp\otp.jar"
$BusOtpCurrent = Join-Path $ProjectRoot "otp\bus-pilot\current"
$Graph = Join-Path $BusOtpCurrent "data\graph\graph.obj"
$Metadata = Join-Path $BusOtpCurrent "build-metadata.json"

if (-not (Test-Path $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if (-not (Test-Path $Graph)) {
    throw "OTP bus-pilot graph not found: $Graph. Run scripts\build-otp-bus-pilot-graph.ps1 first."
}
if (Test-Path $Metadata) {
    $BuildMetadata = Get-Content -LiteralPath $Metadata -Raw | ConvertFrom-Json
    Write-Host "Bus-pilot build status: $($BuildMetadata.status)"
    Write-Host "Bus-pilot graph size bytes: $($BuildMetadata.graph_size_bytes)"
}

Write-Host "Starting OTP bus pilot on port $Port."
Write-Host "Graph base: $BusOtpCurrent"
Write-Host "GraphQL endpoint: http://127.0.0.1:$Port/otp/gtfs/v1"
Write-Host "This does not switch the API. Set OTP_BASE_URL=http://127.0.0.1:$Port only for explicit bus-pilot testing."

java "-Xmx$JavaHeap" -jar $OtpJar --load --serve --port $Port $BusOtpCurrent
