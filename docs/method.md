# Method

## Calibration (T14)

<!-- calibration:start -->
Dev run: `benchmark/results/dev/2026-12-11T08-02-12-873Z`. Residuals in percentage points (ε as a percentage of price): for each printed field, the smallest tolerance that keeps the true minute of the true pool feasible at the true day, hour and minute (the engine's coarse-to-fine stages), taking the largest of the three. Rule (B6): 1.25× the largest residual, rounded up to 0.1 pp; never below the B6 default; one global value per field, the largest across sources (builder's decision Q31). "large" marks a rule value above twice the default (T14 fallback: fix the parser or drop that horizon for that source); "dropped" pairs are left out of the global value and removed from that source's spec.

| Source | Field | n | Largest residual | Rule value | Chosen | Default | Flag |
| --- | --- | --- | --- | --- | --- | --- | --- |
| dexscreener | level | 13 | 0.58 | 0.80 | 1.00 | 1.00 |  |
| dexscreener | m5 | 7 | 0.03 | 0.10 | 1.00 | 1.00 |  |
| dexscreener | h1 | 5 | 1.04 | 1.40 | 1.50 | 1.50 |  |
| dexscreener | h6 | 10 | 2.47 | 3.10 | 3.10 | 2.00 |  |
| dexscreener | h24 | 2 | 0.00 | 0.00 | 2.00 | 2.00 |  |

**Values written to `backend/config/method.json`:** ε = 1.00%, τ5m = 1.00 pp, τ1h = 1.50 pp, τ6h = 3.10 pp, τ24h = 2.00 pp.

Rounding-rule evidence (observations consistent with each rule at the true minute, no tolerance). The method keeps the conservative union of rounding and truncation unless the evidence excludes the others. Weak for changes: their truth is a whole achievable range, which most rules overlap.

| Source | Field | n | round | truncate | floor |
| --- | --- | --- | --- | --- | --- |
| dexscreener | level | 13 | 8 | 8 | 8 |
| dexscreener | m5 | 7 | 6 | 6 | 6 |
| dexscreener | h1 | 5 | 3 | 3 | 3 |
| dexscreener | h6 | 10 | 7 | 7 | 7 |
| dexscreener | h24 | 2 | 2 | 2 | 2 |

