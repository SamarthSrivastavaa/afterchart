# Source survey (T03)

**Partly filled (Dec 10, 2026).** Built from five screenshots (two rounds, below) the builder took on the capture phone in mobile Chrome (in `benchmark/dev/survey/`, git-ignored, pulled with `adb pull -a`). Parsers (T09, T15) are written only from what this table records. Every cell gives only what the screenshot shows; "not visible" means this screenshot does not show it, not that the app lacks it.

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

## Second round (Dec 10, 19:35–19:36 IST): the headers

Two more screenshots, pulled with `adb pull -a` into `benchmark/dev/survey/` (`.png`, modified times equal to the names). Read by eye; the tesseract column says what the bundled engine read on pass 1 (Q42).

| Field | DexScreener, `Info` tab: `Screenshot_20261210_193536_Chrome.png` | GeckoTerminal, page top: `Screenshot_20261210_193621_Chrome.png` |
| --- | --- | --- |
| Ticker / pair | `TWO / SOL` on one line, with a copy icon after `TWO` (tesseract: `TWO [© / SOL`) and `#1`, `⚡10` after `SOL` | `TripleT /SOL` with icons between (tesseract: `TripleT © ©/soL`) |
| Address fragment | Not on the page (URL bar only: `dexscreener.com/solana/hdn…`) | Creator wallet `by E167V…WhFF` (a wallet: never used, Q16); no token or pool fragment |
| Price label and example | `PRICE USD` above `$0.001999`; a second box `PRICE` above `0.00003314 SOL` | No label: `$0.002215` large, then `↑ 26.78% / 0.00003676 SOL` |
| Market cap label and example | `MKT CAP` above `$1.9M` (also `FDV $1.9M`, `LIQUIDITY $113K`) | `2.21M MCAP` (label after the value); `Market Cap` above `$2.2M` lower down |
| 5m / 1h / 6h / 24h | `5M 1H 6H 24H` on one row, values below: `-4.26%  -0.36%  69.27%  932%` | `5M 1H 6H 24H` on one row, values below: `-0.82%  -2.8%  -8.97%  +26.78%` |
| `+` on positive changes? | **No** (`69.27%`, `932%`; colour only) | Yes (`+26.78%`) |
| Decimal places on % changes | 2, or none (`932%`) | 1 or 2 (`-2.8%`, `-8.97%`) |
| Labels for detection (tesseract read them exactly) | `PRICE USD`, `MKT CAP`, `TXNS`, `LIQUIDITY`, `BUYERS`, `SELLERS` + the row `5M 1H 6H 24H` | `Holders`, `Net Buy`, `Security`, `Audits` + the same row (`FDV` was read as `EDV`) |
| Small prices | Not visible on this token | Not visible on this token |

