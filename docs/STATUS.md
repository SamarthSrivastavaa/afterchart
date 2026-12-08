# Task status

Statuses: **done**, **done-with-placeholder** (code complete, a real input is still missing and marked `PLACEHOLDER(T##)`), **blocked-on-me** (needs the builder), **not started**.

| Task | Status | Evidence | What remains |
| --- | --- | --- | --- |
| T01 | blocked-on-me | CoinGecko key works (T02 calls returned 200) | Devnet SOL, Google Cloud Vision service account, Render account, `/key` output in the log |
| T02 | done | `62902db`, `7862f97`; `docs/decisions/2026-12-08.md` | — |
| T03 | blocked-on-me | — | Survey screenshots and `docs/sources.md` |
| T04 | blocked-on-me | `benchmark/PROTOCOL.md`, `benchmark/manifest_template.csv` | Your part: file-name pattern and copy method in PROTOCOL, time.is offset, push, 8–10 dev captures, pool check, decisions-log line. Mine: `scripts/check-manifest-pools.ts` |
| T05 | not started | — | — |
| T06 | blocked-on-me | — | `npx solana-mobile@latest create` |
| T07 | not started | — | — |
| T08 | not started | — | — |
| T09 | not started | — | — |
| T10 | not started | — | — |
| T11 | not started | — | — |
| T12 | not started | — | — |
| T13 | blocked-on-me | — | 20 dev captures |
| T14 | not started | — | — |
| T15 | not started | — | — |
| T16 | blocked-on-me | — | Dry run needs dev captures, keys and a deployed backend |
| T17 | blocked-on-me | — | Gate G1 part 2 and G2 decisions need T16 |
| T18 | not started | — | — |
| T19 | not started | — | — |
| T20 | not started | — | — |
| T21 | blocked-on-me | — | Test capture session 1 |
| T22 | not started | — | — |
| T23 | not started | — | — |
| T24 | not started | — | — |
| T25 | not started | — | — |
| T26 | blocked-on-me | — | Gate G3 on the Seeker |
| T27 | blocked-on-me | — | PnL gate; only if G3 passes before Dec 11 19:00 |
| T28 | blocked-on-me | — | Test capture session 2 and gallery screenshots |
| T29 | blocked-on-me | — | Final test captures, hashes, PROTOCOL v1 push |
| T30 | not started | — | — |
| T31 | not started | — | — |
| T32 | blocked-on-me | — | Real devnet receipt from the Seeker (gate G4) |
| T33 | not started | — | — |
| T34 | not started | — | — |
| T35 | blocked-on-me | — | Transform set from test originals |
| T36 | — | — | Buffer |
| T37 | blocked-on-me | — | Fixes on dev captures need the dry run |
| T38 | blocked-on-me | — | Judge-path pre-check on the Seeker |
| T39 | not started | — | — |
| T40 | blocked-on-me | — | Deploy, tag, addendum push |
| T41 | blocked-on-me | — | Frozen benchmark run (yours only) |
| T42 | blocked-on-me | — | Publish results |
| T43 | blocked-on-me | — | Release keystore and APK |
| T44 | blocked-on-me | — | Cold install (gate G7) |
| T45 | blocked-on-me | — | Device performance |
| T46 | blocked-on-me | — | Video capture |
| T47 | blocked-on-me | — | Video edit and upload |
| T48 | not started | — | — |
| T49 | blocked-on-me | — | Final verification |
| T50 | blocked-on-me | — | Submission |
| T51 | blocked-on-me | — | Buffer and monitoring |

## Gates

| Gate | Status |
| --- | --- |
| G1 Historical feasibility | PENDING |
| G2 Supported sources | PENDING |
| G3 End-to-end app | PENDING |
| G4 Seeker receipt | PENDING |
| G5 Accuracy benchmark | PENDING |
| G6 Feature freeze | PENDING |
| G7 Cold install | PENDING |
| G8 Submission | PENDING |
