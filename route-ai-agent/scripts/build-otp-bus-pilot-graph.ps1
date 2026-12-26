param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "16G",
    [string]$GtfsPath
)

$ErrorActionPreference = "Stop"

function Convert-ToFileUri {
    param([string]$Path)
    $resolved = [System.IO.Path]::GetFullPath($Path)
    return "file:///$($resolved.Replace('\', '/'))"
}

function Assert-UnderPath {
    param(
        [string]$Path,
        [string]$BasePath
    )
    $resolvedPath = [System.IO.Path]::GetFullPath($Path)
    $resolvedBase = [System.IO.Path]::GetFullPath($BasePath)
    if (-not $resolvedPath.StartsWith($resolvedBase, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to modify path outside bus-pilot directory: $resolvedPath"
    }
}

function Write-JsonNoBom {
    param(
        [object]$Value,
        [string]$Path,
        [int]$Depth = 8
    )
    $json = $Value | ConvertTo-Json -Depth $Depth
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $json, $encoding)
}

function New-BusPilotBuildConfig {
    param(
        [string]$GraphDir,
        [string]$GraphPath,
        [string]$OsmFile
    )

    return [ordered]@{
        configVersion = "phase-4e-bus-pilot"
        dataImportReport = $true
        buildReportDir = "$(Convert-ToFileUri $GraphDir)/report"
        graph = Convert-ToFileUri $GraphPath
        osm = @(
            @{
                source = Convert-ToFileUri $OsmFile
            }
        )
    }
}

$OtpJar = Join-Path $ProjectRoot "otp\otp.jar"
$OtpRoot = Join-Path $ProjectRoot "otp"
$OsmFile = Join-Path $ProjectRoot "otp\data\osm\uk.osm.pbf"
$PilotDataRoot = Join-Path $ProjectRoot "otp\data\bus\pilot"
$PilotGtfsDir = Join-Path $PilotDataRoot "gtfs"
$FilteredMetadataPath = Join-Path $PilotGtfsDir "filtered-metadata.json"
$BusOtpBase = Join-Path $ProjectRoot "otp\bus-pilot"
$BuildsDir = Join-Path $BusOtpBase "builds"
$CurrentDir = Join-Path $BusOtpBase "current"
$PreviousDir = Join-Path $BusOtpBase "previous"
$FailedDir = Join-Path $BusOtpBase "failed"
$RootMetadataPath = Join-Path $BusOtpBase "build-metadata.json"

