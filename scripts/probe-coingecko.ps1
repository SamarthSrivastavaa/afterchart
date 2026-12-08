<#
.SYNOPSIS
  T02 live data probe against the CoinGecko Pro onchain API (Windows PowerShell 5.1).

.DESCRIPTION
  Reads the API key from $env:CG. The key is sent only in the x-cg-pro-api-key
  header. It is never printed, logged or written to disk.

  Each raw response body is saved to benchmark/probe/<call>.json, the per-call
  summary to benchmark/probe/summary.csv, and a summary table is printed.

.EXAMPLE
  $env:CG = '<key>'
  powershell -ExecutionPolicy Bypass -File .\scripts\probe-coingecko.ps1 `
    -Ticker BONK -Pools p1,p2,p3 -Tokens t1,t2,t3 -PumpSwapPool p3
#>
param(
  [Parameter(Mandatory = $true)] [string]   $Ticker,
  [Parameter(Mandatory = $true)] [string[]] $Pools,
  [Parameter(Mandatory = $true)] [string[]] $Tokens,
  [Parameter(Mandatory = $true)] [string]   $PumpSwapPool
)

$ErrorActionPreference = 'Stop'
$VerbosePreference = 'SilentlyContinue'
$DebugPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'   # the 5.1 progress bar slows Invoke-WebRequest a lot
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# ---------------------------------------------------------------- helpers

# "-File" passes "a,b,c" as one string; accept both that and a real array.
function Split-List([string[]] $Value) {
  @($Value | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

function Format-Utc($Unix) {
  if ($null -eq $Unix) { return '' }
  [DateTimeOffset]::FromUnixTimeSeconds([long]$Unix).UtcDateTime.ToString('yyyy-MM-dd HH:mm')
}

function Get-DaysAgo($Unix, [long] $Now) {
  if ($null -eq $Unix) { return '' }
  [math]::Round(($Now - [long]$Unix) / 86400.0, 1).ToString('0.0', [Globalization.CultureInfo]::InvariantCulture)
}

function ConvertTo-Unix($Value) {
  if ($null -eq $Value) { return $null }
  if ($Value -is [datetime]) { return ([DateTimeOffset]$Value.ToUniversalTime()).ToUnixTimeSeconds() }
  if ($Value -is [string]) {
    $n = 0L
    if (-not [long]::TryParse($Value, [ref]$n)) {
      return [DateTimeOffset]::Parse($Value, [Globalization.CultureInfo]::InvariantCulture,
        [Globalization.DateTimeStyles]::AssumeUniversal).ToUnixTimeSeconds()
    }
    $Value = $n
  }
  $d = [double]$Value
  if ($d -gt 1e12) { $d = $d / 1000 }   # milliseconds
  [long]$d
}

# Rows of data.attributes.ohlcv_list as objects, sorted oldest first.
function Get-OhlcvRows($Json) {
  if ($null -eq $Json -or $null -eq $Json.data -or $null -eq $Json.data.attributes) { return @() }
  $list = $Json.data.attributes.ohlcv_list
  if ($null -eq $list) { return @() }
  $rows = foreach ($c in $list) {
    [pscustomobject]@{
      T = [long]$c[0]; O = [double]$c[1]; H = [double]$c[2]
      L = [double]$c[3]; C = [double]$c[4]; V = [double]$c[5]
    }
  }
  @($rows | Sort-Object T)
}

# Minutes absent between consecutive candles (rows sorted, 60 s step expected).
function Get-MissingMinutes($Rows) {
  $missing = 0L
  for ($i = 1; $i -lt $Rows.Count; $i++) {
    $step = [math]::Floor(($Rows[$i].T - $Rows[$i - 1].T) / 60)
    if ($step -gt 1) { $missing += [long]($step - 1) }
  }
  $missing
}

# Candles that look filled: zero volume and O = H = L = C.
function Get-FlatZeroVolumeCount($Rows) {
  @($Rows | Where-Object { $_.V -eq 0 -and $_.O -eq $_.H -and $_.H -eq $_.L -and $_.L -eq $_.C }).Count
}

# Candles present in the include_empty_intervals=true run but absent from the
# =false run (inside the range both cover) are the inserted ones. Checks each is
# O = H = L = C = previous candle's close with zero volume.
function Test-FillRule($EmptyRows, $NoEmptyRows) {
  if ($EmptyRows.Count -lt 2 -or $NoEmptyRows.Count -eq 0) { return $null }
  $real = @{}
  foreach ($r in $NoEmptyRows) { $real[$r.T] = $true }
  $lo = [math]::Max($EmptyRows[0].T, $NoEmptyRows[0].T)
  $hi = [math]::Min($EmptyRows[-1].T, $NoEmptyRows[-1].T)
  $inserted = 0; $ok = 0; $bad = @()
  for ($i = 1; $i -lt $EmptyRows.Count; $i++) {
    $c = $EmptyRows[$i]
    if ($c.T -lt $lo -or $c.T -gt $hi -or $real.ContainsKey($c.T)) { continue }
    $inserted++
    $p = $EmptyRows[$i - 1].C
    if ($c.O -eq $p -and $c.H -eq $p -and $c.L -eq $p -and $c.C -eq $p -and $c.V -eq 0) { $ok++ }
    elseif ($bad.Count -lt 3) {
      $bad += ('{0} O={1} H={2} L={3} C={4} V={5} prevC={6}' -f (Format-Utc $c.T), $c.O, $c.H, $c.L, $c.C, $c.V, $p)
    }
  }
  [pscustomobject]@{ Inserted = $inserted; Ok = $ok; Bad = $bad }
}

# Event timestamps in the order the API returned them, plus the field used.
function Get-EventTimes($Json) {
  $result = [pscustomobject]@{ Field = $null; Times = @() }
  if ($null -eq $Json -or $null -eq $Json.data) { return $result }
  $times = @()
  foreach ($e in @($Json.data)) {
    if ($null -eq $e) { continue }
    $a = $e.attributes
    if ($null -eq $a) { $a = $e }
    $prop = $a.PSObject.Properties |
      Where-Object { $_.Name -match 'timestamp|block_time|_at$|^time$' } | Select-Object -First 1
    if ($null -eq $prop) { $times += , $null; continue }
    if ($null -eq $result.Field) { $result.Field = $prop.Name }
    $times += , (ConvertTo-Unix $prop.Value)
  }
  $result.Times = $times
  $result
}

function Get-Order($Times) {
  $t = @($Times | Where-Object { $null -ne $_ })
  if ($t.Count -lt 2) { return 'unknown (fewer than 2 timestamped events)' }
  $asc = $true; $desc = $true
  for ($i = 1; $i -lt $t.Count; $i++) {
    if ($t[$i] -gt $t[$i - 1]) { $desc = $false }
    if ($t[$i] -lt $t[$i - 1]) { $asc = $false }
  }
  if ($asc -and $desc) { return 'all events share one timestamp' }
  if ($desc) { return 'newest first' }
  if ($asc) { return 'oldest first' }
  'unordered'
}

function Get-DataCount($Json) {
  if ($null -eq $Json -or $null -eq $Json.data) { return 0 }
  @($Json.data).Count
}

# One GET. Never throws on HTTP errors: status and body are kept either way.
function Invoke-Probe([string] $Name, [string] $Path) {
  $url = "$Base/$Path"
  $status = 0; $body = ''
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $r = Invoke-WebRequest -Uri $url -Headers $Headers -Method Get -UseBasicParsing -TimeoutSec 60
    $status = [int]$r.StatusCode
    $body = [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
  } catch [System.Net.WebException] {
    $resp = $_.Exception.Response
    if ($null -ne $resp) {
      $status = [int]$resp.StatusCode
      $stream = $resp.GetResponseStream()
      if ($stream.CanSeek) { $stream.Position = 0 }
      $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8)
      $body = $reader.ReadToEnd()
      $reader.Close()
    } else {
      $status = -1
      $body = (@{ probe_error = $_.Exception.Message } | ConvertTo-Json -Compress)
    }
  } catch {
    $status = -1
    $body = (@{ probe_error = $_.Exception.Message } | ConvertTo-Json -Compress)
  }
  $sw.Stop()

  [IO.File]::WriteAllText((Join-Path $OutDir "$Name.json"), $body, $Utf8NoBom)

  $json = $null
  try { $json = $body | ConvertFrom-Json } catch { $json = $null }
  [pscustomobject]@{ Name = $Name; Status = $status; Ms = $sw.ElapsedMilliseconds; Json = $json }
}

# ---------------------------------------------------------------- inputs

$Pools = Split-List $Pools
$Tokens = Split-List $Tokens
if ($Pools.Count -ne 3 -or $Tokens.Count -ne 3) {
  throw "Need exactly 3 pools and 3 tokens (got $($Pools.Count) pools, $($Tokens.Count) tokens)."
}
if ([string]::IsNullOrWhiteSpace($env:CG)) {
  throw 'CG is not set. Put the CoinGecko Pro API key in $env:CG first.'
}

$Base = 'https://pro-api.coingecko.com/api/v3'
$Headers = @{ 'x-cg-pro-api-key' = $env:CG }
$Utf8NoBom = New-Object Text.UTF8Encoding($false)
$OutDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\benchmark\probe'))
[void][IO.Directory]::CreateDirectory($OutDir)

$NowUnix = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$Before30d = $NowUnix - 30 * 86400
$Net = 'onchain/networks/solana/pools'

# Record what was probed (public addresses only; never the key).
$inputs = [ordered]@{
  run_utc                  = Format-Utc $NowUnix
  ticker                   = $Ticker
  pools                    = @(for ($i = 0; $i -lt 3; $i++) { [ordered]@{ id = "p$($i + 1)"; pool = $Pools[$i]; token = $Tokens[$i] } })
  pumpswap_pool            = $PumpSwapPool
  minute_before_timestamp  = $Before30d
}
[IO.File]::WriteAllText((Join-Path $OutDir 'inputs.json'), ($inputs | ConvertTo-Json -Depth 4), $Utf8NoBom)

# ---------------------------------------------------------------- calls

$calls = New-Object System.Collections.Generic.List[object]

$q = [uri]::EscapeDataString($Ticker)
$calls.Add([pscustomobject]@{ Kind = 'search'; Pool = $null; Token = $null
  Res = Invoke-Probe 'search' "onchain/search/pools?query=$q&network=solana&include=base_token,quote_token,dex" })

for ($i = 0; $i -lt 3; $i++) {
  $p = $Pools[$i]; $t = $Tokens[$i]; $n = "p$($i + 1)"
  $specs = @(
    @('day',            "ohlcv/day?limit=1000&token=$t"),
    @('hour',           "ohlcv/hour?limit=1000&token=$t"),
    @('minute-empty',   "ohlcv/minute?aggregate=1&limit=1000&before_timestamp=$Before30d&include_empty_intervals=true&token=$t"),
    @('minute-noempty', "ohlcv/minute?aggregate=1&limit=1000&before_timestamp=$Before30d&include_empty_intervals=false&token=$t")
  )
  foreach ($s in $specs) {
    $calls.Add([pscustomobject]@{ Kind = $s[0]; Pool = $n; Token = $t
      Res = Invoke-Probe "$n-$($s[0])" "$Net/$p/$($s[1])" })
  }
}

$calls.Add([pscustomobject]@{ Kind = 'events'; Pool = $null; Token = $null
  Res = Invoke-Probe 'liquidity-events' "$Net/$PumpSwapPool/liquidity_events?kind=remove&per_page=50" })

$calls.Add([pscustomobject]@{ Kind = 'multi'; Pool = $null; Token = $null
  Res = Invoke-Probe 'pools-multi' "$Net/multi/$($Pools -join ',')" })

# ---------------------------------------------------------------- summary

$rowsByName = @{}
$statusByName = @{}
foreach ($c in $calls) { $statusByName[$c.Res.Name] = $c.Res.Status }
$eventInfo = $null

# "" when the call returned 200, otherwise e.g. "p1-day returned 404".
function Get-FailNote([string[]] $Names) {
  $failed = @($Names | Where-Object { $statusByName[$_] -ne 200 } |
    ForEach-Object { "$_ returned $($statusByName[$_])" })
  $failed -join ', '
}
$summary = foreach ($c in $calls) {
  $r = $c.Res
  $rows = ''; $first = $null; $last = $null; $daysAgo = ''; $gaps = ''; $baseOk = ''

  if ($c.Kind -in @('day', 'hour', 'minute-empty', 'minute-noempty')) {
    $ohlcv = @(Get-OhlcvRows $r.Json)
    $rowsByName[$r.Name] = $ohlcv
    $rows = $ohlcv.Count
    if ($ohlcv.Count -gt 0) { $first = $ohlcv[0].T; $last = $ohlcv[-1].T }

    $addr = $null
    if ($null -ne $r.Json -and $null -ne $r.Json.meta -and $null -ne $r.Json.meta.base) { $addr = $r.Json.meta.base.address }
    if ($null -eq $addr) { $baseOk = 'missing' }
    elseif ($addr -ceq $c.Token) { $baseOk = 'yes' }
    else { $baseOk = 'NO' }

    if ($c.Kind -like 'minute-*') {
      if ($ohlcv.Count -gt 0) { $daysAgo = '{0} -> {1}' -f (Get-DaysAgo $first $NowUnix), (Get-DaysAgo $last $NowUnix) }
      $missing = Get-MissingMinutes $ohlcv
      if ($c.Kind -eq 'minute-empty') { $gaps = '{0} filled, {1} missing' -f (Get-FlatZeroVolumeCount $ohlcv), $missing }
      else { $gaps = "$missing missing" }
    }
  } elseif ($c.Kind -eq 'events') {
    $eventInfo = Get-EventTimes $r.Json
    $rows = Get-DataCount $r.Json
    $ts = @($eventInfo.Times | Where-Object { $null -ne $_ })
    if ($ts.Count -gt 0) { $first = $ts[0]; $last = $ts[-1] }   # API order, not sorted
  } else {
    $rows = Get-DataCount $r.Json
  }

  [pscustomobject][ordered]@{
    call        = $r.Name
    status      = $r.Status
    rows        = $rows
    firstUtc    = Format-Utc $first
    lastUtc     = Format-Utc $last
    daysAgo     = $daysAgo
    gaps        = $gaps
    baseIsToken = $baseOk
    ms          = $r.Ms
  }
}

$summary | Export-Csv -Path (Join-Path $OutDir 'summary.csv') -NoTypeInformation -Encoding UTF8

Write-Host ''
Write-Host ('Probe run {0} UTC, before_timestamp for minute calls = {1} ({2} UTC)' -f `
  (Format-Utc $NowUnix), $Before30d, (Format-Utc $Before30d))
