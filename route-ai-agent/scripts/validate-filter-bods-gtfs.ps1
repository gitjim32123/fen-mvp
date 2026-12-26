param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$InputGtfs,
    [string]$OutputGtfs
)

$ErrorActionPreference = "Stop"

$PilotRoot = Join-Path $ProjectRoot "otp\data\bus\pilot"
$SourceDir = Join-Path $PilotRoot "source"
$GtfsDir = Join-Path $PilotRoot "gtfs"
$ValidationDir = Join-Path $PilotRoot "validation"
New-Item -ItemType Directory -Force -Path $SourceDir, $GtfsDir, $ValidationDir | Out-Null

if ([string]::IsNullOrWhiteSpace($InputGtfs)) {
    $Latest = Get-ChildItem -Path $SourceDir -Filter "*.zip" -File |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    if ($null -eq $Latest) {
        throw "No source GTFS zip found in $SourceDir. Run scripts\download-bods-gtfs.ps1 first or pass -InputGtfs."
    }
    $InputGtfs = $Latest.FullName
}

if ([string]::IsNullOrWhiteSpace($OutputGtfs)) {
    $Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
    $OutputGtfs = Join-Path $GtfsDir "bods-pilot-filtered-$Timestamp.zip"
}

$RawValidation = Join-Path $ValidationDir "source-validation.json"
$FilteredValidation = Join-Path $ValidationDir "filtered-validation.json"
$FilteredMetadata = Join-Path $GtfsDir "filtered-metadata.json"
$RootMetadata = Join-Path $PilotRoot "metadata.json"

Write-Host "Validating source GTFS: $InputGtfs"
python -m fen_routing.transit.gtfs_pipeline validate --input $InputGtfs --report $RawValidation --lightweight
$SourceExit = $LASTEXITCODE
if ($SourceExit -ne 0) {
    Write-Error "Source validation found fatal errors. See $RawValidation. Filtering will not run."
    exit $SourceExit
}

Write-Host "Filtering pilot GTFS to $OutputGtfs"
python -m fen_routing.transit.gtfs_pipeline filter --input $InputGtfs --output $OutputGtfs --metadata $FilteredMetadata --validation-report $FilteredValidation
$FilterExit = $LASTEXITCODE

if ($FilterExit -ne 0) {
    Write-Error "Filtered GTFS validation failed or filtering did not complete. See $FilteredValidation if it exists. Graph build is not eligible."
    exit $FilterExit
}

if (-not (Test-Path $FilteredMetadata)) {
    Write-Error "Filtering reported success but did not create metadata: $FilteredMetadata"
    exit 1
}

Copy-Item -LiteralPath $FilteredMetadata -Destination $RootMetadata -Force

if (-not (Test-Path $FilteredValidation)) {
    Write-Error "Filtering reported success but did not create validation report: $FilteredValidation"
    exit $FilterExit
}

Write-Host "Filtered GTFS is graph-build eligible: $OutputGtfs"
Write-Host "Source validation report: $RawValidation"
Write-Host "Filtered validation report: $FilteredValidation"
Write-Host "Filtered metadata: $FilteredMetadata"
