/**
 * Benchmark runner (T12 dev runs, T41 frozen run). Every image is stripped of metadata
 * losslessly and renamed to a random UUID before anything is sent; only the bytes go to
 * `${API}/v1/checks`. Each result (and its evidence bundle) is written as it arrives. The
 * manifest is read only after every result is written, then scored with score.ts (except a
 * dev dry run, below, which reads the dev manifest first to choose its captures).
 *
 * Dev (anyone, any time; images and manifest inside benchmark/dev):
 *   npx tsx benchmark/runner/run.ts --set dev --api http://localhost:8787
 *
 * Test (T41 only: the builder, once, in a plain terminal, at tag method-v1.0.0):
 *   npx tsx benchmark/runner/run.ts --set test --images <private dir> --manifest <private manifest> \
 *     [--transforms <private dir with transforms.csv>] --api <deployed URL> --frozen-run-by-builder
 *   After a crash: the same command plus --resume (sends only the images without a result).
 *
 * Re-score without sending anything: add --score-only <results.jsonl>.
 *
 * Dry run (T16, dev only): add --first 20 --dryrun. Only the first 20 dev captures by
 * capture order (corrected T*, then capture_id; exclusions skipped) are read, sent and
 * scored, and benchmark/results/dryrun-<IST date>.csv and .md are written, labelled
 * in-sample, never over an existing pair. They are not written when the run is INVALID
 * (cached results, several method versions, or not the version the backend runs now):
 * run against a backend with an empty database. Selecting a dev subset reads the dev
 * manifest before sending (never done for test).
 */
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, parseManifest, tStarSeconds } from './manifest.ts';
import { commitmentLines, MANDATORY, outputDir, poolAges, resultsMarkdown } from './results.ts';
import { loadMethodConfig } from '../../backend/src/config.ts';
import { dryrunCsv, dryrunMarkdown, dryrunName, firstDevCaptures } from './dryrun.ts';
import { validityProblems } from './gates.ts';
import { casesCsv, score, transformsCsv, type ResultWindow, type RunResult, type TransformLink } from './score.ts';
import { stripMetadata } from './strip.ts';

const DISPLAY_LAG_S = 120; // PROTOCOL v0 section 2
const repo = fileURLToPath(new URL('../../', import.meta.url));

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) fail(`${name} needs a value`);
  return v;
}

