param(
    [string]$ApiBaseUrl = "http://127.0.0.1:8000",
    [string]$DepartAt = "2026-06-20T10:00:00+01:00",
    [string]$ArriveBy = "2026-06-20T12:00:00+01:00"
)

$ErrorActionPreference = "Stop"

$Endpoint = "$($ApiBaseUrl.TrimEnd('/'))/v1/routes/plan"

$Locations = @{
    harworth_bircotes = @{ lat = 53.4172; lon = -1.0750 }
    worksop = @{ lat = 53.3038; lon = -1.1246 }
    doncaster = @{ lat = 53.5228; lon = -1.1285 }
    sheffield = @{ lat = 53.3811; lon = -1.4701 }
    nottingham = @{ lat = 52.9548; lon = -1.1581 }
}

$Pairs = @(
    @{
        name = "Harworth/Bircotes to Worksop"
        origin = $Locations.harworth_bircotes
        destination = $Locations.worksop
    },
    @{
        name = "Harworth/Bircotes to Doncaster"
        origin = $Locations.harworth_bircotes
        destination = $Locations.doncaster
    },
    @{
        name = "Harworth/Bircotes to Sheffield"
        origin = $Locations.harworth_bircotes
        destination = $Locations.sheffield
    },
    @{
        name = "Worksop to Sheffield"
        origin = $Locations.worksop
        destination = $Locations.sheffield
    },
    @{
        name = "Worksop to Nottingham"
        origin = $Locations.worksop
        destination = $Locations.nottingham
    }
)

$Modes = @("bus", "public_transport")
$TimeSpecs = @(
    @{ mode = "depart_at"; at = $DepartAt },
    @{ mode = "arrive_by"; at = $ArriveBy }
)

function Add-Failure {
    param(
        [System.Collections.Generic.List[string]]$Failures,
        [string]$Message
    )
    $Failures.Add($Message) | Out-Null
}

function Has-Warning {
    param(
        [object[]]$Warnings,
        [string]$Code,
        [string]$Text
    )
    foreach ($warning in $Warnings) {
        if ($warning.code -eq $Code) {
            return $true
        }
        if ($warning.message -and $warning.message.ToLowerInvariant().Contains($Text)) {
            return $true
        }
    }
    return $false
}

function Test-AvailableRoute {
    param(
        [object]$Route,
        [object]$Response,
        [string]$Label
    )

    $Failures = [System.Collections.Generic.List[string]]::new()
    $Legs = @($Route.legs)
    $BusLegs = @($Legs | Where-Object { $_.mode -eq "BUS" })
    $WalkLegs = @($Legs | Where-Object { $_.mode -eq "WALK" })

    if ($BusLegs.Count -lt 1) {
        Add-Failure $Failures "$Label returned available without a BUS leg."
    }
    if (@($Legs | Where-Object { $_.mode -notin @("WALK", "BUS") }).Count -gt 0) {
        Add-Failure $Failures "$Label returned a non-WALK/BUS leg."
    }
    if ($WalkLegs.Count -lt 1) {
        Add-Failure $Failures "$Label returned no WALK access, egress, or transfer leg."
    }
    if (@($BusLegs | Where-Object { $_.route_short_name }).Count -lt 1) {
        Add-Failure $Failures "$Label did not expose route_short_name on any BUS leg."
    }
    if (@($BusLegs | Where-Object { $_.operator }).Count -lt 1) {
        Add-Failure $Failures "$Label did not expose operator on any BUS leg."
    }
    if (@($BusLegs | Where-Object { $_.realtime_status -ne "not_included" }).Count -gt 0) {
        Add-Failure $Failures "$Label returned BUS realtime_status other than not_included."
    }
    if (-not $Route.fare -or $Route.fare.status -ne "not_loaded") {
        Add-Failure $Failures "$Label did not return fare.status = not_loaded."
    }
    if ($Route.fare -and $Route.fare.confidence -ne "UNAVAILABLE") {
        Add-Failure $Failures "$Label did not return fare.confidence = UNAVAILABLE."
    }
    if (-not (Has-Warning -Warnings @($Route.warnings) -Code "scheduled_bus_only" -Text "scheduled")) {
        Add-Failure $Failures "$Label did not include the scheduled-only warning."
    }
    if ($Route.confidence -ne "HIGH") {
        Add-Failure $Failures "$Label route confidence was $($Route.confidence), expected HIGH."
    }
    if ($Response.confidence -ne "MEDIUM") {
        Add-Failure $Failures "$Label response confidence was $($Response.confidence), expected MEDIUM."
    }

    return $Failures
}