Skipped: 2026-12-10-S1-02 (h24: a hour candle it needs is missing); 2026-12-10-S1-03 (h24: a hour candle it needs is missing); 2026-12-10-S1-05 (m5: a day candle it needs is missing); 2026-12-10-S1-05 (h1: a day candle it needs is missing); 2026-12-10-S1-05 (h6: a day candle it needs is missing); 2026-12-10-S1-05 (h24: a day candle it needs is missing); 2026-12-10-S1-06 (h24: a hour candle it needs is missing); 2026-12-10-S1-07 (h24: a hour candle it needs is missing); 2026-12-10-S1-08 (h24: a hour candle it needs is missing); 2026-12-10-S1-09 (h1: a day candle it needs is missing); 2026-12-10-S1-09 (h6: a day candle it needs is missing); 2026-12-10-S1-09 (h24: a day candle it needs is missing); 2026-12-10-S1-10 (h24: a hour candle it needs is missing); 2026-12-10-S1-11 (h24: a hour candle it needs is missing); 2026-12-10-S1-12 (excluded: out of scope: chain (robinhood); kept for OCR and parser checks; Info tab; pair line scrolled off (banner); network is DexScreener's slug and CoinGecko support is unconfirmed); 2026-12-10-S1-13 (excluded: out of scope: chain (robinhood); kept for OCR and parser checks; Info tab; pair line scrolled off (banner); network is DexScreener's slug and CoinGecko support is unconfirmed); 2026-12-10-S1-14 (excluded: out of scope: chain (bsc); kept for OCR and parser checks; Info tab; pair line scrolled off; ad between level and change rows); 2026-12-10-S1-15 (excluded: out of scope: chain (robinhood); kept for OCR and parser checks; Info tab; pair line scrolled off (banner); 5m/1h/6h print 0%; network is DexScreener's slug and CoinGecko support is unconfirmed); 2026-12-10-S1-16 (excluded: out of scope: chain (elysium); kept for OCR and parser checks; Info tab; pair line scrolled off (banner); network is DexScreener's slug and CoinGecko support is unconfirmed); 2026-12-10-S1-17 (h24: a hour candle it needs is missing); 2026-12-10-S1-18 (excluded: out of scope: chain (bsc); kept for OCR and parser checks; Info tab; pair line scrolled off; ad between level and change rows; 6h and 24h print the same 4.08%); 2026-12-10-S1-19 (excluded: out of scope: chain (bsc); kept for OCR and parser checks; Info tab; pair line scrolled off; ad between level and change rows); 2026-12-10-S1-20 (m5: a day candle it needs is missing); 2026-12-10-S1-20 (h6: a day candle it needs is missing); 2026-12-10-S1-20 (h24: a day candle it needs is missing); 2026-12-10-S1-21 (h24: a day candle it needs is missing); 2026-12-10-S1-22 (m5: a day candle it needs is missing); 2026-12-10-S1-22 (h6: a day candle it needs is missing); 2026-12-10-S1-22 (h24: a day candle it needs is missing); 2026-12-10-S1-23 (m5: a day candle it needs is missing); 2026-12-10-S1-23 (h1: a day candle it needs is missing); 2026-12-10-S1-23 (h24: a day candle it needs is missing); 2026-12-10-S1-24 (excluded: out of scope: chain (elysium); kept for OCR and parser checks; Info tab; pair line scrolled off (banner); network is DexScreener's slug and CoinGecko support is unconfirmed); 2026-12-10-S1-25 (excluded: out of scope: chain (bsc); kept for OCR and parser checks; Info tab; pair line scrolled off; ad between level and change rows; 1h 6h and 24h print the same 8.19%; 32-byte pool id (v4 style) and CoinGecko support is unconfirmed); 2026-12-10-S1-26 (no extraction (unsupported_source)).

Every observation (printed interval as parsed; truth at the true minute: price range in USD, or achievable change in pp):

| Capture | Source | Field | Printed | Truth | Day | Hour | Minute | Residual |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-10-S1-01 | dexscreener | level | 0.00211850 … 0.00212000 | 0.00210573 … 0.00217147 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-01 | dexscreener | m5 | 1.38500 … 1.40000 | -4.74614 … 1.52192 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-01 | dexscreener | h1 | 25.7950 … 25.8100 | 18.4193 … 28.2686 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-01 | dexscreener | h6 | 85.3450 … 85.3600 | 74.2458 … 82.8787 | 0.00 | 0.00 | 2.47 | 2.47 |
| 2026-12-10-S1-01 | dexscreener | h24 | 1022.50 … 1024.00 | 955.912 … 1095.03 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-02 | dexscreener | level | 0.000989850 … 0.000990000 | 0.000981698 … 0.000998672 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-02 | dexscreener | m5 | 2.47500 … 2.49000 | 1.15493 … 5.74734 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-02 | dexscreener | h6 | -27.0300 … -27.0100 | -27.5045 … -24.6341 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-03 | dexscreener | level | 0.000600250 … 0.000600400 | 0.000591790 … 0.000630956 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-03 | dexscreener | h6 | 2.52500 … 2.54000 | 0.0711013 … 10.4567 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-04 | dexscreener | level | 0.000515750 … 0.000515900 | 0.000505750 … 0.000527159 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-04 | dexscreener | m5 | 9.00500 … 9.02000 | 5.39473 … 11.1469 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-04 | dexscreener | h1 | 24.5650 … 24.5800 | 21.5524 … 27.1982 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-04 | dexscreener | h6 | 29.5450 … 29.5600 | 27.6382 … 33.0413 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-04 | dexscreener | h24 | -15.3700 … -15.3500 | -19.0767 … -10.5645 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-05 | dexscreener | level | 0.000332850 … 0.000333000 | 0.000316963 … 0.000336222 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-06 | dexscreener | level | 0.00100450 … 0.00100600 | 0.000987114 … 0.00100364 | 0.00 | 0.00 | 0.09 | 0.09 |
| 2026-12-10-S1-06 | dexscreener | m5 | 3.76500 … 3.78000 | 1.23190 … 4.59775 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-06 | dexscreener | h6 | -24.8300 … -24.8100 | -26.5092 … -23.5286 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-07 | dexscreener | level | 0.000649250 … 0.000649400 | 0.000632259 … 0.000659110 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-07 | dexscreener | m5 | 5.56500 … 5.58000 | 1.34390 … 8.02919 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-07 | dexscreener | h6 | 11.5550 … 11.5700 | 9.67738 … 23.1244 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-08 | dexscreener | level | 0.00158950 … 0.00159100 | 0.00159266 … 0.00163422 | 0.00 | 0.00 | 0.10 | 0.10 |
| 2026-12-10-S1-08 | dexscreener | m5 | 1.58500 … 1.60000 | -3.09292 … 1.55116 | 0.00 | 0.00 | 0.03 | 0.03 |
| 2026-12-10-S1-08 | dexscreener | h6 | -5.61000 … -5.59000 | -8.88294 … -0.450401 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-09 | dexscreener | level | 0.000188650 … 0.000188800 | 0.000182106 … 0.000192716 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-10 | dexscreener | level | 0.00106650 … 0.00106800 | 0.00105600 … 0.00107313 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-10 | dexscreener | m5 | -0.380000 … -0.360000 | -2.79353 … 1.12826 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-10 | dexscreener | h1 | 0.705000 … 0.720000 | -1.64554 … 1.48163 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-10 | dexscreener | h6 | -21.8100 … -21.7900 | -23.2755 … -20.9500 | 0.00 | 0.00 | 0.00 | 0.00 |
| 2026-12-10-S1-11 | dexscreener | level | 0.000231750 … 0.000231900 | 0.000230414 … 0.000230414 | 0.00 | 0.41 | 0.58 | 0.58 |
| 2026-12-10-S1-11 | dexscreener | h1 | 1.20500 … 1.22000 | 0.164395 … 0.164395 | 0.00 | 0.00 | 1.04 | 1.04 |
| 2026-12-10-S1-11 | dexscreener | h6 | -1.88000 … -1.86000 | -1.97867 … -1.97867 | 0.00 | 0.00 | 0.10 | 0.10 |
| 2026-12-10-S1-17 | dexscreener | level | 0.000231750 … 0.000231900 | 0.000230414 … 0.000230414 | 0.00 | 0.41 | 0.58 | 0.58 |
| 2026-12-10-S1-17 | dexscreener | h1 | 0.0650000 … 0.0800000 | 0.717124 … 0.717124 | 0.00 | 0.00 | 0.64 | 0.64 |
| 2026-12-10-S1-17 | dexscreener | h6 | -1.88000 … -1.86000 | -1.97867 … -1.97867 | 0.00 | 0.00 | 0.10 | 0.10 |
| 2026-12-10-S1-21 | dexscreener | level | 0.000202550 … 0.000202700 | 0.000203088 … 0.000203088 | 0.00 | 0.00 | 0.19 | 0.19 |
<!-- calibration:end -->

## Calibration notes (Dec 11)

- **Small samples.** There are 2 to 13 observations per field, all from one 17-minute session (S1). The only value above its default, τ6h = 3.1 pp, rests on one residual: S1-01 printed 6h +85.35 %, while CoinGecko's achievable 6h change at T* was 74.2–82.9 %. Read the values as provisional until more dev captures exist.
- **Skips (25, all "a day/hour candle it needs is missing"), justified by each pool's age at T\* (`pool_created_at`, Dec 11):**
  - **h24, "hour candle missing":** every pool under 24 h old at T\*: S1-02, 03, 05, 06, 07, 08, 09, 10, 11, 17, 20, 21, 22, 23. Their 24 h lag reaches before the pool existed. S1-01 (26.3 h) and S1-04 (70.2 h) have no such skip.
  - **m5 / h1 / h6, "day candle missing"** (S1-05, 09, 20, 22, 23): the day stage's relaxation also reads the previous UTC day's candle. These pools were created on Dec 10 UTC (they were younger than T\*'s time of day, 14:26–14:41 UTC), so that day has no candle.
  - **None of the skips is a gap in a pool's own history.** The minute gaps seen in the first pass are explained by the quiet-unit rule below.

## Quiet units after the last trade (data rule, `coingecko.ts`)

**What CoinGecko does** (probe, Dec 11):
- With `include_empty_intervals=true`, a pool OHLCV series ends at the last *traded* unit at or before `before_timestamp`.
- Quiet units *between* trades come back flat at the previous close with volume 0. Quiet units *after* the last trade are left out.

**What the client adds:** those units are filled the same way, flat at the last close with volume 0 and marked `filled`, **only when the pool traded again after `before_timestamp`**. Then they lie between two trades, exactly like the API's own fill. One lookup without `before_timestamp` gives the latest traded unit; it is made once per series and check, and is in that check's call log.

**When the series can be trusted:** it must have been *requested* after that lookup completed, or read at least 2 h after `before` (indexing is in time order). A cache hit's request time is unknown. Otherwise the series is read once more, past the cache, so a lagging read is never filled with a stale price. If that second read fails, nothing is filled.

**What stays unknown:** without a later trade (the pool stopped trading, or indexing stalled), the units stay missing, never a stale price. Missing hours and minutes are unknown, which is never DATED. A failed lookup also fills nothing.

**Stage 0 (`match.ts`):** days after a pool's last day candle are not searched, as before Dec 11. Searching them as unknown would let any quiet decoy pool of the ticker block every check. The trade-off is open (Q47).

**Too many feasible hours, only because of missing records:** when a pool has more feasible hours than `max_feasible_hours_per_pool` only because hours without a record count as possible, the result is CAN'T DATE `incomplete_record` (trace status `incomplete`), not `too_many_hours`.

**Calls:**
- **Typical:** one lookup per series (hour, minute) and pool in a check, and one second read for the first call of a series whose tail needs filling.
- **When a lookup fails:** it is retried on the next call that needs it.
- **Bound:** the 88-call cap. Typical checks on active pools need none of these calls.
