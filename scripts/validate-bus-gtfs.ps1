param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path,
    [string]$GtfsDir = (Join-Path $ProjectRoot "otp\data\bus\pilot\gtfs")
)

$ErrorActionPreference = "Stop"

$required = @("agency.txt", "routes.txt", "trips.txt", "stop_times.txt", "stops.txt")
$calendar = @("calendar.txt", "calendar_dates.txt")

if (-not (Test-Path $GtfsDir)) {
    throw "GTFS directory not found: $GtfsDir"
}

function Test-GtfsNames {
    param([string[]]$Names)
    foreach ($name in $required) {
        if ($Names -notcontains $name) {
            return $false
        }
    }
    foreach ($name in $calendar) {
        if ($Names -contains $name) {
            return $true
        }
    }
    return $false
}

$txtNames = Get-ChildItem -Path $GtfsDir -Filter "*.txt" -File | Select-Object -ExpandProperty Name
if (Test-GtfsNames -Names $txtNames) {
    Write-Host "GTFS directory contains required files."
    exit 0
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
foreach ($zip in Get-ChildItem -Path $GtfsDir -Filter "*.zip" -File) {
    $archive = [System.IO.Compression.ZipFile]::OpenRead($zip.FullName)
    try {
        $names = $archive.Entries | ForEach-Object { Split-Path $_.FullName -Leaf }
        if (Test-GtfsNames -Names $names) {
            Write-Host "GTFS archive is valid: $($zip.FullName)"
            exit 0
        }
    }
    finally {
        $archive.Dispose()
    }
}

throw "No valid GTFS feed found in $GtfsDir. If only TransXChange files are available, conversion is required before OTP bus routing."
