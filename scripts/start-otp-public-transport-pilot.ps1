param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "8G",
    [int]$Port = 8083
)

$ErrorActionPreference = "Stop"

$OtpJar = Join-Path $ProjectRoot "otp\otp.jar"
$PublicTransportOtpCurrent = Join-Path $ProjectRoot "otp\public-transport-pilot\current"
$Graph = Join-Path $PublicTransportOtpCurrent "data\graph\graph.obj"
$Metadata = Join-Path $PublicTransportOtpCurrent "build-metadata.json"

if (-not (Test-Path -LiteralPath $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if (-not (Test-Path -LiteralPath $Graph)) {
    throw "OTP public-transport-pilot graph not found: $Graph. Run scripts\build-otp-public-transport-pilot-graph.ps1 first."
}
if (Test-Path -LiteralPath $Metadata) {
    $BuildMetadata = Get-Content -LiteralPath $Metadata -Raw | ConvertFrom-Json
    Write-Host "Public-transport-pilot build status: $($BuildMetadata.status)"
    Write-Host "Public-transport-pilot graph size bytes: $($BuildMetadata.graph_size_bytes)"
}

Write-Host "Starting OTP public transport pilot on port $Port."
Write-Host "Graph base: $PublicTransportOtpCurrent"
Write-Host "GraphQL endpoint: http://127.0.0.1:$Port/otp/gtfs/v1"
Write-Host "Set PUBLIC_TRANSPORT_OTP_BASE_URL=http://127.0.0.1:$Port for API public_transport testing."
Write-Host "Bus and train mode endpoints are not changed by this script."

java "-Xmx$JavaHeap" -jar $OtpJar --load --serve --port $Port $PublicTransportOtpCurrent
