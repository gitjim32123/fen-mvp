param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [switch]$SkipFullPytest
)

$ErrorActionPreference = "Stop"

function Invoke-PytestStep {
    param(
        [string]$Name,
        [string[]]$TestPaths
    )

    Write-Host ""
    Write-Host "== $Name =="
    if ($TestPaths.Count -gt 0) {
        python -m pytest @TestPaths
    }
    else {
        python -m pytest
    }
    if ($LASTEXITCODE -ne 0) {
        throw "$Name failed with exit code $LASTEXITCODE"
    }
}

Set-Location -LiteralPath $ProjectRoot

$StartedAt = (Get-Date).ToUniversalTime()
$FocusedTests = @(
    "tests\unit\test_route_models.py",
    "tests\unit\test_otp_client_time_semantics.py",
    "tests\unit\test_bus_routing_modes.py",
    "tests\unit\test_orchestrator.py",
    "tests\unit\test_train_routing_acceptance.py",
    "tests\unit\test_public_transport_routing_acceptance.py",
    "tests\unit\test_bus_fares.py",
    "tests\unit\test_train_fares.py",
    "tests\unit\test_cost_engine.py",
    "tests\unit\test_profitability_engine.py",
    "tests\unit\test_matching_engine.py",
    "tests\unit\test_source_status.py",
    "tests\api\test_routes_api.py",
    "tests\integration\test_bus_fares_integration.py"
)

$AssetChecks = [ordered]@{
    bus_pilot_gtfs_present = [bool](Get-ChildItem -Path "otp\data\bus\pilot\gtfs" -Filter "bods-pilot-filtered-*.zip" -File -ErrorAction SilentlyContinue | Select-Object -First 1)
    train_pilot_graph_present = Test-Path -LiteralPath "otp\train-pilot\current\data\graph\graph.obj"
    public_transport_pilot_graph_present = Test-Path -LiteralPath "otp\public-transport-pilot\current\data\graph\graph.obj"
    bus_fares_index_present = Test-Path -LiteralPath "otp\data\bus\pilot\fares\fares-index.json"
    train_fares_live_provider_expected = $false
}

Invoke-PytestStep -Name "Focused all-mode transport validation" -TestPaths $FocusedTests

if (-not $SkipFullPytest) {
    Invoke-PytestStep -Name "Full pytest suite" -TestPaths @()
}

$Result = [ordered]@{
    status = "passed"
    started_at = $StartedAt.ToString("o")
    completed_at = (Get-Date).ToUniversalTime().ToString("o")
    modes_validated = @("walk", "bicycle", "car", "bus", "train", "public_transport")
    route_behaviour_validated = @(
        "depart_at",
        "arrive_by",
        "typed_failure_handling",
        "source_metadata",
        "confidence_levels",
        "fare_and_cost_status",
        "no_invented_fares",
        "no_invented_route_times"
    )
    profitability_validated = @(
        "walk",
        "bicycle",
        "car",
        "bus_with_verified_fare",
        "bus_with_missing_fare",
        "train_with_fare_not_loaded",
        "public_transport_with_partial_fare"
    )
    matching_validated = @(
        "fully_costed_jobs_rank_above_equivalent_partial_cost_jobs",
        "partial_transit_jobs_remain_eligible",
        "unavailable_routes_do_not_outrank_available_routes"
    )
    assets = $AssetChecks
    notes = @(
        "Validation is test-contract based and does not require live OTP/API processes.",
        "Live train fares remain not_loaded until National Rail OJP or RDG static fare access is licensed and implemented.",
        "Bus fares require an official BODS fare index for runtime exact matching; fixture-backed tests validate exact and unmatched cases."
    )
}

Write-Host ""
Write-Host "All transport mode validation passed."
$Result | ConvertTo-Json -Depth 8
