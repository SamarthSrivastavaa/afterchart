# Actions for you

Updated Dec 10, 2026. Sorted by how much work each item unblocks; deadlines in IST. Each item: task, what to do, how, where the output goes, what it unblocks. "The decisions log" means `docs/decisions/<date>.md` for the day you do it.

The dev/test split is now (builder's decision, Dec 10; Q36): **dev = fresh captures before Dec 10, 22:00 IST; test = Dec 10, 22:00 IST until Dec 12, 18:00 IST, plus older gallery screenshots.** No capture session may span 22:00 on Dec 10. Hash commitment (v1) by Dec 12, 19:00 IST; dry run Dec 11 morning; freeze Dec 13, 18:00 IST. **Items 1 and 2 are both phone work with a hard deadline: do them today, together, before 22:00, whatever the order below.**

**Pushing.** Done: PROTOCOL v0 (`361f3e9`) was force-pushed to `https://github.com/SamarthSrivastavaa/afterchart` on Dec 10 at about 18:31 IST, replacing the pre-rewrite commit. Later pushes are ordinary `git push origin main`. The old commit `cca6258` (with PLAN.md) may stay reachable on GitHub by its id until GitHub cleans it up; ask GitHub Support to purge it if that matters.

## 0. CoinGecko key: done (Dec 10, about 23:20 IST)

- `backend/.env` now has a working `COINGECKO_API_KEY`. The dev pool check passes: 26 of 26 rows resolve with the recorded token.

## 1. T04 dev captures (v0 pushed; captures before Dec 10, 22:00 IST; blocks every dev capture and the whole test set)

- Phone: Settings → System → Date & time → automatic on, time zone IST.
- Take a time.is screenshot. Record the offset as phone minus time.is: "ahead by X s" is +X, "behind by X s" is −X. It must be under 2 s.
- Copy every original with `adb pull -a` over the USB cable (PROTOCOL section 3; drag-and-drop is not used). With USB debugging on: `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" shell ls /sdcard/DCIM/Screenshots` to see the folder (on some phones it is `/sdcard/Pictures/Screenshots`), then `& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" pull -a "/sdcard/DCIM/Screenshots/<file>" benchmark\dev\`. Check on the first one that `(Get-Item benchmark\dev\<file>).LastWriteTime` matches the time in its name within 2 s; if it does not, stop and tell me before any capture counts.
- The PENDING markers in `benchmark/PROTOCOL.md` are filled (file-name pattern `Screenshot_YYYYMMDD_HHMMSS_<app>.png`, copy method `adb pull -a`; Q37).
- Pushed (`361f3e9`). Still yours: open `https://github.com/SamarthSrivastavaa/afterchart/commit/361f3e9fe53cd4c1cd66c2519f6bd52a87717707` and copy the push time GitHub shows (the registration time) into the decisions log.
- Dev captures (T04 8–10, then T13 to 30 or more), all **before Dec 10, 22:00 IST**, by section 4's selection rule. Copy `benchmark/manifest_template.csv` to `benchmark/dev/manifest.csv` and fill one row per capture (`set=dev`). Put the images in `benchmark/dev/` (git-ignored).
- Verify the pools. One-time setup, from the repo root: `npm install; cd backend; npm install; cd ..`. Then:
  ```powershell
  $env:COINGECKO_API_KEY = $env:CG
  npx tsx scripts/check-manifest-pools.ts benchmark/dev/manifest.csv
  ```
  Every row must print `ok` (or `ok (quote side)`). Paste the last line into the decisions log.
- Test captures (Dec 10 22:00 IST to Dec 12 18:00 IST) are kept **outside the repo** (for example `~/afterchart-private/`); verify their pools on the day by hand, never through repo scripts: `curl.exe -s -H "x-cg-pro-api-key: $env:CG" "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/multi/<pool1>,<pool2>"`.
- Unblocks: T05, T08 fixtures, T10/T12 acceptance, T13, T14, T16, and the test set.

## 2. T03 source survey (blocks the parser, every real check, T12 dev run, T14, T16, gates G1 part 2 and G2, T15)

- Done (Dec 10): two survey rounds in `docs/sources.md`. **DexScreener is source #1** (`Info` tab: labelled price, market cap and the 5M/1H/6H/24H row); GeckoTerminal #2; GMGN skipped for now.
- **Dev captures of DexScreener on the `Info` tab** (before Dec 10 22:00 IST), so the header (`TWO / SOL`, `PRICE USD`, `MKT CAP`, the change row) is on screen. Then `npx tsx scripts/ocr-dev.ts benchmark/dev` and label them: recorded fixtures with zero wrong values are needed before the spec is registered.
- **DexScreener ticker: resolved (Dec 10, Q44).** You chose the capture view (PROTOCOL v1 draft in `docs/decisions/protocol-v1-draft.md`, for you to approve). The pair rule now reads `TWO / SOL` past the copy icon. DexScreener is registered.
- **Pool check:** done (Dec 10). All 26 dev rows have their token (the pool's base token, matching the name on screen), and 26 of 26 resolve.
- **Q43 (decided Dec 10: engine stays conservative).** For the candidate young-pool rule, include some DexScreener captures of **young pools**: at least one under 1 h old and one under 6 h old at capture time (DexScreener's new-pairs list). I check them against CoinGecko (dev set only) and record the result in Q43.
- Unblocks: concrete source parsers (`PLACEHOLDER(T09)` in `backend/src/sources/index.ts`).

## 3. T01 accounts and keys (OCR needs none since Dec 10: tesseract.js, Q42)

- If `/.env.example` or your `backend/.env` still has `GOOGLE_APPLICATION_CREDENTIALS`, delete that line (I may not open `.env*` files). The backend no longer reads it.
- OCR fixtures for dev captures now run offline: `npx tsx scripts/ocr-dev.ts benchmark/dev --spec gmgn` (repo root) (`--spec gmgn` uses the unregistered GMGN spec).
- Make sure `backend/.env` uses the variable names in `/.env.example` (the backend reads `COINGECKO_API_KEY`, not `CG`).
- Devnet SOL for the Seeker wallet (faucet.solana.com, paste the Seed Vault address); check that the balance shows in Seed Vault.
- A Render account (deploy is item 6).
- Check the CoinGecko key: `curl.exe -s -H "x-cg-pro-api-key: $env:CG" https://pro-api.coingecko.com/api/v3/key` and paste the plan and rate-limit fields (not the key) into the decisions log.
- Unblocks: T07 deploy, T30 Genesis check.

## 4. T05 minimum matching experiment (gate G1 part 1, within 24 h of the captures)

- For 3 fresh dev captures, copy `scripts/mini-match/cases/example.json` to `scripts/mini-match/cases/<capture_id>.json` and type the printed price and % changes exactly as shown (with sign and `%`), plus pool, token and `t_star_utc` (UTC with a trailing `Z`) from the manifest. Subscript digits can be typed in JSON as escapes: `0.0₄5123` is `0.0₄5123`. A case can set `"subscript": "total"` and `"plus_omitted": true` per source. Malformed cases are reported and counted as misses.
- Run: `$env:COINGECKO_API_KEY = $env:CG; npx tsx scripts/mini-match/run.ts` (add `--subscript additional` or `--subscript total` if the source prints subscript zeros, per `docs/sources.md`; `--plus-omitted` if it omits `+`).
- Paste the whole output into the decisions log. Pass = "2 of 3" or better on the last line. On a miss, the per-horizon lines show printed versus computed values: note whether the printed % matches the rolling range or only the close-to-close value.

## 5. T06 app skeleton and merge (blocks the device build, T26 G3, T31/T32 G4)

- In the repo root: `npx solana-mobile@latest create`, choose `expo-kit-wallet`, name the project `app`. Build the development client on the Seeker and run the template's devnet memo flow once (T06). Record the Expo SDK version in the decisions log.
- The app's screens and logic are written and tested in `app-src/` (STATUS T22–T25, T31). Once `app/` exists, tell me and I will merge them following `app-src/MERGE.md` (copy steps, `npx expo install expo-sharing expo-image-picker expo-asset`, the `expo-sharing` plugin in `app.json`, and wiring the wallet port to the template's MWA code). The device checks at the end of MERGE.md are yours.
- Unblocks: T26 (G3), T31 device test, T32 (G4), T38, T43.

## 6. T07 deploy (blocks T16 latency, T20 p95, T34 monitor, T38, receipts on the device). Only after item 1's push.

- Deploy to Render following `backend/DEPLOY.md`. Paste `/health` and `/health/deep` outputs and the service URL into the decisions log.
- Then GitHub → Settings → Secrets and variables → Actions → Variables → add `AFTERCHART_API` = the Render URL. The monitor is then scheduled every 30 minutes (best effort: GitHub may delay or skip scheduled runs, and only runs workflows on the default branch). Trigger one `workflow_dispatch` run and check it is green (T34).
- T30 (before Dec 12): a keyed mainnet RPC URL for the Genesis Token check, in `backend/.env` and on Render as `SOLANA_MAINNET_RPC_URL`. Without it receipts work but never show a Genesis badge.

## 7. T08 dev OCR fixtures (after items 1 and 3)

- `npx tsx scripts/ocr-dev.ts benchmark/dev`, then spot-check 10 numeric fields against the screenshots and note them in the decisions log. Check the saved JSON for private text (wallet balances) before committing it.
- Hand labels (T09 acceptance): for each capture of a surveyed source, copy `backend/test/fixtures/ocr/<image>.labels.template.json` to `<image>.labels.json` and type what the screenshot prints. Each number is `{ "printed": "...", "value": "..." }`, with the value as a plain decimal typed from the screen (e.g. `$0.0₄5123` → `"0.000005123"` if the app's convention is four zeros after the point; see the template's notes). Use null for a field that is not printed. Then `cd backend && npx vitest run test/sources.fixtures.test.ts`: every read value must equal its label.

## 8. CLAUDE.md edits only you can make (CLAUDE.md is read-only on disk)

- Apply all three edits in `docs/decisions/claude-md-update.md`: the Commands block, the load-test line, and the Rules freeze line (`ocr.ts`, `png.ts`, the `sharp` version).
- New (Dec 11): add `backend/src/coingecko.ts` to the freeze line too, or at least its `ohlcv` quiet-unit rule. That rule changes answers (docs/method.md, "Quiet units after the last trade"), but `coingecko.ts` is not in CLAUDE.md's freeze list, so after `method-v1.0.0` it could change without the method version moving.

## 9. Dev run, calibration and dry run (T12 → T14 → T16; dry run Dec 11 morning; after items 2, 3 and 7 and the source specs I write from them)

Use a backend with an **empty database** (a cached result from an older method makes the dry run INVALID and stops the calibration). Locally, in PowerShell: `cd backend; $env:DB_PATH = "data/dryrun-1.db"; npm start` (a new file name each time; the variable overrides `.env`, so `.env` is not edited).

- Dev run on all dev captures: `npx tsx benchmark/runner/run.ts --set dev --api http://localhost:8787`. It prints the results folder `benchmark/results/dev/<timestamp>`.
- Calibration: `$env:COINGECKO_API_KEY = $env:CG; npx tsx scripts/calibrate/run.ts --run benchmark/results/dev/<timestamp>`. Read the table and any "Not ready to write" lines, then add `--write`. It updates `backend/config/method.json` (tolerances only) and `docs/method.md`. Commit both and paste the run folder name into the decisions log. A "large" flag means a parser problem or a horizon to drop for that source: tell me which and I will change the spec.
- Restart the backend with another empty database (the method version changed), then the dry run: `npx tsx benchmark/runner/run.ts --set dev --api http://localhost:8787 --first 20 --dryrun`. It writes `benchmark/results/dryrun-<date>.csv` and `.md` with the gate lines. Commit them. The T17 decision (G1 part 2, G2) is yours, in the decisions log.
- Unblocks: T14 table, T16, T17 gates, T37.

## 10. T25 samples (after item 6 and real checks; before T38)

- Pick three real results from dev captures: one DATED, one SEVERAL MOMENTS or CAN'T DATE, and one more (as `app-src/assets/samples/README.md` says). Each must be a check stored on the deployed backend (not `data_timeout` or `data_unavailable`).
- For each: save `GET <API>/v1/checks/<id>` to `app-src/assets/samples/<name>.json` (or `app/assets/samples/` after the merge) and copy its screenshot next to it. Steps and file names are in `app-src/assets/samples/README.md`. Check the screenshot shows nothing private.
- On Render, set `SAMPLE_CHECK_IDS=<id1>,<id2>,<id3>` (display order) and redeploy. `GET <API>/v1/samples` then lists them.
- **Decision needed (Q34):** "Run again live" on a sample returns the backend's cached result, because results are cached by image (B4). Choose one and write it in the decisions log: reword the E item to "runs the sample's screenshot through the live service", or approve a backend change that re-computes NOW and AFTER for cached results.
- Unblocks: T25 acceptance (samples open in airplane mode), T38.

## 11. T43 release keystore (any time before T43; builder only)

- Create the keystore **outside the repo**, for example in `C:\Users\<you>\afterchart-keys\` (not under OneDrive if it syncs to a shared folder):
  ```powershell
  New-Item -ItemType Directory -Force "$HOME\afterchart-keys" | Out-Null
  keytool -genkeypair -v -keystore "$HOME\afterchart-keys\afterchart-release.jks" -alias afterchart -keyalg RSA -keysize 4096 -validity 10000
  keytool -list -v -keystore "$HOME\afterchart-keys\afterchart-release.jks" -alias afterchart
  ```
  Back it up to a second offline place. Losing it means the dApp Store can never receive an update for this app. Paste the certificate's SHA-256 (not the passwords) into the decisions log.
- Release build (T43, after the merge and G3): set `AFTERCHART_KEYSTORE`, `AFTERCHART_KEY_ALIAS` and `AFTERCHART_CERT_SHA256` (the digest above), set `expo.version` and `expo.android.versionCode` in `app/app.json`, then `.\scripts\release\build-release.ps1 -Version 1.0.0`. It writes `dist\afterchart-v1.0.0.apk`, `.apk.sha256` and `.certs.txt`. Upload the APK and the `.sha256` file to the GitHub release.
- Unblocks: T43, T44 (G7), the README and store values (T48).

## 12. T29 commitment and T35 transforms (Dec 12; builder only, test material outside the repo)

- T29 (after the last test capture at 18:00, by 19:00 IST): hash every test original and the manifest from the private folder, then commit only the hashes. In PowerShell:
  ```powershell
  Get-ChildItem $HOME\afterchart-private\test\originals -File | Sort-Object Name | ForEach-Object { "$((Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower())  $($_.Name)" } | Set-Content -Encoding ascii benchmark\test_hashes.txt
  "$((Get-FileHash -Algorithm SHA256 $HOME\afterchart-private\test\manifest.csv).Hash.ToLower())  manifest.csv" | Set-Content -Encoding ascii benchmark\manifest_hash.txt
  ```
  Then PROTOCOL v1 per T29, commit and push.
- T35 (19:00–20:30): send each test original to Telegram Saved Messages **as a photo**, save it back, and rename it to the original's file-name stem, in a folder such as `$HOME\afterchart-private\telegram`. Pick the crop fraction from the T03 survey screenshots so the cut runs through the header (at most 0.15). Then:
  ```powershell
  npx tsx scripts/transforms/run.ts --originals $HOME\afterchart-private\test\originals --out $HOME\afterchart-private\transforms --resize50 --crop-top <fraction> --telegram $HOME\afterchart-private\telegram
  ```
  Paste the output, the fraction and `Get-FileHash $HOME\afterchart-private\transforms\transforms.csv` into the decisions log. Cut ladder step 3: Telegram only (drop `--resize50` and `--crop-top`).
- Unblocks: T41 (`--transforms <that folder>`), T42.

## 13. T38 reliability items that need a test backend (Dec 13, before the freeze)

- "CoinGecko timeout" (E Reliability): start a **local** backend with the test flag and its own database, never on Render: `cd backend; $env:DB_PATH = "data/test-timeout.db"; $env:TEST_DATA_TIMEOUT = "1"; npm start`. Check a supported screenshot against it (`curl.exe -F "image=@<file>" http://localhost:8787/v1/checks`): the result must be CAN'T DATE, `data_timeout`. Then point a dev build at it (or use the curl output) to see the app's wording. Close that terminal afterwards: the flag lives only in that shell.
- "Backend unreachable or returning 500": stop the Render service for 5 minutes before the freeze and use the release-variant build (PLAN E).
- Record each item pass or fail in `docs/decisions/2026-12-13.md`.

## 14. T41 frozen run and T42 publish (Dec 13; builder only, in a plain terminal)

- T41 (18:15): from a clean checkout of tag `method-v1.0.0`, in a plain terminal (not through a coding assistant):
  ```powershell
  npx tsx benchmark/runner/run.ts --set test --images $HOME\afterchart-private\test\originals --manifest $HOME\afterchart-private\test\manifest.csv --transforms $HOME\afterchart-private\transforms --api <deployed URL> --frozen-run-by-builder
  ```
  After a crash, run the same command plus `--resume`. Output goes to `benchmark/results/`: `results.jsonl`, `run.log`, `bundles/`, `results.csv`, `results-transforms.csv`, `report.json` and **`RESULTS.md`**, each written once.
- T42 (20:00):
  1. In `benchmark/results/RESULTS.md`, replace every `[BUILDER: …]` line: further limitations, every deviation from PROTOCOL (or "None."), device times if T45 has not run, and the image re-hash line below. Check the "Commitments (Dec 12)" lines: anything in bold is a mismatch and goes under Deviations (G5: never rerun).
  2. Copy the test material into the repo (PLAN B layout):
     ```powershell
     Copy-Item -Recurse $HOME\afterchart-private\test\originals benchmark\test\originals
     Copy-Item -Recurse $HOME\afterchart-private\transforms benchmark\transforms
     New-Item -ItemType Directory -Force benchmark\ground_truth; Copy-Item $HOME\afterchart-private\test\manifest.csv benchmark\ground_truth\manifest.csv
     ```
  3. Re-hash and compare against the Dec 12 commitments. Both commands print nothing when everything matches:
     ```powershell
     Compare-Object (Get-Content benchmark\test_hashes.txt) (Get-ChildItem benchmark\test\originals -File | Sort-Object Name | ForEach-Object { "$((Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower())  $($_.Name)" })
     Compare-Object (Get-Content benchmark\manifest_hash.txt) "$((Get-FileHash -Algorithm SHA256 benchmark\ground_truth\manifest.csv).Hash.ToLower())  manifest.csv"
     ```
  4. Commit and push `benchmark/results/`, `benchmark/test/`, `benchmark/transforms/` and `benchmark/ground_truth/`, then check gate G5.
  5. If the scorer turns out to be wrong: commit the fix to `benchmark/runner/`, then run `npx tsx benchmark/runner/run.ts --set test --manifest benchmark\ground_truth\manifest.csv --transforms benchmark\transforms --score-only benchmark\results\results.jsonl --frozen-run-by-builder`. It writes into `benchmark/results/rescore-<time>/` and never touches the first outputs. Publish both.
- Unblocks: G5, T48 (README results), T49.

## 15. PROTOCOL v1 capture view: decide before Dec 12, 12:00 IST (protocol-v1-draft.md, section E)

- Measured: 0 of 26 dev captures show a Pair or token address (only Chrome's lowercased 3-character URL prefix). At normal zoom, one screen can't show the ticker, price, 5M–24H row and Pair row together.
- My proposal: **view 1** (Info tab, not scrolled). The alternative, view 3 (browser zoomed out so the whole Info tab fits), would need new probe captures.
- If you want view 3 measured: take about 6 screenshots on the Seeker (3 Solana tokens; each once at Chrome zoom 50 % and once at 67 %, Info tab, everything on one screen). Then tell me which folder they are in, **and** confirm they may be used for this measurement only (they postdate the dev cutoff, so I will not put them in `benchmark/dev`).

## Later

- T34 (after the deploy): the load test against the deployed backend, `npx tsx scripts/load-test.ts --api <URL>`, with p95 pasted into the decisions log (see Q28 for the per-client limit).
- T33 (after G4): run `npx tsx scripts/verify-receipt.ts <URL> <hash> --tx <signature>` from a fresh clone on another machine and paste the PASS lines.
- T34 freeze (Dec 13, 18:00 IST): turn Render auto-deploy off.
- Retention (Jan 31, 2027): delete check records and never-signed receipts (Q26).
