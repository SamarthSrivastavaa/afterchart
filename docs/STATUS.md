# Task status

Statuses: **done** (acceptance met, committed), **done-with-placeholder** (code complete and committed; a real input is still missing, marked `PLACEHOLDER(T##)` in code or PENDING in docs), **built-awaiting-review** (written and tested, not committed until its subagent review runs), **blocked-on-me** (needs the builder), **not started**.

Evidence lines are in `docs/decisions/2026-12-08.md`; readings in `docs/decisions/questions.md`.

| Task | Status | Evidence | What remains |
| --- | --- | --- | --- |
| T01 | blocked-on-me | CoinGecko key works (T02 calls returned 200) | Devnet SOL, Vision service account, Render account, `/key` output in the log |
| T02 | done | `62902db`, `7862f97` | — |
| T03 | blocked-on-me | `8c77b54` (`docs/sources.md` template) | Survey screenshots and the filled table |
| T04 | done-with-placeholder | `38059cc` (PROTOCOL v0, template), `ce60feb` (manifest reader, pool checker) | Your part: file-name pattern and copy method in PROTOCOL, time.is offset, push, 8–10 dev captures, pool check |
| T05 | done-with-placeholder | `2835570` (`scripts/mini-match/run.ts`, verified offline) | Your 3 hand-typed dev cases and the run (gate G1 part 1) |
| T06 | blocked-on-me | — | `npx solana-mobile@latest create` (interactive) |
| T07 | done-with-placeholder | `1e270e8`, `6bd50c7` | Render deploy and `/health`, `/health/deep` outputs |
| T08 | done-with-placeholder | `8fc8754` | Credentials; OCR for every dev capture; JPEG/WebP crop needs an image-library decision |
| T09 | done-with-placeholder | `32cc250` (interval rules) | Source parser: PLACEHOLDER(T09) in `backend/src/sources/index.ts`, needs the T03 survey |
| T10 | done-with-placeholder | `728e8bb` | Acceptance on dev captures with a visible fragment |
| T11 | done | `7e2f3fd` (soundness, never-confidently-wrong and call-cap properties) | — |
| T12 | built-awaiting-review | `benchmark/runner/{run,score,strip}.ts`, `backend/test/score.test.ts` (uncommitted) | Subagent review; then a dev run once T09 and captures exist |
| T13 | blocked-on-me | — | 20 dev captures |
| T14 | not started | — | Needs dev results (T12 on real captures) |
| T15 | blocked-on-me | — | Needs T03 to find a second source |
| T16 | blocked-on-me | — | Dry run needs dev captures, a parser and a deployed backend |
| T17 | blocked-on-me | — | Gate G1 part 2 and G2 decisions need T16 |
| T18 | done | `5740f08` | — |
| T19 | built-awaiting-review | `backend/src/{check,bundle}.ts`, `sources/`, routes; `backend/test/check.test.ts` (uncommitted) | Subagent review (the first attempt stopped at the usage limit) |
| T20 | built-awaiting-review | per-IP limit (20/10 min), `server_ms`, generic 500, 30 s deadline across OCR and data; tests in `backend/test/check.test.ts` (uncommitted) | Review; median and p95 latency on dev captures (yours) |
| T21 | blocked-on-me | — | Test capture session 1 |
| T22–T25 | not started | — | App code in `app-src/` (no `app/` yet) |
| T26 | blocked-on-me | — | Gate G3 on the Seeker |
| T27 | blocked-on-me | — | PnL gate; only if G3 passes before Dec 11 19:00 |
| T28 | blocked-on-me | — | Test capture session 2 and gallery screenshots |
| T29 | blocked-on-me | — | Final test captures, hashes, PROTOCOL v1 push |
| T30 | built-awaiting-review | `backend/src/receipts.ts`, receipt routes, `/r/{hash}`, blockhash proxy, `/privacy`; `backend/test/receipts.test.ts` (13 tests, uncommitted) | Review; a real devnet memo transaction (G4, yours) |
| T31 | not started | — | App receipt flow |
| T32 | blocked-on-me | — | Real devnet receipt from the Seeker (gate G4) |
| T33 | built-awaiting-review | `scripts/verify-receipt.ts` (tested against the app: PASS anchored, FAIL tampered; uncommitted) | Review; run from a fresh clone on another machine (yours) |
| T34 | built-awaiting-review | `.github/workflows/monitor.yml`, `ci.yml` (uncommitted) | Review; load-test script; repository variable `AFTERCHART_API`; auto-deploy off at the freeze |
| T35 | blocked-on-me | — | Transform set from test originals |
| T36 | — | — | Buffer |
| T37 | blocked-on-me | — | Fixes on dev captures need the dry run |
| T38 | blocked-on-me | — | Judge-path pre-check on the Seeker |
| T39 | not started | — | README skeleton |
| T40 | blocked-on-me | — | Deploy, tag, addendum push |
| T41 | blocked-on-me | — | Frozen benchmark run (yours only) |
| T42 | blocked-on-me | — | Publish results |
| T43 | blocked-on-me | — | Release keystore and APK |
| T44 | blocked-on-me | — | Cold install (gate G7) |
| T45 | blocked-on-me | — | Device performance |
| T46 | blocked-on-me | — | Video capture |
| T47 | blocked-on-me | — | Video edit and upload |
| T48 | not started | — | README final, store assets (drafts possible) |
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
