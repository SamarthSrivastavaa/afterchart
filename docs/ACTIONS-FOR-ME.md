# Actions for you

Ordered by deadline (IST). Each item: task, what to do, how, where the output goes, what it unblocks.

Note: `git push` publishes every local commit, including the ones made in this session (`docs/STATUS.md`, `docs/decisions/questions.md`, which mentions that PLAN.md is in history). Review `git log origin/main..main` before pushing.

## Today (Dec 8)

1. **Q1: PLAN.md is in git history, including on GitHub. Decide before item 4's push, or never.** A history rewrite after PROTOCOL v0 is pushed would change the v0 commit and break the pre-registration record.
   - Check: `git log --all --oneline -- docs/PLAN.md` (shows `cca6258`, `62902db`, `7862f97`; `cca6258` is on `origin/main`).
   - To remove it: `pip install git-filter-repo`, then on a fresh clone `git filter-repo --invert-paths --path docs/PLAN.md`, re-add the remote, `git push --force origin main`. This rewrites every commit hash.
   - Unblocks: nothing technical; it is a disclosure decision.
2. **T01 (before 21:00):** finish account setup.
   - Devnet SOL for the Seeker wallet: faucet.solana.com, paste the Seed Vault address. Check that the balance shows in Seed Vault.
   - Google Cloud: create a project, enable the Cloud Vision API, create a service account with no roles, download its JSON key to a folder outside the repo. In `backend/.env` set `GOOGLE_APPLICATION_CREDENTIALS=<that path>`.
   - Render: create the account (deploy is item 7).
   - Make sure `backend/.env` uses the variable names in `/.env.example` (the backend reads `COINGECKO_API_KEY`, not `CG`).
   - Check the key: `curl.exe -s -H "x-cg-pro-api-key: $env:CG" https://pro-api.coingecko.com/api/v3/key` and paste the plan and rate-limit fields (not the key) into `docs/decisions/2026-12-08.md`.
   - Unblocks: T07 deploy, T08 live OCR, T30 Genesis check.
3. **T03 (before 21:45):** source survey.
   - Screenshot the token chart page in DexScreener, GeckoTerminal, and one of Birdeye or GMGN, on the capture phone.
   - Copy them to `benchmark/dev/survey/` by USB (git-ignored).
   - Fill in `docs/sources.md` (template is there): which header fields each source prints, the exact label text, and how small prices are written.
   - Unblocks: T09 source parser (anchor labels), T15.
4. **T04 (before 22:30):** ground-truth setup and PROTOCOL v0.
   - Phone: Settings → System → Date & time → automatic on, time zone IST.
   - Take a time.is screenshot. Record the offset as phone minus time.is: "ahead by X s" is +X, "behind by X s" is −X. It must be under 2 s (T04 acceptance).
   - Take one chart screenshot. Copy it by USB and compare the file's modified time with the time in its name. If MTP changed the modified time, copy with `adb pull -a /sdcard/Pictures/Screenshots/<file> .` instead.
   - In `benchmark/PROTOCOL.md`, replace both `[PENDING: …]` markers: the file-name pattern (section 1; if it has no seconds, delete the "has seconds" branch, otherwise delete the "only minutes" branch) and the copy method (section 3).
   - Commit and push:
     ```powershell
     git add benchmark/PROTOCOL.md
     git commit -m "T04: PROTOCOL.md v0"
     git push origin main
     ```
     The time GitHub records for this push is the registration time. Paste the commit URL into `docs/decisions/2026-12-08.md`.
   - Take 8–10 dev captures by section 4's selection rule. Copy `benchmark/manifest_template.csv` to `benchmark/dev/manifest.csv` and fill one row per capture.
   - Verify the pools. One-time setup, from the repo root: `npm install; cd backend; npm install; cd ..`. Then:
     ```powershell
     $env:COINGECKO_API_KEY = $env:CG   # in a new window, set $env:CG first
     npx tsx scripts/check-manifest-pools.ts benchmark/dev/manifest.csv
     ```
     Every row must print `ok` (or `ok (quote side)`). Paste the last line into `docs/decisions/2026-12-08.md`. The script refuses anything outside `benchmark/dev` and any row that is not `set=dev`.
   - Test captures (Dec 10–12) also need their pool verified on the day (PROTOCOL section 1), by hand, never through repo scripts: `curl.exe -s -H "x-cg-pro-api-key: $env:CG" "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/multi/<pool1>,<pool2>"` and check each address appears.
   - Unblocks: T05, T12, T13.
