param(
    [string]$BaseUrl = "http://127.0.0.1:8000",
    [Nullable[datetime]]$DepartAt = $null
)
$ErrorActionPreference = "Stop"
$At = [DateTime]::UtcNow.Date.AddHours(10)
if ($At -le [DateTime]::UtcNow) { $At = $At.AddDays(1) }
if ($null -ne $DepartAt) { $At = $DepartAt.ToUniversalTime() }
$Cases = @(
    @{ mode = "bus"; leg = "BUS"; origin = @{lat=52.9539; lon=-1.1505}; destination = @{lat=52.9261; lon=-1.2157} },
    @{ mode = "train"; leg = "RAIL"; origin = @{lat=52.9471; lon=-1.1468}; destination = @{lat=52.9153; lon=-1.4634} }
)
foreach ($Case in $Cases) {
    $Body = @{
        origin = $Case.origin
        destination = $Case.destination
        time = @{ mode = "depart_at"; at = $At.ToString("o") }
        modes = @($Case.mode)
    } | ConvertTo-Json -Depth 6
    $Result = Invoke-RestMethod "$BaseUrl/v1/routes/plan" -Method Post -ContentType application/json -Body $Body -TimeoutSec 180
    $Route = $Result.routes | Where-Object mode -eq $Case.mode | Select-Object -First 1
    if ($Route.status -ne "available" -or $Case.leg -notin $Route.legs.mode) {
        throw "$($Case.mode) smoke failed: $($Route | ConvertTo-Json -Depth 8 -Compress)"
    }
    if ($Route.duration_seconds -le 0) { throw "$($Case.mode) returned no travel time." }
    if ($Route.fare.status -ne "available" -and $null -ne $Route.fare.amount_pence) {
        throw "$($Case.mode) returned a price without an available fare."
    }
    [pscustomobject]@{
        mode = $Route.mode
        status = $Route.status
        minutes = [math]::Round($Route.duration_seconds/60, 1)
        legs = ($Route.legs.mode -join ",")
        fare_status = $Route.fare.status
        departure = $At.ToString("o")
    }
}
$MatchBody = @{
    worker = @{ current_location = $Cases[1].origin }
    jobs = @(@{
        job_id = "synthetic-transit-smoke"
        price_pence = 2000
        task_duration_minutes = 60
        location = $Cases[1].destination
        starts_at = $At.AddHours(2).ToString("o")
    })
    travel = @{ modes = @("walk", "bicycle", "car", "bus", "train"); return_journey = $false }
} | ConvertTo-Json -Depth 8
$Match = Invoke-RestMethod "$BaseUrl/v1/jobs/match" -Method Post -ContentType application/json -Body $MatchBody -TimeoutSec 180
if ($Match.ranked_jobs.Count -ne 1) { throw "Five-mode job matching returned no result." }
Write-Host "Five-mode job matching passed (synthetic request only; no job or application was created)."
