param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "16G"
)

$ErrorActionPreference = "Stop"

$OtpJar = Join-Path $ProjectRoot "otp\otp.jar"
$OtpBase = Join-Path $ProjectRoot "otp"
$OsmFile = Join-Path $ProjectRoot "otp\data\osm\uk.osm.pbf"

if (-not (Test-Path $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if (-not (Test-Path $OsmFile)) {
    throw "OSM file not found: $OsmFile"
}

Write-Host "Building OSM-only OTP graph. This can take a long time and require substantial RAM."
Write-Host "Project root: $ProjectRoot"
Write-Host "OTP base: $OtpBase"

java "-Xmx$JavaHeap" -jar $OtpJar --build --save $OtpBase
