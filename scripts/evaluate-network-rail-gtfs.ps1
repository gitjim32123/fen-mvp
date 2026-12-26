param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$SamplePath,
    [string]$RscriptCommand = "Rscript",
    [string]$OutputName
)

$ErrorActionPreference = "Stop"

function Write-JsonNoBom {
    param(
        [object]$Value,
        [string]$Path,
        [int]$Depth = 10
    )
    $json = $Value | ConvertTo-Json -Depth $Depth
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $json, $encoding)
}

function Write-TextNoBom {
    param(
        [string]$Value,
        [string]$Path
    )
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Value, $encoding)
}

function Get-FileSha256 {
    param([string]$Path)
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Complete-Evaluation {
    param(
        [hashtable]$Metadata,
        [string]$MetadataPath,
        [int]$ExitCode
    )
    $Metadata.completed_at = (Get-Date).ToUniversalTime().ToString("o")
    Write-JsonNoBom -Value $Metadata -Path $MetadataPath
    Write-Host "Evaluation metadata: $MetadataPath"
    exit $ExitCode
}

$RailRoot = Join-Path $ProjectRoot "otp\data\rail\pilot"
$SourceDir = Join-Path $RailRoot "source"
$GtfsDir = Join-Path $RailRoot "gtfs"
$ValidationDir = Join-Path $RailRoot "validation"
$ReportsDir = Join-Path $RailRoot "reports"
New-Item -ItemType Directory -Force -Path $SourceDir, $GtfsDir, $ValidationDir, $ReportsDir | Out-Null

$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$MetadataPath = Join-Path $ReportsDir "phase5b-network-rail-gtfs-$Timestamp.json"

$Metadata = [ordered]@{
    phase = "5B"
    task = "network_rail_schedule_to_gtfs_evaluation"
    status = "running"
    started_at = (Get-Date).ToUniversalTime().ToString("o")
    completed_at = $null
    sample_path = $null
    staged_sample_path = $null
    sample_sha256 = $null
    rscript_command = $RscriptCommand
    rscript_path = $null
    uk2gtfs_available = $false
    converter = "UK2GTFS::nr2gtfs"
    converter_script = $null
    gtfs_output_path = $null
    validation_report_path = $null
    validation_graph_build_eligible = $false
    error = $null
    install_steps = @(
        "Install R from https://cran.r-project.org/.",
        "Ensure Rscript is on PATH, or pass -RscriptCommand with the full Rscript path.",
        "Install UK2GTFS in R: install.packages('remotes'); remotes::install_github('ITSLeeds/UK2GTFS')",
        "Pass a tiny Network Rail SCHEDULE/ATOC CIF sample with -SamplePath."
    )
}

if ([string]::IsNullOrWhiteSpace($SamplePath)) {
    $Metadata.status = "skipped"
    $Metadata.error = "No sample path supplied. Place a tiny Network Rail SCHEDULE/CIF sample under $SourceDir or pass -SamplePath."
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 2
}

if (-not (Test-Path -LiteralPath $SamplePath)) {
    $Metadata.status = "failed"
    $Metadata.sample_path = $SamplePath
    $Metadata.error = "Sample file not found: $SamplePath"
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 2
}

$ResolvedSamplePath = (Resolve-Path -LiteralPath $SamplePath).Path
$Metadata.sample_path = $ResolvedSamplePath
$SampleItem = Get-Item -LiteralPath $ResolvedSamplePath
$StagedSamplePath = Join-Path $SourceDir "network-rail-schedule-sample-$Timestamp$($SampleItem.Extension)"
Copy-Item -LiteralPath $ResolvedSamplePath -Destination $StagedSamplePath -Force
$Metadata.staged_sample_path = $StagedSamplePath
$Metadata.sample_sha256 = Get-FileSha256 -Path $StagedSamplePath

$Rscript = Get-Command $RscriptCommand -ErrorAction SilentlyContinue
if ($null -eq $Rscript) {
    $Metadata.status = "failed"
    $Metadata.error = "Rscript was not found. Install R and ensure Rscript is on PATH, or pass -RscriptCommand."
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 3
}
$Metadata.rscript_path = $Rscript.Source

& $Rscript.Source -e "if (!requireNamespace('UK2GTFS', quietly = TRUE)) quit(status = 42)"
if ($LASTEXITCODE -eq 42) {
    $Metadata.status = "failed"
    $Metadata.error = "R package UK2GTFS is not installed."
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 4
}
if ($LASTEXITCODE -ne 0) {
    $Metadata.status = "failed"
    $Metadata.error = "Unable to check UK2GTFS package availability. Rscript exit code: $LASTEXITCODE"
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 4
}
$Metadata.uk2gtfs_available = $true

if ([string]::IsNullOrWhiteSpace($OutputName)) {
    $OutputName = "network-rail-sample-gtfs-$Timestamp"
}
$OutputZip = Join-Path $GtfsDir "$OutputName.zip"
$ValidationReport = Join-Path $ValidationDir "$OutputName-validation.json"
$ConverterScript = Join-Path $ReportsDir "run-uk2gtfs-$Timestamp.R"
$Metadata.gtfs_output_path = $OutputZip
$Metadata.validation_report_path = $ValidationReport
$Metadata.converter_script = $ConverterScript

$RSourcePath = $StagedSamplePath.Replace("\", "/")
$ROutputDir = $GtfsDir.Replace("\", "/")
$ROutputName = $OutputName.Replace("\", "/")
$RScriptContent = @"
library(UK2GTFS)
gtfs <- UK2GTFS::nr2gtfs(
  path_in = "$RSourcePath",
  silent = FALSE,
  ncores = 1,
  shapes = FALSE,
  working_timetable = FALSE,
  public_only = TRUE
)
UK2GTFS::gtfs_write(
  gtfs,
  folder = "$ROutputDir",
  name = "$ROutputName"
)
"@
Write-TextNoBom -Value $RScriptContent -Path $ConverterScript

Write-Host "Running UK2GTFS Network Rail CIF to GTFS evaluation."
Write-Host "Sample: $StagedSamplePath"
Write-Host "Output: $OutputZip"
& $Rscript.Source $ConverterScript
if ($LASTEXITCODE -ne 0) {
    $Metadata.status = "failed"
    $Metadata.error = "UK2GTFS conversion failed. Rscript exit code: $LASTEXITCODE"
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 5
}

if (-not (Test-Path -LiteralPath $OutputZip)) {
    $Metadata.status = "failed"
    $Metadata.error = "UK2GTFS completed but did not create expected GTFS zip: $OutputZip"
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 5
}

python -m fen_routing.transit.rail_gtfs_evaluation validate --input $OutputZip --report $ValidationReport
$ValidationExitCode = $LASTEXITCODE
if (Test-Path -LiteralPath $ValidationReport) {
    $Validation = Get-Content -LiteralPath $ValidationReport -Raw | ConvertFrom-Json
    $Metadata.validation_graph_build_eligible = [bool]$Validation.graph_build_eligible
}

if ($ValidationExitCode -ne 0) {
    $Metadata.status = "validation_failed"
    $Metadata.error = "Generated GTFS failed validation. See $ValidationReport"
    Write-Host "ERROR: $($Metadata.error)"
    Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode $ValidationExitCode
}

$Metadata.status = "success"
Write-Host "Network Rail sample conversion succeeded."
Write-Host "Generated GTFS: $OutputZip"
Write-Host "Validation report: $ValidationReport"
Complete-Evaluation -Metadata $Metadata -MetadataPath $MetadataPath -ExitCode 0
