# Task status

Updated Dec 12, 2026. Commit hashes are those after the Dec 9 history rewrite (PLAN.md removed from history).

Statuses: **done** (acceptance met, committed), **done-with-placeholder** (code complete and committed; a real input is still missing, marked `PLACEHOLDER(T##)` in code or PENDING in docs), **blocked-on-me** (needs the builder), **not started**.

Every committed task was reviewed by a fresh subagent against its PLAN row and CLAUDE.md, with all findings fixed before commit. Evidence lines are in `docs/decisions/2026-12-08.md`, `2026-12-09.md` and `2026-12-10.md`; readings in `docs/decisions/questions.md` (Q1–Q43). Suite at `0c9a4ea`: 27 test files, 436 tests (1 skipped until labelled fixtures exist), green; typecheck covers the backend, the app's logic and the app–backend contract.

| Task | Status | Evidence | What remains |
| --- | --- | --- | --- |
| T01 | blocked-on-me | CoinGecko key works (T02 calls returned 200) | Devnet SOL, Render account (OCR needs no account since Dec 10, Q42), `/key` output in the log |
| T02 | done | `6d48796`, `8948842` | — |
| T03 | blocked-on-me | `docs/sources.md`, two rounds (Dec 10) | Source #1 chosen: DexScreener (`Info` tab); #2 GeckoTerminal; GMGN skipped for now. Remaining: DexScreener's ticker (icon in the pair, ACTIONS item 2) and dev captures to confirm the layout |
| T04 | done-with-placeholder | `2bfa8ea`, `e738c33`; PROTOCOL clarified in `a508043` (Q22, Q23); split moved to Dec 10 22:00 IST, test until Dec 12 18:00 IST, commitment by Dec 12 19:00 IST (builder, Dec 10; Q36) ; v0 filled (Q37) and force-pushed as `361f3e9` (Dec 10, about 18:31 IST) | Your part: the registration time from GitHub into the decisions log, time.is offset, the `adb pull -a` modified-time check on the first capture, 8–10 dev captures (before Dec 10 22:00 IST), pool check; 11 dev captures in S1 (Dec 10, 19:55–19:59 IST), manifest with token addresses PENDING (pool check) |
| T05 | done-with-placeholder | `47686d7` (verified offline) | Your 3 hand-typed dev cases and the run (gate G1 part 1) |
| T06 | done | Dec 11 app commit | `app/` (expo-kit-wallet, Expo ~58) committed with the cut-list template parts removed (.skr domain, wallet balance and activity, tools, client RPC); `android/` is generated. Package id set to `com.afterchart.app` (Dec 13; permanent once published to the dApp Store, so change it before the first release if you prefer another) |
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
| T17 | blocked-on-me | — | Gate G1 part 2 and G2 decisions need T16 Input ready Dec 12: matching-only diagnostic (`benchmark/results/diagnostic-matching-2026-12-11.md`): 0 confidently wrong; T* among the windows in 13 of 13. |
| T18 | done | `125e983`, `1be6c87` | — |
| T19 | done | `d65534a`, `4e7cd97`, `f9621c9` (pipeline integration test) | — |
| T20 | done-with-placeholder | `3131be4` (`799d6c8` fixed a test it left failing) | Median and p95 latency on dev captures; verify the client-IP hop count on Render |
| T21 | blocked-on-me | — | Test capture session 1 |
| T22 | done-with-placeholder | Dec 11 app commit; `4ba316b` (async checks) | Share intake and gallery picker in `app/`; the progress view shows the server's real stages (polling). On-device share from Telegram and Photos still to verify (PLACEHOLDER(T22)) |
| T23 | done-with-placeholder | Dec 11 app commit | Result screen to the design brief (docs/design.md); every state in the dev Gallery. `API_BASE_URL` is PLACEHOLDER(T07); not yet seen on a device |
| T24 | done-with-placeholder | Dec 11 app commit | How we know: evidence table with verdicts, candidates with their search status, data calls collapsed, method version. Not yet seen on a device |
| T25 | done-with-placeholder | Dec 11 app commit; Dec 14 first sample | Home with designed empty, error and offline states. Sample 1 of 3 saved: `several` (GLOOSH / SOL, SEVERAL MOMENTS, a real Dec 14 check). Two more wanted (ideally one DATED and one CAN'T DATE) |
| T26 | blocked-on-me | — | Gate G3 on the Seeker |
| T27 | blocked-on-me | — | PnL gate; only if G3 passes before Dec 11 19:00 |
| T28 | blocked-on-me | — | Test capture session 2 and gallery screenshots |
| T29 | blocked-on-me | — | Final test captures (before Dec 12 18:00 IST), hashes, PROTOCOL v1 push by 19:00 IST (Q36) |
| T30 | done-with-placeholder | `e78ccd4` (RFC 8032 vectors pass) | A real devnet memo transaction end to end (G4) |
| T31 | done-with-placeholder | Dec 11 receipt commit | Wallet port with @wallet-ui/react-native-kit (`signMessages`, `signAndSendTransactions`); no RPC in the app; session-only wallet authorization; never two transactions per receipt. Fake Wallet and Seeker checks are on the device checklist. Dec 16: real Phantom refused the app identity; fixed with an https identity plus `/.well-known/assetlinks.json` for the dev build and the release key (live after your push and Render deploy). Dec 16: first real devnet receipt anchored and verified (Phantom); the verifier now accepts the v4 Memo program (push needed for the hosted backend). "Never two transactions per receipt" was broken once: three memos for receipt 756b99ae… (see decisions); re-submitting an existing signature after memo_mismatch is not built |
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
| T43 | done (Dec 16; release publish is yours) | `d9188c4` | `afterchart-v1.0.0.apk` (com.afterchart.app, versionCode 1, arm64-v8a), SHA-256 `c7c1182c…1269`, release certificate `9622b843…52d5`; built in `D:\ac` with the Windows fixes in decisions. G3 was not decided here |
| T44 | blocked-on-me | — | Cold install (gate G7) |
| T45 | blocked-on-me | — | Device performance |
| T46 | done (Dec 15–16; see decisions) | — | Video capture: phone footage recorded live over adb, synthesised narration; Dec 16: the real wallet flow (Phantom on devnet: connect, sign, anchor, verified) recorded and cut in |
| T47 | edit done; upload blocked-on-me | — | `D:\demo\afterchart-demo-final.mp4` (2:58, with the wallet flow; the 2:39 cut is superseded); YouTube unlisted upload and the logged-out check are yours |
| T48 | blocked-on-me | `e5109d0` (drafts in `README.md`, `docs/store/README.md`) | Real values, icon, screenshots from the Seeker Dec 12: README sections filled with what is built and measured; measured-later values bracketed. |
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

## Experience overhaul v3 (Dec 12; replaces UI v2)

Order follows the brief. Structural screens before the Dec 13 18:00 IST freeze; visual-only polish until Dec 14 12:00 IST.

| Screen | Status | Commit |
| --- | --- | --- |
| design.md, tokens, fonts | done, reviewed | `56b6da8` |
| UI v4 polish (lime, Inter figures, round actions, list rows) | done, self-reviewed; result route restored (it was committed empty in 5bb03ad, never pushed) and guarded by `routes.test.ts`; Home seen on the phone; **result and other screens still to be checked on the device** | Dec 14 commits |
| Opening intro | done, reviewed | `895ee08` |
| Result (verdict + Skia hero chart) | done, reviewed, findings fixed | `5b3d67e`, `64aee52`, fixes in the Home commit |
| Checking (real stages) | done, reviewed, 31 findings fixed (with Home) | `e70d5d8`, `067a211` |
| Home, tab bar, centre sheet | done, reviewed, findings fixed | `06ada30`, `067a211` |
| How we know (case file) | done, self-reviewed; subagent review waits for the agent limit (resets Dec 15 14:30 IST) | `9a0da8d` |
| Share card | done, self-reviewed; subagent review waits for the agent limit | `94a4d81` |
| Receipt | done, QR included; self-reviewed | `700f506`, this commit |
| Onboarding | done, self-reviewed ("Try a sample" needs saved samples, PLACEHOLDER(T25)) | `a23d95f` |
| Case files | done (on-device, results only), self-reviewed | `4ef2aa9` |
| Method | done; benchmark card pending T42 (no numbers until published) | `ae17961` |
| Settings | done (live server status needs API_BASE_URL, PLACEHOLDER(T07)) | `9e91207` |
| States (lit illustrations) | done | `c102dea` |
| Icon and splash export | done (code-drawn, every Android size) | `77e5afd` |

New native modules (Skia, Reanimated, haptics, media library, linear gradient, fonts) need `npm ci` and a dev-client rebuild on the builder's machine.
