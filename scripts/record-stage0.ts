/**
 * Record the true pool's day candles for every in-scope dev capture (Solana, not excluded,
 * with OCR fixtures), so backend/test/stage0.dev.test.ts can prove stage 0 (day-candle
 * feasibility) never drops the true pool (builder decision on candidate narrowing, Dec 10).
 *
 * Usage (repo root): node --env-file=backend/.env scripts/record-stage0.ts
 * Dev only: reads benchmark/dev/manifest.csv and backend/test/fixtures/ocr; every call goes
 * through coingecko.ts. Writes backend/test/fixtures/stage0/dev-days.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseManifest } from '../benchmark/runner/manifest.ts';
import { createCoinGecko } from '../backend/src/coingecko.ts';
import { openDb } from '../backend/src/db.ts';

const apiKey = process.env.COINGECKO_API_KEY;
if (!apiKey) {
  console.error('COINGECKO_API_KEY is not set');
  process.exit(2);
}
const rows = parseManifest(readFileSync('benchmark/dev/manifest.csv', 'utf8'));
if (rows.some((r) => r.set !== 'dev')) {
  console.error('Refusing: manifest has non-dev rows.');
  process.exit(2);
}
const cg = createCoinGecko({ apiKey, baseUrl: process.env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3', db: openDb(':memory:') });

const out: unknown[] = [];
for (const r of rows) {
  if (r.network !== 'solana' || r.notes.startsWith('excluded:')) continue;
  if (!existsSync(`backend/test/fixtures/ocr/${r.file_name}.labels.json`)) continue;
  const res = await cg.ohlcv('solana', r.pool_address, 'day', { token: r.token_address, limit: 1000 }, null);
  if (res.baseAddress !== r.token_address) throw new Error(`${r.capture_id}: base token mismatch`);
  out.push({ capture_id: r.capture_id, file_name: r.file_name, t_star_utc: r.t_star_utc, pool: r.pool_address, token: r.token_address, day: res.candles });
  console.log(r.capture_id, res.candles.length, 'days');
}
mkdirSync('backend/test/fixtures/stage0', { recursive: true });
writeFileSync(
  'backend/test/fixtures/stage0/dev-days.json',
  `${JSON.stringify({ recorded_at: new Date().toISOString(), source: 'CoinGecko onchain OHLCV day, via coingecko.ts', captures: out }, null, 1)}\n`,
);
console.log('captures', out.length);
