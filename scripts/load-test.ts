/**
 * T34 load test: 10 uncached and 20 cached checks at the same time against the backend.
 * Acceptance: no errors under load; p95 recorded. Dev images only (benchmark/dev).
 *
 * Usage (repo root):
 *   npx tsx scripts/load-test.ts --api <backend URL> [--images benchmark/dev] [--spoof-xff]
 *
 * The backend allows 20 checks per client per 10 min (B4), so 30 requests from one client
 * get some 429s. Either run against a local instance, run from two networks, or on Render
 * set TRUSTED_PROXY_HOPS=2 for the test and pass --spoof-xff (each request then claims its
 * own address), then set it back to 1. Uncached checks share the CoinGecko bucket (burst 50 +
 * 400/min), so some may end CAN'T DATE "data_timeout": counted apart from errors.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripMetadata } from '../benchmark/runner/strip.ts';
import { percentile } from '../benchmark/runner/score.ts';

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}
const flag = (n: string) => {
  const i = process.argv.indexOf(n);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) fail(`${n} needs a value`);
  return v;
};

const api = (flag('--api') ?? process.env.API ?? fail('--api <backend URL> is required')).replace(/\/$/, '');
const devDir = fileURLToPath(new URL('../benchmark/dev/', import.meta.url));
const dir = resolve(flag('--images') ?? devDir);
const rel = relative(process.platform === 'win32' ? devDir.toLowerCase() : devDir, process.platform === 'win32' ? dir.toLowerCase() : dir);
if (rel.startsWith('..') || isAbsolute(rel)) fail('Load tests use dev images only (benchmark/dev).');
const spoof = process.argv.includes('--spoof-xff');

const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
if (files.length < 11) fail(`Need at least 11 dev images (10 uncached + 1 cached); found ${files.length}.`);
const bytesOf = (f: string) => stripMetadata(new Uint8Array(readFileSync(join(dir, f)))).bytes;

interface Outcome {
  kind: 'uncached' | 'cached';
  status: number;
  ms: number;
  serverMs: number | null;
  state: string | null;
  reason: string | null;
  cached: boolean | null;
}

async function check(bytes: Uint8Array, kind: Outcome['kind']): Promise<Outcome> {
  const fd = new FormData();
  fd.append('image', new File([bytes], `${randomUUID()}.img`, { type: 'application/octet-stream' }));
  const headers: Record<string, string> = spoof ? { 'x-forwarded-for': `198.18.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}` } : {};
  const t0 = Date.now();
  try {
    const res = await fetch(`${api}/v1/checks`, { method: 'POST', body: fd, headers, signal: AbortSignal.timeout(90_000) });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      kind,
      status: res.status,
      ms: Date.now() - t0,
      serverMs: typeof body.server_ms === 'number' ? body.server_ms : null,
      state: typeof body.state === 'string' ? body.state : null,
      reason: typeof body.reason === 'string' ? body.reason : typeof body.error === 'string' ? body.error : null,
      cached: typeof body.cached === 'boolean' ? body.cached : null,
    };
  } catch {
    return { kind, status: 0, ms: Date.now() - t0, serverMs: null, state: null, reason: 'network_error', cached: null };
  }
}

// Warm the cached image first, so its 20 copies are cache hits.
const cachedBytes = bytesOf(files[0]!);
const warm = await check(cachedBytes, 'cached');
console.log(`warm-up: HTTP ${warm.status} ${warm.state ?? warm.reason ?? ''}`);

const t0 = Date.now();
const outcomes = await Promise.all([
  ...files.slice(1, 11).map((f) => check(bytesOf(f), 'uncached')),
  ...Array.from({ length: 20 }, () => check(cachedBytes, 'cached')),
]);
console.log(`30 checks in ${Date.now() - t0} ms\n`);

for (const kind of ['uncached', 'cached'] as const) {
  const os = outcomes.filter((o) => o.kind === kind);
  const ms = os.map((o) => o.ms).sort((a, b) => a - b);
  const sms = os.map((o) => o.serverMs).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const byStatus = os.reduce<Record<string, number>>((m, o) => ({ ...m, [o.status]: (m[o.status] ?? 0) + 1 }), {});
  const timeouts = os.filter((o) => o.reason === 'data_timeout').length;
  console.log(`${kind}: ${os.length} requests; status ${JSON.stringify(byStatus)}; data_timeout ${timeouts}; wall p95 ${percentile(ms, 0.95)} ms; server p95 ${percentile(sms, 0.95) ?? 'n/a'} ms${kind === 'cached' ? `; cache hits ${os.filter((o) => o.cached).length}/${os.length}` : ''}`);
}
const errors = outcomes.filter((o) => o.status === 0 || o.status >= 500 || o.status === 429);
console.log(`\n${errors.length === 0 ? 'NO ERRORS under load' : `ERRORS: ${errors.length} (${errors.map((e) => `${e.status} ${e.reason ?? ''}`.trim()).join(', ')})`}`);
process.exitCode = errors.length ? 1 : 0;
