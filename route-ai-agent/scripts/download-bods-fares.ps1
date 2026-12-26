param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$SourceUrl = "https://data.bus-data.dft.gov.uk/fares/download/",
    [switch]$DisableCertificateRevocationCheck
)

$ErrorActionPreference = "Stop"

$FaresRoot = Join-Path $ProjectRoot "otp\data\bus\pilot\fares"
$SourceDir = Join-Path $FaresRoot "source"
$MetadataPath = Join-Path $FaresRoot "download-metadata.json"
New-Item -ItemType Directory -Force -Path $SourceDir | Out-Null

$Timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss")
$OutputPath = Join-Path $SourceDir "bods-fares-all-$Timestamp.zip"

$curlArgs = @("-L", "--fail", "--show-error", "--output", $OutputPath, $SourceUrl)
if ($DisableCertificateRevocationCheck) {
    $curlArgs = @("--ssl-no-revoke") + $curlArgs
}

Write-Host "Downloading official BODS fares from $SourceUrl"
& curl.exe @curlArgs
if ($LASTEXITCODE -ne 0) {
    throw "curl failed with exit code $LASTEXITCODE"
}

$File = Get-Item -LiteralPath $OutputPath
$Hash = Get-FileHash -Algorithm SHA256 -LiteralPath $OutputPath
$Metadata = [ordered]@{
    source = "BODS fares aggregate"
    source_url = $SourceUrl
    retrieved_at = (Get-Date).ToUniversalTime().ToString("o")
    source_path = $OutputPath
    source_filename = $File.Name
    source_size_bytes = $File.Length
    source_sha256 = $Hash.Hash
    status = "downloaded"
    notes = "Official BODS fares are NeTEx XML. Run scripts\\ingest-bods-fares.ps1 to validate and index exact-match fares."
}

$Metadata | ConvertTo-Json -Depth 8 | Set-Content -Path $MetadataPath -Encoding UTF8
Write-Host "Downloaded: $OutputPath"
Write-Host "SHA256: $($Hash.Hash)"
Write-Host "Metadata written to $MetadataPath"
