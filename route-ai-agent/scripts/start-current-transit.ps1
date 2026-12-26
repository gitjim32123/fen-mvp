param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [int]$Port = 8083,
    [string]$JavaHeap = "4G"
)
$ErrorActionPreference = "Stop"
$GraphDir = Join-Path $ProjectRoot "otp/transit/current"
if (-not (Test-Path (Join-Path $GraphDir "data/graph/graph.obj"))) {
    throw "Build the current transit graph first: scripts/build-current-transit.ps1"
}
& java "-Xmx$JavaHeap" -XX:MinHeapFreeRatio=5 -XX:MaxHeapFreeRatio=15 -jar (Join-Path $ProjectRoot "otp/otp.jar") --load --port $Port --bindAddress 127.0.0.1 $GraphDir
exit $LASTEXITCODE
