param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$InputPath,
    [string]$SourceUrl = "https://data.bus-data.dft.gov.uk/fares/download/"
)

$ErrorActionPreference = "Stop"

$FaresRoot = Join-Path $ProjectRoot "otp\data\bus\pilot\fares"
$SourceDir = Join-Path $FaresRoot "source"
$ValidationDir = Join-Path $FaresRoot "validation"
$IndexPath = Join-Path $FaresRoot "fares-index.json"
$MetadataPath = Join-Path $FaresRoot "metadata.json"
$ValidationReportPath = Join-Path $ValidationDir "fares-validation.json"

New-Item -ItemType Directory -Force -Path $FaresRoot, $SourceDir, $ValidationDir | Out-Null

if ([string]::IsNullOrWhiteSpace($InputPath)) {
    $Latest = Get-ChildItem -LiteralPath $SourceDir -File |
        Where-Object { $_.Extension -in @(".zip", ".xml", ".json") } |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    if ($null -eq $Latest) {
        throw "No BODS fare source file found in $SourceDir. Run scripts\\download-bods-fares.ps1 or pass -InputPath."
    }
    $InputPath = $Latest.FullName
}
if (-not (Test-Path -LiteralPath $InputPath)) {
    throw "BODS fare source file not found: $InputPath"
}

Write-Host "Validating BODS fares: $InputPath"
python -m fen_routing.transit.bus_fares_pipeline validate `
    --input $InputPath `
    --report $ValidationReportPath
if ($LASTEXITCODE -ne 0) {
    throw "BODS fare validation failed with exit code $LASTEXITCODE. See $ValidationReportPath"
}

Write-Host "Building BODS fare index: $IndexPath"
python -m fen_routing.transit.bus_fares_pipeline index `
    --input $InputPath `
    --output $IndexPath `
    --metadata $MetadataPath `
    --source-url $SourceUrl
if ($LASTEXITCODE -ne 0) {
    throw "BODS fare indexing failed with exit code $LASTEXITCODE."
}

Write-Host "BODS fare index written to $IndexPath"
Write-Host "BODS fare metadata written to $MetadataPath"
