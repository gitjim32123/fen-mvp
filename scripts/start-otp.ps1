param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "8G",
    [int]$Port = 8080
)

$ErrorActionPreference = "Stop"

$OtpJar = Join-Path $ProjectRoot "otp\otp.jar"
$OtpBase = Join-Path $ProjectRoot "otp"
$Graph = Join-Path $ProjectRoot "otp\data\graph\graph.obj"

if (-not (Test-Path $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if (-not (Test-Path $Graph)) {
    throw "OTP graph not found: $Graph. Run scripts\build-otp-graph.ps1 first."
}

java "-Xmx$JavaHeap" -jar $OtpJar --load --serve --port $Port --bindAddress 127.0.0.1 $OtpBase
