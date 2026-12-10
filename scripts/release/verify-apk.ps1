<#
  Check a downloaded Afterchart APK against its published SHA-256 and its signing
  certificate (PLAN J: "check the APK SHA-256 against the release page"; E-Installation:
  "release certificate, not the debug one").
    .\scripts\release\verify-apk.ps1 -Apk .\afterchart-v1.0.0.apk -Sha256File .\afterchart-v1.0.0.apk.sha256 [-ExpectedCertSha256 <digest>]
  Exit 0 when the hash matches and, if apksigner is available, the signature verifies with a
  non-debug certificate (and the expected one, if given); 1 otherwise.
  On macOS or Linux: sha256sum -c afterchart-v1.0.0.apk.sha256 (macOS: shasum -a 256 -c ...),
  then apksigner verify --print-certs afterchart-v1.0.0.apk.
#>
param(
  [Parameter(Mandatory = $true)][string]$Apk,
  [Parameter(Mandatory = $true)][string]$Sha256File,
  [string]$ExpectedCertSha256
)
$ErrorActionPreference = 'Stop'
try {
  $expected = ((Get-Content $Sha256File -Raw).Trim() -split '\s+')[0].ToLower()
  if ($expected -notmatch '^[0-9a-f]{64}$') { Write-Host "FAIL: no SHA-256 in $Sha256File"; exit 1 }
  $actual = (Get-FileHash -Algorithm SHA256 $Apk).Hash.ToLower()
  if ($actual -ne $expected) { Write-Host "FAIL: SHA-256 $actual, published $expected"; exit 1 }
  Write-Host "PASS: SHA-256 $actual matches"

  $apksigner = (Get-Command apksigner -ErrorAction SilentlyContinue).Source
  if (-not $apksigner -and $env:ANDROID_HOME) {
    $bt = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory | Sort-Object { [version]($_.Name -replace '[^\d.].*$', '') } | Select-Object -Last 1
    if ($bt) { $apksigner = Join-Path $bt.FullName 'apksigner.bat' }
  }
  if (-not $apksigner -or -not (Test-Path $apksigner)) {
    if ($ExpectedCertSha256) { Write-Host "FAIL: apksigner not found, so the certificate cannot be checked"; exit 1 }
    Write-Host "(apksigner not found: signature not checked)"
    exit 0
  }
  $certs = & $apksigner verify --verbose --print-certs $Apk
  if ($LASTEXITCODE -ne 0) { Write-Host "FAIL: the APK signature does not verify"; exit 1 }
  $text = $certs -join "`n"
  if ($text -match 'CN=Android Debug') { Write-Host "FAIL: signed with the Android debug certificate"; exit 1 }
  $digest = ([regex]::Match($text, 'Signer #1 certificate SHA-256 digest: ([0-9a-fA-F:]+)').Groups[1].Value -replace ':', '').ToLower()
  if (-not $digest) { Write-Host "FAIL: no signer certificate digest in apksigner's output"; exit 1 }
  if ($ExpectedCertSha256 -and $digest -ne (($ExpectedCertSha256 -replace '[:\s]', '').ToLower())) { Write-Host "FAIL: certificate $digest is not the expected one"; exit 1 }
  $certs | Select-String 'certificate (DN|SHA-256 digest)' | ForEach-Object { Write-Host "  $_" }
  Write-Host "PASS: signature verifies (release certificate $digest)"
  exit 0
} catch {
  Write-Host "FAIL: $($_.Exception.Message)"
  exit 1
}
