# CLAUDE.md "Commands" section: replacement text

Paste this over the current `## Commands` section of CLAUDE.md (the file is read-only on disk).

```markdown
## Commands

Keep this list current as scripts are created (T07, T12).

One-time setup, from the repo root: `npm install; cd backend; npm install; cd ..`

- Backend typecheck: `cd backend && npm run typecheck`
- Backend tests: `cd backend && npm test` (must be `vitest run`, not watch mode)
- Backend server (reads `backend/.env`): `cd backend && npm start` (watch mode: `npm run dev`)
- Dev benchmark: `npx tsx benchmark/runner/run.ts --set dev --api http://localhost:8787`
- Dev manifest pool check (T04): `npx tsx scripts/check-manifest-pools.ts benchmark/dev/manifest.csv` (needs `COINGECKO_API_KEY`)
- Mini matching experiment (T05): `npx tsx scripts/mini-match/run.ts` (needs `COINGECKO_API_KEY`; cases in `scripts/mini-match/cases/`)
- Dev OCR fixtures (T08): `npx tsx scripts/ocr-dev.ts benchmark/dev` (needs `GOOGLE_APPLICATION_CREDENTIALS`)
- Verify a receipt (T33): `npx tsx scripts/verify-receipt.ts <backend URL> <hash> [--tx <signature>]`
- App dev build: `cd app && npx expo run:android`
```

Changes from the current list: adds the setup line, the server, the four scripts and the receipt verifier; the dev benchmark command now needs `--api`.

Also add the load test to that list:

```markdown
- Load test (T34): `npx tsx scripts/load-test.ts --api <backend URL>` (dev images only; see Q28 for the per-client limit)
```

## "Rules" section: one line to replace

The freeze line should also cover the OCR crop and its pinned library, since they decide what pass 2 sees (docs/decisions/2026-12-09.md, `sharp` decision). Replace:

```markdown
- After tag `method-v1.0.0`: no changes to `backend/src/match.ts`, `intervals.ts`, `sources/` or `backend/config/`.
```

with:

```markdown
- After tag `method-v1.0.0`: no changes to `backend/src/match.ts`, `intervals.ts`, `sources/`, `ocr.ts`, `png.ts`, `backend/config/`, or the `sharp` version in `backend/package.json`.
```
