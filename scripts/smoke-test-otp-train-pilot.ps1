param(
    [string]$OtpBaseUrl = "http://127.0.0.1:8082",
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

Write-Host "Checking OTP train-pilot GraphQL endpoint: $Endpoint"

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
$RailDetected = $false
$TransitQueryUsed = $null
$TransitResultSummary = $null

if ($Fields -contains "routes") {
    $TransitQueryUsed = "routes(transportModes: [RAIL])"
    $RoutesResponse = Invoke-OtpGraphql -Query "{ routes(transportModes: [RAIL]) { gtfsId shortName longName mode } }"
    if (-not $RoutesResponse.errors) {
        $Routes = @($RoutesResponse.data.routes)
        $TransitDetected = $Routes.Count -gt 0
        $RailDetected = $Routes.Count -gt 0
        $TransitResultSummary = [ordered]@{
            rail_route_count = $Routes.Count
            first_rail_route = $Routes | Select-Object -First 1
        }
    }
}

if (-not $RailDetected -and $Fields -contains "routes") {
    $TransitQueryUsed = "routes"
    $AllRoutesResponse = Invoke-OtpGraphql -Query "{ routes { gtfsId shortName longName mode } }"
    if (-not $AllRoutesResponse.errors) {
        $AllRoutes = @($AllRoutesResponse.data.routes)
        $RailRoutes = @($AllRoutes | Where-Object { $_.mode -eq "RAIL" })
        $TransitDetected = $AllRoutes.Count -gt 0
        $RailDetected = $RailRoutes.Count -gt 0
        $TransitResultSummary = [ordered]@{
            route_count = $AllRoutes.Count
            rail_route_count = $RailRoutes.Count
            first_rail_route = $RailRoutes | Select-Object -First 1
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
    rail_transit_data_detected = $RailDetected
    transit_result_summary = Convert-SummaryJson $TransitResultSummary
}

$Result | ConvertTo-Json -Depth 10

if (-not $TransitDetected) {
    throw "OTP responded, but transit data was not detected with the supported smoke queries."
}
if (-not $RailDetected) {
    throw "OTP responded and transit data was detected, but no RAIL route was exposed by the supported smoke queries."
}
