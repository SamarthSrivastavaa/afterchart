<!--
  DRAFT (PLAN G, T39 skeleton → T48 final). Every value in [brackets] is a placeholder to be
  replaced with a real, linked value; nothing in brackets has been measured yet. Intervals and
  code are in backticks, so a bracket outside backticks is always a placeholder; inside code,
  placeholders are written `<like-this>`. Before T48:
  no bracket may remain, every claim links to a file, a transaction or a number, and no
  hackathon competitor is named.
-->

# Afterchart

Find when a crypto chart screenshot was taken, and what happened next. *Every chart has an after.*

[GIF: share → result, from the release build on the Seeker]

> **Try it in 60 seconds**
> - Install the APK: https://github.com/SamarthSrivastavaa/afterchart/releases/tag/v1.0.0 (SHA-256 `c7c1182c3483811696ee738636272642ab1b2179eddc620d3cf9656bb0041269`; check it with `sha256sum -c afterchart-v1.0.0.apk.sha256`, on macOS `shasum -a 256 -c …`, or on Windows `scripts/release/verify-apk.ps1`).
> - Open a sample from the home screen. Samples are saved results and open offline.
> - Share a screenshot of a token page from [supported apps] → Share → Afterchart.
> - On an emulator, use the Fake Wallet app for the receipt flow.

## Built during the hackathon

Afterchart is a new project: the first commit is `bd2f52a` on Dec 8, 2026, inside the Long Tail window (Dec 1–15). Every line here was written after that. It started from the official `expo-kit-wallet` template of `npx solana-mobile@latest create`.

## Problem and core insight

A screenshot carries no trustworthy time: file names, EXIF and file timestamps are easy to change, and Afterchart never reads them. The numbers on screen are different. A price, together with its 5m, 1h, 6h and 24h changes, is a fingerprint that market history either matches at a given minute or does not. Afterchart checks that fingerprint against CoinGecko's on-chain history and reports the time windows where it fits.

## Features and supported sources

| Source | Fields used | Notes |
| --- | --- | --- |
| DexScreener (mobile web, `Info` tab) | `PRICE USD`; the 5M / 1H / 6H / 24H change row; the pair line (`TICKER / QUOTE`) and the chain line under it | Every number must be read identically by both OCR passes. Prices printed with subscript zeros (`$0.0₄5123`) are refused, not guessed: OCR misreads the subscript digit, so the changes carry the check. A chain other than Solana gives CAN'T DATE "unsupported chain". |

Three things you can do with it:

- **Date** a screenshot someone else posted: when could it have been taken?
- **Show** what happened after: THEN, NOW and the highs and lows in between.
- **Seal** your own: sign a receipt for a screenshot you just took, anchor it on Solana, and later show that this exact file existed by then. "Check a file against this receipt" on the receipt screen tells you whether a file is the one a receipt commits to.

Every answer is one of three states:

- **DATED**: one window, e.g. "Taken [Dec 14, 14:05–14:20 UTC]", with the phone's local time beside it. [example screenshot]
- **SEVERAL MOMENTS**: every window that fits; none can be ruled out. [example]
- **CAN'T DATE**: no answer, always with a reason, e.g. "No moment in CoinGecko's record for this pool matches these numbers." [example]

| | |
| --- | --- |
| **Verified** (benchmarked) | [sources that passed gate G2] |
| **Experimental** | [anything shipped without passing G2, or "none"] |
| **Unsupported** | other apps, camera photos of screens, perps and exchange cards, chains other than Solana |

## Architecture

