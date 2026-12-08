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
   - Verify the pools: `cd backend; $env:COINGECKO_API_KEY=$env:CG; npx tsx ../scripts/check-manifest-pools.ts ../benchmark/dev/manifest.csv` (script written in T04 follow-up, see STATUS).
   - Unblocks: T05, T12, T13.
5. **T05 (before 23:30, gate G1 part 1):** minimum matching experiment. Hand-type 3 dev captures' printed fields into `scripts/mini-match/cases/*.json` and run the script (both written in T05, see STATUS). Paste the output into `docs/decisions/2026-12-08.md`.
6. **T06 (before 00:30):** app skeleton. Run `npx solana-mobile@latest create` in the repo root, choose `expo-kit-wallet`, name the project `app`, then follow `app-src/MERGE.md` (written with T22–T25, see STATUS).

## Before the next gate (G1 part 2, Dec 10 14:30)

7. **T07:** deploy the backend to Render, following `backend/DEPLOY.md`. Paste `/health` and `/health/deep` outputs into the decisions log.
8. **T13 (Dec 9, 20:30):** 20 more dev captures, systematic selection, rows in `benchmark/dev/manifest.csv`.

## Later

Added as tasks reach them.
