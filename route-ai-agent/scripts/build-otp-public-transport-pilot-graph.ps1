param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$JavaHeap = "16G",
    [string]$BusGtfsPath,
    [string]$RailGtfsPath = (Join-Path (Resolve-Path "$PSScriptRoot\..").Path "otp\data\rail\pilot\gtfs\network-rail-sample-gtfs-20260620-091459.zip"),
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
        throw "Refusing to modify path outside public-transport-pilot directory: $resolvedPath"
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
    $StopTimesForValidTrips = @($StopTimesWithKnownStops | Where-Object {
            $ValidTripIds.Contains([string]$_.trip_id)
        })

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
        $CalendarDatesWithTrips = @($CalendarDates | Where-Object {
                $ServiceIds.Contains([string]$_.service_id)
            })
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

function New-PublicTransportBuildConfig {
    param(
        [string]$GraphDir,
        [string]$GraphPath,
        [string]$OsmFile,
        [bool]$IncludeOsm
    )

    $config = [ordered]@{
        configVersion = "phase-5e-public-transport-pilot"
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
$BusPilotGtfsDir = Join-Path $ProjectRoot "otp\data\bus\pilot\gtfs"
$FilteredMetadataPath = Join-Path $BusPilotGtfsDir "filtered-metadata.json"
$PublicTransportOtpBase = Join-Path $ProjectRoot "otp\public-transport-pilot"
$BuildsDir = Join-Path $PublicTransportOtpBase "builds"
$CurrentDir = Join-Path $PublicTransportOtpBase "current"
$PreviousDir = Join-Path $PublicTransportOtpBase "previous"
$FailedDir = Join-Path $PublicTransportOtpBase "failed"
$RootMetadataPath = Join-Path $PublicTransportOtpBase "build-metadata.json"

if (-not (Test-Path -LiteralPath $OtpJar)) {
    throw "OTP jar not found: $OtpJar"
}
if ($IncludeOsm -and -not (Test-Path -LiteralPath $OsmFile)) {
    throw "OSM file not found: $OsmFile"
}
if (-not (Test-Path -LiteralPath $FilteredMetadataPath)) {
    throw "Filtered bus GTFS metadata not found: $FilteredMetadataPath. Run scripts\validate-filter-bods-gtfs.ps1 first."
}

$FilteredMetadata = Get-Content -LiteralPath $FilteredMetadataPath -Raw | ConvertFrom-Json
if ($FilteredMetadata.graph_build_eligible -ne $true) {
    throw "Filtered bus GTFS is not graph-build eligible according to $FilteredMetadataPath"
}

if ([string]::IsNullOrWhiteSpace($BusGtfsPath)) {
    $LatestBusGtfs = Get-ChildItem -Path $BusPilotGtfsDir -Filter "bods-pilot-filtered-*.zip" -File |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
    if ($null -eq $LatestBusGtfs) {
        throw "No filtered bus pilot GTFS zip found in $BusPilotGtfsDir"
    }
    $BusGtfsPath = $LatestBusGtfs.FullName
}
if (-not (Test-Path -LiteralPath $BusGtfsPath)) {
    throw "Filtered bus pilot GTFS not found: $BusGtfsPath"
}
if (-not (Test-Path -LiteralPath $RailGtfsPath)) {
    throw "Rail GTFS sample not found: $RailGtfsPath"
}

New-Item -ItemType Directory -Force -Path $PublicTransportOtpBase, $BuildsDir, $FailedDir | Out-Null
$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$StagingDir = Join-Path $BuildsDir "build-$Timestamp"
$StagingDataDir = Join-Path $StagingDir "data"
$GraphDir = Join-Path $StagingDataDir "graph"
$GraphPath = Join-Path $GraphDir "graph.obj"
$BuildMetadataPath = Join-Path $StagingDir "build-metadata.json"
$BuildStartedAt = (Get-Date).ToUniversalTime()

Assert-UnderPath -Path $StagingDir -BasePath $PublicTransportOtpBase
New-Item -ItemType Directory -Force -Path $StagingDir, $StagingDataDir, $GraphDir | Out-Null

Copy-Item -LiteralPath (Join-Path $OtpRoot "otp-config.json") -Destination $StagingDir -Force
Copy-Item -LiteralPath (Join-Path $OtpRoot "router-config.json") -Destination $StagingDir -Force
$BusGtfsCopyPath = Join-Path $StagingDir "bods-pilot.gtfs.zip"
Copy-Item -LiteralPath $BusGtfsPath -Destination $BusGtfsCopyPath -Force
$RailGtfsCopyPath = Join-Path $StagingDir "network-rail-sample-otp-ready.gtfs.zip"
$RailGtfsRepairWorkDir = Join-Path $StagingDir "rail-gtfs-repair-work"
$RailGtfsRepairMetadata = Repair-GtfsForOtp -InputZip $RailGtfsPath -OutputZip $RailGtfsCopyPath -WorkDir $RailGtfsRepairWorkDir

$BuildConfig = New-PublicTransportBuildConfig -GraphDir $GraphDir -GraphPath $GraphPath -OsmFile $OsmFile -IncludeOsm ([bool]$IncludeOsm)
Write-JsonNoBom -Value $BuildConfig -Path (Join-Path $StagingDir "build-config.json")

$BuildMetadata = [ordered]@{
    phase = "5E"
    task = "public_transport_pilot_otp_graph_build"
    status = "running"
    build_started_at = $BuildStartedAt.ToString("o")
    build_completed_at = $null
    otp_version = "2.9.0"
    java_heap = $JavaHeap
    project_root = $ProjectRoot
    build_directory = $StagingDir
    graph_path = $GraphPath
    graph_size_bytes = $null
    bus_gtfs_source = (Resolve-Path -LiteralPath $BusGtfsPath).Path
    bus_gtfs_size_bytes = (Get-Item -LiteralPath $BusGtfsPath).Length
    bus_gtfs_metadata_path = $FilteredMetadataPath
    bus_gtfs_metadata_source_sha256 = $FilteredMetadata.source_sha256
    bus_gtfs_metadata_output_sha256 = $FilteredMetadata.output_sha256
    staged_bus_gtfs_path = $BusGtfsCopyPath
    rail_gtfs_source = (Resolve-Path -LiteralPath $RailGtfsPath).Path
    rail_gtfs_size_bytes = (Get-Item -LiteralPath $RailGtfsPath).Length
    staged_rail_gtfs_path = $RailGtfsCopyPath
    staged_rail_gtfs_size_bytes = (Get-Item -LiteralPath $RailGtfsCopyPath).Length
    staged_rail_gtfs_repair = $RailGtfsRepairMetadata
    include_osm = [bool]$IncludeOsm
    osm_path = if ($IncludeOsm) { (Resolve-Path -LiteralPath $OsmFile).Path } else { $null }
    command = "java -Xmx$JavaHeap -jar $OtpJar --build --save $StagingDir"
    scope = if ($IncludeOsm) {
        "combined public-transport pilot graph using filtered BODS bus GTFS plus tiny validated Network Rail train GTFS plus existing OSM; no fares or realtime/Darwin"
    } else {
        "combined GTFS-only public-transport pilot graph using filtered BODS bus GTFS plus tiny validated Network Rail train GTFS; no fares or realtime/Darwin"
    }
    error = $null
}
Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

try {
    Write-Host "Building combined OTP public-transport-pilot graph. Existing OSM-only, bus-pilot, and train-pilot graph paths are not modified."
    Write-Host "Staging directory: $StagingDir"
    Write-Host "Filtered bus GTFS: $BusGtfsPath"
    Write-Host "Rail GTFS sample: $RailGtfsPath"
    Write-Host "OTP-ready staged rail GTFS: $RailGtfsCopyPath"
    Write-Host "Include OSM: $([bool]$IncludeOsm)"
    if ($IncludeOsm) {
        Write-Host "OSM: $OsmFile"
    }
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
        Assert-UnderPath -Path $PreviousDir -BasePath $PublicTransportOtpBase
        Remove-Item -LiteralPath $PreviousDir -Recurse -Force
    }
    if (Test-Path -LiteralPath $CurrentDir) {
        Assert-UnderPath -Path $CurrentDir -BasePath $PublicTransportOtpBase
        Move-Item -LiteralPath $CurrentDir -Destination $PreviousDir
    }
    Move-Item -LiteralPath $StagingDir -Destination $CurrentDir

    $CurrentGraphDir = Join-Path $CurrentDir "data\graph"
    $CurrentGraphPath = Join-Path $CurrentGraphDir "graph.obj"
    $CurrentBuildConfig = New-PublicTransportBuildConfig -GraphDir $CurrentGraphDir -GraphPath $CurrentGraphPath -OsmFile $OsmFile -IncludeOsm ([bool]$IncludeOsm)
    Write-JsonNoBom -Value $CurrentBuildConfig -Path (Join-Path $CurrentDir "build-config.json")

    $BuildMetadata["build_directory"] = $CurrentDir
    $BuildMetadata["graph_path"] = $CurrentGraphPath
    Write-JsonNoBom -Value $BuildMetadata -Path (Join-Path $CurrentDir "build-metadata.json")
    Copy-Item -LiteralPath (Join-Path $CurrentDir "build-metadata.json") -Destination $RootMetadataPath -Force

    Write-Host "Public-transport-pilot graph build succeeded."
    Write-Host "Current graph: $CurrentGraphPath"
    Write-Host "Graph size bytes: $($BuildMetadata.graph_size_bytes)"
}
catch {
    $BuildMetadata.status = "failed"
    $BuildMetadata.build_completed_at = (Get-Date).ToUniversalTime().ToString("o")
    $BuildMetadata.error = $_.Exception.Message
    Write-JsonNoBom -Value $BuildMetadata -Path $BuildMetadataPath

    $FailedTarget = Join-Path $FailedDir "build-$Timestamp"
    Assert-UnderPath -Path $FailedTarget -BasePath $PublicTransportOtpBase
    if (Test-Path -LiteralPath $FailedTarget) {
        Remove-Item -LiteralPath $FailedTarget -Recurse -Force
    }
    Move-Item -LiteralPath $StagingDir -Destination $FailedTarget
    Copy-Item -LiteralPath (Join-Path $FailedTarget "build-metadata.json") -Destination $RootMetadataPath -Force
    throw "Public-transport-pilot graph build failed. Existing graphs were preserved. Details: $($_.Exception.Message)"
}
