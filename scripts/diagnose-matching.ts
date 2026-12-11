/**
 * Matching-only diagnostic on the dev set (G2 option (b), decisions Dec 11). NOT a G2
 * measurement and NOT the benchmark: pool identification is skipped. For every in-scope dev
 * capture (Solana, not excluded) with recorded OCR, the numbers the parser reads from that OCR
 * are matched against the manifest's TRUE pool only, with the committed method (config and
 * match.ts unchanged), and scored with the benchmark's own rule (score.ts categorize, L = 120 s).
 * It answers one question: once the pool is known, does the matcher date correctly?
 *
 * Usage (repo root): node --env-file=backend/.env scripts/diagnose-matching.ts
 * Dev only; every CoinGecko call goes through coingecko.ts. Writes
 * benchmark/results/diagnostic-matching-<UTC date>.md.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseManifest, tStarSeconds } from '../benchmark/runner/manifest.ts'
import { categorize, exclusionOf } from '../benchmark/runner/score.ts'
import { constraintsFrom } from '../backend/src/check.ts'
import { CheckBudget, createCoinGecko, type Timeframe } from '../backend/src/coingecko.ts'
import { loadMethodConfig, methodVersion } from '../backend/src/config.ts'
import { openDb } from '../backend/src/db.ts'
import { matchPools, type CandleSource } from '../backend/src/match.ts'
import { detectSource, SPECS } from '../backend/src/sources/index.ts'
import { makeParser } from '../backend/src/sources/parser.ts'
import { loadFixtures } from '../backend/test/fixture-check.ts'

const LAG_S = 120 // PROTOCOL v0 section 2
const apiKey = process.env.COINGECKO_API_KEY
if (!apiKey) {
  console.error('COINGECKO_API_KEY is not set')
  process.exit(2)
}
const rows = parseManifest(readFileSync('benchmark/dev/manifest.csv', 'utf8'))
if (rows.some((r) => r.set !== 'dev')) {
  console.error('Refusing: dev manifests only.')
  process.exit(2)
}
const cg = createCoinGecko({ apiKey, baseUrl: process.env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3', db: openDb(':memory:') })
const loaded = loadMethodConfig()
const cfg = loaded.config
const fixtures = new Map(loadFixtures('backend/test/fixtures/ocr').map((f) => [f.name, f]))
const parsers = SPECS.map(makeParser)
const nowS = Math.floor(Date.now() / 1000)
const iso = (s: number) => new Date(s * 1000).toISOString()

type Line = { id: string; usable: number; fields: string; state: string; reason: string; windows: string; category: string; calls: number }
const lines: Line[] = []

for (const row of rows) {
  if (row.network !== 'solana' || exclusionOf(row)) continue
  const fx = fixtures.get(row.file_name)
  const parser = fx ? detectSource(fx.pass1, parsers) : null
  if (!fx || !parser) {
    lines.push({ id: row.capture_id, usable: 0, fields: '—', state: '—', reason: 'no source detected in the recorded OCR', windows: '—', category: 'not run', calls: 0 })
    continue
  }
  const { constraints, usable } = constraintsFrom(parser.parse(fx.pass1, fx.pass2))
  const fields = [constraints.level ? 'price' : null, ...Object.keys(constraints.changes)].filter(Boolean).join(', ')
  if (usable < cfg.min_constraints) {
    lines.push({ id: row.capture_id, usable, fields, state: '—', reason: `below min_constraints (${cfg.min_constraints})`, windows: '—', category: 'not run', calls: 0 })
    continue
  }
  const budget = new CheckBudget(cfg.max_calls_per_check, `diag-${row.capture_id}`)
  const meta = (await cg.poolsMulti('solana', [row.pool_address], budget)) as { data?: Array<{ attributes?: { pool_created_at?: string } }> }
  const created = Date.parse(meta.data?.[0]?.attributes?.pool_created_at ?? '')
  const source: CandleSource = {
    async fetch(tf: Timeframe, before, limit) {
      const r = await cg.ohlcv('solana', row.pool_address, tf, { token: row.token_address, beforeTimestamp: before, limit }, budget)
      if (r.baseAddress !== row.token_address) throw new Error('base token is not the screenshot token')
      return r.candles
    },
  }
  const m = await matchPools([{ pool: row.pool_address, token: row.token_address, source, createdAt: Number.isFinite(created) ? created / 1000 : null }], constraints, cfg, nowS)
  const windows = m.windows.map((w) => ({ start: iso(w.start), end: iso(w.end), token: w.token, pools: w.pools }))
  const category = categorize({ state: m.state, windows, error: null } as never, row, tStarSeconds(row), LAG_S)
  lines.push({
    id: row.capture_id,
    usable,
    fields,
    state: m.state,
    reason: m.reason ?? '—',
    windows: windows.map((w) => `${w.start.slice(11, 16)}–${new Date(Date.parse(w.end) + 60_000).toISOString().slice(11, 16)}`).join(', ') || '—',
    category,
    calls: budget.calls,
  })
  console.log(row.capture_id, m.state, m.reason ?? '', category)
}

const run = lines.filter((l) => l.category !== 'not run')
const count = (c: string) => run.filter((l) => l.category === c).length
const date = new Date().toISOString().slice(0, 10)
const md = [
  `# Matching-only diagnostic, ${date} (dev, in-sample; not a G2 measurement)`,
  '',
  `Pool identification skipped: each capture is matched against the manifest's true pool only, with the committed method (\`${methodVersion('untagged', loaded.sha256)}\`), using the numbers the DexScreener parser reads from the recorded OCR (both passes agreeing). Scored with the benchmark's rule (\`score.ts\` categorize, L = ${LAG_S} s). Analysis time ${iso(nowS)}, about two days after the captures.`,
  '',
  `**Run:** ${run.length} of ${lines.length} in-scope captures. DATED-correct ${count('DATED-correct')}; confidently wrong (CW) ${count('CW')}; SEVERAL containing T* ${count('SEVERAL-containing')}; SEVERAL missing T* ${count('SEVERAL-missing')}; CAN'T DATE ${count('CANT_DATE')}.`,
  '',
  '| Capture | Numbers used | State | Reason | Windows (UTC) | Category | Calls |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...lines.map((l) => `| ${l.id} | ${l.usable ? `${l.usable}: ${l.fields}` : '—'} | ${l.state} | ${l.reason} | ${l.windows} | ${l.category} | ${l.calls} |`),
  '',
]
writeFileSync(`benchmark/results/diagnostic-matching-${date}.md`, md.join('\n'))
console.log(`wrote benchmark/results/diagnostic-matching-${date}.md`)
