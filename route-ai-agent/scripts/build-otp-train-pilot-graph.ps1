param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "16G",
    [string]$GtfsPath = (Join-Path (Resolve-Path "$PSScriptRoot\..").Path "otp\data\rail\pilot\gtfs\network-rail-sample-gtfs-20260620-091459.zip"),
    [switch]$IncludeOsm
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
        throw "Refusing to modify path outside train-pilot directory: $resolvedPath"
    }
}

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

function Write-CsvNoBom {
    param(
        [object[]]$Rows,
        [string]$Path
    )
    $csv = @($Rows | ConvertTo-Csv -NoTypeInformation)
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, (($csv -join "`r`n") + "`r`n"), $encoding)
}

function New-StringSet {
    return ,[System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
}

function Repair-GtfsForOtp {
    param(
        [string]$InputZip,
        [string]$OutputZip,
        [string]$WorkDir
    )

    if (Test-Path -LiteralPath $WorkDir) {
        Remove-Item -LiteralPath $WorkDir -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
    Expand-Archive -LiteralPath $InputZip -DestinationPath $WorkDir -Force

    $StopsPath = Join-Path $WorkDir "stops.txt"
    $StopTimesPath = Join-Path $WorkDir "stop_times.txt"
    $TripsPath = Join-Path $WorkDir "trips.txt"
    $RoutesPath = Join-Path $WorkDir "routes.txt"
    $CalendarPath = Join-Path $WorkDir "calendar.txt"
    $CalendarDatesPath = Join-Path $WorkDir "calendar_dates.txt"

    $Stops = @(Import-Csv -LiteralPath $StopsPath)
    $StopIds = New-StringSet
    foreach ($Stop in $Stops) {
        [void]$StopIds.Add([string]$Stop.stop_id)
    }

    $StopTimes = @(Import-Csv -LiteralPath $StopTimesPath)
    $OriginalStopTimeCount = $StopTimes.Count
    $StopTimesWithKnownStops = @($StopTimes | Where-Object { $StopIds.Contains([string]$_.stop_id) })
    $RemovedStopTimeCount = $OriginalStopTimeCount - $StopTimesWithKnownStops.Count

    $TripStopCounts = @{}
    foreach ($StopTime in $StopTimesWithKnownStops) {
        $TripId = [string]$StopTime.trip_id
        if (-not $TripStopCounts.ContainsKey($TripId)) {
            $TripStopCounts[$TripId] = 0
        }
        $TripStopCounts[$TripId] += 1
    }
    $ValidTripIds = New-StringSet
    foreach ($TripId in $TripStopCounts.Keys) {
        if ($TripStopCounts[$TripId] -ge 2) {
            [void]$ValidTripIds.Add([string]$TripId)
        }
    }

    $Trips = @(Import-Csv -LiteralPath $TripsPath)
    $OriginalTripCount = $Trips.Count
    $TripsWithStopTimes = @($Trips | Where-Object { $ValidTripIds.Contains([string]$_.trip_id) })
    $RemovedTripCount = $OriginalTripCount - $TripsWithStopTimes.Count
    $StopTimesForValidTrips = @($StopTimesWithKnownStops | Where-Object { $ValidTripIds.Contains([string]$_.trip_id) })

    $RouteIds = New-StringSet
    $ServiceIds = New-StringSet
    foreach ($Trip in $TripsWithStopTimes) {
        [void]$RouteIds.Add([string]$Trip.route_id)
        [void]$ServiceIds.Add([string]$Trip.service_id)
    }

    $Routes = @(Import-Csv -LiteralPath $RoutesPath)
    $OriginalRouteCount = $Routes.Count
    $RoutesWithTrips = @($Routes | Where-Object { $RouteIds.Contains([string]$_.route_id) })
    $RemovedRouteCount = $OriginalRouteCount - $RoutesWithTrips.Count

    if ($StopTimesForValidTrips.Count -lt 1 -or $TripsWithStopTimes.Count -lt 1 -or $RoutesWithTrips.Count -lt 1) {
        throw "GTFS repair removed too much data for OTP build: stop_times=$($StopTimesForValidTrips.Count), trips=$($TripsWithStopTimes.Count), routes=$($RoutesWithTrips.Count)"
    }

    Write-CsvNoBom -Rows $StopTimesForValidTrips -Path $StopTimesPath
    Write-CsvNoBom -Rows $TripsWithStopTimes -Path $TripsPath
    Write-CsvNoBom -Rows $RoutesWithTrips -Path $RoutesPath

    $RemovedCalendarCount = 0
    if (Test-Path -LiteralPath $CalendarPath) {
        $Calendar = @(Import-Csv -LiteralPath $CalendarPath)
        $OriginalCalendarCount = $Calendar.Count
        $CalendarWithTrips = @($Calendar | Where-Object { $ServiceIds.Contains([string]$_.service_id) })
        $RemovedCalendarCount = $OriginalCalendarCount - $CalendarWithTrips.Count
        Write-CsvNoBom -Rows $CalendarWithTrips -Path $CalendarPath
    }

    $RemovedCalendarDatesCount = 0
    if (Test-Path -LiteralPath $CalendarDatesPath) {
        $CalendarDates = @(Import-Csv -LiteralPath $CalendarDatesPath)
        $CalendarDatesWithTrips = @($CalendarDates | Where-Object { $ServiceIds.Contains([string]$_.service_id) })
        $RemovedCalendarDatesCount = $CalendarDates.Count - $CalendarDatesWithTrips.Count
        if ($CalendarDatesWithTrips.Count -gt 0) {
            Write-CsvNoBom -Rows $CalendarDatesWithTrips -Path $CalendarDatesPath
        }
        else {
            Remove-Item -LiteralPath $CalendarDatesPath -Force
        }
    }

    if (Test-Path -LiteralPath $OutputZip) {
        Remove-Item -LiteralPath $OutputZip -Force
    }
    Compress-Archive -Path (Join-Path $WorkDir "*") -DestinationPath $OutputZip -Force
    Remove-Item -LiteralPath $WorkDir -Recurse -Force

    return [ordered]@{
        input_path = $InputZip
        output_path = $OutputZip
        removed_stop_times_missing_stops = $RemovedStopTimeCount
        removed_trips_without_two_stop_times = $RemovedTripCount
        removed_routes_without_trips = $RemovedRouteCount
        removed_calendar_rows_without_trips = $RemovedCalendarCount
        removed_calendar_dates_without_trips = $RemovedCalendarDatesCount
        output_size_bytes = (Get-Item -LiteralPath $OutputZip).Length
    }
}

function New-TrainPilotBuildConfig {
    param(
        [string]$GraphDir,
        [string]$GraphPath,
        [string]$OsmFile,
        [bool]$IncludeOsm
    )

    $config = [ordered]@{
        configVersion = "phase-5c-train-pilot"
        dataImportReport = $true
        buildReportDir = "$(Convert-ToFileUri $GraphDir)/report"
        graph = Convert-ToFileUri $GraphPath
    }

    if ($IncludeOsm) {
        $config.osm = @(
            @{
                source = Convert-ToFileUri $OsmFile
            }
        )
    }

    return $config
}

$OtpJar = Join-Path $ProjectRoot "otp\otp.jar"
$OtpRoot = Join-Path $ProjectRoot "otp"
$OsmFile = Join-Path $ProjectRoot "otp\data\osm\uk.osm.pbf"
$TrainOtpBase = Join-Path $ProjectRoot "otp\train-pilot"
$BuildsDir = Join-Path $TrainOtpBase "builds"
$CurrentDir = Join-Path $TrainOtpBase "current"
$PreviousDir = Join-Path $TrainOtpBase "previous"
$FailedDir = Join-Path $TrainOtpBase "failed"
$RootMetadataPath = Join-Path $TrainOtpBase "build-metadata.json"

if (-not (Test-Path -LiteralPath $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if ($IncludeOsm -and -not (Test-Path -LiteralPath $OsmFile)) {
    throw "OSM file not found: $OsmFile"
}
if (-not (Test-Path -LiteralPath $GtfsPath)) {
    throw "Rail GTFS sample not found: $GtfsPath"
}

New-Item -ItemType Directory -Force -Path $TrainOtpBase, $BuildsDir, $FailedDir | Out-Null
$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$StagingDir = Join-Path $BuildsDir "build-$Timestamp"
$StagingDataDir = Join-Path $StagingDir "data"
$GraphDir = Join-Path $StagingDataDir "graph"
$GraphPath = Join-Path $GraphDir "graph.obj"
$BuildMetadataPath = Join-Path $StagingDir "build-metadata.json"
$BuildStartedAt = (Get-Date).ToUniversalTime()

Assert-UnderPath -Path $StagingDir -BasePath $TrainOtpBase
New-Item -ItemType Directory -Force -Path $StagingDir, $StagingDataDir, $GraphDir | Out-Null

Copy-Item -LiteralPath (Join-Path $OtpRoot "otp-config.json") -Destination $StagingDir -Force
Copy-Item -LiteralPath (Join-Path $OtpRoot "router-config.json") -Destination $StagingDir -Force
$GtfsCopyPath = Join-Path $StagingDir "network-rail-sample-otp-ready.gtfs.zip"
$GtfsRepairWorkDir = Join-Path $StagingDir "gtfs-repair-work"
$GtfsRepairMetadata = Repair-GtfsForOtp -InputZip $GtfsPath -OutputZip $GtfsCopyPath -WorkDir $GtfsRepairWorkDir

$BuildConfig = New-TrainPilotBuildConfig -GraphDir $GraphDir -GraphPath $GraphPath -OsmFile $OsmFile -IncludeOsm ([bool]$IncludeOsm)
Write-JsonNoBom -Value $BuildConfig -Path (Join-Path $StagingDir "build-config.json")

$BuildMetadata = [ordered]@{
    phase = "5C"
    task = "train_pilot_otp_graph_build"
    status = "running"
    build_started_at = $BuildStartedAt.ToString("o")
    build_completed_at = $null
    otp_version = "2.9.0"
    java_heap = $JavaHeap
    project_root = $ProjectRoot
    build_directory = $StagingDir
    graph_path = $GraphPath
    graph_size_bytes = $null
    gtfs_source = (Resolve-Path -LiteralPath $GtfsPath).Path
    gtfs_size_bytes = (Get-Item -LiteralPath $GtfsPath).Length
    staged_gtfs_path = $GtfsCopyPath
    staged_gtfs_size_bytes = (Get-Item -LiteralPath $GtfsCopyPath).Length
    staged_gtfs_repair = $GtfsRepairMetadata
    include_osm = [bool]$IncludeOsm
    osm_path = if ($IncludeOsm) { (Resolve-Path -LiteralPath $OsmFile).Path } else { $null }
    command = "java -Xmx$JavaHeap -jar $OtpJar --build --save $StagingDir"
    scope = if ($IncludeOsm) { "isolated train-pilot graph using tiny validated Network Rail GTFS sample plus explicitly requested existing OSM; no API train mode enablement" } else { "isolated GTFS-only train-pilot graph using tiny validated Network Rail GTFS sample only; no API train mode enablement" }
    error = $null
}
Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

try {
    Write-Host "Building isolated OTP train-pilot graph. Existing OSM-only and bus-pilot graph paths are not modified."
    Write-Host "Staging directory: $StagingDir"
    Write-Host "Rail GTFS sample: $GtfsPath"
    Write-Host "OTP-ready staged GTFS: $GtfsCopyPath"
    Write-Host "Include OSM: $([bool]$IncludeOsm)"
    Write-Host "Java heap: $JavaHeap"

    java "-Xmx$JavaHeap" -jar $OtpJar --build --save $StagingDir
    if ($LASTEXITCODE -ne 0) {
        throw "OTP build failed with exit code $LASTEXITCODE"
    }
    if (-not (Test-Path -LiteralPath $GraphPath)) {
        throw "OTP build completed but graph.obj was not created: $GraphPath"
    }

    $BuildMetadata.status = "success"
    $BuildMetadata.build_completed_at = (Get-Date).ToUniversalTime().ToString("o")
    $BuildMetadata.graph_size_bytes = (Get-Item -LiteralPath $GraphPath).Length
    Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

    if (Test-Path -LiteralPath $PreviousDir) {
        Assert-UnderPath -Path $PreviousDir -BasePath $TrainOtpBase
        Remove-Item -LiteralPath $PreviousDir -Recurse -Force
    }
    if (Test-Path -LiteralPath $CurrentDir) {
        Assert-UnderPath -Path $CurrentDir -BasePath $TrainOtpBase
        Move-Item -LiteralPath $CurrentDir -Destination $PreviousDir
    }
    Move-Item -LiteralPath $StagingDir -Destination $CurrentDir

    $CurrentGraphDir = Join-Path $CurrentDir "data\graph"
    $CurrentGraphPath = Join-Path $CurrentGraphDir "graph.obj"
    $CurrentBuildConfig = New-TrainPilotBuildConfig -GraphDir $CurrentGraphDir -GraphPath $CurrentGraphPath -OsmFile $OsmFile -IncludeOsm ([bool]$IncludeOsm)
    Write-JsonNoBom -Value $CurrentBuildConfig -Path (Join-Path $CurrentDir "build-config.json")

    $BuildMetadata["build_directory"] = $CurrentDir
    $BuildMetadata["graph_path"] = $CurrentGraphPath
    Write-JsonNoBom -Value $BuildMetadata -Path (Join-Path $CurrentDir "build-metadata.json")
    Copy-Item -LiteralPath (Join-Path $CurrentDir "build-metadata.json") -Destination $RootMetadataPath -Force

    Write-Host "Train-pilot graph build succeeded."
    Write-Host "Current graph: $CurrentGraphPath"
    Write-Host "Graph size bytes: $($BuildMetadata.graph_size_bytes)"
}
catch {
    $BuildMetadata.status = "failed"
    $BuildMetadata.build_completed_at = (Get-Date).ToUniversalTime().ToString("o")
    $BuildMetadata.error = $_.Exception.Message
    Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

    $FailedTarget = Join-Path $FailedDir "build-$Timestamp"
    Assert-UnderPath -Path $FailedTarget -BasePath $TrainOtpBase
    if (Test-Path -LiteralPath $FailedTarget) {
        Remove-Item -LiteralPath $FailedTarget -Recurse -Force
    }
    Move-Item -LiteralPath $StagingDir -Destination $FailedTarget
    Copy-Item -LiteralPath (Join-Path $FailedTarget "build-metadata.json") -Destination $RootMetadataPath -Force
    throw "Train-pilot graph build failed. Existing graphs were preserved. Details: $($_.Exception.Message)"
}