if (-not (Test-Path $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if (-not (Test-Path $OsmFile)) {
    throw "OSM file not found: $OsmFile"
}
if (-not (Test-Path $FilteredMetadataPath)) {
    throw "Filtered GTFS metadata not found: $FilteredMetadataPath. Run scripts\validate-filter-bods-gtfs.ps1 first."
}

$FilteredMetadata = Get-Content -LiteralPath $FilteredMetadataPath -Raw | ConvertFrom-Json
if ($FilteredMetadata.graph_build_eligible -ne $true) {
    throw "Filtered GTFS is not graph-build eligible according to $FilteredMetadataPath"
}

if ([string]::IsNullOrWhiteSpace($GtfsPath)) {
    $LatestGtfs = Get-ChildItem -Path $PilotGtfsDir -Filter "bods-pilot-filtered-*.zip" -File |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    if ($null -eq $LatestGtfs) {
        throw "No filtered pilot GTFS zip found in $PilotGtfsDir"
    }
    $GtfsPath = $LatestGtfs.FullName
}
if (-not (Test-Path $GtfsPath)) {
    throw "Filtered pilot GTFS not found: $GtfsPath"
}

New-Item -ItemType Directory -Force -Path $BuildsDir, $FailedDir | Out-Null
$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$StagingDir = Join-Path $BuildsDir "build-$Timestamp"
$StagingDataDir = Join-Path $StagingDir "data"
$GraphDir = Join-Path $StagingDataDir "graph"
$GraphPath = Join-Path $GraphDir "graph.obj"
$BuildMetadataPath = Join-Path $StagingDir "build-metadata.json"
$BuildStartedAt = (Get-Date).ToUniversalTime()

Assert-UnderPath -Path $StagingDir -BasePath $BusOtpBase
New-Item -ItemType Directory -Force -Path $StagingDir, $StagingDataDir, $GraphDir | Out-Null

Copy-Item -LiteralPath (Join-Path $OtpRoot "otp-config.json") -Destination $StagingDir -Force
Copy-Item -LiteralPath (Join-Path $OtpRoot "router-config.json") -Destination $StagingDir -Force
$GtfsCopyPath = Join-Path $StagingDir "bods-pilot.gtfs.zip"
Copy-Item -LiteralPath $GtfsPath -Destination $GtfsCopyPath -Force

$BuildConfig = New-BusPilotBuildConfig -GraphDir $GraphDir -GraphPath $GraphPath -OsmFile $OsmFile
Write-JsonNoBom -Value $BuildConfig -Path (Join-Path $StagingDir "build-config.json")

$BuildMetadata = [ordered]@{
    status = "running"
    build_started_at = $BuildStartedAt.ToString("o")
    build_completed_at = $null
    otp_version = "2.9.0"
    java_heap = $JavaHeap
    project_root = $ProjectRoot
    build_directory = $StagingDir
    graph_path = $GraphPath
    graph_size_bytes = $null
    gtfs_path = (Resolve-Path -LiteralPath $GtfsPath).Path
    gtfs_size_bytes = (Get-Item -LiteralPath $GtfsPath).Length
    gtfs_metadata_path = $FilteredMetadataPath
    gtfs_metadata_source_sha256 = $FilteredMetadata.source_sha256
    gtfs_metadata_output_sha256 = $FilteredMetadata.output_sha256
    osm_path = (Resolve-Path -LiteralPath $OsmFile).Path
    command = "java -Xmx$JavaHeap -jar $OtpJar --build --save $StagingDir"
    error = $null
}
Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

try {
    Write-Host "Building separate OTP bus-pilot graph. Existing OSM-only graph paths are not modified."
    Write-Host "Staging directory: $StagingDir"
    Write-Host "Filtered GTFS: $GtfsPath"
    Write-Host "Java heap: $JavaHeap"

    java "-Xmx$JavaHeap" -jar $OtpJar --build --save $StagingDir
    if ($LASTEXITCODE -ne 0) {
        throw "OTP build failed with exit code $LASTEXITCODE"
    }
    if (-not (Test-Path $GraphPath)) {
        throw "OTP build completed but graph.obj was not created: $GraphPath"
    }

    $BuildMetadata.status = "success"
    $BuildMetadata.build_completed_at = (Get-Date).ToUniversalTime().ToString("o")
    $BuildMetadata.graph_size_bytes = (Get-Item -LiteralPath $GraphPath).Length
    Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

    if (Test-Path $PreviousDir) {
        Assert-UnderPath -Path $PreviousDir -BasePath $BusOtpBase
        Remove-Item -LiteralPath $PreviousDir -Recurse -Force
    }
    if (Test-Path $CurrentDir) {
        Assert-UnderPath -Path $CurrentDir -BasePath $BusOtpBase
        Move-Item -LiteralPath $CurrentDir -Destination $PreviousDir
    }
    Move-Item -LiteralPath $StagingDir -Destination $CurrentDir

    $CurrentGraphDir = Join-Path $CurrentDir "data\graph"
    $CurrentGraphPath = Join-Path $CurrentGraphDir "graph.obj"
    $CurrentBuildConfig = New-BusPilotBuildConfig -GraphDir $CurrentGraphDir -GraphPath $CurrentGraphPath -OsmFile $OsmFile
    Write-JsonNoBom -Value $CurrentBuildConfig -Path (Join-Path $CurrentDir "build-config.json")

    $BuildMetadata["build_directory"] = $CurrentDir
    $BuildMetadata["graph_path"] = $CurrentGraphPath
    Write-JsonNoBom -Value $BuildMetadata -Path (Join-Path $CurrentDir "build-metadata.json")
    Copy-Item -LiteralPath (Join-Path $CurrentDir "build-metadata.json") -Destination $RootMetadataPath -Force

    Write-Host "Bus-pilot graph build succeeded."
    Write-Host "Current graph: $CurrentGraphPath"
    Write-Host "Graph size bytes: $($BuildMetadata.graph_size_bytes)"
}
catch {
    $BuildMetadata.status = "failed"
    $BuildMetadata.build_completed_at = (Get-Date).ToUniversalTime().ToString("o")
    $BuildMetadata.error = $_.Exception.Message
    Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

    $FailedTarget = Join-Path $FailedDir "build-$Timestamp"
    Assert-UnderPath -Path $FailedTarget -BasePath $BusOtpBase
    if (Test-Path $FailedTarget) {
        Remove-Item -LiteralPath $FailedTarget -Recurse -Force
    }
    Move-Item -LiteralPath $StagingDir -Destination $FailedTarget
    Copy-Item -LiteralPath (Join-Path $FailedTarget "build-metadata.json") -Destination $RootMetadataPath -Force
    throw "Bus-pilot graph build failed. Previous graph was preserved. Details: $($_.Exception.Message)"
}
