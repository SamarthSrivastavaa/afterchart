/**
 * Contract test: the app's own client (app/src/api/client.ts) against the real backend
 * app, with `app.request` as the transport. Catches drift between the routes, statuses and
 * error codes the server sends and what the app maps them to. Also pins the app's reason
 * texts to the backend's reason-code types, so a new code cannot ship without wording.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createClient, type RawResponse, type Transport } from '../../app/src/api/client';
import { SUPPORTED_SOURCES } from '../../app/src/config/sources';
import { REASONS, REJECTIONS } from '../../app/src/logic/reasons';
import { dated } from '../../app/test/fixtures';
import type { CandidateReason, RejectionReason } from '../src/candidates.ts';
import { SPECS } from '../src/sources/index.ts';
import { createCoinGecko } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { createReceipt, putCheck, setMessageSignature } from '../src/db.ts';
import type { ReasonCode } from '../src/match.ts';
import { unavailableCropper } from '../src/ocr.ts';
import { createApp } from '../src/server.ts';
import { fakeFetch, manualClock, memDb } from './helpers.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const ADDR = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const PNG_SHA = createHash('sha256').update(PNG).digest('hex');

function setup() {
  const clock = manualClock();
  const db = memDb();
  const ff = fakeFetch(() => ({ status: 500 }));
  const cg = createCoinGecko({ apiKey: 'k', baseUrl: 'https://cg.test/api/v3', db, fetch: ff.fetch, now: clock.now, sleep: clock.sleep });
  const method = loadMethodConfig();
  const check = { vision: null, cropper: unavailableCropper, parsers: [], method: method.config, methodVersion: 'test', creditFloor: 50_000 };
  const app = createApp({ commit: 'c', methodTag: 'method-test', method, db, dbPath: ':memory:', cg, now: clock.now, check, solana: null });
  const files = new Map<string, Uint8Array<ArrayBuffer>>([['file://shot.png', PNG]]);
  const raw = async (res: Response): Promise<RawResponse> => ({ status: res.status, body: await res.text(), retryAfter: res.headers.get('retry-after') });
  const transport: Transport = {
    async upload(url, field, file, onProgress, _timeout, headers) {
      const fd = new FormData();
      fd.append(field, new File([files.get(file.uri)!], file.name, { type: file.type }));
      onProgress(1);
      return raw(await app.request(new URL(url).pathname, { method: 'POST', body: fd, headers }));
    },
    async request(url, init) {
      const u = new URL(url);
      return raw(await app.request(u.pathname + u.search, { method: init.method, headers: init.json === undefined ? undefined : { 'content-type': 'application/json' }, body: init.json === undefined ? undefined : JSON.stringify(init.json) }));
    },
  };
  return { db, client: createClient('https://api.test/', transport, { pollMs: 1 }) };
}

function store(db: ReturnType<typeof setup>['db']) {
  const r = dated();
  const { bundle, ...rest } = r;
  putCheck(db, { id: r.id, imageSha256: 'a'.repeat(64), createdAtMs: 0, resultJson: JSON.stringify({ ...rest, cached: false }), bundleHash: r.bundle_hash, bundleJson: JSON.stringify(bundle) });
  return r;
}

describe("the app's client against the real backend routes", () => {
  it('reads a stored result as the app expects it, marked cached', async () => {
    const { db, client } = setup();
    const r = store(db);
    const got = await client.getCheck(r.id);
    expect(got).toMatchObject({ id: r.id, state: 'DATED', bundle_hash: r.bundle_hash, cached: true });
    await expect(client.getCheck('chk-none')).rejects.toMatchObject({ kind: 'not_found', status: 404 });
  });

  it('a check with text recognition unavailable is a service error, with the server code kept', async () => {
    const { client } = setup();
    await expect(client.check({ uri: 'file://shot.png', type: 'image/png' })).rejects.toMatchObject({ kind: 'service_unavailable', status: 503, code: 'ocr_unavailable' });
  });

  it('too large and unsupported files are refused before any upload', async () => {
    const { client } = setup();
    await expect(client.check({ uri: 'file://x', type: 'image/png', size: 8 * 1024 * 1024 + 1 })).rejects.toMatchObject({ kind: 'too_large', status: null });
    await expect(client.check({ uri: 'file://x', type: 'image/heic' })).rejects.toMatchObject({ kind: 'unsupported_type', status: null });
  });

  it('receipt routes: the draft in B8 form, a bad signature, and Solana not configured', async () => {
    const { db, client } = setup();
    const r = store(db);
    const draft = await client.createReceipt(r.id, ADDR);
    expect(draft.memo).toBe(`afterchart:v1:${draft.bundle_hash}`);
    expect(draft.message).toMatch(new RegExp(`^Afterchart receipt v1\\nbundle: ${draft.bundle_hash}\\nissued: `));
    await expect(client.postMessageSignature(draft.bundle_hash, '1'.repeat(88))).rejects.toMatchObject({ kind: 'bad_signature', code: 'bad_signature' });
    await expect(client.postTx(draft.bundle_hash, '1'.repeat(88))).rejects.toMatchObject({ kind: 'service_unavailable', code: 'solana_unavailable' });
    await expect(client.blockhash(ADDR)).rejects.toMatchObject({ kind: 'service_unavailable', code: 'solana_unavailable' });
    await expect(client.createReceipt('chk-none', ADDR)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(client.createReceipt(r.id, ADDR, 'aGVsbG8=')).rejects.toMatchObject({ kind: 'bad_request', code: 'image_mismatch' });
  });
});

describe('matchImage against the real route', () => {
  const publish = (db: ReturnType<typeof setup>['db'], sha: string, signed = true) => {
    const canonical = JSON.stringify({ image_sha256: sha, state: 'DATED' });
    createReceipt(db, { hash: 'b'.repeat(64), checkId: 'x', canonicalJson: canonical, issuer: ADDR, message: 'm', createdAtMs: 0, image: null });
    if (signed) setMessageSignature(db, 'b'.repeat(64), 'sig');
  };

  it('is true for the sealed file, false for any other, and refuses a receipt that is not public', async () => {
    const { db, client } = setup();
    publish(db, PNG_SHA, false);
    await expect(client.matchImage('b'.repeat(64), { uri: 'file://shot.png', type: 'image/png' })).rejects.toMatchObject({ kind: 'not_found' });
    setMessageSignature(db, 'b'.repeat(64), 'sig');
    await expect(client.matchImage('b'.repeat(64), { uri: 'file://shot.png', type: 'image/png' })).resolves.toBe(true);
    const other = setup();
    publish(other.db, 'c'.repeat(64));
    await expect(other.client.matchImage('b'.repeat(64), { uri: 'file://shot.png', type: 'image/png' })).resolves.toBe(false);
  });

  it('refuses other types and oversized files before uploading', async () => {
    const { client } = setup();
    await expect(client.matchImage('b'.repeat(64), { uri: 'file://x', type: 'image/heic' })).rejects.toMatchObject({ kind: 'unsupported_type' });
    await expect(client.matchImage('b'.repeat(64), { uri: 'file://x', type: 'image/png', size: 9 * 1024 * 1024 })).rejects.toMatchObject({ kind: 'too_large' });
  });
});

describe('the app lists the sources the backend registers', () => {
  it('by display name, the same set as SPECS', () => {
    const display: Record<string, string> = { dexscreener: 'DexScreener', geckoterminal: 'GeckoTerminal', gmgn: 'GMGN' };
    expect(SUPPORTED_SOURCES).toEqual(SPECS.map((s) => display[s.id] ?? s.id));
  });
});

describe("every backend reason code has the app's wording", () => {
  it('check, candidate and match reasons; pool rejection reasons', () => {
    // Exhaustive by type: adding a code to the backend fails the typecheck until it is listed here.
    const codes: Record<ReasonCode | CandidateReason | 'unsupported_source' | 'unsupported_chain' | 'too_few_readable_numbers', true> = {
      unsupported_source: true, unsupported_chain: true, too_few_readable_numbers: true, no_ticker: true, no_pools_for_ticker: true, address_not_found: true, no_pools_for_pair: true,
      too_many_tokens: true, too_many_pools: true, search_budget_exceeded: true, data_timeout: true, data_unavailable: true,
      no_match: true, no_record: true, too_many_moments: true, too_many_hours: true, window_too_wide: true,
      too_few_constraints_checked: true, incomplete_record: true, near_miss_inconclusive: true,
    };
    for (const c of Object.keys(codes)) expect(Object.hasOwn(REASONS, c), c).toBe(true);
    const rejections: Record<RejectionReason, true> = { symbol_mismatch: true, ticker_is_quote: true, fragment_mismatch: true, quote_mismatch: true };
    for (const c of Object.keys(rejections)) expect(Object.hasOwn(REJECTIONS, c), c).toBe(true);
  });
});