/** True when `p` is inside `dir` (case-insensitive on Windows). */
function inside(dir: string, p: string): boolean {
  const norm = (s: string) => (process.platform === 'win32' ? s.toLowerCase() : s);
  const rel = relative(norm(dir), norm(p));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function listImages(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
}

// ---- arguments and guards -------------------------------------------------------------------

const set = flag('--set') ?? fail('--set dev|test is required');
if (set !== 'dev' && set !== 'test') fail('--set must be dev or test');
const resume = process.argv.includes('--resume');
const scoreOnly = flag('--score-only');
const devDir = join(repo, 'benchmark', 'dev');
const imagesDir = resolve(flag('--images') ?? devDir);
const manifestPath = resolve(flag('--manifest') ?? join(devDir, 'manifest.csv'));
const transformsDir = flag('--transforms') ? resolve(flag('--transforms')!) : null;
const api = (flag('--api') ?? process.env.API ?? (scoreOnly ? '' : fail('--api <backend URL> (or $env:API) is required'))).replace(/\/$/, '');

if (set === 'dev') {
  if (!inside(devDir, imagesDir) || !inside(devDir, manifestPath) || (transformsDir && !inside(devDir, transformsDir))) {
    fail('A dev run reads only from benchmark/dev.');
  }
} else {
  if (!process.argv.includes('--frozen-run-by-builder')) fail('The test set is run once, by the builder, at the freeze (PLAN T41). Add --frozen-run-by-builder only then.');
  if (!scoreOnly) {
    if (/localhost|127\.0\.0\.1|\[::1\]/i.test(api)) fail('The frozen run uses the deployed backend, not localhost.');
    try {
      const tag = execFileSync('git', ['describe', '--exact-match', '--tags', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
      const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repo, encoding: 'utf8' }).trim();
      if (tag !== 'method-v1.0.0' || dirty) fail(`The frozen run needs a clean checkout of tag method-v1.0.0 (HEAD: ${tag || 'untagged'}${dirty ? ', modified files' : ''}).`);
    } catch {
      fail('The frozen run needs a clean checkout of tag method-v1.0.0.');
    }
  } else {
    // A re-score publishes the scorer that made it (T42): it must be the recorded commit.
    let dirty = 'unknown';
    try {
      dirty = execFileSync('git', ['status', '--porcelain', '--', 'benchmark/runner'], { cwd: repo, encoding: 'utf8' }).trim();
    } catch {
      dirty = 'git status failed';
    }
    if (dirty) fail(`Commit benchmark/runner before scoring the test set, so RESULTS.md names the scorer that made it (${dirty.split('\n')[0]}).`);
  }
}
if (!existsSync(manifestPath)) fail(`No manifest at ${manifestPath}`); // a stat, not a read

// Dry-run subset (dev only): the first N dev captures by capture order.
const firstArg = flag('--first');
const dryrun = process.argv.includes('--dryrun');
if ((firstArg || dryrun) && set !== 'dev') fail('--first and --dryrun are for the dev set only.');
if (dryrun && !firstArg) fail('--dryrun needs --first <N> (PLAN T16: the first 20 dev captures).');
let selected: Set<string> | null = null;
if (firstArg) {
  const n = Number(firstArg);
  if (!Number.isInteger(n) || n < 1) fail('--first needs a positive whole number');
  const chosen = firstDevCaptures(parseManifest(readFileSync(manifestPath, 'utf8')).filter((r) => r.set === 'dev'), n);
  selected = new Set(chosen.map((r) => r.sha256.toLowerCase()));
  if (chosen.length < n) console.log(`note: only ${chosen.length} dev captures (not excluded); the dry run uses all of them`);
}
// T37 compares against the dry run: never overwrite one.
const dryrunBase = dryrun ? join(repo, 'benchmark', 'results', dryrunName(Date.now())) : null;
if (dryrunBase && (existsSync(`${dryrunBase}.csv`) || existsSync(`${dryrunBase}.md`))) {
  fail(`${dryrunBase}.csv/.md exist: a dry run is never overwritten. Move them first if this one is meant to replace them.`);
}
const callCap = loadMethodConfig().config.max_calls_per_check;
if (transformsDir && !existsSync(join(transformsDir, 'transforms.csv'))) fail(`No transforms.csv in ${transformsDir}`);

// ---- output files -------------------------------------------------------------------------

const resultsRoot = join(repo, 'benchmark', 'results');
const outDir = set === 'test' ? resultsRoot : join(resultsRoot, 'dev', new Date().toISOString().replace(/[:.]/g, '-'));
const resultsPath = scoreOnly ? resolve(scoreOnly) : join(outDir, 'results.jsonl');
const logPath = join(outDir, 'run.log');
// Re-scoring reads the bundles saved next to the results it scores.
const bundlesDir = scoreOnly ? join(dirname(resultsPath), 'bundles') : join(outDir, 'bundles');
if (!scoreOnly) mkdirSync(bundlesDir, { recursive: true });
const log = (line: string) => {
  appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`);
  console.log(line);
};

// ---- sending (skipped with --score-only) -----------------------------------------------------

function readResults(path: string): RunResult[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as RunResult);
}

/** Minimal validation of a 200 response; null when it is not a result. */
function validated(body: Record<string, unknown>): { state: RunResult['state']; windows: ResultWindow[] } | null {
  const state = body.state;
  if (state !== 'DATED' && state !== 'SEVERAL' && state !== 'CANT_DATE') return null;
  if (!Array.isArray(body.windows)) return null;
  const windows: ResultWindow[] = [];
  for (const w of body.windows as Array<Record<string, unknown>>) {
    if (typeof w.start !== 'string' || typeof w.end !== 'string' || typeof w.token !== 'string' || !Array.isArray(w.pools)) return null;
    windows.push({ start: w.start, end: w.end, token: w.token, pools: w.pools.map(String) });
  }
  return { state, windows };
}

/** The backend's /health body (raw text), and the method version it reports. */
let liveHealth: string | null = null;
if (api) {
  try {
    liveHealth = await (await fetch(`${api}/health`, { signal: AbortSignal.timeout(15_000) })).text();
  } catch {
    liveHealth = null;
  }
}
// Sending needs a readable /health, and a backend with a test flag on (TEST_DATA_TIMEOUT)
// gives deliberately degraded results: no run against either.
if (api && !scoreOnly) {
  const health = ((): { status?: unknown; test_flags?: unknown } | null => {
    try {
      return JSON.parse(liveHealth ?? 'null') as { status?: unknown; test_flags?: unknown } | null;
    } catch {
      return null;
    }
  })();
  if (!health || health.status !== 'ok') fail(`Could not read ${api}/health: no run against a backend whose state is unknown.`);
  if (health.test_flags) fail(`The backend reports test flags ${JSON.stringify(health.test_flags)}: no benchmark run against it. Unset them and restart.`);
}
const liveVersion = ((): string | null => {
  try {
    const v = (JSON.parse(liveHealth ?? 'null') as { method_version?: unknown } | null)?.method_version;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
})();

if (!scoreOnly) {
  if (set === 'test' && existsSync(resultsPath) && !resume) fail(`${resultsPath} exists: the frozen run happens once. After a crash, add --resume.`);

  // 1. Read, hash and strip every image before sending anything.
  interface Item { file: string; originalSha: string; bytes: Uint8Array; sentSha: string; ext: string }
  const items: Item[] = [];
  const sources = [{ dir: imagesDir }, ...(transformsDir ? [{ dir: transformsDir }] : [])];
  for (const { dir } of sources) {
    for (const f of listImages(dir)) {
      const original = new Uint8Array(readFileSync(join(dir, f)));
      const originalSha = createHash('sha256').update(original).digest('hex');
      if (selected && !selected.has(originalSha)) continue; // not in the dry run: not even stripped
      let stripped;
      try {
        stripped = stripMetadata(original);
      } catch (e) {
        fail(`Cannot strip ${f}: ${e instanceof Error ? e.message : 'unknown'}. Nothing was sent.`);
      }
      if (stripped.orientation !== null) console.log(`note: ${f} had EXIF orientation ${stripped.orientation} (dropped with EXIF)`);
      items.push({
        file: f,
        originalSha,
        bytes: stripped.bytes,
        sentSha: createHash('sha256').update(stripped.bytes).digest('hex'),
        ext: extname(f).toLowerCase(),
      });
    }
  }
  if (selected) {
    const have = new Set(items.map((it) => it.originalSha));
    const absent = [...selected].filter((s) => !have.has(s));
    if (absent.length) fail(`${absent.length} selected dev capture(s) have no image in ${imagesDir}. Nothing was sent.`);
    items.splice(0, items.length, ...items.filter((it) => selected!.has(it.originalSha)));
  }
  if (items.length === 0) fail(`No images in ${imagesDir}`);
  // Once the test hashes are committed (v1), no test image may run as dev.
  const testHashes = join(repo, 'benchmark', 'test_hashes.txt');
  if (set === 'dev' && existsSync(testHashes)) {
    const listed = new Set(readFileSync(testHashes, 'utf8').match(/[0-9a-f]{64}/gi)?.map((h) => h.toLowerCase()) ?? []);
    const clash = items.filter((it) => listed.has(it.originalSha));
    if (clash.length) fail(`${clash.length} dev image(s) are listed in test_hashes.txt (${clash.map((c) => c.file).join(', ')}). Nothing was sent.`);
  }

  const done = new Set(readResults(resultsPath).map((r) => r.original_sha256));
  if (resume && done.size) log(`resumed after interruption at ${done.size}/${items.length}`);
  log(`health: ${liveHealth ?? 'unreachable'}`);
  log(`run start: set=${set} api=${api} images=${items.length}`);

  // 2. Send, one at a time, writing each result (and bundle) as it arrives.
  let cached = 0;
  for (const [i, it] of items.entries()) {
    if (done.has(it.originalSha)) continue;
    const sentName = `${randomUUID()}${it.ext}`;
    const started = Date.now();
    let r: RunResult = {
      original_sha256: it.originalSha,
      sent_sha256: it.sentSha,
      sent_name: sentName,
      state: null,
      reason: null,
      windows: [],
      source: null,
      error: null,
      server_ms: null,
      client_ms: 0,
      calls: null,
      cached: null,
      check_id: null,
      bundle_hash: null,
      method_version: null,
    };
    try {
      // The backend allows 20 checks per IP per 10 min (B4): on 429, wait as told and send the
      // same image again. Nothing is recorded for a refused attempt.
      let res: Response;
      let body: Record<string, unknown>;
      for (let attempt = 1; ; attempt++) {
        const fd = new FormData();
        fd.append('image', new File([it.bytes], sentName, { type: 'application/octet-stream' }));
        res = await fetch(`${api}/v1/checks`, { method: 'POST', body: fd, signal: AbortSignal.timeout(60_000) });
        body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (res.status !== 429 || attempt >= 200) break;
        const waitS = Math.max(1, Number(res.headers.get('retry-after')) || 30);
        log(`rate limited; waiting ${waitS} s before sending ${sentName} again`);
        await new Promise((r) => setTimeout(r, waitS * 1000));
      }
      r.server_ms = typeof body.server_ms === 'number' ? body.server_ms : null; // on errors too (D5 items 12–13)
      const v = res.status === 200 ? validated(body) : null;
      if (res.status !== 200) r.error = `http ${res.status} ${String(body.error ?? '')}`.trim();
      else if (!v) r.error = 'bad_response';
      else {
        const bundle = body.bundle as Record<string, unknown> | undefined;
        r = {
          ...r,
          state: v.state,
          windows: v.windows,
          reason: typeof body.reason === 'string' ? body.reason : null,
          source: typeof body.source === 'string' ? body.source : null,
          calls: typeof body.calls === 'number' ? body.calls : null,
          cached: body.cached === true,
          check_id: typeof body.id === 'string' ? body.id : null,
          bundle_hash: typeof body.bundle_hash === 'string' ? body.bundle_hash : null,
          method_version: typeof bundle?.method_version === 'string' ? bundle.method_version : null,
        };
        if (bundle) writeFileSync(join(bundlesDir, `${it.originalSha}.json`), `${JSON.stringify(bundle)}\n`);
        if (r.cached) {
          cached++;
          if (set === 'test') log(`ANOMALY: ${sentName} came back cached on the frozen run`);
        }
      }
    } catch (e) {
      r.error = e instanceof Error && e.name === 'TimeoutError' ? 'client_timeout' : 'request_failed';
    }
    r.client_ms = Date.now() - started; // includes any rate-limit waits; latency metrics use server_ms
    mkdirSync(dirname(resultsPath), { recursive: true });
    appendFileSync(resultsPath, `${JSON.stringify(r)}\n`);
    log(`${i + 1}/${items.length} ${sentName} -> ${r.error ?? `${r.state}${r.reason ? ` (${r.reason})` : ''}`}${r.cached ? ' [cached]' : ''} ${r.client_ms} ms`);
  }
  log(`run end: results in ${resultsPath}; cached results this run: ${cached}`);
}

// ---- scoring: only now read the manifest ------------------------------------------------------

const results = readResults(resultsPath);
const rows = parseManifest(readFileSync(manifestPath, 'utf8')).filter((r) => r.set === set && (!selected || selected.has(r.sha256.toLowerCase())));
const links: TransformLink[] = [];
if (transformsDir) {
  const [header, ...lines] = parseCsv(readFileSync(join(transformsDir, 'transforms.csv'), 'utf8'));
  const col = (n: string) => header!.indexOf(n);
  if (col('sha256') < 0 || col('original_sha256') < 0 || col('kind') < 0) fail('transforms.csv needs columns sha256, original_sha256, kind');
  for (const l of lines) links.push({ sha256: l[col('sha256')]!, original_sha256: l[col('original_sha256')]!, kind: l[col('kind')]! });
}
const report = score(results, rows, tStarSeconds, DISPLAY_LAG_S, links, callCap);
// T42: published test-set outputs are never overwritten. A re-score (a corrected scorer)
// writes into a new folder beside them, so both versions are published.
const { dir: writeDir, rescoreOf } = outputDir(outDir, set, existsSync, new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(writeDir, { recursive: true });
const once = { flag: set === 'test' ? 'wx' : 'w' } as const;
writeFileSync(join(writeDir, 'results.csv'), casesCsv(report.cases), once);
writeFileSync(join(writeDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, once);
if (Object.keys(report.transforms).length) writeFileSync(join(writeDir, 'results-transforms.csv'), transformsCsv(report), once);

const m = report.overall;
const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const s = report.latency_server_ms;
const c = report.calls_per_check;
const summary = [
  `Confidently wrong: ${m.cw} of ${m.n}${set === 'dev' ? ' (dev set, in-sample)' : ''}`,
  `Excluded before the run: ${report.excluded.length}${report.excluded.length ? ` (${report.excluded.map((e) => `${e.capture_id}: ${e.reason}`).join('; ')})` : ''}`,
  `CW rate ${pct(m.cw_rate)} (Wilson 95% ${m.cw_rate_wilson95 ? m.cw_rate_wilson95.map(pct).join('–') : 'n/a'}); strict (L = 0) CW ${report.strict.cw}`,
  `Correctly dated ${pct(m.correctly_dated)}; correct coverage ${pct(m.correct_coverage)}; several ${pct(m.several_rate)}`,
  `Abstained ${pct(m.abstention_rate)}; errors ${pct(m.error_rate)}; accuracy among answers ${pct(m.accuracy_among_answers)}`,
  `Median DATED width ${m.median_width_minutes ?? 'n/a'} min; reasons ${JSON.stringify(m.reasons)}; errors ${JSON.stringify(m.errors)}`,
  `Server time median ${s.median ?? 'n/a'} ms, p95 ${s.p95 ?? 'n/a'} ms, slowest ${s.max ?? 'n/a'} ms (${s.slowest_capture ?? 'n/a'}); ${s.missing} without server time`,
  `Calls per check: median ${c.median ?? 'n/a'}, p95 ${c.p95 ?? 'n/a'}, max ${c.max ?? 'n/a'}; ${c.at_cap} at the ${c.cap}-call cap; ${c.missing} without a count`,
  `Window violations: ${report.window_violations}; cached results: ${report.cached_results}; unmatched results: ${report.unmatched_results.length}; duplicates: ${report.duplicate_results}`,
  ...Object.entries(report.transforms).map(([kind, t]) => `Transform ${kind}: confidently wrong ${t.overall.cw} of ${t.overall.n} (${t.missing} without a result)`),
];
console.log(`\n${summary.join('\n')}`);
if (set === 'test') {
  console.log(`\n${MANDATORY.replace('N screenshots', `${m.n} screenshots`)}`);
  // T42: RESULTS.md in D6 order, written once per output folder (flag 'wx').
  const scored = new Set(report.cases.map((c) => c.capture_id));
  const { ages, found } = poolAges(rows, scored, (sha) => {
    const f = join(bundlesDir, `${sha}.json`);
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as unknown) : undefined;
  });
  console.log(`\nPool ages: ${found} of ${scored.size} bundles found in ${bundlesDir}.`);
  const readIf = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
  let scorerCommit: string | null = null;
  try {
    scorerCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim() || null;
  } catch {
    scorerCommit = null;
  }
  const methodVersions = [...new Set(results.map((r) => r.method_version).filter((v): v is string => typeof v === 'string'))].sort();
  writeFileSync(
    join(writeDir, 'RESULTS.md'),
    resultsMarkdown(report, {
      rows,
      tStar: new Map(report.cases.map((c) => [c.capture_id, Date.parse(c.t_star_utc) / 1000])),
      poolCreatedAt: ages,
      bundlesFound: found,
      methodVersions,
      api,
      performanceDoc: existsSync(join(repo, 'docs', 'performance.md')),
      rescoreOf: rescoreOf ? relative(writeDir, rescoreOf) || '.' : null,
      scorerCommit,
      commitments: commitmentLines({
        testHashes: readIf(join(repo, 'benchmark', 'test_hashes.txt')),
        manifestHash: readIf(join(repo, 'benchmark', 'manifest_hash.txt')),
        manifestSha256: createHash('sha256').update(readFileSync(manifestPath)).digest('hex'),
        imageShas: rows.map((r) => r.sha256),
      }),
    }),
    once,
  );
  console.log(`RESULTS.md written (${join(writeDir, 'RESULTS.md')}). Fill in the [BUILDER: …] sections before publishing.`);
}

if (dryrunBase) {
  // PLAN T16: benchmark/results/dryrun-<date>.csv, labelled in-sample; gates for T17.
  const ctx = { methodVersions: results.map((r) => r.method_version).filter((v): v is string => typeof v === 'string'), liveVersion };
  const problems = validityProblems(report, ctx);
  if (problems.length) {
    console.log(`\nDry run INVALID, no dry-run files written:\n${problems.map((p) => `- ${p}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    const md = dryrunMarkdown(report, { ...ctx, name: dryrunName(Date.now()), api });
    writeFileSync(`${dryrunBase}.csv`, dryrunCsv(report));
    writeFileSync(`${dryrunBase}.md`, md);
    console.log(`\nDry run: ${dryrunBase}.csv and ${dryrunBase}.md\n${md.split('## Metrics')[0]}`);
  }
}
console.log(`\nFiles: ${writeDir}`);
