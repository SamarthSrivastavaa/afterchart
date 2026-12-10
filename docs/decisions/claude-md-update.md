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
- Dev OCR fixtures (T08): `npx tsx scripts/ocr-dev.ts benchmark/dev` (offline: tesseract.js with the bundled model in `backend/tessdata/`)
- Verify a receipt (T33): `npx tsx scripts/verify-receipt.ts <backend URL> <hash> [--tx <signature>]`
- Calibration (T14): `npx tsx scripts/calibrate/run.ts --run benchmark/results/dev/<timestamp> [--write]` (needs `COINGECKO_API_KEY`)
- Dry run (T16): `npx tsx benchmark/runner/run.ts --set dev --api <URL> --first 20 --dryrun` (backend with an empty database)
- App logic tests and typecheck: included in the backend's `npm test` and `npm run typecheck` (`app-src/test`, `app-src/tsconfig.logic.json`)
- Release APK (T43, builder only: it uses the release keystore): `.\scripts\release\build-release.ps1 -Version 1.0.0` (needs `AFTERCHART_KEYSTORE`, `AFTERCHART_KEY_ALIAS`); check one: `.\scripts\release\verify-apk.ps1 -Apk <apk> -Sha256File <apk>.sha256`
- App dev build: `cd app && npx expo run:android`
```

Changes from the current list: adds the setup line, the server, the scripts (manifest check, mini-match, OCR fixtures, receipt verifier, calibration, dry run, release), the app tests; the dev benchmark command now needs `--api`.

Also add the load test to that list:

```markdown
- Load test (T34): `npx tsx scripts/load-test.ts --api <backend URL>` (dev images only; see Q28 for the per-client limit)
```

## "Rules" section: OCR engine (Dec 10, Q42)

Cloud Vision was replaced by tesseract.js (no Google Cloud billing). Replace:

```markdown
- No language model in extraction or matching. Cloud Vision OCR + deterministic per-source parsers only. A parser returns null rather than guess.
```

with:

```markdown
- No language model in extraction or matching. tesseract.js OCR (bundled `eng` model) + deterministic per-source parsers only. A parser returns null rather than guess.
```

The freeze line below should then also name `backend/tessdata/` and the `tesseract.js` version.

## "Rules" section: one line to replace

The freeze line should also cover the OCR crop and its pinned library, since they decide what pass 2 sees (docs/decisions/2026-12-09.md, `sharp` decision). Replace:

```markdown
- After tag `method-v1.0.0`: no changes to `backend/src/match.ts`, `intervals.ts`, `sources/` or `backend/config/`.
```

with:

```markdown
- After tag `method-v1.0.0`: no changes to `backend/src/match.ts`, `intervals.ts`, `sources/`, `ocr.ts`, `png.ts`, `backend/config/`, or the `sharp` version in `backend/package.json`.
```