```mermaid
flowchart LR
  A[Share sheet / gallery / sample] --> B[POST /v1/checks, poll the job's stage]
  B --> C[tesseract.js OCR x2]
  C --> D[Source parser -> fields as intervals]
  D -->|unsupported or <3 constraints| X[CAN'T DATE + reason]
  D --> E[Pool search: address first, ticker, quote filter, up to 30 candidates]
  E --> F[Day candles for every candidate -> at most 5 feasible pools]
  F --> G[Hour candles -> feasible hours]
  G --> H[Minute candles -> feasible minutes]
  H --> I[Windows -> DATED / SEVERAL / CAN'T DATE]
  I --> J[AFTER: closes, live price, LP events]
  J --> K[Evidence bundle -> JCS -> SHA-256]
  K --> L[App: headline, THEN/NOW/AFTER, How we know]
  L --> M[Connect via MWA]
  M --> N[Sign receipt message]
  M --> O[Memo tx on devnet via Seed Vault]
  N --> P[Backend verifies signature]
  O --> Q[Backend verifies tx + Genesis Token]
  P --> R[/r/hash receipt page/]
  Q --> R
```

**Components.** `backend/src/`, one file per stage:
- `ocr.ts`: two tesseract.js passes.
- `sources/`: per-source parsers.
- `intervals.ts`: printed text to intervals.
- `candidates.ts`: pool search and filters.
- `match.ts`: coarse-to-fine feasibility.
- `after.ts`: what happened next.
- `bundle.ts`: the canonical evidence bundle.
- `receipts.ts`: signatures, the memo and the Genesis check.
- `coingecko.ts`: the only CoinGecko client.

The Expo app is in `app/`, with its design system in `docs/design.md`.

OCR stops at words and their boxes. Everything after it is deterministic code: per-source parsers bind labels to numbers by position and return nothing rather than guess. Both OCR passes must agree on every digit. There is no language model anywhere in reading or matching: no step after OCR generates text or numbers, and a number the two OCR passes read differently is not used. OCR can still misread a digit both times; the tolerances and the CAN'T DATE state are how the method handles that, and the benchmark measures it.

### Backend API

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Commit, method version, config hash |
| `GET /health/deep` | CoinGecko key status, disk, credits (monitor) |
| `POST /v1/checks` | Image → result JSON with its evidence bundle. With `Prefer: respond-async`: 202 and a job id at once |
| `GET /v1/checks/{id}` | A stored result, or a running job's real pipeline stage (`reading`, `finding_pool`, `matching`, `measuring_after`) and then its result |
| `GET /v1/samples` | The saved sample results (the app ships its own copies, so samples open offline) |
| `POST /v1/receipts` | Bundle hash, memo and message to sign |
| `POST /v1/receipts/{hash}/message-signature` | Verify and store a signed message |
| `POST /v1/receipts/{hash}/tx` | Verify a devnet memo transaction and the Genesis Token |
| `GET /v1/solana/blockhash` (optional `?pubkey=`) | Devnet blockhash for the app; with `pubkey`, the wallet's devnet balance for the fee check |
| `GET /r/{hash}`, `/r/{hash}.json`, `/r/{hash}/image` | Receipt page, canonical bundle, image if published |
| `GET /r/{hash}/attestations.json` | The signatures and the transaction, for independent verification (`scripts/verify-receipt.ts`) |
| `GET /privacy` | Privacy policy |

## Historical reconstruction method

[Summary of `docs/method.md`, with links:]

- **Intervals.** A printed number stands for every value that rounds to it: `+12.3%` becomes `[12.25, 12.4]`, which covers both rounding and truncation; `$0.002119` becomes `[0.0021185, 0.00212]`.
- **Which pool.** A full address on screen is searched first. Otherwise the search is by ticker, up to 5 pages. Only pools whose base symbol is the ticker are kept, filtered by the quote symbol when both OCR passes read it. Up to 30 candidates get the day-candle check, and at most 5 pools that still fit go further; beyond that the answer is CAN'T DATE ([Q46](docs/decisions/questions.md)).
- **Constraints.** The price is checked against each minute's low–high range. Each change is checked against the range of returns the candles allow over its horizon.
- **Coarse to fine.** Days, then hours, then minutes. A coarser unit is ruled out only when no minute inside it could fit, so the true minute is never pruned ([property test](backend/test/match.property.test.ts)).
- **Windows and states.** Fitting minutes merge into windows. One window is DATED, more than one is SEVERAL MOMENTS, and anything else is CAN'T DATE with a reason code.
- **Tolerances.** ε = 1 % for the price; τ = 1.0 / 1.5 / 3.1 / 2.0 pp for the 5m / 1h / 6h / 24h changes. These were calibrated on dev captures by the stated rule (1.25 × the largest residual, rounded up to 0.1 pp, never below the defaults): [calibration table](docs/method.md). The samples are small (2–13 observations per field).
- **Quiet minutes.** CoinGecko leaves out the quiet minutes after a pool's last trade. They are filled flat at the last close only when a later trade proves them quiet; otherwise they count as unknown, which is never DATED ([method](docs/method.md)).
- **Near-miss rule.** With the tolerances doubled, any window of another token, or any window more than 30 minutes away, turns DATED into SEVERAL MOMENTS; that window is marked as a weaker fit.
- **AFTER definitions.** THEN is the median of minute closes in the window. NOW is the pool's price at fetch time. Change since is NOW / THEN − 1. The largest rise and fall after are based on hourly closes. The horizon is capped at 180 days. "LP withdrawals recorded by CoinGecko" appears only for PumpSwap and Meteora DAMM v2 pools, from May 2026; it is a measured sum of events and does not show who withdrew or why.

