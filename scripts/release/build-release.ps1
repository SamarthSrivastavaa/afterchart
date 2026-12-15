<#
  T43: build, sign, verify and checksum the release APK (PLAN B2 "Release", T43).
  Builder only: it uses the release keystore, which no coding assistant may touch.

  Run in a plain PowerShell terminal, from the repo root, once app/ exists:
    $env:AFTERCHART_KEYSTORE = "C:\path\outside\the\repo\afterchart-release.jks"
    $env:AFTERCHART_KEY_ALIAS = "afterchart"
    $env:AFTERCHART_CERT_SHA256 = "<the release certificate's SHA-256, from keytool -list -v>"   # optional, recommended
    .\scripts\release\build-release.ps1 -Version 1.0.0

  Needs: Node 22.18+, JDK 17, Android SDK build-tools (apksigner on PATH or under
  $env:ANDROID_HOME\build-tools\<version>\). The keystore path and alias come from the
  environment; apksigner asks for the passwords itself, so no password is ever in a file,
  an argument or the shell history. The keystore must live outside the repo (*.jks and
  *.keystore are git-ignored as a second guard).

  Output in dist\ (git-ignored), written only after every check passed, never overwritten:
    afterchart-v<Version>.apk          release-signed (v2 + v3 schemes), arm64-v8a
    afterchart-v<Version>.apk.sha256   "<sha256>  afterchart-v<Version>.apk" (works with sha256sum -c)
    afterchart-v<Version>.certs.txt    apksigner verify --print-certs output
  Upload the APK and the .sha256 file to the GitHub release v<Version> (T43).
#>
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [switch]$SkipPrebuild
)
$ErrorActionPreference = 'Stop'

if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must look like 1.0.0" }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$app = Join-Path $repo 'app'
if (-not (Test-Path (Join-Path $app 'package.json'))) { throw "No app\ project yet (T06)." }

