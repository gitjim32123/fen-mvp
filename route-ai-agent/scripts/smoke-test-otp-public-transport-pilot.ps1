param(
    [string]$OtpBaseUrl = "http://127.0.0.1:8083",
    [string]$GraphqlPath = "/otp/gtfs/v1"
)

$ErrorActionPreference = "Stop"

$Endpoint = "$($OtpBaseUrl.TrimEnd('/'))$GraphqlPath"

function Invoke-OtpGraphql {
    param([string]$Query)
    $Body = @{ query = $Query } | ConvertTo-Json -Depth 8
    Invoke-RestMethod -Uri $Endpoint -Method Post -ContentType "application/json" -Body $Body
}

function Convert-SummaryJson {
    param([object]$Value)
    if ($null -eq $Value) {
        return $null
    }
    return $Value | ConvertTo-Json -Depth 10
}

Write-Host "Checking OTP public-transport-pilot GraphQL endpoint: $Endpoint"

$TypeResponse = Invoke-OtpGraphql -Query "{ __typename }"
if ($TypeResponse.errors) {
    throw "OTP GraphQL endpoint responded with errors: $($TypeResponse.errors | ConvertTo-Json -Depth 8)"
}
Write-Host "OTP GraphQL endpoint responded."

$SchemaResponse = Invoke-OtpGraphql -Query "{ __schema { queryType { fields { name } } } }"
if ($SchemaResponse.errors) {
    throw "OTP schema introspection failed: $($SchemaResponse.errors | ConvertTo-Json -Depth 8)"
}
$Fields = @($SchemaResponse.data.__schema.queryType.fields | ForEach-Object { $_.name })
Write-Host "GraphQL query field count: $($Fields.Count)"

$TransitDetected = $false
$BusDetected = $false
$RailDetected = $false
$TransitQueryUsed = $null
$TransitResultSummary = $null

if ($Fields -contains "routes") {
    $TransitQueryUsed = "routes(transportModes: [BUS]), routes(transportModes: [RAIL])"

    $BusRoutesResponse = Invoke-OtpGraphql -Query "{ routes(transportModes: [BUS]) { gtfsId shortName longName mode } }"
    if (-not $BusRoutesResponse.errors) {
        $BusRoutes = @($BusRoutesResponse.data.routes)
        $BusDetected = $BusRoutes.Count -gt 0
    }

    $RailRoutesResponse = Invoke-OtpGraphql -Query "{ routes(transportModes: [RAIL]) { gtfsId shortName longName mode } }"
    if (-not $RailRoutesResponse.errors) {
        $RailRoutes = @($RailRoutesResponse.data.routes)
        $RailDetected = $RailRoutes.Count -gt 0
    }

    $TransitDetected = $BusDetected -or $RailDetected
    $BusRouteCount = 0
    $RailRouteCount = 0
    $FirstBusRoute = $null
    $FirstRailRoute = $null
    if ($null -ne $BusRoutes) {
        $BusRouteCount = $BusRoutes.Count
        $FirstBusRoute = $BusRoutes | Select-Object -First 1
    }
    if ($null -ne $RailRoutes) {
        $RailRouteCount = $RailRoutes.Count
        $FirstRailRoute = $RailRoutes | Select-Object -First 1
    }
    $TransitResultSummary = [ordered]@{
        bus_route_count = $BusRouteCount
        rail_route_count = $RailRouteCount
        first_bus_route = $FirstBusRoute
        first_rail_route = $FirstRailRoute
    }
}

if ((-not $BusDetected -or -not $RailDetected) -and $Fields -contains "routes") {
    $AllRoutesResponse = Invoke-OtpGraphql -Query "{ routes { gtfsId shortName longName mode } }"
    if (-not $AllRoutesResponse.errors) {
        $AllRoutes = @($AllRoutesResponse.data.routes)
        $AllBusRoutes = @($AllRoutes | Where-Object { $_.mode -eq "BUS" })
        $AllRailRoutes = @($AllRoutes | Where-Object { $_.mode -eq "RAIL" })
        $TransitDetected = $AllRoutes.Count -gt 0
        $BusDetected = $BusDetected -or ($AllBusRoutes.Count -gt 0)
        $RailDetected = $RailDetected -or ($AllRailRoutes.Count -gt 0)
        $TransitResultSummary = [ordered]@{
            route_count = $AllRoutes.Count
            bus_route_count = $AllBusRoutes.Count
            rail_route_count = $AllRailRoutes.Count
            first_bus_route = $AllBusRoutes | Select-Object -First 1
            first_rail_route = $AllRailRoutes | Select-Object -First 1
            first_route = $AllRoutes | Select-Object -First 1
        }
    }
}

if (-not $TransitDetected -and $Fields -contains "quays") {
    $TransitQueryUsed = "quays"
    $QuaysResponse = Invoke-OtpGraphql -Query "{ quays(first: 1) { edges { node { gtfsId name } } } }"
    if (-not $QuaysResponse.errors) {
        $Edges = @($QuaysResponse.data.quays.edges)
        $TransitDetected = $Edges.Count -gt 0
        $TransitResultSummary = [ordered]@{
            quay_count_sampled = $Edges.Count
            first_quay = $Edges | Select-Object -First 1
        }
    }
}

$Result = [ordered]@{
    endpoint = $Endpoint
    graphql_responded = $true
    query_field_count = $Fields.Count
    transit_query_used = $TransitQueryUsed
    transit_data_detected = $TransitDetected
    bus_transit_data_detected = $BusDetected
    rail_transit_data_detected = $RailDetected
    transit_result_summary = Convert-SummaryJson $TransitResultSummary
}

$Result | ConvertTo-Json -Depth 10

if (-not $TransitDetected) {
    throw "OTP responded, but transit data was not detected with the supported smoke queries."
}
if (-not $BusDetected) {
    throw "OTP responded and transit data was detected, but no BUS route was exposed by the supported smoke queries."
}
if (-not $RailDetected) {
    throw "OTP responded and transit data was detected, but no RAIL route was exposed by the supported smoke queries."
}