### How CoinGecko API is used

| Endpoint | Parameters | What it answers |
| --- | --- | --- |
| `GET /onchain/search/pools` | `query`, `network=solana`, `include=base_token,quote_token,dex`, `page` | Which pools share the ticker on screen |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{day,hour,minute}` | `aggregate`, `limit`, `before_timestamp`, `currency=usd`, `include_empty_intervals=true`, `token` | The candles every printed number is checked against |
| `GET /onchain/networks/solana/pools/multi/{pools}` | `include=base_token,quote_token,dex` | NOW price for AFTER |
| `GET /onchain/networks/solana/pools/{pool}/liquidity_events` | `kind=remove`, `per_page`, `cursor` | LP withdrawals after the window |
| `GET /key` | — | Remaining credits (the service pauses before they run out) |

Plan: [plan tier]. Every call goes through one client with retries, a 400-a-minute token bucket, an 88-call cap per check and a cache; each call is listed in the result's evidence bundle (path, parameters, fetch time, response hash). Data: CoinGecko.

## Accuracy benchmark

**Confidently wrong: [k] of [N] ([rate], Wilson 95% [interval]).**

[D6 table from benchmark/results/RESULTS.md]

Links: [pre-registered protocol](benchmark/PROTOCOL.md), [test image hashes](benchmark/test_hashes.txt), [manifest hash](benchmark/manifest_hash.txt), [results CSV], [images], [run log].

These numbers come from [N] screenshots captured by the builder in December 2026. They are evidence about this method on these sources, not a guarantee of accuracy on other screenshots.

## Solana Seeker integration

### How Solana Mobile is used

- **Template:** the app started from `npx solana-mobile@latest create` (`expo-kit-wallet`). Template features outside this app's scope were removed.
- **Mobile Wallet Adapter:** connect, `signMessages` and `signAndSendTransactions` through `@wallet-ui/react-native-kit`. The app makes no RPC call: the wallet provider's client refuses RPC, and blockhashes and balances come from the backend. Seed Vault approval on the Seeker: [confirm at G4].
- **Signed-message receipt:** the wallet signs `Afterchart receipt v1 / bundle: {hash} / issued: {time}` with `signMessages`, and the backend verifies the ed25519 signature.
- **Memo anchor on Solana devnet:** one Memo instruction, `afterchart:v1:{hash}`, signed and sent with `signAndSendTransactions`. This is devnet, a test network. Demo transaction: [explorer link with `?cluster=devnet`].
- **Seal and verify a file:** the signed bundle includes the screenshot's SHA-256, so a receipt anchored on Solana shows that this exact file existed no later than the transaction. `POST /v1/receipts/{hash}/match-image` answers true or false for a file: the bytes are hashed in memory and dropped. It does not show the chart is true, and a re-sent, cropped or re-screenshotted copy has a different fingerprint.
- **Genesis Token check:** the backend checks the signer with the official `@solana-mobile/skr-genesis-token` package, reading mainnet. When it passes, the receipt says "Issued by a wallet holding a Seeker Genesis Token (minted once per Seeker device)."
- **dApp Store readiness:** [listing status; assets in `docs/store/`].

**Trust limits** (printed on every receipt):

- A signature shows who issued this receipt and when it was anchored, not that the screenshot or the analysis is true.
- The match is against CoinGecko's record, which can contain errors.
- If the image is not published, the extraction cannot be re-checked; only the market-data steps can.
- The backend's code at method_version is public, so anyone can re-run it.

Verify any receipt yourself: `npx tsx scripts/verify-receipt.ts <backend URL> <hash> --tx <signature>`.

## Installation and running

- **APK:** https://github.com/SamarthSrivastavaa/afterchart/releases/tag/v1.0.0. Check it: `sha256sum -c afterchart-v1.0.0.apk.sha256` (macOS: `shasum -a 256 -c afterchart-v1.0.0.apk.sha256`), then `apksigner verify --print-certs afterchart-v1.0.0.apk` (release certificate SHA-256 `9622b84303d2cfb490d24551a240e706da6e9acd22aee1e034230e8dbee052d5`). On Windows, `scripts/release/verify-apk.ps1` does both.
- **Setup:** Node 22.18 or later. From the repo root: `npm install; cd backend; npm install; cd ..` (the root install provides `tsx` for the benchmark and receipt scripts).
- **Build from source:** JDK [17], Android SDK [version]. In `app/`, run `npm install` and `npx expo prebuild`, then `cd android; ./gradlew assembleRelease`. The signed release is built by `scripts/release/build-release.ps1`.
- **Backend:** copy the root `.env.example` to `backend/.env` and fill in your own CoinGecko key and RPC URL (OCR runs locally with tesseract.js and its bundled English model; no credentials), then `cd backend; npm start`. Tests: `npm test`.
- **Benchmark:** the dev captures are not published. To re-score the published test run from its files: [command with `--score-only`, after T42].

## Security, privacy, limitations, known issues

- Keys live only on the backend; the app holds no API key and no RPC URL.
- A screenshot is sent to the Afterchart backend over HTTPS and read there with tesseract.js; no outside text-recognition service receives it, and only the token and pool names read from it go to CoinGecko, as search terms.
- Screenshots are processed in memory and dropped; only their SHA-256 is kept, unless a receipt is published with the image. Check records are deleted on Jan 31, 2027 ([privacy policy]([backend URL]/privacy)).
- The CoinGecko key used by the public backend is available until [Dec 31, 2026].
- Liquidity events exist only for PumpSwap and Meteora DAMM v2 pools, from May 2026; elsewhere the app says so.
- A pool whose history starts after the screenshot cannot be dated ("history starts after this").
- A clock printed on the screenshot (for example the UTC time some chart footers show) is never read. Afterchart dates a screenshot only from the market data it shows (price, market cap, % changes), so its windows are never narrower than those numbers allow, even when a clock is visible.
- The pair line (`TICKER / QUOTE`) must be on screen: without a readable ticker the pool cannot be looked up (CAN'T DATE "no ticker"). Common tickers with more than 30 pools of the printed quote are refused ("too many tokens"). A visible full address avoids both.
- When the numbers fit too many moments (common for young, volatile pools), the answer is CAN'T DATE "too many moments" rather than a guess. In the dev diagnostic, the true moment was among the fitting windows every time ([diagnostic](benchmark/results/diagnostic-matching-2026-12-11.md)).
- Days after a pool's last indexed trade are not searched. A screenshot taken in the first minutes after 00:00 UTC, before that day's first trade is indexed, may not be dated ([Q47](docs/decisions/questions.md)).
- - [Every open item from the T38 judge-path pre-check.]

## Demo and submission

- Video: [link]
- Screenshots: [2–4 images: result, How we know, receipt, benchmark]
- Release: [link]
- Receipt: [receipt page link], transaction [devnet explorer link]
- Benchmark: [RESULTS.md link]
- Commit history: [link] (first commit Dec 8, 2026)
