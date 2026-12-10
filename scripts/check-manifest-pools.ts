/**
 * T04: check that every dev manifest row's pool resolves through CoinGecko `pools/multi`
 * and that the recorded token is one of its two tokens.
 *
 * Usage (repo root, after `npm install` in the root and in backend/):
 *   $env:COINGECKO_API_KEY = $env:CG
 *   npx tsx scripts/check-manifest-pools.ts benchmark/dev/manifest.csv
 *
 * Dev manifests only (CLAUDE.md): the path must be inside benchmark/dev and every row must
 * have set = dev. Test-capture pools are checked by hand (docs/ACTIONS-FOR-ME.md).
 */
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseManifest, sameAddress } from '../benchmark/runner/manifest.ts';
import { CoinGeckoHttpError, createCoinGecko } from '../backend/src/coingecko.ts';
import { openDb } from '../backend/src/db.ts';

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const arg = process.argv[2];
if (!arg) fail('usage: npx tsx scripts/check-manifest-pools.ts benchmark/dev/manifest.csv');
const devDir = fileURLToPath(new URL('../benchmark/dev/', import.meta.url));
const target = resolve(arg);
const rel = relative(devDir, target);
if (!rel || rel.startsWith('..') || isAbsolute(rel)) fail('Only manifests inside benchmark/dev are allowed before the freeze.');
if (!existsSync(target)) fail(`No such file: ${target}`);
const apiKey = process.env.COINGECKO_API_KEY;
if (!apiKey) fail('Set COINGECKO_API_KEY first (in a new window: $env:COINGECKO_API_KEY = "<key>").');

const rows = parseManifest(readFileSync(target, 'utf8'));
const notDev = rows.filter((r) => r.set !== 'dev');
if (notDev.length) fail(`Refusing: ${notDev.length} row(s) are not set=dev (${notDev.map((r) => r.capture_id).join(', ')}).`);

const baseUrl = process.env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3';
const cg = createCoinGecko({ apiKey, baseUrl, db: openDb(':memory:') });

interface MultiPool {
  attributes: { address: string };
  relationships?: { base_token?: { data?: { id?: string } }; quote_token?: { data?: { id?: string } } };
}

const strip = (network: string, id: string | undefined) => (id?.startsWith(`${network}_`) ? id.slice(network.length + 1) : id);
/** Lookup key: EVM addresses (0x…) are case-insensitive and the API returns them lowercase; Solana's base58 is case-sensitive. */
const norm = (a: string | undefined) => (a && /^0x/i.test(a) ? a.toLowerCase() : a);

let failures = 0;
const byNetwork = new Map<string, typeof rows>();
for (const r of rows) byNetwork.set(r.network, [...(byNetwork.get(r.network) ?? []), r]);
for (const [network, list] of byNetwork) {
  for (let i = 0; i < list.length; i += 30) {
    const chunk = list.slice(i, i + 30);
    let found = new Map<string, MultiPool>();
    let error: string | null = null;
    try {
      const json = (await cg.poolsMulti(network, [...new Set(chunk.map((r) => norm(r.pool_address)!))], null)) as { data: MultiPool[] };
      found = new Map(json.data.map((p) => [norm(p.attributes.address)!, p]));
    } catch (e) {
      error = e instanceof CoinGeckoHttpError ? `HTTP ${e.status}` : 'unreadable response';
    }
    for (const r of chunk) {
      const p = found.get(norm(r.pool_address)!);
      const base = strip(network, p?.relationships?.base_token?.data?.id);
      const quote = strip(network, p?.relationships?.quote_token?.data?.id);
      const status =
        error ??
        (!p ? 'NOT FOUND' : sameAddress(base, r.token_address) ? 'ok' : sameAddress(quote, r.token_address) ? 'ok (quote side)' : `TOKEN MISMATCH (pool tokens ${base}, ${quote})`);
      if (!status.startsWith('ok')) failures++;
      console.log(`${r.capture_id.padEnd(18)} ${network.padEnd(8)} ${r.pool_address}  ${status}`);
    }
  }
}
console.log(`\n${rows.length - failures} of ${rows.length} rows resolve with the recorded token.`);
process.exitCode = failures ? 1 : 0;
