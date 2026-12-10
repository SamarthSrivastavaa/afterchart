# Source survey (T03)

**Partly filled (Dec 10, 2026).** Built from three screenshots the builder took on the capture phone in mobile Chrome (in `benchmark/dev/survey/`, git-ignored, pulled with `adb pull -a`). Parsers (T09, T15) are written only from what this table records. Every cell gives only what the screenshot shows; "not visible" means this screenshot does not show it, not that the app lacks it.

| Field | Source A: DexScreener | Source B: GeckoTerminal (per the builder; the name is not visible on screen) | Source C: GMGN |
| --- | --- | --- | --- |
| Screenshot file (in `benchmark/dev/survey/`) | `Screenshot_20261210_184552_Chrome.png` (Chart tab) | `Screenshot_20261210_184637_Chrome.png` (chart, page scrolled past the header) | `Screenshot_20261210_184739_Chrome.png` (token page top) |
| Ticker shown? Label or position | Only inside the chart legend: `TWO/SOL (Ma…` | Only inside the chart legend: `TripleT/…` | `USELLUGAY`, top left beside the icon, **no label** |
| Pair / quote symbol shown? | `TWO/SOL` in the chart legend (no spaces) | Quote cut off: `TripleT/…` | Not shown |
| Address fragment shown? Format | Not on the page. The browser's URL bar shows `dexscreener.com/solana/hdn…` (3 characters, browser chrome, not the app) | Not visible | `9c7…ump`, **no label**, on the line below the ticker after two unlabelled values `14s` and `29d` (3 + 3 characters; the URL bar shows the same address starting `9c78xkdyA…`) |
| Price label text | Not visible | Not visible (chart toggle `Price / MCAP`, `USD / S…`) | `Price` |
| Price example as printed | Not visible (the chart probably shows market cap: axis in M, legend cut off at `(Ma…`; last candle `1.91M`) | Chart legend `0.002244` (no `$`) | `$0.0₅224` |
| Small prices: subscript zeros, plain zeros or other | Not visible | Plain zeros in the chart legend (`0.002244`, `−0.000018`) | Subscript zeros: `$0.0₅224`. **Provisional reading:** the subscript counts every zero after the point (0.00000224). Supporting it: the unlabelled `$2.25K` is the market cap (the chart toolbar has `MC` selected and its axis shows `2.26K`), and 0.00000224 × a supply of 10⁹ gives $2.24K, whereas the other convention gives $224. The supply is not on screen (10⁹ is an assumption), so Q15's check needs the supply noted in the app (ACTIONS item 2) |
| Market cap label text and example | Not visible (the chart axis is probably market cap: `1.91M`, `3.50M`) | Not visible | `$2.25K`, large, top right, **no label** |
| FDV label text and example | Not visible | Not visible | Not visible |
| 5m change label text and example | Not visible | Not visible | `5m` `+31.41%` (chip; value right of label) |
| 1h change label text and example | Not visible | Not visible | `1h` `+31.41%` |
| 6h change label text and example | Not visible | Not visible | `6h` `+31.41%` |
| 24h change label text and example | Not visible | Not visible | `24h` `+31.41%` |
| Is `+` printed on positive changes? | The candle change is `(+2.05%)` | The candle change is negative here: `(−0.80%)` with a long minus | Yes: `+31.41%` |
| Decimal places on % changes | Candle change: 2 | Candle change: 2 | 2 |
| Labels unique to this app (anchors for source detection, 2 or more) | `Chart+Txns`, `Info`, `Txns`, `Date Range` (`Date Range` is TradingView's and also on Source B) | `Promote token here`, `Hide Ad`, `Continue in App`, `Holders`, `Volume SMA` (`Volume SMA` and `Date Range` are TradingView's) | `Total Tax`, `GMGN.AI` (also `B. Curve 6%`, `Name`, `CA`, `DEV`; whether each appears on every token page is not known from one screenshot) |

**Also on Sources A and B:** the TradingView chart footer prints a UTC time to the second (`13:15:52 (UTC)`, `13:16:36 (UTC)`), within 1 s of each screenshot's own time (`18:45:52` and `18:46:37` IST). The method does not use it (Q39).

**Caveat on Source C's example:** all four changes are equal (`+31.41%`) and the page shows `B. Curve 6%`, so this token may be very new; the unlabelled `14s` and `29d` are not read as anything. It shows the layout, not a typical capture.

**Decision (T03 acceptance):**

- **Partly met.** GMGN prints a ticker (`USELLUGAY`, unlabelled), a level (`Price`) and 4 % horizons with labels. The parser cannot read an unlabelled ticker yet, so GMGN dates nothing until a ticker rule exists (Q39).
- **Not yet met:** "2–3 candidate sources chosen". The header fields of DexScreener and GeckoTerminal are not recorded (chart view only).
- Provisional order:
  1. **GMGN**, as source #1.
  2. **DexScreener**, if its header view meets the criterion.
  3. **GeckoTerminal**, likewise.
- **Re-survey needed:** the DexScreener and GeckoTerminal screenshots show only the chart view, so their header fields are not recorded. Retake each scrolled to the token header (DexScreener: the `Info` tab or the page top), and Source C on two more tokens without `B. Curve` on the page, noting the supply shown in the app for one with a small price (ACTIONS item 2).
