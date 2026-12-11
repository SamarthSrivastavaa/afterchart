# Task status

Updated Dec 11, 2026. Commit hashes are those after the Dec 9 history rewrite (PLAN.md removed from history).

Statuses: **done** (acceptance met, committed), **done-with-placeholder** (code complete and committed; a real input is still missing, marked `PLACEHOLDER(T##)` in code or PENDING in docs), **blocked-on-me** (needs the builder), **not started**.

Every committed task was reviewed by a fresh subagent against its PLAN row and CLAUDE.md, with all findings fixed before commit. Evidence lines are in `docs/decisions/2026-12-08.md`, `2026-12-09.md` and `2026-12-10.md`; readings in `docs/decisions/questions.md` (Q1–Q43). Suite at `0c9a4ea`: 27 test files, 436 tests (1 skipped until labelled fixtures exist), green; typecheck covers the backend, the app's logic and the app–backend contract.

| Task | Status | Evidence | What remains |
| --- | --- | --- | --- |
| T01 | blocked-on-me | CoinGecko key works (T02 calls returned 200) | Devnet SOL, Render account (OCR needs no account since Dec 10, Q42), `/key` output in the log |
| T02 | done | `6d48796`, `8948842` | — |
| T03 | blocked-on-me | `docs/sources.md`, two rounds (Dec 10) | Source #1 chosen: DexScreener (`Info` tab); #2 GeckoTerminal; GMGN skipped for now. Remaining: DexScreener's ticker (icon in the pair, ACTIONS item 2) and dev captures to confirm the layout |
| T04 | done-with-placeholder | `2bfa8ea`, `e738c33`; PROTOCOL clarified in `a508043` (Q22, Q23); split moved to Dec 10 22:00 IST, test until Dec 12 18:00 IST, commitment by Dec 12 19:00 IST (builder, Dec 10; Q36) ; v0 filled (Q37) and force-pushed as `361f3e9` (Dec 10, about 18:31 IST) | Your part: the registration time from GitHub into the decisions log, time.is offset, the `adb pull -a` modified-time check on the first capture, 8–10 dev captures (before Dec 10 22:00 IST), pool check; 11 dev captures in S1 (Dec 10, 19:55–19:59 IST), manifest with token addresses PENDING (pool check) |
| T05 | done-with-placeholder | `47686d7` (verified offline) | Your 3 hand-typed dev cases and the run (gate G1 part 1) |
| T06 | done-with-placeholder | `app/` created Dec 10 with `npx solana-mobile@latest create app --template gh:solana-mobile/templates/mobile/expo-kit-wallet --pm npm --skip-git` (CLI 0.6.0, non-interactive); Expo SDK ~58.0.20, expo-router ~58.0.27. Not committed yet (review pending) | Your part: build the development client on the Seeker and run the template's devnet memo flow; then the share-sheet check |
| T07 | done-with-placeholder | `b6f7ff0`, `e051ffc`, `8a13fb1` | Render deploy and `/health`, `/health/deep` outputs |
| T08 | done-with-placeholder | `ff8f165`, `8cd2c63`, `e672acd` (sharp); tesseract.js swap (Q42) | OCR runs offline with the bundled model; OCR for every dev capture, 10 fields spot-checked |
| T09 | done | `344c4e7`, `f9e4cde`, Q43; Q44 (ticker past the copy icon) | DexScreener registered in `SPECS` (Dec 10): 26 recorded dev fixtures with hand labels pass with **0 wrong** (24 detected, 105 of 156 numbers read, ticker where the pair line shows). `gmgn.ts` kept, unregistered |
| T10 | done-with-placeholder | `f82d393`; Q46 candidate narrowing (Dec 11) | Quote filter, address first, up to 5 search pages, 30 candidates → stage 0 → cap of 5 feasible pools; 88 calls per check. Acceptance on dev captures with a visible fragment still open (no dev capture shows one) |
| T11 | done | `929f902` | — |
| T12 | done-with-placeholder | `a508043`, `76e7f62` | Dev run Dec 11: 0 of 17 confidently wrong, 0 DATED (14 `no_ticker`: pair line off screen in the S1 captures). "At least one correct DATED" needs captures in the PROTOCOL v1 view |
| T13 | blocked-on-me | — | 20 dev captures, before Dec 10 22:00 IST (the dev cutoff, Q36) |
| T14 | done | `772ec92` (tool); Dec 11 calibration | Run `2026-12-11T08-02-12-873Z`: τ6h 2.0 → 3.1 pp (S1-01), other values at the B6 defaults; n = 2–13 per field (provisional). Found and fixed the quiet-unit gap in CoinGecko series (docs/method.md); Q47 open |
| T15 | blocked-on-me | — | Needs T03 to find a second source |
| T16 | done (gates proposed) | `1d9702f` (tooling); Dec 11 dry run | `benchmark/results/dryrun-2026-12-11.md`: 0 of 17 confidently wrong, 0 DATED (14 `no_ticker`). G1 part 2 and G2 are PROPOSED — awaiting the builder (decisions Dec 11: G1 part 2 is vacuous here; G2's 0 % reflects the capture framing) |
| T17 | blocked-on-me | — | Gate G1 part 2 and G2 decisions need T16 |
| T18 | done | `125e983`, `1be6c87` | — |
| T19 | done | `d65534a`, `4e7cd97`, `f9621c9` (pipeline integration test) | — |
| T20 | done-with-placeholder | `3131be4` (`799d6c8` fixed a test it left failing) | Median and p95 latency on dev captures; verify the client-IP hop count on Render |
| T21 | blocked-on-me | — | Test capture session 1 |
| T22 | done-with-placeholder | `db9a176` (`app-src/app/handle-share.tsx`, gallery in `index.tsx`) | Merge into `app/` after T06 (`app-src/MERGE.md`); share from Telegram and Photos on the Seeker |
| T23 | done-with-placeholder | `db9a176` (`app-src/src/logic/result.ts`, `headline.ts`, `ResultView.tsx`) | Merge; render on the device; `API_BASE_URL` is `PLACEHOLDER(T07)` |
| T24 | done-with-placeholder | `e9a921f` (fingerprint in the bundle), `db9a176` (`howWeKnow.ts`, `HowWeKnow.tsx`) | Merge; check on the device |
| T25 | done-with-placeholder | `17df8fe` (`GET /v1/samples`), `db9a176` (samples, error states) | Three sample results and screenshots (`app-src/assets/samples/README.md`, `PLACEHOLDER(T25)`), `SAMPLE_CHECK_IDS` on Render; "Run again live" vs the cache needs your decision (Q34) |
| T26 | blocked-on-me | — | Gate G3 on the Seeker |
| T27 | blocked-on-me | — | PnL gate; only if G3 passes before Dec 11 19:00 |
| T28 | blocked-on-me | — | Test capture session 2 and gallery screenshots |
| T29 | blocked-on-me | — | Final test captures (before Dec 12 18:00 IST), hashes, PROTOCOL v1 push by 19:00 IST (Q36) |
| T30 | done-with-placeholder | `e78ccd4` (RFC 8032 vectors pass) | A real devnet memo transaction end to end (G4) |
| T31 | done-with-placeholder | `db9a176` (`app-src/src/logic/receipt.ts`, `useReceipt.ts`, `receipt/[hash].tsx`) | The wallet port is `PLACEHOLDER(T31)` until the template's MWA code is merged (`app-src/src/receipt/wallet.ts`) |
| T32 | blocked-on-me | — | Real devnet receipt from the Seeker (gate G4) |
| T33 | done-with-placeholder | `57c274c` | Run from a fresh clone on another machine against the G4 receipt |
| T34 | done-with-placeholder | `8d7c6c7`; schedule every 30 min (builder, Dec 9) | Push, set `AFTERCHART_API`, a green monitor run, the load test with p95 recorded, auto-deploy off at the freeze |
| T35 | blocked-on-me | `f104924` (tool: `scripts/transforms/run.ts`) | The set itself from the test originals and your Telegram copies (ACTIONS item 12) |
| T36 | — | — | Buffer |
| T37 | blocked-on-me | — | Fixes on dev captures need the dry run |
| T38 | blocked-on-me | `f7d88b4` (`TEST_DATA_TIMEOUT` for the data-timeout item) | Judge-path pre-check on the Seeker (ACTIONS item 13 for the items needing a test backend) |
| T39 | done-with-placeholder | `e5109d0` (README draft) | Fills in from T38; every [bracket] is a real value still to come |
| T40 | blocked-on-me | — | Deploy, tag, addendum push |
| T41 | blocked-on-me | — | Frozen benchmark run (yours only) |
| T42 | done-with-placeholder | 46ebb74 | Publish results. The runner writes RESULTS.md (D6 order, failed-screenshots appendix, Dec 12 commitment check), results.csv, results-transforms.csv and report.json once; a re-score goes to `rescore-<stamp>/`. Left for you after the freeze run (T41): fill in the `[BUILDER: …]` limitations and deviations, copy the images, transforms and manifest into the repo, re-hash them, then gate G5. |
| T43 | blocked-on-me | `e5109d0` (release scripts) | Your keystore (ACTIONS item 11), the merge and G3, then `build-release.ps1` |
| T44 | blocked-on-me | — | Cold install (gate G7) |
| T45 | blocked-on-me | — | Device performance |
| T46 | blocked-on-me | — | Video capture |
| T47 | blocked-on-me | — | Video edit and upload |
| T48 | blocked-on-me | `e5109d0` (drafts in `README.md`, `docs/store/README.md`) | Real values, icon, screenshots from the Seeker |
| T49 | blocked-on-me | — | Final verification |
| T50 | blocked-on-me | — | Submission |
| T51 | blocked-on-me | — | Buffer and monitoring |

## Gates

| Gate | Status |
| --- | --- |
| G1 Historical feasibility | PENDING (T05 cases, T16 dry run) |
| G2 Supported sources | PENDING (T16) |
| G3 End-to-end app | PENDING |
| G4 Seeker receipt | PENDING |
| G5 Accuracy benchmark | PENDING |
| G6 Feature freeze | PENDING |
| G7 Cold install | PENDING |
| G8 Submission | PENDING |
