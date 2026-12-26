param(
    [string]$OtpBaseUrl = "http://127.0.0.1:8081",
    [string]$GraphqlPath = "/otp/gtfs/v1"
)

$ErrorActionPreference = "Stop"

$Endpoint = "$($OtpBaseUrl.TrimEnd('/'))$GraphqlPath"

function Invoke-OtpGraphql {
    param([string]$Query)
    $Body = @{ query = $Query } | ConvertTo-Json -Depth 8
    Invoke-RestMethod -Uri $Endpoint -Method Post -ContentType "application/json" -Body $Body
}

Write-Host "Checking OTP bus-pilot GraphQL endpoint: $Endpoint"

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
$TransitQueryUsed = $null
$TransitResultSummary = $null

if ($Fields -contains "routes") {
    $TransitQueryUsed = "routes"
    $RoutesResponse = Invoke-OtpGraphql -Query "{ routes(transportModes: [BUS]) { gtfsId shortName longName mode } }"
    if (-not $RoutesResponse.errors) {
        $Routes = @($RoutesResponse.data.routes)
        $TransitDetected = $Routes.Count -gt 0
        $TransitResultSummary = [ordered]@{
            route_count = $Routes.Count
            first_route = $Routes | Select-Object -First 1
        } | ConvertTo-Json -Depth 8
    }
}

if (-not $TransitDetected -and $Fields -contains "quays") {
    $TransitQueryUsed = "quays"
    $QuaysResponse = Invoke-OtpGraphql -Query "{ quays(first: 1) { edges { node { gtfsId name } } } }"
    if (-not $QuaysResponse.errors) {
        $Edges = @($QuaysResponse.data.quays.edges)
        $TransitDetected = $Edges.Count -gt 0
        $TransitResultSummary = $Edges | ConvertTo-Json -Depth 8
    }
}

$Result = [ordered]@{
    endpoint = $Endpoint
    graphql_responded = $true
    query_field_count = $Fields.Count
    transit_query_used = $TransitQueryUsed
    transit_data_detected = $TransitDetected
    transit_result_summary = $TransitResultSummary
}

$Result | ConvertTo-Json -Depth 8

if (-not $TransitDetected) {
    throw "OTP responded, but transit data was not detected with the supported smoke queries."
}
