param(
    [string]$ProjectRoot = (Resolve-Path "$PSScriptRoot\..").Path
)

$ErrorActionPreference = "Stop"

Set-Location $ProjectRoot

Write-Host "FEN Routing Intelligence local development"
Write-Host ""
Write-Host "1. Build graph when ready:"
Write-Host "   .\scripts\build-otp-graph.ps1"
Write-Host ""
Write-Host "2. Start OTP in a separate terminal:"
Write-Host "   .\scripts\start-otp.ps1"
Write-Host ""
Write-Host "3. Start API in another terminal:"
Write-Host "   .\scripts\start-api.ps1"
Write-Host ""
Write-Host "4. Run tests:"
Write-Host "   python -m pytest"
