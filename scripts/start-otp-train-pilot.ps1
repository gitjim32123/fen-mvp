param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "8G",
    [int]$Port = 8082
)

$ErrorActionPreference = "Stop"

$OtpJar = Join-Path $ProjectRoot "otp\otp.jar"
$TrainOtpCurrent = Join-Path $ProjectRoot "otp\train-pilot\current"
$Graph = Join-Path $TrainOtpCurrent "data\graph\graph.obj"
$Metadata = Join-Path $TrainOtpCurrent "build-metadata.json"

if (-not (Test-Path -LiteralPath $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if (-not (Test-Path -LiteralPath $Graph)) {
    throw "OTP train-pilot graph not found: $Graph. Run scripts\build-otp-train-pilot-graph.ps1 first."
}
if (Test-Path -LiteralPath $Metadata) {
    $BuildMetadata = Get-Content -LiteralPath $Metadata -Raw | ConvertFrom-Json
    Write-Host "Train-pilot build status: $($BuildMetadata.status)"
    Write-Host "Train-pilot graph size bytes: $($BuildMetadata.graph_size_bytes)"
}

Write-Host "Starting OTP train pilot on port $Port."
Write-Host "Graph base: $TrainOtpCurrent"
Write-Host "GraphQL endpoint: http://127.0.0.1:$Port/otp/gtfs/v1"
Write-Host "This does not switch the API or enable train mode in FEN."

java "-Xmx$JavaHeap" -jar $OtpJar --load --serve --port $Port $TrainOtpCurrent
