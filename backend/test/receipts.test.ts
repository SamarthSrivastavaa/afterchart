import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { getBase58Decoder, getBase58Encoder } from '@solana/kit';
import { describe, expect, it } from 'vitest';
import { bundleHash } from '../src/bundle.ts';
import { createCoinGecko } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { putCheck } from '../src/db.ts';
import { unavailableCropper } from '../src/ocr.ts';
import { GENESIS_BADGE_TEXT, MEMO_PROGRAMS, TRUST_LIMITS, checkTransaction, createSolana, isPubkey, memoFor, receiptMessage, verifyMessageSignature } from '../src/receipts.ts';
import { createApp } from '../src/server.ts';
import { fakeFetch, manualClock, memDb } from './helpers.ts';

const b58 = (b: Uint8Array) => getBase58Decoder().decode(b);
const unb58 = (s: string) => new Uint8Array(getBase58Encoder().encode(s));
const hex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'));

function keypair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
  return { pubkey: b58(new Uint8Array(raw)), sign: (msg: string) => b58(new Uint8Array(sign(null, Buffer.from(msg, 'utf8'), privateKey))) };
}

const issuer = keypair();
const other = keypair();
const IMAGE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const checkBundle = {
  version: 'afterchart-bundle-v1',
  image_sha256: createHash('sha256').update(IMAGE).digest('hex'),
  image_published: false,
  state: 'CANT_DATE',
  reason: 'no_match',
  windows: [{ start: '2026-12-06T09:20:00.000Z', end: '2026-12-06T09:22:00.000Z', pools: ['<b>POOL</b>'] }],
  issuer_pubkey: null,
  data_calls: [],
};
const TX_SIG = b58(new Uint8Array(64).fill(7));

function parsedTx(memo: string, payer: string, o: { err?: unknown; meta?: null; programId?: string; extraMemo?: boolean; payerSigns?: boolean } = {}) {
  const memoIx = (m: string) => ({ program: 'spl-memo', programId: o.programId ?? 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: m, stackHeight: null });
  return {
    slot: 4242,
    blockTime: 1_796_700_000,
    version: 0,
    meta: o.meta === null ? null : { err: o.err ?? null, innerInstructions: [], loadedAddresses: { readonly: [], writable: [] } },
    transaction: {
      message: {
        accountKeys: [{ pubkey: payer, signer: o.payerSigns ?? true, writable: true, source: 'transaction' }],
        instructions: [memoIx(memo), ...(o.extraMemo ? [memoIx(memo)] : [])],
      },
    },
  };
}

interface Opts {
  tx?: (hash: string) => unknown;
  rpcThrows?: boolean;
  holds?: boolean;
  genesisThrows?: boolean;
  solana?: false;
}

function setup(o: Opts = {}) {
  const clock = manualClock();
  const db = memDb();
  putCheck(db, { id: 'chk-1', imageSha256: checkBundle.image_sha256, createdAtMs: clock.now(), resultJson: '{}', bundleHash: bundleHash(checkBundle), bundleJson: JSON.stringify(checkBundle) });
  const state = { hash: '', rpcCalls: 0, genesisCalls: 0 };
  const rpcFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    state.rpcCalls++;
    clock.advance(500); // each RPC call takes half a second
    if (o.rpcThrows) throw new TypeError('fetch failed');
    const method = JSON.parse(String(init?.body)).method as string;
    const result =
      method === 'getLatestBlockhash' ? { value: { blockhash: 'BH', lastValidBlockHeight: 99 } } : method === 'getBalance' ? { value: 1_500_000 } : (o.tx?.(state.hash) ?? null);
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });
  }) as typeof fetch;
  const solana = createSolana({
    devnetUrl: 'https://api.devnet.solana.com',
    mainnetUrl: null,
    fetch: rpcFetch,
    sleep: async (ms) => clock.advance(ms),
    now: clock.now,
    genesis: async () => {
      state.genesisCalls++;
      if (o.genesisThrows) throw new Error('rpc down');
      return o.holds ? [{ mint: 'MINT', memberNumber: 1234n }] : [];
    },
  });
  const method = loadMethodConfig();
  const cg = createCoinGecko({ apiKey: 'k', baseUrl: 'https://cg.test/api/v3', db, fetch: fakeFetch(() => ({ status: 500 })).fetch, now: clock.now, sleep: clock.sleep });
  const app = createApp({
    commit: 'c', methodTag: 't', method, db, dbPath: ':memory:', cg, now: clock.now, solana: o.solana === false ? null : solana,
    check: { vision: null, cropper: unavailableCropper, parsers: [], creditFloor: 0 },
  });
  const post = (path: string, body: unknown, ip = '203.0.113.1') =>
    app.request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-forwarded-for': ip } });
  const create = async (extra: Record<string, unknown> = {}) => {
    const r = (await (await post('/v1/receipts', { check_id: 'chk-1', issuer_pubkey: issuer.pubkey, include_image: false, ...extra })).json()) as Record<string, string>;
    state.hash = r.bundle_hash!;
    return r;
  };
  return { app, post, create, clock, db, state };
}