for ($i = 0; $i -lt 3; $i++) { Write-Host ("  p{0} = pool {1}  token {2}" -f ($i + 1), $Pools[$i], $Tokens[$i]) }
Write-Host "  events pool = $PumpSwapPool"
$summary | Format-Table -AutoSize | Out-String -Width 400 | Write-Host

# ---------------------------------------------------------------- checks

Write-Host 'Minute data 30 days back (include_empty_intervals=false):'
for ($i = 1; $i -le 3; $i++) {
  $rows = $rowsByName["p$i-minute-noempty"]
  $fail = Get-FailNote @("p$i-minute-noempty")
  if ($fail) { Write-Host "  p${i}: not measured ($fail)" }
  elseif ($null -eq $rows -or $rows.Count -eq 0) { Write-Host "  p${i}: NO rows" }
  else {
    Write-Host ('  p{0}: {1} rows, newest {2} UTC ({3} days ago)' -f $i, $rows.Count,
      (Format-Utc $rows[-1].T), (Get-DaysAgo $rows[-1].T $NowUnix))
  }
}

Write-Host ''
Write-Host 'Empty-interval fill rule (inserted candle = O=H=L=C=previous close, volume 0):'
for ($i = 1; $i -le 3; $i++) {
  $res = Test-FillRule $rowsByName["p$i-minute-empty"] $rowsByName["p$i-minute-noempty"]
  $fail = Get-FailNote @("p$i-minute-empty", "p$i-minute-noempty")
  if ($fail) { Write-Host "  p${i}: not measured ($fail)" }
  elseif ($null -eq $res) { Write-Host "  p${i}: not testable (a minute run returned no rows)" }
  elseif ($res.Inserted -eq 0) { Write-Host "  p${i}: no inserted candles in the overlapping range" }
  else {
    Write-Host ('  p{0}: {1} of {2} inserted candles follow the rule' -f $i, $res.Ok, $res.Inserted)
    foreach ($b in $res.Bad) { Write-Host "      exception: $b" }
  }
}

Write-Host ''
Write-Host 'Liquidity events order:'
$fail = Get-FailNote @('liquidity-events')
if ($fail) { Write-Host "  not measured ($fail; body in liquidity-events.json)" }
elseif ((Get-DataCount (Get-Content (Join-Path $OutDir 'liquidity-events.json') -Raw | ConvertFrom-Json)) -eq 0) {
  Write-Host '  not measured (200 but no events returned)'
}
elseif ($null -eq $eventInfo -or $null -eq $eventInfo.Field) { Write-Host '  no timestamp field found (see liquidity-events.json)' }
else { Write-Host ('  field "{0}": {1}' -f $eventInfo.Field, (Get-Order $eventInfo.Times)) }

Write-Host ''
Write-Host "Raw responses and summary.csv saved in $OutDir"
