param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string[]]$GtfsUrls = @(),
    [string[]]$TransXChangeUrls = @()
)

$ErrorActionPreference = "Stop"

$PilotRoot = Join-Path $ProjectRoot "otp\data\bus\pilot"
$RawDir = Join-Path $PilotRoot "raw"
$GtfsDir = Join-Path $PilotRoot "gtfs"
$MetadataPath = Join-Path $PilotRoot "metadata.json"

New-Item -ItemType Directory -Force -Path $RawDir, $GtfsDir | Out-Null

if ($GtfsUrls.Count -eq 0 -and $TransXChangeUrls.Count -eq 0) {
    throw "Provide BODS GTFS URLs with -GtfsUrls. If only TransXChange is available, pass -TransXChangeUrls and run conversion before graph build."
}

$downloaded = @()
foreach ($Url in $GtfsUrls) {
    $Name = Split-Path ([uri]$Url).AbsolutePath -Leaf
    if ([string]::IsNullOrWhiteSpace($Name)) {
        $Name = "bods-gtfs-$($downloaded.Count + 1).zip"
    }
    $Target = Join-Path $GtfsDir $Name
    Invoke-WebRequest -Uri $Url -OutFile $Target
    $downloaded += @{ url = $Url; target = $Target; format = "GTFS" }
}

foreach ($Url in $TransXChangeUrls) {
    $Name = Split-Path ([uri]$Url).AbsolutePath -Leaf
    if ([string]::IsNullOrWhiteSpace($Name)) {
        $Name = "bods-transxchange-$($downloaded.Count + 1).zip"
    }
    $Target = Join-Path $RawDir $Name
    Invoke-WebRequest -Uri $Url -OutFile $Target
    $downloaded += @{ url = $Url; target = $Target; format = "TransXChange" }
}

$metadata = [ordered]@{
    regions = @("South Yorkshire", "Nottinghamshire", "Derbyshire")
    source = "BODS timetable data"
    retrieved_at = (Get-Date).ToUniversalTime().ToString("o")
    downloads = $downloaded
    notes = "GTFS can be used directly by OTP. TransXChange requires conversion before bus routing can be enabled."
}

$metadata | ConvertTo-Json -Depth 8 | Set-Content -Path $MetadataPath -Encoding UTF8
Write-Host "BODS pilot metadata written to $MetadataPath"
