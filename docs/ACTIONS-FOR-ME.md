# Actions for you

Updated Dec 9, 2026. Sorted by how much work each item unblocks; deadlines in IST. Each item: task, what to do, how, where the output goes, what it unblocks. "The decisions log" means `docs/decisions/<date>.md` for the day you do it.

The dev/test split is now (builder's decision, Dec 9): **dev = fresh captures before Dec 10, 12:00 IST; test = Dec 10, 12:00 IST until Dec 12, 09:00 IST, plus older gallery screenshots.** No capture session may span 12:00 on Dec 10. **Items 1 and 2 are both phone work with a hard deadline: do them today, together, whatever the order below.**

**Pushing.** Do not push anything (not even to connect Render) before both PENDING markers in `benchmark/PROTOCOL.md` are filled and committed: the first push registers whatever PROTOCOL contains. The Dec 9 history rewrite removed PLAN.md from every commit, so every local hash is new, and `origin` is the placeholder `https://github.com/<you>/afterchart.git`. Run `git remote set-url origin <url>` and `git fetch origin`, then review `git log main` in full. If the GitHub repository still holds the old history, the first push needs `git push --force origin main`.

## 1. T04 PROTOCOL v0 push and dev captures (hard deadline: push before Dec 10, 12:00 IST; blocks every dev capture and the whole test set)

- Phone: Settings → System → Date & time → automatic on, time zone IST.
- Take a time.is screenshot. Record the offset as phone minus time.is: "ahead by X s" is +X, "behind by X s" is −X. It must be under 2 s.
- Take one chart screenshot, copy it by USB, and compare the file's modified time with the time in its name. If MTP changed the modified time, copy with `adb pull -a /sdcard/Pictures/Screenshots/<file> .` instead.
- In `benchmark/PROTOCOL.md`, replace both `[PENDING: …]` markers: the file-name pattern (section 1; delete the branch that does not apply) and the copy method (section 3).
- Commit and push (add `--force` if the "Pushing" paragraph applies):
  ```powershell
  git add benchmark/PROTOCOL.md
  git commit -m "T04: PROTOCOL.md v0"
  git push origin main
  ```
  The time GitHub records for this push is the registration time. Paste the commit URL into the decisions log.
- Dev captures (T04 8–10, then T13 to 30 or more), all **before Dec 10, 12:00 IST**, by section 4's selection rule. Copy `benchmark/manifest_template.csv` to `benchmark/dev/manifest.csv` and fill one row per capture (`set=dev`). Put the images in `benchmark/dev/` (git-ignored).
- Verify the pools. One-time setup, from the repo root: `npm install; cd backend; npm install; cd ..`. Then:
  ```powershell
  $env:COINGECKO_API_KEY = $env:CG
  npx tsx scripts/check-manifest-pools.ts benchmark/dev/manifest.csv
  ```
  Every row must print `ok` (or `ok (quote side)`). Paste the last line into the decisions log.
- Test captures (Dec 10 12:00 IST to Dec 12 09:00 IST) are kept **outside the repo** (for example `~/afterchart-private/`); verify their pools on the day by hand, never through repo scripts: `curl.exe -s -H "x-cg-pro-api-key: $env:CG" "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/multi/<pool1>,<pool2>"`.
- Unblocks: T05, T08 fixtures, T10/T12 acceptance, T13, T14, T16, and the test set.

## 2. T03 source survey (blocks the parser, every real check, T12 dev run, T14, T16, gates G1 part 2 and G2, T15)

- On the capture phone, screenshot the token chart page in DexScreener, GeckoTerminal, and one of Birdeye or GMGN. Two or three screenshots per source help: one large-cap token and one with a very small price (subscript zeros).
- Copy them by USB to `benchmark/dev/survey/` (git-ignored).
- Fill in `docs/sources.md` (template is there): the exact label text, which header fields each source prints, how small prices are written, whether `+` is printed.
- For the subscript-zero convention (Q15): note the market cap and the circulating supply shown in the same app for the small-price token, so the convention can be checked by hand (price ≈ market cap ÷ supply).
- Unblocks: concrete source parsers (`PLACEHOLDER(T09)` in `backend/src/sources/index.ts`).

## 3. T01 Cloud Vision credentials (blocks every real OCR call: T08 acceptance, dev fixtures, the dry run)

- Google Cloud: create a project, enable the Cloud Vision API, create a service account with no roles, download its JSON key to a folder **outside** the repo. In `backend/.env` set `GOOGLE_APPLICATION_CREDENTIALS=<that path>`.
- Make sure `backend/.env` uses the variable names in `/.env.example` (the backend reads `COINGECKO_API_KEY`, not `CG`).
- Devnet SOL for the Seeker wallet (faucet.solana.com, paste the Seed Vault address); check that the balance shows in Seed Vault.
- A Render account (deploy is item 6).
- Check the CoinGecko key: `curl.exe -s -H "x-cg-pro-api-key: $env:CG" https://pro-api.coingecko.com/api/v3/key` and paste the plan and rate-limit fields (not the key) into the decisions log.
- Unblocks: T08 live OCR, T07 deploy, T30 Genesis check.

## 4. T05 minimum matching experiment (gate G1 part 1, within 24 h of the captures)

- For 3 fresh dev captures, copy `scripts/mini-match/cases/example.json` to `scripts/mini-match/cases/<capture_id>.json` and type the printed price and % changes exactly as shown (with sign and `%`), plus pool, token and `t_star_utc` (UTC with a trailing `Z`) from the manifest. Subscript digits can be typed in JSON as escapes: `0.0₄5123` is `0.0₄5123`. A case can set `"subscript": "total"` and `"plus_omitted": true` per source. Malformed cases are reported and counted as misses.
- Run: `$env:COINGECKO_API_KEY = $env:CG; npx tsx scripts/mini-match/run.ts` (add `--subscript additional` or `--subscript total` if the source prints subscript zeros, per `docs/sources.md`; `--plus-omitted` if it omits `+`).
- Paste the whole output into the decisions log. Pass = "2 of 3" or better on the last line. On a miss, the per-horizon lines show printed versus computed values: note whether the printed % matches the rolling range or only the close-to-close value.

## 5. T06 app skeleton (blocks the device build, T26 G3, T31/T32 G4)

- In the repo root: `npx solana-mobile@latest create`, choose `expo-kit-wallet`, name the project `app`.
- App screens are not written yet (STATUS T22–T25). Until `app/` exists they will be written in `app-src/` against the template's structure, with a merge checklist.

## 6. T07 deploy (blocks T16 latency, T20 p95, T34 monitor, T38, receipts on the device). Only after item 1's push.

- Deploy to Render following `backend/DEPLOY.md`. Paste `/health` and `/health/deep` outputs and the service URL into the decisions log.
- Then GitHub → Settings → Secrets and variables → Actions → Variables → add `AFTERCHART_API` = the Render URL. The monitor is then scheduled every 30 minutes (best effort: GitHub may delay or skip scheduled runs, and only runs workflows on the default branch). Trigger one `workflow_dispatch` run and check it is green (T34).
- T30 (before Dec 12): a keyed mainnet RPC URL for the Genesis Token check, in `backend/.env` and on Render as `SOLANA_MAINNET_RPC_URL`. Without it receipts work but never show a Genesis badge.

## 7. T08 dev OCR fixtures (after items 1 and 3)

- `npx tsx scripts/ocr-dev.ts benchmark/dev`, then spot-check 10 numeric fields against the screenshots and note them in the decisions log. Check the saved JSON for private text (wallet balances) before committing it.
- Hand labels (T09 acceptance): for each capture of a surveyed source, copy `backend/test/fixtures/ocr/<image>.labels.template.json` to `<image>.labels.json` and type what the screenshot prints. Each number is `{ "printed": "...", "value": "..." }`, with the value as a plain decimal typed from the screen (e.g. `$0.0₄5123` → `"0.000005123"` if the app's convention is four zeros after the point; see the template's notes). Use null for a field that is not printed. Then `cd backend && npx vitest run test/sources.fixtures.test.ts`: every read value must equal its label.

## 8. CLAUDE.md edits only you can make (CLAUDE.md is read-only on disk)

- Apply all three edits in `docs/decisions/claude-md-update.md`: the Commands block, the load-test line, and the Rules freeze line (`ocr.ts`, `png.ts`, the `sharp` version).

## 9. Dev run, calibration and dry run (T12 → T14 → T16; after items 2, 3 and 7 and the source specs I write from them)

Use a backend with an **empty database** (a cached result from an older method makes the dry run INVALID and stops the calibration). Locally, in PowerShell: `cd backend; $env:DB_PATH = "data/dryrun-1.db"; npm start` (a new file name each time; the variable overrides `.env`, so `.env` is not edited).

- Dev run on all dev captures: `npx tsx benchmark/runner/run.ts --set dev --api http://localhost:8787`. It prints the results folder `benchmark/results/dev/<timestamp>`.
- Calibration: `$env:COINGECKO_API_KEY = $env:CG; npx tsx scripts/calibrate/run.ts --run benchmark/results/dev/<timestamp>`. Read the table and any "Not ready to write" lines, then add `--write`. It updates `backend/config/method.json` (tolerances only) and `docs/method.md`. Commit both and paste the run folder name into the decisions log. A "large" flag means a parser problem or a horizon to drop for that source: tell me which and I will change the spec.
- Restart the backend with another empty database (the method version changed), then the dry run: `npx tsx benchmark/runner/run.ts --set dev --api http://localhost:8787 --first 20 --dryrun`. It writes `benchmark/results/dryrun-<date>.csv` and `.md` with the gate lines. Commit them. The T17 decision (G1 part 2, G2) is yours, in the decisions log.
- Unblocks: T14 table, T16, T17 gates, T37.

## Later

- T34 (after the deploy): the load test against the deployed backend, `npx tsx scripts/load-test.ts --api <URL>`, with p95 pasted into the decisions log (see Q28 for the per-client limit).
- T33 (after G4): run `npx tsx scripts/verify-receipt.ts <URL> <hash> --tx <signature>` from a fresh clone on another machine and paste the PASS lines.
- T34 freeze (Dec 13, 18:00 IST): turn Render auto-deploy off.
- Retention (Jan 31, 2027): delete check records and never-signed receipts (Q26).