describe('POST /v1/receipts', () => {
  it('returns the receipt bundle hash, the 78-byte memo and the message; idempotent with a stable issued time', async () => {
    const s = setup();
    const r = await s.create();
    expect(r.bundle_hash).toBe(bundleHash({ ...checkBundle, issuer_pubkey: issuer.pubkey, image_published: false }));
    expect(r.memo).toBe(`afterchart:v1:${r.bundle_hash}`);
    expect(Buffer.byteLength(r.memo!, 'utf8')).toBe(78);
    expect(r.message).toMatch(new RegExp(`^Afterchart receipt v1\\nbundle: ${r.bundle_hash}\\nissued: \\d{4}-\\d{2}-\\d{2}T`));
    s.clock.advance(3_600_000);
    expect(await s.create()).toEqual(r);
  });

  it('refuses a bad or small-order issuer, an unknown check, an image that is not the checked one, and oversized bodies', async () => {
    const s = setup();
    expect((await s.post('/v1/receipts', { check_id: 'chk-1', issuer_pubkey: 'not-a-key' })).status).toBe(400);
    expect((await s.post('/v1/receipts', { check_id: 'chk-1', issuer_pubkey: '4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM' })).status).toBe(400); // identity point
    expect((await s.post('/v1/receipts', { check_id: 'nope', issuer_pubkey: issuer.pubkey })).status).toBe(404);
    expect((await s.post('/v1/receipts', { check_id: 'chk-1', issuer_pubkey: issuer.pubkey, include_image: true, image_base64: Buffer.from([1, 2]).toString('base64') })).status).toBe(400);
    const huge = { check_id: 'chk-1', issuer_pubkey: issuer.pubkey, include_image: true, image_base64: 'A'.repeat(12 * 1024 * 1024) };
    expect((await s.post('/v1/receipts', huge)).status).toBe(413);
    expect((await s.post('/v1/receipts/x/tx', { signature: 'A'.repeat(5000) })).status).toBe(413);
  });

  it('limits receipt creation to 10 per client per hour', async () => {
    const s = setup();
    for (let i = 0; i < 10; i++) expect((await s.post('/v1/receipts', { check_id: 'chk-1', issuer_pubkey: issuer.pubkey }, '198.51.100.3')).status).toBe(200);
    expect((await s.post('/v1/receipts', { check_id: 'chk-1', issuer_pubkey: issuer.pubkey }, '198.51.100.3')).status).toBe(429);
  });
});