$ks = $env:AFTERCHART_KEYSTORE
$alias = $env:AFTERCHART_KEY_ALIAS
if (-not $ks -or -not (Test-Path $ks -PathType Leaf)) { throw "Set AFTERCHART_KEYSTORE to the release keystore file (outside the repo)." }
if (-not $alias) { throw "Set AFTERCHART_KEY_ALIAS." }
$ksFull = (Resolve-Path $ks).Path
if ($ksFull.ToLower().StartsWith($repo.TrimEnd('\').ToLower() + '\')) { throw "The keystore must be outside the repo." }
$pin = $env:AFTERCHART_CERT_SHA256
if ($pin) { $pin = ($pin -replace '[:\s]', '').ToLower() }

# Version and versionCode in app.json: every update (v1.0.1 fallback, store updates) needs a higher versionCode.
$appJson = Get-Content (Join-Path $app 'app.json') -Raw | ConvertFrom-Json
if ($appJson.expo.version -ne $Version) { throw "app.json expo.version is $($appJson.expo.version), not $Version." }
$versionCode = $appJson.expo.android.versionCode
if (-not ($versionCode -is [int] -or $versionCode -is [long]) -or $versionCode -lt 1) { throw "Set expo.android.versionCode in app.json (a positive integer, higher than any earlier release)." }

# Home must not ship empty (v3 review): the saved samples need at least one real entry.
$samples = Get-Content (Join-Path $app 'src\samples\index.ts') -Raw
if ($samples -match "SAMPLE_SOURCES\s*:\s*SampleSource\[\]\s*=\s*\[\s*\]") { throw "No saved samples in app\src\samples\index.ts (PLACEHOLDER(T25)): add the real saved results before a release." }

# Output names, checked before building: a release file is never overwritten.
$dist = Join-Path $repo 'dist'
$name = "afterchart-v$Version.apk"
$out = Join-Path $dist $name
$shaFile = Join-Path $dist "$name.sha256"
$certFile = Join-Path $dist "afterchart-v$Version.certs.txt"
foreach ($f in @($out, $shaFile, $certFile, "$out.idsig")) {
  if (Test-Path $f) { throw "$f exists: release files are never overwritten. Bump the version (and versionCode)." }
}

# apksigner from PATH, or the newest build-tools.
$apksigner = (Get-Command apksigner -ErrorAction SilentlyContinue).Source
if (-not $apksigner -and $env:ANDROID_HOME) {
  $bt = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory | Sort-Object { [version]($_.Name -replace '[^\d.].*$', '') } | Select-Object -Last 1
  if ($bt) { $apksigner = Join-Path $bt.FullName 'apksigner.bat' }
}
if (-not $apksigner -or -not (Test-Path $apksigner)) { throw "apksigner not found: add Android build-tools to PATH or set ANDROID_HOME." }

if ($SkipPrebuild) { Write-Host "note: -SkipPrebuild: android\ is used as is; make sure it was generated from the current app.json." }
Push-Location $app
try {
  if (-not $SkipPrebuild) {
    npx expo prebuild --platform android --clean
    if ($LASTEXITCODE -ne 0) { throw "expo prebuild failed" }
  }
  Push-Location android
  try {
    .\gradlew.bat assembleRelease "-PreactNativeArchitectures=arm64-v8a"
    if ($LASTEXITCODE -ne 0) { throw "gradle assembleRelease failed" }
  } finally { Pop-Location }
} finally { Pop-Location }

$built = Get-ChildItem (Join-Path $app 'android\app\build\outputs\apk\release') -Filter '*.apk' | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $built) { throw "No release APK found." }

New-Item -ItemType Directory -Force $dist | Out-Null
$tmp = Join-Path $dist ".tmp-$name"
try {
  if (Test-Path $tmp) { Remove-Item -Force $tmp }
  # Sign with the release key (replaces any debug signature the template's build applied). No v4 .idsig file.
  & $apksigner sign --ks $ksFull --ks-key-alias $alias --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out $tmp $built.FullName
  if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

  $certs = & $apksigner verify --verbose --print-certs $tmp
  if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }
  $text = $certs -join "`n"
  if ($text -match 'CN=Android Debug') { throw "Signed with the debug certificate: wrong keystore. Nothing was written." }
  if ($text -notmatch 'Verified using v2 scheme \(APK Signature Scheme v2\): true' -and $text -notmatch 'Verified using v3 scheme \(APK Signature Scheme v3\): true') { throw "Not verified with the v2 or v3 scheme. Nothing was written." }
  # Older apksigner: "Signer #1 certificate SHA-256 digest: ..."; build-tools 37: "V2 Signer: certificate SHA-256 digest: ..." (and V3).
  $digests = @([regex]::Matches($text, '(?:Signer #\d+|V[0-9.]+ Signer:) certificate SHA-256 digest: ([0-9a-fA-F:]+)') | ForEach-Object { ($_.Groups[1].Value -replace ':', '').ToLower() } | Select-Object -Unique)
  if ($digests.Count -gt 1) { throw "More than one signer certificate: $($digests -join ', '). Nothing was written." }
  $digest = $digests | Select-Object -First 1
  if (-not $digest) { throw "No signer certificate digest in apksigner's output." }
  if ($pin -and $digest -ne $pin) { throw "Signed with certificate $digest, not AFTERCHART_CERT_SHA256 ($pin). Nothing was written." }

  Move-Item $tmp $out
} catch {
  if (Test-Path $tmp) { Remove-Item -Force $tmp }
  throw
}

$certs | Set-Content -Encoding utf8 $certFile
$hash = (Get-FileHash -Algorithm SHA256 $out).Hash.ToLower()
"$hash  $name" | Set-Content -Encoding ascii -NoNewline $shaFile

Write-Host ""
Write-Host "APK:         $out"
Write-Host "versionCode: $versionCode"
Write-Host "SHA-256:     $hash"
Write-Host "Certificate SHA-256: $digest$(if (-not $pin) { ' (not pinned: set AFTERCHART_CERT_SHA256 next time)' })"
Write-Host "Next: GitHub release v$Version with the APK and $name.sha256; paste the SHA-256 and the certificate digest into the README and the decisions log."