**Decision (Dec 10, builder: GMGN skipped for now, source #1 from DexScreener and GeckoTerminal):**

1. **DexScreener is source #1** (`backend/src/sources/dexscreener.ts`, not yet registered). It labels the price (`PRICE USD`), so the level constraint exists. Without a level, the engine cannot return DATED for a pool whose creation is inside the searched record (Q43). GeckoTerminal prints its price without a label.
   - **Its risk:** it omits `+`, so a minus OCR dropped would read as a gain. Two guards: values must sit centred under their labels, and a number with ink beyond its first or last character is unreadable (Q43).
   - **Open:** its ticker. The copy icon between `TWO` and `/ SOL` and the icons after `SOL` make the pair rule refuse it, and without a ticker the pool search cannot run (`no_ticker`). A DexScreener pair rule that skips exactly the copy icon needs dev captures to show the icon's OCR forms.
2. **GeckoTerminal, source #2:** 4 signed changes, labelled row; level only from `Market Cap` with a known fixed supply.
3. **GMGN:** skipped for now (builder, Dec 10); its spec stays, unregistered.

## Dev captures (Dec 10, 19:55–19:59 IST): 11 DexScreener `Info` captures

- **Ticker line:** visible in 1 of 11. On tokens with a banner image, the page opens scrolled so that the `TICKER / QUOTE` line is above the screen; only the token name shows at the top.
- **Change decimals:** 0 places from 100% up, with a thousands comma (`319%`, `1,023%`, `2,585%`); 2 places below (`0.07%`, `25.80%`). No `+`.
- **Small prices:** the USD box printed plain decimals on all 11 (`$0.0001887`). The quote box uses subscript zeros counting every zero after the point (`0.0₅8559 SOL` = 0.000008559; Q15, Q43).
- **Quote tokens:** SOL on 8 captures, WBTC on 3.
- **OCR:** `PRICE USD` and `TXNS` read on every capture; `1H` often read as `TH`, `5M` as `SY`, `MKT CAP` missed on 3 of 9 (Q43).

## Dev captures (Dec 10, 20:05–20:07 IST): 7 more DexScreener `Info` captures (S1-12..18)

- **Networks:** robinhood (3), bsc (2), elysium (1), solana (1, the same pool as S1-11). The layout is the same on every chain. Whether CoinGecko covers robinhood and elysium is unconfirmed; the pool check will show it.
- **Ticker line:** scrolled off on all 7, so the ticker blocker (ACTIONS item 2) is unchanged.
- **Ads:** on the two bsc captures, an ad sits between the level boxes and the change row. Detection and binding were not affected.
- **Zero changes:** DexScreener prints `0%` in faint grey. Tesseract read none of the 5 on screen, so those values are absent (null), never wrong.
- **USD box subscripts:** 4 of 7 print subscript zeros in `PRICE USD` itself (`$0.0₄4065`, `$0.0₉1011`). Tesseract splits these into `$0.0,` and `4065`, so price is refused on all four. The first batch never showed this (plain decimals on all 11).
- **Result (eval against hand labels):** detected 6 of 7; price 3/7, market cap 6/7, 5m 2/7, 1h 2/7, 6h 5/7, 24h 6/7. **0 wrong.** The capture not detected (S1-12) lost `PRICE USD`, `MKT CAP` and `TXNS` in OCR, so detection refused it, as it should.

## Dev captures (Dec 10, 20:10–20:12 IST): 8 more DexScreener `Info` captures (S1-19..26)

- **Networks:** solana (5), bsc (2), elysium (1). The pair line is scrolled off on all 8.
- **USD box subscripts:** 6 of 8 print subscript zeros in `PRICE USD`. Price is refused on those (Q43).
- **Repeated horizons:** 4 captures print the same value for 6h and 24h, and S1-25 also for 1h (Q43 young-pool test).
- **OCR:** on S1-26, `TXNS` was missed, so detection refused the page. On the same screen, OCR read the liquidity `$11K` as `$1K`. Liquidity is not parsed, but it is the same dropped-'1' failure that the glyph-width rule guards against in the fields that are parsed.
- **Result (eval against hand labels):** detected 7 of 8; price 2/8, market cap 7/8, 5m 4/8, 1h 3/8, 6h 5/8, 24h 6/8. **0 wrong.** On S1-25, pass 2 disagreed with pass 1 on three values, which were refused.

**Earlier decision (first round, superseded):**


- **Partly met.** GMGN prints a ticker (`USELLUGAY`, unlabelled), a level (`Price`) and 4 % horizons with labels. The parser cannot read an unlabelled ticker yet, so GMGN dates nothing until a ticker rule exists (Q39).
- **Not yet met:** "2–3 candidate sources chosen". The header fields of DexScreener and GeckoTerminal are not recorded (chart view only).
- Provisional order:
  1. **GMGN**, as source #1.
  2. **DexScreener**, if its header view meets the criterion.
  3. **GeckoTerminal**, likewise.
- **Re-survey needed:** the DexScreener and GeckoTerminal screenshots show only the chart view, so their header fields are not recorded. Retake each scrolled to the token header (DexScreener: the `Info` tab or the page top), and Source C on two more tokens without `B. Curve` on the page, noting the supply shown in the app for one with a small price (ACTIONS item 2).
