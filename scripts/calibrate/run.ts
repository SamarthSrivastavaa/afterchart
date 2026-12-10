/**
 * T14: calibrate ε and τₖ on dev captures (B6), from a dev run of the benchmark runner.
 *
 * Usage (repo root, key in the environment; dev material only):
 *   $env:COINGECKO_API_KEY = $env:CG
 *   npx tsx scripts/calibrate/run.ts --run benchmark/results/dev/<timestamp> [--write]
 *     [--drop <source>:<field> ...] [--allow-skips]
 *
 * Reads benchmark/dev/manifest.csv (set = dev rows only), the run's results.jsonl and
 * bundles/, fetches the true pool's day, hour and minute candles that the engine reads at
 * T* (coingecko.ts), and prints the calibration table. The run must be fresh: a cached
 * result may come from an older method or parser, so any cached result refuses the run.
 * --write updates the tolerances in backend/config/method.json (every other byte kept) and
 * the calibration section of docs/method.md. It is refused while a tolerance is flagged
 * "large" (fix the parser, or --drop that source:field and remove the field from that
 * source's spec), a capture's manifest source differs from the detected one, nothing was
 * observed, or candles were missing (check them, then --allow-skips). Refused once tag
 * method-v1.0.0 exists (CLAUDE.md: no config changes after the freeze).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseManifest, sameAddress } from '../../benchmark/runner/manifest.ts';
import { createCoinGecko, type Timeframe } from '../../backend/src/coingecko.ts';
import { loadMethodConfig } from '../../backend/src/config.ts';
import { openDb } from '../../backend/src/db.ts';
import { applyToConfigText, calibrateRun, renderTable, writeBlockers } from './calibrate.ts';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const fail = (msg: string): never => {
  console.error(msg);
  process.exit(2);
};
const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : (process.argv[i + 1] ?? fail(`${name} needs a value`));
};
const flags = (name: string) => process.argv.flatMap((a, i) => (a === name ? [process.argv[i + 1] ?? fail(`${name} needs a value`)] : []));
const inside = (dir: string, p: string) => {
  const rel = relative(dir.toLowerCase(), p.toLowerCase());
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

const runDir = resolve(flag('--run') ?? fail('--run <benchmark/results/dev/<timestamp>> is required'));
if (!inside(join(repo, 'benchmark', 'results', 'dev'), runDir)) fail('Calibration reads dev runs only (benchmark/results/dev).');
const manifestPath = join(repo, 'benchmark', 'dev', 'manifest.csv');
if (!existsSync(manifestPath)) fail('No benchmark/dev/manifest.csv');
const write = process.argv.includes('--write');
const allowSkips = process.argv.includes('--allow-skips');
const drop = flags('--drop');
const cfgPath = join(repo, 'backend', 'config', 'method.json');
const docPath = join(repo, 'docs', 'method.md');
const START = '<!-- calibration:start -->';
const END = '<!-- calibration:end -->';
if (write) {
  const tags = execFileSync('git', ['tag', '--list', 'method-v1.0.0'], { cwd: repo, encoding: 'utf8' }).trim();
  if (tags) fail('Tag method-v1.0.0 exists: config/method.json is frozen.');
  // Check the document before anything is written, so a run never ends half-written.
  if (existsSync(docPath)) {
    const doc = readFileSync(docPath, 'utf8');
    if (!doc.includes(START) || !doc.includes(END)) fail('docs/method.md has no calibration markers. Nothing was written.');
  }
}
const apiKey = process.env.COINGECKO_API_KEY || fail('Set COINGECKO_API_KEY.');

// Fresh results only.
const resultsPath = join(runDir, 'results.jsonl');
if (!existsSync(resultsPath)) fail(`No results.jsonl in ${runDir}`);
const results = readFileSync(resultsPath, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as { cached?: boolean | null; original_sha256: string });
const cached = results.filter((r) => r.cached === true);
if (cached.length) fail(`${cached.length} results in this run were cached (computed earlier, possibly by an older method or parser). Re-run against a backend with an empty database.`);

const rows = parseManifest(readFileSync(manifestPath, 'utf8')).filter((r) => r.set === 'dev');
const bundles = new Map<string, Record<string, unknown>>();
const bundleDir = join(runDir, 'bundles');
if (!existsSync(bundleDir)) fail(`No bundles in ${runDir}`);
for (const f of readdirSync(bundleDir).filter((n) => n.endsWith('.json'))) {
  bundles.set(basename(f, '.json').toLowerCase(), JSON.parse(readFileSync(join(bundleDir, f), 'utf8')) as Record<string, unknown>);
}

const TF: Record<number, Timeframe> = { 60: 'minute', 3600: 'hour', 86400: 'day' };
const baseUrl = process.env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3';
const cg = createCoinGecko({ apiKey, baseUrl, db: openDb(':memory:') });
const report = await calibrateRun(
  rows,
  bundles,
  async (row, period, t) => {
    const r = await cg.ohlcv(row.network, row.pool_address, TF[period]!, { token: row.token_address, beforeTimestamp: t + period - 1, limit: 1 }, null);
    // A pool whose base is not the row's token is a ground-truth error, never a missing candle.
    if (!sameAddress(r.baseAddress, row.token_address)) throw new Error(`${row.capture_id}: pool ${row.pool_address} has base ${r.baseAddress ?? 'unknown'}, the manifest says token ${row.token_address}. Fix the manifest row.`);
    return r.candles.find((c) => c.t === t) ?? null;
  },
  { drop },
);

const label = relative(repo, runDir).replace(/\\/g, '/');
const table = renderTable(report, label);
console.log(table);
const blockers = writeBlockers(report, { allowSkips });
if (blockers.length) console.log(`\nNot ready to write:\n${blockers.map((b) => `- ${b}`).join('\n')}`);

if (write) {
  if (blockers.length) fail('Nothing was written.');
  const text = readFileSync(cfgPath, 'utf8');
  const next = applyToConfigText(text, report.global);
  if (next !== null) {
    // Validate with the backend's own loader before replacing the file.
    const dir = mkdtempSync(join(tmpdir(), 'ac-method-'));
    try {
      writeFileSync(join(dir, 'method.json'), next);
      loadMethodConfig(join(dir, 'method.json'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    writeFileSync(cfgPath, next);
  }
  const section = `${START}\n${table}\n${END}`;
  const doc = existsSync(docPath) ? readFileSync(docPath, 'utf8') : `# Method\n\n## Calibration (T14)\n\n${START}\n${END}\n`;
  writeFileSync(docPath, doc.replace(new RegExp(`${START}[\\s\\S]*?${END}`), () => section));
  console.log(`\n${next === null ? 'method.json already has these values (unchanged)' : 'Wrote backend/config/method.json'} and docs/method.md. Commit them with the run folder name${drop.length ? ', the spec changes for the dropped pairs,' : ''} in the decisions log.`);
}