describe('publication only after verification', () => {
  it('an unsigned receipt is not public: page, JSON, attestations and image are 404', async () => {
    const s = setup();
    const r = await s.create({ include_image: true, image_base64: Buffer.from(IMAGE).toString('base64') });
    for (const p of [`/r/${r.bundle_hash}`, `/r/${r.bundle_hash}.json`, `/r/${r.bundle_hash}/image`, `/r/${r.bundle_hash}/attestations.json`]) {
      expect((await s.app.request(p)).status).toBe(404);
    }
  });

  it('once signed: the image is served with its type and nosniff; the page escapes HTML and shows plain state words', async () => {
    const s = setup();
    const r = await s.create({ include_image: true, image_base64: Buffer.from(IMAGE).toString('base64') });
    const signature = issuer.sign(r.message!);
    expect((await s.post(`/v1/receipts/${r.bundle_hash}/message-signature`, { signature })).status).toBe(200);
    const img = await s.app.request(`/r/${r.bundle_hash}/image`);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(img.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(IMAGE);
    const page = await (await s.app.request(`/r/${r.bundle_hash}`)).text();
    expect(page).toContain('&lt;b&gt;POOL&lt;/b&gt;');
    expect(page).not.toContain('<b>POOL</b>');
    expect(page).toContain('CAN&#39;T DATE (reason: no_match)');
    expect(page).toContain(signature);
    for (const t of TRUST_LIMITS) expect(page).toContain(t.replace(/'/g, '&#39;'));
  });

  it('the canonical JSON re-hashes to the receipt id', async () => {
    const s = setup();
    const r = await s.create();
    await s.post(`/v1/receipts/${r.bundle_hash}/message-signature`, { signature: issuer.sign(r.message!) });
    const text = await (await s.app.request(`/r/${r.bundle_hash}.json`)).text();
    expect(createHash('sha256').update(text, 'utf8').digest('hex')).toBe(r.bundle_hash);
  });
});

describe('signed message (path 1)', () => {
  it("verifies the issuer's ed25519 signature over the exact message, or MWA's signed payload", async () => {
    const s = setup();
    const r = await s.create();
    const url = `/v1/receipts/${r.bundle_hash}/message-signature`;
    expect((await s.post(url, { signature: other.sign(r.message!) })).status).toBe(400);
    expect((await s.post(url, { signature: issuer.sign(`${r.message} `) })).status).toBe(400);
    const payload = new Uint8Array([...Buffer.from(r.message!, 'utf8'), ...unb58(issuer.sign(r.message!))]);
    expect(verifyMessageSignature(r.message!, b58(payload), issuer.pubkey)).toBe(true);
    expect((await s.post(url, { signature: issuer.sign(r.message!) })).status).toBe(200);
  });

  it('RFC 8032 test vectors 1 and 2 (fixed keys and signatures, in base58)', () => {
    const v1 = { pub: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a', sig: 'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b', msg: '' };
    const v2 = { pub: '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c', sig: '92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00', msg: 'r' };
    for (const v of [v1, v2]) {
      expect(verifyMessageSignature(v.msg, b58(hex(v.sig)), b58(hex(v.pub)))).toBe(true);
      const tampered = hex(v.sig);
      tampered[63] = tampered[63]! ^ 1;
      expect(verifyMessageSignature(v.msg, b58(tampered), b58(hex(v.pub)))).toBe(false);
    }
  });

  it('refuses small-order keys and signatures (R = identity, S = 0 forgeries)', () => {
    const identity = new Uint8Array(32);
    identity[0] = 1;
    const forged = b58(new Uint8Array([...identity, ...new Uint8Array(32)]));
    expect(isPubkey(b58(identity))).toBe(false);
    expect(isPubkey('11111111111111111111111111111111')).toBe(false);
    expect(verifyMessageSignature('any message', forged, b58(identity))).toBe(false);
    expect(verifyMessageSignature('any message', forged, '11111111111111111111111111111111')).toBe(false);
    expect(verifyMessageSignature('any message', forged, issuer.pubkey)).toBe(false);
  });

  it('rejects malformed input', () => {
    const m = receiptMessage('h', '2026-12-08T00:00:00.000Z');
    expect(verifyMessageSignature(m, issuer.sign(m), issuer.pubkey)).toBe(true);
    expect(verifyMessageSignature(m, 'x', issuer.pubkey)).toBe(false);
    expect(verifyMessageSignature(m, issuer.sign(m), 'x')).toBe(false);
  });
});

describe('devnet anchor (path 2)', () => {
  async function anchored(o: Opts) {
    const s = setup(o);
    const r = await s.create();
    const res = await s.post(`/v1/receipts/${r.bundle_hash}/tx`, { signature: TX_SIG });
    return { ...s, hash: r.bundle_hash!, res };
  }

  it('a finalized memo transaction by the issuer verifies; Genesis is stored, the badge shown, the explorer linked', async () => {
    const { res, app, hash } = await anchored({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey), holds: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ verified: true, slot: 4242, genesis: { checked: true, holds: true, mint: 'MINT', member_number: '1234', devnet_rpc: 'solana.com' } });
    const page = await (await app.request(`/r/${hash}`)).text();
    expect(page).toContain(GENESIS_BADGE_TEXT);
    expect(page).toContain('https://explorer.solana.com/tx/');
    expect(page).toContain('cluster=devnet');
    expect(page).not.toMatch(/signed on a Seeker/i);
    const att = (await (await app.request(`/r/${hash}/attestations.json`)).json()) as Record<string, unknown>;
    expect(att).toMatchObject({ bundle_hash: hash, issuer: issuer.pubkey, tx: { signature: TX_SIG, slot: 4242 }, genesis: { holds: true } });
  });

  it('no badge without a token; wrong memo, two memos, a memo only in inner instructions, another fee payer, a failed or meta-less transaction are refused', async () => {
    const noToken = await anchored({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey), holds: false });
    expect(await (await noToken.app.request(`/r/${noToken.hash}`)).text()).not.toContain(GENESIS_BADGE_TEXT);
    const err = async (o: Opts) => (await (await anchored(o)).res.json()) as { error?: string };
    expect(await err({ tx: () => parsedTx(memoFor('0'.repeat(64)), issuer.pubkey) })).toEqual({ error: 'memo_mismatch' });
    expect(await err({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey, { extraMemo: true }) })).toEqual({ error: 'memo_mismatch' });
    expect(
      await err({
        tx: (h) => ({
          ...parsedTx('other memo', issuer.pubkey),
          meta: { err: null, innerInstructions: [{ index: 0, instructions: [{ programId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: memoFor(h) }] }] },
        }),
      }),
    ).toEqual({ error: 'memo_mismatch' });
    expect(await err({ tx: (h) => parsedTx(memoFor(h), other.pubkey) })).toEqual({ error: 'signer_mismatch' });
    expect(await err({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey, { payerSigns: false }) })).toEqual({ error: 'signer_mismatch' });
    expect(await err({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey, { err: { InstructionError: [0, 'x'] } }) })).toEqual({ error: 'failed' });
    expect(await err({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey, { meta: null }) })).toEqual({ error: 'failed' });
  });

  it('not finalized within 60 s of wall-clock time, or RPC errors throughout, answers 202 pending', async () => {
    const a = await anchored({ tx: () => null });
    expect(a.res.status).toBe(202);
    expect(a.state.rpcCalls).toBeLessThanOrEqual(30);
    const b = await anchored({ rpcThrows: true });
    expect(b.res.status).toBe(202);
  });

  it('a Genesis failure is stored as unchecked (no badge) and retried next call; a repeat returns the stored result; another signature is 409', async () => {
    const s = await anchored({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey), genesisThrows: true });
    expect(await s.res.json()).toMatchObject({ verified: true, genesis: { checked: false, reason: 'genesis_check_failed' } });
    expect(await (await s.app.request(`/r/${s.hash}`)).text()).not.toContain(GENESIS_BADGE_TEXT);
    const calls = s.state.rpcCalls;
    expect((await s.post(`/v1/receipts/${s.hash}/tx`, { signature: TX_SIG })).status).toBe(200);
    expect(s.state.rpcCalls).toBe(calls); // no devnet polling the second time
    expect(s.state.genesisCalls).toBe(2); // the failed Genesis check was retried
    expect((await s.post(`/v1/receipts/${s.hash}/tx`, { signature: b58(new Uint8Array(64).fill(9)) })).status).toBe(409);
  });

  it('without Solana configured the anchor endpoint answers 503', async () => {
    const s = setup({ solana: false });
    const r = await s.create();
    expect((await s.post(`/v1/receipts/${r.bundle_hash}/tx`, { signature: TX_SIG })).status).toBe(503);
  });

  it('checkTransaction accepts the v1 Memo program and ignores memos from other programs', () => {
    const m = memoFor('a'.repeat(64));
    expect(checkTransaction(parsedTx(m, issuer.pubkey, { programId: 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo' }), m, issuer.pubkey).ok).toBe(true);
    expect(checkTransaction(parsedTx(m, issuer.pubkey, { programId: 'Fake111111111111111111111111111111111111111' }), m, issuer.pubkey)).toEqual({ ok: false, reason: 'memo_mismatch' });
  });

  it('checkTransaction accepts the v4 Memo program the app builds with (@solana-program/memo MEMO_PROGRAM_ADDRESS)', () => {
    const m = memoFor('a'.repeat(64));
    const v4 = 'Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH';
    expect(checkTransaction(parsedTx(m, issuer.pubkey, { programId: v4 }), m, issuer.pubkey).ok).toBe(true);
    // The shape Phantom sent on devnet (Dec 16): two ComputeBudget instructions added before the memo.
    const tx = parsedTx(m, issuer.pubkey, { programId: v4 });
    const cb = (data: string) => ({ accounts: [], data, programId: 'ComputeBudget111111111111111111111111111111', stackHeight: 1 });
    tx.transaction.message.instructions = [cb('3qi1MbrtkR83'), cb('Fj2Eoy'), ...tx.transaction.message.instructions] as typeof tx.transaction.message.instructions;
    expect(checkTransaction(tx, m, issuer.pubkey).ok).toBe(true);
    // Two memos are still refused when one of them uses v4.
    expect(checkTransaction(parsedTx(m, issuer.pubkey, { programId: v4, extraMemo: true }), m, issuer.pubkey)).toEqual({ ok: false, reason: 'memo_mismatch' });
  });

  it('accepts exactly the Memo programs the app library can emit (v1, v3, v4)', () => {
    // @solana-program/memo 0.15.0 (app/package.json): SUPPORTED_MEMO_PROGRAM_ADDRESSES, oldest to newest.
    // The app builds with the newest; update this list when that library adds a program.
    expect([...MEMO_PROGRAMS].sort()).toEqual(
      ['Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo', 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH'].sort(),
    );
  });
});

describe('blockhash proxy and privacy', () => {
  it('serves the devnet blockhash (and a balance on request), no-store, limited to 60 per client per hour', async () => {
    const s = setup();
    const get = (q = '') => s.app.request(`/v1/solana/blockhash${q}`, { headers: { 'x-forwarded-for': '9.9.9.9' } });
    const first = await get();
    expect(await first.json()).toEqual({ blockhash: 'BH', lastValidBlockHeight: 99 });
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(await (await get(`?pubkey=${issuer.pubkey}`)).json()).toMatchObject({ balance_lamports: 1_500_000 });
    expect((await get('?pubkey=bad')).status).toBe(400);
    for (let i = 0; i < 57; i++) await get();
    expect((await get()).status).toBe(429);
  });

  it('serves the privacy policy', async () => {
    const t = await (await setup().app.request('/privacy')).text();
    expect(t).toMatch(/processed in memory/);
    expect(t).toMatch(/Jan 31, 2027/);
    expect(t).toMatch(/A receipt you never sign is not published/);
  });
});

describe('scripts/verify-receipt (T33)', () => {
  type Tx = unknown | ((params: unknown[]) => unknown) | 'throw';
  /** Serve the app for /r/... and a fake devnet RPC; `mutate` edits the bundle, `att` the attestations. */
  const via = (s: ReturnType<typeof setup>, tx: Tx, o: { mutate?: (j: Record<string, unknown>) => void; att?: (j: Record<string, unknown>) => void; att404?: boolean } = {}) =>
    (async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(input));
      if (u.hostname === 'devnet.test') {
        if (tx === 'throw') throw new TypeError('fetch failed');
        const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
        const result = method !== 'getTransaction' ? null : typeof tx === 'function' ? (tx as (p: unknown[]) => unknown)(params) : tx;
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
      }
      if (o.att404 && u.pathname.endsWith('/attestations.json')) return new Response('{"error":"not_found"}', { status: 404 });
      const res = await s.app.request(u.pathname);
      const edit = u.pathname.endsWith('/attestations.json') ? o.att : u.pathname.endsWith('.json') ? o.mutate : undefined;
      if (!edit) return res;
      const j = JSON.parse(await res.text()) as Record<string, unknown>;
      edit(j);
      return new Response(JSON.stringify(j));
    }) as typeof fetch;
  const fails = (r: { lines: string[] }) => r.lines.filter((l) => l.startsWith('FAIL'));
  const quick = { devnetUrl: 'https://devnet.test', txWaitMs: 4_000 };

  async function receipt(anchor: boolean, sign = true) {
    const s = setup({ tx: (h) => parsedTx(memoFor(h), issuer.pubkey), holds: true });
    const r = await s.create();
    if (sign) await s.post(`/v1/receipts/${r.bundle_hash}/message-signature`, { signature: issuer.sign(r.message!) });
    if (anchor) await s.post(`/v1/receipts/${r.bundle_hash}/tx`, { signature: TX_SIG });
    return { s, hash: r.bundle_hash!, message: r.message! };
  }

  it('PASS for a signed and anchored receipt: bundle hash, message signature, memo and signer; the tx comes from the attestations', async () => {
    const { verifyReceipt } = await import('../../scripts/verify-receipt.ts');
    const { s, hash } = await receipt(true);
    const asked: unknown[][] = [];
    const tx = (params: unknown[]) => {
      asked.push(params);
      return params[0] === TX_SIG ? parsedTx(memoFor(hash), issuer.pubkey) : null;
    };
    const r = await verifyReceipt({ base: 'https://api.test', hash, ...quick, fetch: via(s, tx) });
    expect(fails(r)).toEqual([]);
    expect(r.pass).toBe(true);
    expect(r.lines).toEqual(expect.arrayContaining([expect.stringMatching(/^PASS bundle hash/), `PASS exactly one memo, equal to afterchart:v1:${hash}`, `PASS fee payer and signer equal the issuer ${issuer.pubkey}`]));
    expect(r.verified).toEqual(['bundle hash', 'message signature', 'devnet anchor (memo + signer)']);
    expect(asked[0]).toEqual([TX_SIG, { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
  });

  it('a message-only receipt passes and says it has no anchor', async () => {
    const { verifyReceipt } = await import('../../scripts/verify-receipt.ts');
    const { s, hash } = await receipt(false);
    const r = await verifyReceipt({ base: 'https://api.test', hash, ...quick, fetch: via(s, null) });
    expect(r.pass).toBe(true);
    expect(r.verified).toEqual(['bundle hash', 'message signature']);
    expect(r.lines).toContain('INFO no devnet anchor: this receipt is signed as a message only');
  });

  it('fails closed, each time on the right line', async () => {
    const { verifyReceipt } = await import('../../scripts/verify-receipt.ts');
    const { s, hash } = await receipt(true);
    const good = parsedTx(memoFor(hash), issuer.pubkey);
    const run = (fetchImpl: typeof fetch) => verifyReceipt({ base: 'https://api.test', hash, ...quick, sleep: async () => {}, fetch: fetchImpl });

    const tampered = await run(via(s, good, { mutate: (j) => { j.state = 'DATED'; } }));
    expect(fails(tampered)).toEqual([expect.stringMatching(/^FAIL bundle hash/)]);
    const wrongSigner = await run(via(s, parsedTx(memoFor(hash), other.pubkey)));
    expect(fails(wrongSigner)).toEqual([`FAIL transaction ${TX_SIG}: signer_mismatch`]);
    const failedTx = await run(via(s, parsedTx(memoFor(hash), issuer.pubkey, { err: { x: 1 } })));
    expect(fails(failedTx)).toEqual([`FAIL transaction ${TX_SIG}: failed`]);
    const emptyTx = await run(via(s, {}));
    expect(fails(emptyTx)).toEqual([`FAIL transaction ${TX_SIG}: not_found`]);
    const noAtt = await run(via(s, good, { att404: true }));
    expect(fails(noAtt)).toEqual(['FAIL attestations download (HTTP 404)']);
    const otherText = await run(via(s, good, { att: (j) => { j.message = `I agree.\nbundle: ${hash}`; } }));
    expect(fails(otherText)).toEqual(['FAIL the signed message is the receipt message for this bundle']);
    const nothing = await run(via(s, null, { att: (j) => { j.message_signature = null; j.tx = null; } }));
    expect(fails(nothing)).toEqual(['FAIL issuer attestation verified (message signature or devnet anchor)']);
  });

  it('an RPC that never answers is a FAIL naming the RPC, not a silent pass', async () => {
    const { verifyReceipt } = await import('../../scripts/verify-receipt.ts');
    const { s, hash } = await receipt(true, false);
    let t = 0;
    const r = await verifyReceipt({ base: 'https://api.test', hash, ...quick, now: () => t, sleep: async (ms) => { t += ms; }, fetch: via(s, 'throw') });
    expect(r.pass).toBe(false);
    expect(fails(r)[0]).toMatch(/not returned as finalized by devnet\.test within 4 s/);
  });

  it('an unpublished receipt fails at the download', async () => {
    const { verifyReceipt } = await import('../../scripts/verify-receipt.ts');
    const s = setup();
    const r = await s.create();
    const v = await verifyReceipt({ base: 'https://api.test', hash: r.bundle_hash!, ...quick, fetch: via(s, null) });
    expect(fails(v)).toEqual([expect.stringMatching(/^FAIL bundle download \(HTTP 404/)]);
  });
});

describe('POST /v1/receipts/:hash/match-image (is this the same file?)', () => {
  const upload = (s: ReturnType<typeof setup>, hash: string, bytes: Uint8Array | null, ip = '203.0.113.9') => {
    const form = new FormData();
    if (bytes) form.set('image', new File([bytes as Uint8Array<ArrayBuffer>], 'x.png', { type: 'image/png' }));
    return s.app.request(`/v1/receipts/${hash}/match-image`, { method: 'POST', body: form, headers: { 'x-forwarded-for': ip } });
  };
  const published = async (s: ReturnType<typeof setup>) => {
    const r = await s.create();
    await s.post(`/v1/receipts/${r.bundle_hash}/message-signature`, { signature: issuer.sign(r.message!) });
    return r.bundle_hash!;
  };

  it('says whether the bytes are the checked image, and returns nothing else about it', async () => {
    const s = setup();
    const hash = await published(s);
    const same = await upload(s, hash, IMAGE);
    expect(same.status).toBe(200);
    expect(await same.json()).toEqual({ match: true });
    const changed = new Uint8Array([...IMAGE.slice(0, -1), 99]);
    expect(await (await upload(s, hash, changed)).json()).toEqual({ match: false });
  });

  it('answers only for a published receipt', async () => {
    const s = setup();
    const r = await s.create(); // created, not signed: not public
    expect((await upload(s, r.bundle_hash!, IMAGE)).status).toBe(404);
    expect((await upload(s, 'a'.repeat(64), IMAGE)).status).toBe(404);
  });

  it('refuses a missing file, a non-image and an oversized body; keeps nothing', async () => {
    const s = setup();
    const hash = await published(s);
    expect((await upload(s, hash, null)).status).toBe(400);
    expect((await upload(s, hash, new Uint8Array([1, 2, 3, 4]))).status).toBe(415);
    const big = new Uint8Array(9 * 1024 * 1024);
    big.set(IMAGE);
    expect((await upload(s, hash, big)).status).toBe(413);
    expect(s.db.prepare('SELECT count(*) FROM receipt_images').pluck().get()).toBe(0);
  });

  it('is rate limited per network', async () => {
    const s = setup();
    const hash = await published(s);
    for (let i = 0; i < 30; i++) expect((await upload(s, hash, IMAGE, '198.51.100.77')).status).toBe(200);
    expect((await upload(s, hash, IMAGE, '198.51.100.77')).status).toBe(429);
  });
});
