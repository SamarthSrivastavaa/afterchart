# Afterchart

Android app (Seeker track, Long Tail hackathon). A user shares a crypto chart screenshot; the backend reconstructs the time window it was taken in from CoinGecko history and shows THEN / NOW / AFTER. The full plan is `docs/PLAN.md`: B = architecture, C = tasks with acceptance criteria (T01–T51), D = benchmark protocol. Read only the sections the current task needs.

## Commands

Keep this list current as scripts are created (T07, T12).

- Backend typecheck: `cd backend && npm run typecheck`
- Backend tests: `cd backend && npm test` (must be `vitest run`, not watch mode)
- Dev benchmark: `npx tsx benchmark/runner/run.ts --set dev`
- App dev build: `cd app && npx expo run:android`

## Rules

Several of these are also enforced in `.claude/settings.json`.

- Never read, list or write `.env` files, keystores, Google service-account JSON or Solana keypairs.
- Never run anything on test-set images or the ground-truth manifest. They live outside this repo until the freeze. Use `benchmark/dev/` only.
- No language model in extraction or matching. Cloud Vision OCR + deterministic per-source parsers only. A parser returns null rather than guess.
- Every printed number becomes an interval. Every answer is a time window, never a single timestamp. Three states only: DATED, SEVERAL MOMENTS, CAN'T DATE (always with a reason code).
- The app and backend never use file names, EXIF or file timestamps.
- Wording describes the record, never people: no "fake", "LARP", "rug", "scam".
- Cut list (PLAN.md B1, last rows): no camera, Blinks, holder data, watch alerts, .skr, Jupiter, wallet PnL, trades-in-range, SKR, leaderboards. If a task seems to need one, stop and say so.
- After tag `method-v1.0.0`: no changes to `backend/src/match.ts`, `intervals.ts`, `sources/` or `backend/config/`.

## Conventions

- TypeScript everywhere. Node 22, Hono, Zod, Vitest, fast-check for property tests.
- Maths lives in pure functions (`match.ts`, `after.ts`, `intervals.ts`). I/O lives only in `coingecko.ts`, `ocr.ts`, `db.ts` and `receipts.ts`.
- Every CoinGecko call goes through `coingecko.ts` (retries, 400/min token bucket, 60-call cap per check, credit ledger, cache).
- Commits start with the task ID, e.g. `T11: coarse-to-fine feasibility`.

## Gotchas

- Pool OHLCV returns at most 1000 rows per call and covers at most 6 months per call. Always send `include_empty_intervals=true` and `token=<token address>` (otherwise prices can come back inverted).
- Liquidity events exist only for Solana PumpSwap and Meteora DAMM v2 pools, from May 2026; other pools return 400. Show "not available for this DEX".
- Mobile Wallet Adapter: use `signAndSendTransactions` and `signMessages`; `signTransactions` is deprecated.
- No RPC or API key in the app. The app gets blockhashes from `/v1/solana/blockhash`.
- Small prices can use subscript zeros (`0.0₄5123`). See PLAN.md B5.

## Done means

The task's "Acceptance and verification" cell in PLAN.md section C passes, typecheck and tests are green, and a line is added to `docs/decisions/<date>.md`.
