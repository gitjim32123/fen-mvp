param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$SourceUrl = "https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/all/",
    [switch]$DisableCertificateRevocationCheck
)

$ErrorActionPreference = "Stop"

$PilotRoot = Join-Path $ProjectRoot "otp\data\bus\pilot"
$SourceDir = Join-Path $PilotRoot "source"
$MetadataPath = Join-Path $PilotRoot "metadata.json"
New-Item -ItemType Directory -Force -Path $SourceDir | Out-Null

$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$OutputPath = Join-Path $SourceDir "bods-gtfs-all-$Timestamp.zip"

$curlArgs = @("-L", "--fail", "--show-error", "--output", $OutputPath, $SourceUrl)
if ($DisableCertificateRevocationCheck) {
    $curlArgs = @("--ssl-no-revoke") + $curlArgs
}

Write-Host "Downloading BODS GTFS from $SourceUrl"
& curl.exe @curlArgs
if ($LASTEXITCODE -ne 0) {
    throw "curl failed with exit code $LASTEXITCODE"
}

$File = Get-Item -LiteralPath $OutputPath
$Hash = Get-FileHash -Algorithm SHA256 -LiteralPath $OutputPath
$Metadata = [ordered]@{
    source = "BODS GTFS aggregate"
    source_url = $SourceUrl
    retrieved_at = (Get-Date).ToUniversalTime().ToString("o")
    source_path = $OutputPath
    source_filename = $File.Name
    source_size_bytes = $File.Length
    source_sha256 = $Hash.Hash
    status = "downloaded"
    graph_build_eligible = $false
    notes = "Downloaded payload is ignored by git. Run scripts\\validate-filter-bods-gtfs.ps1 before graph build."
}

$Metadata | ConvertTo-Json -Depth 8 | Set-Content -Path $MetadataPath -Encoding UTF8
Write-Host "Downloaded: $OutputPath"
Write-Host "SHA256: $($Hash.Hash)"
Write-Host "Metadata written to $MetadataPath"