5. **T05 (before 23:30, gate G1 part 1):** minimum matching experiment.
   - For 3 fresh dev captures, copy `scripts/mini-match/cases/example.json` to `scripts/mini-match/cases/<capture_id>.json` and type the printed price and % changes exactly as shown (with sign and `%`), plus pool, token and `t_star_utc` (UTC with a trailing `Z`) from the manifest. Subscript digits can be typed in JSON as escapes: `0.0₄5123` is `0.0₄5123`. A case can set `"subscript": "total"` and `"plus_omitted": true` per source. Malformed cases are reported and counted as misses.
   - Run within 24 h of the captures: `$env:COINGECKO_API_KEY = $env:CG; npx tsx scripts/mini-match/run.ts` (add `--subscript additional` or `--subscript total` if the source prints subscript zeros, per `docs/sources.md`; `--plus-omitted` if it omits `+`).
   - Paste the whole output into `docs/decisions/2026-12-08.md`. Pass = "2 of 3" or better on the last line. On a miss, the per-horizon lines show printed versus computed values: note whether the printed % matches the rolling range or only the close-to-close value.
6. **T06 (before 00:30):** app skeleton. Run `npx solana-mobile@latest create` in the repo root, choose `expo-kit-wallet`, name the project `app`. App screens are not written yet (STATUS T22–T25); the merge checklist will come with them.
7. **DONE Dec 9: `sharp` approved and added (docs/decisions/2026-12-09.md).** ~~Decide: image library for JPEG/WebP header crops (T08, Q21).~~ PNG screenshots already get their 2× crop with Node built-ins. JPEG and WebP (including Telegram-compressed copies) cannot, so those checks are always CAN'T DATE. Options: (a) approve `sharp` (pinned version) as an addition to B2; (b) accept that JPEG/WebP abstain and say so in the protocol. Write the choice in `docs/decisions/2026-12-08.md`. Unblocks: OCR on non-PNG images.
8. **Two small config edits only you can make** (CLAUDE.md is read-only on disk; permission settings are yours):
   - CLAUDE.md "Commands": add `cd backend && npm start` (server; reads `backend/.env`), `npx tsx scripts/mini-match/run.ts` (T05), `npx tsx scripts/check-manifest-pools.ts benchmark/dev/manifest.csv` (T04), `npx tsx scripts/ocr-dev.ts benchmark/dev` (T08). The dev benchmark command is `npx tsx benchmark/runner/run.ts --set dev --api http://localhost:8787` (needs `--api`).
   - `.claude/settings.json` deny list: `Read(.env)` likely matches only the root file. Consider adding `Read(**/.env)` and `Read(**/.env.*)` (a reviewer's suggestion; `backend/.env` exists).

## Before the next gate (G1 part 2, Dec 10 14:30)

9. **T07:** deploy the backend to Render, following `backend/DEPLOY.md`. Paste `/health` and `/health/deep` outputs into the decisions log.
10. **T08 (after T01):** with the service-account path set, run `npx tsx scripts/ocr-dev.ts benchmark/dev`, then spot-check 10 numeric fields against the screenshots and note them in the decisions log. Check the saved JSON for private text before committing it.
11. **T13 (Dec 9, 20:30):** 20 more dev captures, systematic selection, rows in `benchmark/dev/manifest.csv`.
12. **After 23:20 IST tonight (usage limit reset):** ask Claude to run the pending subagent reviews of T12, T19, T20, T30, T33 and T34 and commit them (STATUS "built-awaiting-review").
13. **T34 (after the first push and the Render deploy):** GitHub → Settings → Secrets and variables → Actions → Variables → add `AFTERCHART_API` = the Render URL. The monitor then runs every 15 min.
14. **T30 (before Dec 12):** a keyed mainnet RPC URL for the Genesis Token check, in `backend/.env` and Render as `SOLANA_MAINNET_RPC_URL`. Without it receipts work but never show a Genesis badge.

## Later

Added as tasks reach them.