$Results = @()
$Failures = [System.Collections.Generic.List[string]]::new()

foreach ($pair in $Pairs) {
    foreach ($mode in $Modes) {
        foreach ($timeSpec in $TimeSpecs) {
            $Label = "$($pair.name) / $mode / $($timeSpec.mode)"
            $Body = @{
                origin = $pair.origin
                destination = $pair.destination
                time = $timeSpec
                modes = @($mode)
            } | ConvertTo-Json -Depth 10

            try {
                $Response = Invoke-RestMethod `
                    -Uri $Endpoint `
                    -Method Post `
                    -ContentType "application/json" `
                    -Body $Body
            }
            catch {
                Add-Failure $Failures "$Label API request failed: $($_.Exception.Message)"
                $Results += [ordered]@{
                    route = $pair.name
                    mode = $mode
                    time_mode = $timeSpec.mode
                    status = "request_failed"
                    reason = $_.Exception.Message
                }
                continue
            }

            $Route = @($Response.routes) | Select-Object -First 1
            if ($null -eq $Route) {
                Add-Failure $Failures "$Label response did not contain a route."
                continue
            }

            if ($Route.status -eq "available") {
                $RouteFailures = Test-AvailableRoute -Route $Route -Response $Response -Label $Label
                foreach ($failure in $RouteFailures) {
                    Add-Failure $Failures $failure
                }
                $BusLeg = @($Route.legs | Where-Object { $_.mode -eq "BUS" }) | Select-Object -First 1
                $Results += [ordered]@{
                    route = $pair.name
                    mode = $mode
                    time_mode = $timeSpec.mode
                    status = $Route.status
                    duration_seconds = $Route.duration_seconds
                    bus_leg_count = @($Route.legs | Where-Object { $_.mode -eq "BUS" }).Count
                    walk_leg_count = @($Route.legs | Where-Object { $_.mode -eq "WALK" }).Count
                    route_short_name = $BusLeg.route_short_name
                    operator = $BusLeg.operator
                    trip_id = $BusLeg.trip_id
                    service_id = $BusLeg.service_id
                    confidence = $Route.confidence
                    response_confidence = $Response.confidence
                    fare_status = $Route.fare.status
                }
                continue
            }

            if ($Route.error -and $Route.error.code -and $Route.error.message) {
                $Results += [ordered]@{
                    route = $pair.name
                    mode = $mode
                    time_mode = $timeSpec.mode
                    status = $Route.status
                    reason = "$($Route.error.code): $($Route.error.message)"
                }
                continue
            }

            Add-Failure $Failures "$Label returned $($Route.status) without a typed error reason."
            $Results += [ordered]@{
                route = $pair.name
                mode = $mode
                time_mode = $timeSpec.mode
                status = $Route.status
                reason = "Missing typed error reason"
            }
        }
    }
}

$Summary = [ordered]@{
    endpoint = $Endpoint
    checked_at = (Get-Date).ToUniversalTime().ToString("o")
    total = $Results.Count
    available = @($Results | Where-Object { $_.status -eq "available" }).Count
    typed_failures = @($Results | Where-Object { $_.status -ne "available" }).Count
    failures = $Failures
    results = $Results
}

$Summary | ConvertTo-Json -Depth 10

if ($Failures.Count -gt 0) {
    throw "Bus route acceptance checks failed: $($Failures.Count)"
}
