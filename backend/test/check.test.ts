import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bundleHash, canonicalJson } from '../src/bundle.ts';
import { constraintsFrom, runCheck, type CheckStage } from '../src/check.ts';
import { createCoinGecko } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { DeadlineExceededError } from '../src/errors.ts';
import { parsePrinted } from '../src/intervals.ts';
import { OcrUnavailableError, unavailableCropper, type Cropper, type OcrResult, type Vision } from '../src/ocr.ts';
import { createApp, imageKind } from '../src/server.ts';
import { ABSENT_NUMBER, ABSENT_TEXT, type Extraction, type NumberField, type SourceParser } from '../src/sources/types.ts';
import { fakeFetch, manualClock, memDb, type FakeReply } from './helpers.ts';
import { cgRoute, DAY0, market, quietMarket, SPIKE } from './market.ts';

const KEY = 'cg-secret-7f3a9c';
const NOW_MS = Date.UTC(2026, 11, 8, 0, 0, 0);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

// ---- a test source parser (stands in for the T09 parser) -------------------------------

function field(raw: string, kind: 'level' | 'change', agreement: NumberField['pass_agreement'] = 'agree'): NumberField {
  const p = parsePrinted(raw, { kind })!;
  return { raw, value: p.value, interval: p.interval, decimals: p.decimals, notation: p.notation, box: null, pass_agreement: agreement, status: 'read' };
}

function testParser(printed: Partial<Record<'price' | 'm5' | 'h1' | 'h6' | 'h24', string>>, tickerStatus: 'read' | 'unreadable' = 'read', chain?: Extraction['chain'], quote: Extraction['quote_symbol'] = ABSENT_TEXT): SourceParser {
  return {
    id: 'testsrc',
    anchors: ['TESTSRC'],
    detect: (pass1) => pass1.text.includes('TESTSRC'),
    headerBox: () => ({ x0: 0, y0: 0, x1: 100, y1: 40 }),
    parse: (): Extraction => ({
      source: { id: 'testsrc', anchors_found: ['TESTSRC'] },
      ticker: { raw: 'TEST', value: 'TEST', box: null, status: tickerStatus },
      quote_symbol: quote,
      address_fragments: [],
      price_usd: printed.price ? field(printed.price, 'level') : ABSENT_NUMBER,
      market_cap_usd: ABSENT_NUMBER,
      change_m5: printed.m5 ? field(printed.m5, 'change') : ABSENT_NUMBER,
      change_h1: printed.h1 ? field(printed.h1, 'change') : ABSENT_NUMBER,
      change_h6: printed.h6 ? field(printed.h6, 'change') : ABSENT_NUMBER,
      change_h24: printed.h24 ? field(printed.h24, 'change') : ABSENT_NUMBER,
      ...(chain ? { chain } : {}),
    }),
  };
}
const spikeParser = () => testParser({ price: '$2.000', m5: '+100.0%', h1: '+100.0%' });

const ocrWith = (text: string): Vision => ({ annotate: async (): Promise<OcrResult> => ({ text, words: [], width: null, height: null }) });
const sameBytes: Cropper = { cropAndScale: async (img, box) => ({ bytes: img, box }) };

interface SetupOpts {
  parser?: SourceParser;
  vision?: Vision | null;
  cropper?: Cropper;
  spikes?: number[];
  /** Days of synthetic market from DAY0 (default 3: up to the clock's start). */
  days?: number;
  /** Route override: return a reply to replace the default for that URL. */
  route?: (u: URL) => FakeReply | undefined;
  remaining?: () => number;
  sampleIds?: string[];
  testDataTimeout?: boolean;
}

function setup(o: SetupOpts = {}) {
  const clock = manualClock(NOW_MS);
  const db = memDb();
  const base = cgRoute(market(o.spikes ?? [SPIKE], o.days));
  const ff = fakeFetch((u) => {
    if (o.remaining && u.pathname.endsWith('/key')) return { status: 200, body: { plan: 'Analyst', current_remaining_monthly_calls: o.remaining() } };
    return o.route?.(u) ?? base(u);
  });
  const cg = createCoinGecko({ apiKey: KEY, baseUrl: 'https://cg.test/api/v3', db, fetch: ff.fetch, now: clock.now, sleep: clock.sleep });
  const method = loadMethodConfig();
  let n = 0;
  const app = createApp({
    commit: 'c',
    methodTag: 'method-test',
    method,
    db,
    dbPath: ':memory:',
    cg,
    now: clock.now,
    solana: null,
    sampleIds: o.sampleIds,
    check: {
      vision: o.vision === undefined ? ocrWith('TESTSRC PRICE') : o.vision,
      cropper: o.cropper ?? sameBytes,
      parsers: o.parser ? [o.parser] : [],
      method: { ...method.config, epsilon_level: 0.001 },
      creditFloor: 50_000,
      newId: () => `chk-${++n}`,
      ...(o.testDataTimeout ? { testDataTimeout: true } : {}),
    },
  });
  return { app, ff, db, clock, cg };
}

function upload(app: ReturnType<typeof setup>['app'], bytes: Uint8Array = PNG, name = 'Screenshot_20261208-221530.png', type = 'image/png') {
  const fd = new FormData();
  fd.append('image', new File([bytes], name, { type }));
  return app.request('/v1/checks', { method: 'POST', body: fd });
}
const json = async (r: Response) => (await r.json()) as Record<string, any>;
const dataCalls = (ff: ReturnType<typeof setup>['ff']) => ff.requests.filter((q) => !q.url.pathname.endsWith('/key')).length;

describe('POST /v1/checks end to end', () => {
  it('DATED: the bundle carries the hero chart series: real closes, the window, at most 200 points (v3)', async () => {
    const { app } = setup({ parser: spikeParser() });
    const r = await json(await upload(app));
    const chart = r.bundle.chart as { points: Array<[number, number]>; window: { start: number; end: number } };
    expect(r.state).toBe('DATED');
    expect(chart.points.length).toBeGreaterThan(10);
    expect(chart.points.length).toBeLessThanOrEqual(200);
    expect(chart.window.start).toBe(Date.parse(r.windows[0].start) / 1000);
    expect(chart.points.some(([t, c]: [number, number]) => t === chart.window.start + 60 && c === 2)).toBe(true); // the spike's first minute, at its close
    const cant = await json(await upload(setup({ parser: testParser({ price: '$2.000', m5: '+100.0%' }) }).app));
    expect(cant.bundle.chart).toBeNull();
  });

  it('DATED: the spike window, AFTER from the same pool, a bundle that re-hashes to its id', async () => {
    const { app, ff } = setup({ parser: spikeParser() });
    const res = await upload(app);
    expect(res.status).toBe(200);
    const r = await json(res);
    expect(r.state).toBe('DATED');
    expect(r.windows).toHaveLength(1);
    expect(r.windows[0]).toMatchObject({ start: new Date((DAY0 + SPIKE * 60) * 1000).toISOString(), width_minutes: 3, token: 'TOK', pools: ['POOL'], constraints_used: 3 });
    expect(r.bundle.after.then.price).toBe(2); // median of window closes
    expect(r.bundle.after.changeSince).toBeCloseTo(-0.25, 12); // NOW 1.5
    expect(r.bundle.after.now.at).toBe(NOW_MS / 1000);
    expect(r.bundle.after.liquidity).toEqual({ available: false, reason: 'not_available_for_dex' });
    // How We Know: every printed constraint beside CoinGecko's range at the window's fitting minutes.
    expect(r.bundle.evidence).toHaveLength(1);
    const ev = r.bundle.evidence[0];
    expect(ev).toMatchObject({ start: r.windows[0].start, end: r.windows[0].end, pool: 'POOL', weaker_fit: false, toleranceFactor: 1, minutes: 3, fittingMinutes: 3 });
    const rows = ev.rows as Array<{ field: string; widened: [number, number]; data: [number, number] | null; checked: number }>;
    expect(rows.map((x) => x.field)).toEqual(['level', 'm5', 'h1']); // the spike parser's three numbers
    for (const row of rows) {
      expect(row.data, row.field).not.toBeNull();
      expect(row.checked).toBe(3);
      expect(row.data![0] <= row.widened[1] && row.widened[0] <= row.data![1], row.field).toBe(true);
    }
    expect(sha(canonicalJson(r.bundle))).toBe(r.bundle_hash);
    expect(r.calls).toBeLessThanOrEqual(60);
    expect(r.bundle.data_calls.length).toBe(r.calls);
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(ff.requests.every((q) => !q.url.toString().includes(KEY))).toBe(true);
  });

  it('the four % changes alone (no price, no market cap) find the true window, but the pool\'s first minutes stay a second moment (Q43)', async () => {
    const parser = testParser({ m5: '+100.0%', h1: '+100.0%', h6: '+100.0%', h24: '+100.0%' });
    const x = parser.parse({ text: '', words: [], width: null, height: null }, null);
    expect(x.price_usd.status).toBe('absent');
    expect(x.market_cap_usd.status).toBe('absent');
    const { constraints, usable } = constraintsFrom(x);
    expect(constraints.level).toBeUndefined();
    expect(usable).toBe(4);
    const { app } = setup({ parser });
    const r = await json(await upload(app));
    const spike = new Date((DAY0 + SPIKE * 60) * 1000).toISOString();
    const birth = new Date(DAY0 * 1000).toISOString();
    // The true window is found from the changes alone, with all four checked ...
    expect(r.windows).toContainEqual(expect.objectContaining({ start: spike, width_minutes: 3, token: 'TOK', pools: ['POOL'], constraints_used: 4 }));
    // ... but the pool's first 5 minutes have no earlier candle, so no change can be checked
    // there; missing data is never evidence (B6), so they stay a moment and nothing is DATED.
    expect(r.windows).toContainEqual(expect.objectContaining({ start: birth, width_minutes: 5, constraints_used: 0 }));
    expect(r.windows).toHaveLength(2);
    expect(r.state).toBe('SEVERAL');
    // With a level, the same first minutes are ruled out (price 1, printed $2.000) and the check is DATED (first test).
  });

  it('AFTER reuses the minute candles fetched by the matching (no extra window call)', async () => {
    const { app } = setup({ parser: spikeParser() });
    const r = await json(await upload(app));
    const windowEnd = Date.parse(r.windows[0].end) / 1000;
    const minuteCalls = r.bundle.data_calls.filter((d: { path: string }) => d.path.endsWith('/ohlcv/minute'));
    expect(minuteCalls.some((d: { params: Record<string, string> }) => d.params.before_timestamp === String(windowEnd + 59) && d.params.limit === '3')).toBe(false);
  });

  it('a second upload is a cache hit: same id, hash and time; the cached, stored and column bundles all re-hash to the id', async () => {
    const { app, ff, db } = setup({ parser: spikeParser() });
    const first = await json(await upload(app));
    const before = ff.requests.length;
    const again = await json(await upload(app));
    expect(again).toMatchObject({ cached: true, id: first.id, bundle_hash: first.bundle_hash, analysis_time: first.analysis_time });
    expect(ff.requests.length).toBe(before);
    expect(sha(canonicalJson(again.bundle))).toBe(first.bundle_hash);
    const stored = await json(await app.request(`/v1/checks/${first.id}`));
    expect(sha(canonicalJson(stored.bundle))).toBe(first.bundle_hash);
    const col = (db.prepare('SELECT bundle_json FROM checks').get() as { bundle_json: string }).bundle_json;
    expect(sha(canonicalJson(JSON.parse(col)))).toBe(first.bundle_hash);
    expect((await app.request('/v1/checks/nope')).status).toBe(404);
  });

  it('identical concurrent uploads share one run and one id', async () => {
    const { app, ff } = setup({ parser: spikeParser() });
    const [a, b] = await Promise.all([Promise.resolve(upload(app)).then(json), Promise.resolve(upload(app)).then(json)]);
    expect(b.id).toBe(a.id);
    const solo = setup({ parser: spikeParser() });
    await upload(solo.app);
    expect(dataCalls(ff)).toBe(dataCalls(solo.ff));
  });

  it('isolation (PROTOCOL section 3): the same pixels under another file name and type give the same answer', async () => {
    const a = await json(await upload(setup({ parser: spikeParser() }).app, PNG, 'Screenshot_20261208-221530.png'));
    const b = await json(await upload(setup({ parser: spikeParser() }).app, PNG, 'renamed-0001.bin', 'application/octet-stream'));
    expect(b.bundle_hash).toBe(a.bundle_hash);
    expect(JSON.stringify(a)).not.toContain('Screenshot_');
  });

  it('SEVERAL has no AFTER', async () => {
    const r = await json(await upload(setup({ parser: spikeParser(), spikes: [SPIKE, SPIKE + 600] }).app));
    expect(r.state).toBe('SEVERAL');
    expect(r.bundle.after).toBeNull();
    expect(r.bundle.evidence.map((e: { start: string }) => e.start)).toEqual(r.windows.map((w: { start: string }) => w.start));
  });
});

describe("CAN'T DATE and data failures (Q19)", () => {
  it('unsupported_source when no parser recognises the image (the state until T09), without data calls', async () => {
    const { app, ff } = setup();
    expect(await json(await upload(app))).toMatchObject({ state: 'CANT_DATE', reason: 'unsupported_source', windows: [] });
    expect(dataCalls(ff)).toBe(0);
  });

  it('unsupported_chain when the screenshot names a chain other than Solana (builder, Dec 10: Solana only), without data calls', async () => {
    const bsc = { raw: 'BSC', value: 'bsc', box: null, status: 'read' as const };
    const { app, ff } = setup({ parser: testParser({ price: '$2.000', m5: '+100.0%', h1: '+100.0%' }, 'read', bsc) });
    expect(await json(await upload(app))).toMatchObject({ state: 'CANT_DATE', reason: 'unsupported_chain', windows: [] });
    expect(dataCalls(ff)).toBe(0);
  });

  it('a chain read as Solana, or not read clearly, is checked as before (never refused on a guess)', async () => {
    for (const chain of [{ raw: 'Solana', value: 'solana', box: null, status: 'read' as const }, { raw: 'Soiana', value: null, box: null, status: 'unreadable' as const }]) {
      const { app } = setup({ parser: testParser({ price: '$2.000', m5: '+100.0%', h1: '+100.0%' }, 'read', chain) });
      expect((await json(await upload(app))).reason, chain.raw).not.toBe('unsupported_chain');
    }
  });

  it('the quote filters candidates only when read by both passes (Q46): TEST / USDC read → no_pools_for_pair; unreadable → searched', async () => {
    const usdc = (status: 'read' | 'unreadable') => ({ raw: 'USDC', value: status === 'read' ? 'USDC' : null, box: null, status });
    const p = { price: '$2.000', m5: '+100.0%', h1: '+100.0%' };
    const read = setup({ parser: testParser(p, 'read', undefined, usdc('read')) });
    const r = await json(await upload(read.app));
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'no_pools_for_pair' });
    expect(r.bundle.candidates.rejected.map((x: { reason: string }) => x.reason)).toEqual(['quote_mismatch']);
    expect(read.ff.requests.some((q) => q.url.pathname.includes('/ohlcv/'))).toBe(false);
    for (const quote of [usdc('unreadable'), ABSENT_TEXT, { raw: 'SOL', value: 'SOL', box: null, status: 'read' as const }]) {
      const { app } = setup({ parser: testParser(p, 'read', undefined, quote) });
      expect((await json(await upload(app))).state, String(quote.raw)).toBe('DATED');
    }
  });

  it('too_few_readable_numbers below 3 fields read by both passes in agreement', async () => {
    const { app, ff } = setup({ parser: testParser({ price: '$2.000', m5: '+100.0%' }) });
    const r = await json(await upload(app));
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'too_few_readable_numbers' });
    expect(r.bundle.evidence).toEqual([]);
    expect(ff.requests.some((q) => q.url.pathname.endsWith('/search/pools'))).toBe(false);
  });

  it('an unreadable ticker is not searched', async () => {
    const { app } = setup({ parser: testParser({ price: '$2.000', m5: '+100.0%', h1: '+100.0%' }, 'unreadable') });
    expect((await json(await upload(app))).reason).toBe('no_ticker');
  });

  it('a transient data failure is not cached and runs again next time', async () => {
    let fail = true;
    // A market running past the clock, so the retries' clock advance leaves no minute without a record.
    const { app } = setup({ parser: spikeParser(), days: 4, route: (u) => (fail && u.pathname.endsWith('/ohlcv/day') ? { status: 500 } : undefined) });
    expect(await json(await upload(app))).toMatchObject({ state: 'CANT_DATE', reason: 'data_unavailable', cached: false });
    fail = false;
    expect(await json(await upload(app))).toMatchObject({ state: 'DATED', cached: false });
  });

  it('malformed CoinGecko bodies and an inverted base token are data_unavailable, never a 500', async () => {
    const html = setup({ parser: spikeParser(), route: (u) => (u.pathname.endsWith('/ohlcv/day') ? { status: 200, body: '<html>' } : undefined) });
    const r1 = await upload(html.app);
    expect(r1.status).toBe(200);
    expect((await json(r1)).reason).toBe('data_unavailable');
    const inverted = setup({ parser: spikeParser(), route: (u) => (/ohlcv/.test(u.pathname) ? cgRoute(market([SPIKE]), 'SOL')(u) : undefined) });
    expect((await json(await upload(inverted.app))).reason).toBe('data_unavailable');
  });

  it('an AFTER failure keeps the DATED result, says why, and is not cached', async () => {
    const { app } = setup({ parser: spikeParser(), route: (u) => (u.pathname.includes('/pools/multi/') ? { status: 200, body: 'not json' } : undefined) });
    const r = await json(await upload(app));
    expect(r.state).toBe('DATED');
    expect(r.bundle).toMatchObject({ after: null, after_error: 'data_unavailable' });
    expect((await json(await upload(app))).cached).toBe(false);
  });

  it('records a missing second pass as a status code', async () => {
    expect((await json(await upload(setup({ parser: spikeParser(), cropper: unavailableCropper }).app))).bundle.ocr.pass2).toBe('crop_unavailable');
  });
});

describe('service failures are not results', () => {
  it('503 when OCR is not configured or fails; 504 when OCR runs past the deadline', async () => {
    expect((await json(await upload(setup({ parser: spikeParser(), vision: null }).app))).error).toBe('ocr_unavailable');
    const failing: Vision = { annotate: async () => { throw new OcrUnavailableError('engine'); } };
    expect((await upload(setup({ parser: spikeParser(), vision: failing }).app)).status).toBe(503);
    const slow: Vision = { annotate: async () => { throw new DeadlineExceededError(); } };
    const r = await upload(setup({ parser: spikeParser(), vision: slow }).app);
    expect(r.status).toBe(504);
    expect((await json(r)).error).toBe('data_timeout');
  });

  it("a second OCR pass lost to the deadline or an outage is 504/503, never a cached CAN'T DATE", async () => {
    for (const [err, status] of [[new DeadlineExceededError(), 504], [new OcrUnavailableError('engine'), 503]] as const) {
      let n = 0;
      const second: Vision = {
        annotate: async () => {
          if (n++ === 1) throw err;
          return ocrWith('TESTSRC PRICE').annotate(new Uint8Array());
        },
      };
      const s = setup({ parser: spikeParser(), vision: second });
      expect((await upload(s.app)).status).toBe(status);
      expect(s.db.prepare('SELECT COUNT(*) AS n FROM checks').get()).toEqual({ n: 0 });
    }
  });

  it('the credit floor refuses new checks but still serves cached ones', async () => {
    let remaining = 400_000;
    const s = setup({ parser: spikeParser(), remaining: () => remaining });
    const first = await json(await upload(s.app));
    remaining = 10;
    s.clock.advance(6 * 60_000); // past the /key cache
    expect((await json(await upload(s.app, new Uint8Array([...PNG, 9])))).error).toBe('credit_floor');
    expect((await json(await upload(s.app))).id).toBe(first.id);
  });

  it('stores no image bytes, only the SHA-256', async () => {
    const { app, db } = setup({ parser: spikeParser() });
    await upload(app);
    const row = db.prepare('SELECT * FROM checks').get() as Record<string, unknown>;
    expect(row.image_sha256).toBe(sha(PNG));
    expect(Object.values(row).some((v) => v instanceof Buffer)).toBe(false);
  });
});

describe('upload validation', () => {
  it('400 without a multipart image field', async () => {
    const { app } = setup();
    expect((await app.request('/v1/checks', { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } })).status).toBe(400);
    const fd = new FormData();
    fd.append('file', new File([PNG], 'a.png'));
    expect((await app.request('/v1/checks', { method: 'POST', body: fd })).status).toBe(400);
  });

  it('415 for bytes that are not PNG, JPEG or WebP, whatever the declared type', async () => {
    expect((await upload(setup().app, new TextEncoder().encode('GIF89a....'), 'a.png', 'image/png')).status).toBe(415);
  });

  it('413 above 8 MB, with or without a content-length', async () => {
    const big = new Uint8Array(8 * 1024 * 1024 + 70 * 1024);
    big.set(PNG);
    expect((await upload(setup().app, big)).status).toBe(413);
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(big);
        c.close();
      },
    });
    const res = await setup().app.request('/v1/checks', { method: 'POST', body: stream, headers: { 'content-type': 'multipart/form-data; boundary=x' }, duplex: 'half' } as RequestInit);
    expect(res.status).toBe(413);
  });

  it('imageKind by the full magic bytes', () => {
    expect(imageKind(PNG)).toBe('png');
    expect(imageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBeNull();
    expect(imageKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(imageKind(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(imageKind(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('bundle hashing (RFC 8785)', () => {
  it('matches a hand-written canonical form and its SHA-256', () => {
    const value = { b: 2, a: [1, { d: 4, c: 3 }], e: 'é', f: 1e30, g: 0.000001, h: 1e-7, i: -0 };
    const expected = '{"a":[1,{"c":3,"d":4}],"b":2,"e":"é","f":1e+30,"g":0.000001,"h":1e-7,"i":0}';
    expect(canonicalJson(value)).toBe(expected);
    expect(bundleHash(value)).toBe(createHash('sha256').update(expected, 'utf8').digest('hex'));
  });

  it('refuses non-finite numbers and undefined', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/not finite/);
    expect(() => canonicalJson({ a: undefined })).toThrow(/undefined/);
  });
});

describe('constraintsFrom', () => {
  it('uses only fields read by both passes in agreement; market cap is not used without a known fixed supply', () => {
    const x = spikeParser().parse({ text: '', words: [], width: null, height: null }, null);
    x.market_cap_usd = field('$1.2M', 'level');
    x.change_h1 = { ...x.change_h1, status: 'unreadable' };
    x.price_usd = field('$2.000', 'level', 'pass2_unreadable');
    const { constraints, usable } = constraintsFrom(x);
    expect(usable).toBe(1);
    expect(Object.keys(constraints.changes)).toEqual(['m5']);
    expect(constraints.level).toBeUndefined();
  });
});

describe('T20 hardening', () => {
  const send = (app: ReturnType<typeof setup>['app'], xff?: string) => {
    const fd = new FormData();
    fd.append('image', new File([PNG], 'a.png'));
    return app.request('/v1/checks', { method: 'POST', body: fd, headers: xff ? { 'x-forwarded-for': xff } : {} });
  };

  it('20 checks per client per 10 minutes, exact Retry-After, a 429 makes no OCR or data calls; the window slides', async () => {
    let ocrCalls = 0;
    const counting: Vision = { annotate: async () => { ocrCalls++; return ocrWith('nothing').annotate(new Uint8Array()); } };
    const s = setup({ vision: counting });
    for (let i = 0; i < 20; i++) expect((await send(s.app, '203.0.113.9')).status).toBe(200);
    const before = { ocr: ocrCalls, data: s.ff.requests.length };
    const blocked = await send(s.app, '203.0.113.9');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('600');
    expect(await blocked.json()).toMatchObject({ error: 'rate_limited' });
    expect({ ocr: ocrCalls, data: s.ff.requests.length }).toEqual(before);
    s.clock.advance(600_000);
    expect((await send(s.app, '203.0.113.9')).status).toBe(200);
  });

  it('a forged first X-Forwarded-For hop does not escape the limit; the proxy-appended hop is the client', async () => {
    const s = setup();
    for (let i = 0; i < 20; i++) expect((await send(s.app, `10.9.${i}.1, 203.0.113.9`)).status).toBe(200);
    expect((await send(s.app, '10.9.99.1, 203.0.113.9')).status).toBe(429);
    expect((await send(s.app, '10.9.99.1, 198.51.100.7')).status).toBe(200);
  });

  it('clientIp: trusted hops from the right, socket fallback, IPv6 grouped by /64', async () => {
    const { clientIp } = await import('../src/server.ts');
    expect(clientIp(' 1.1.1.1 , 2.2.2.2 ', undefined, 1)).toBe('2.2.2.2');
    expect(clientIp('1.1.1.1, 2.2.2.2, 3.3.3.3', undefined, 2)).toBe('2.2.2.2');
    expect(clientIp(undefined, '::ffff:192.0.2.5', 1)).toBe('192.0.2.5');
    expect(clientIp(undefined, undefined, 1)).toBe('unknown');
    expect(clientIp('2001:db8:1:2:aaaa::1', undefined, 1)).toBe(clientIp('2001:db8:1:2:bbbb::9', undefined, 1));
    expect(clientIp('2001:db8:1:2::1', undefined, 1)).not.toBe(clientIp('2001:db8:1:3::1', undefined, 1));
  });

  it('RateLimiter memory is bounded: idle keys are swept once per window, and the oldest key goes beyond the cap', async () => {
    const { RateLimiter } = await import('../src/server.ts');
    const l = new RateLimiter(2, 1000, 3);
    for (const k of ['a', 'b', 'c', 'd']) l.take(k, 0);
    expect(l.size).toBe(3); // 'a' evicted
    l.take('e', 1000); // sweep: a–d are idle
    expect(l.size).toBe(1);
  });

  it('server time comes with results and service errors, never inside the bundle or the stored result', async () => {
    const slow: Vision = { annotate: async () => ocrWith('TESTSRC PRICE').annotate(new Uint8Array()) };
    const s = setup({ parser: spikeParser(), vision: slow });
    const r = await json(await upload(s.app));
    expect(typeof r.server_ms).toBe('number');
    expect(r.bundle.server_ms).toBeUndefined();
    expect(sha(canonicalJson(r.bundle))).toBe(r.bundle_hash);
    expect((await json(await s.app.request(`/v1/checks/${r.id}`))).server_ms).toBeUndefined();
    const down: Vision = { annotate: async () => { throw new OcrUnavailableError('engine'); } };
    expect(typeof (await json(await upload(setup({ parser: spikeParser(), vision: down }).app))).server_ms).toBe('number');
  });

  it('an image over the OCR pixel cap answers 413 too_large, not cached', async () => {
    const big: Vision = { annotate: async () => { throw new OcrUnavailableError('too_large'); } };
    const { app } = setup({ parser: spikeParser(), vision: big });
    const res = await upload(app);
    expect(res.status).toBe(413);
    expect(await json(res)).toMatchObject({ error: 'too_large', message: 'Images up to 8 MB and 10 megapixels.' });
  });

  it('a file OCR cannot decode answers 422 unreadable_image, not cached', async () => {
    const bad: Vision = { annotate: async () => { throw new OcrUnavailableError('bad_image'); } };
    const s = setup({ parser: spikeParser(), vision: bad });
    const res = await upload(s.app);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: 'unreadable_image', message: 'This file could not be read as an image.' });
    expect(s.db.prepare('SELECT COUNT(*) AS n FROM checks').get()).toEqual({ n: 0 });
  });

  it('/health/deep is limited to 60 per client per hour', async () => {
    const s = setup();
    for (let i = 0; i < 60; i++) await s.app.request('/health/deep', { headers: { 'x-forwarded-for': '203.0.113.9' } });
    expect((await s.app.request('/health/deep', { headers: { 'x-forwarded-for': '203.0.113.9' } })).status).toBe(429);
  });

  it('unexpected errors answer a generic 500 and log only the error name', async () => {
    const boom: SourceParser = { ...spikeParser(), parse: () => { throw new Error('WALLET BALANCE 123'); } };
    const logged: string[] = [];
    const original = console.error;
    console.error = (...a: unknown[]) => { logged.push(a.map(String).join(' ')); };
    try {
      const res = await upload(setup({ parser: boom }).app);
      expect(res.status).toBe(500);
      expect(await res.text()).not.toContain('WALLET');
    } finally {
      console.error = original;
    }
    expect(logged.join('\n')).not.toContain('WALLET');
    expect(logged).toEqual(['unhandled Error']);
  });

  it("a deadline mid-matching is CAN'T DATE data_timeout, and mid-AFTER keeps DATED with after_error; neither is cached", async () => {
    // The fake transport takes 31 s and then fails, so the check's 30 s deadline passes mid-call.
    const stalling = (path: string) => {
      const ref: { clock?: ReturnType<typeof manualClock> } = {};
      const s = setup({ parser: spikeParser(), route: (u) => {
        if (!u.pathname.includes(path)) return undefined;
        ref.clock!.advance(31_000);
        return { status: 0, fail: true };
      } });
      ref.clock = s.clock;
      return s;
    };
    const m = stalling('/ohlcv/hour');
    expect(await json(await upload(m.app))).toMatchObject({ state: 'CANT_DATE', reason: 'data_timeout' });
    expect(m.db.prepare('SELECT COUNT(*) AS n FROM checks').get()).toEqual({ n: 0 });
    const a = stalling('/pools/multi/');
    const r = await json(await upload(a.app));
    expect(r.state).toBe('DATED');
    expect(r.bundle.after_error).toBe('data_timeout');
    expect(a.db.prepare('SELECT COUNT(*) AS n FROM checks').get()).toEqual({ n: 0 });
  });
});

describe('GET /v1/samples (B4): the saved sample results with their bundles', () => {
  it('serves the named stored results in the configured order, skipping ids not stored, with no data call', async () => {
    const { app, ff } = setup({ parser: spikeParser(), sampleIds: ['chk-2', 'chk-missing', 'chk-1'] });
    const first = await json(await upload(app));
    const second = await json(await upload(app, new Uint8Array([...PNG, 9])));
    expect([first.id, second.id]).toEqual(['chk-1', 'chk-2']);
    const before = dataCalls(ff);
    const res = await app.request('/v1/samples');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('max-age');
    const body = await json(res);
    expect(body.samples.map((s: { id: string }) => s.id)).toEqual(['chk-2', 'chk-1']);
    expect(body.samples[1]).toEqual(await json(await app.request('/v1/checks/chk-1')));
    expect(body.samples[1]).toMatchObject({ state: first.state, bundle_hash: first.bundle_hash, cached: true });
    expect(sha(canonicalJson(body.samples[1].bundle))).toBe(first.bundle_hash);
    expect(dataCalls(ff)).toBe(before);
  });

  it('PLACEHOLDER(T25): with no sample ids configured the list is empty, never made up', async () => {
    const { app } = setup({});
    expect(await json(await app.request('/v1/samples'))).toEqual({ samples: [] });
  });
});

describe('TEST_DATA_TIMEOUT (E Reliability: "a short-timeout test flag gives CAN\'T DATE, data timeout")', () => {
  it('a check that dates without the flag ends CAN\'T DATE "data_timeout" with it, is not stored, and /health shows the flag', async () => {
    const plain = setup({ parser: spikeParser() });
    expect(await json(await upload(plain.app))).toMatchObject({ state: 'DATED' });
    expect(await json(await plain.app.request('/health'))).not.toHaveProperty('test_flags');

    const { app, ff } = setup({ parser: spikeParser(), testDataTimeout: true });
    const r = await json(await upload(app));
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'data_timeout', cached: false });
    expect(dataCalls(ff)).toBe(0);
    expect((await app.request(`/v1/checks/${r.id}`)).status).toBe(404);
    expect(await json(await app.request('/health'))).toMatchObject({ test_flags: { data_timeout: true } });
  });

  it('also with warm CoinGecko caches and an image already stored as DATED in the same database', async () => {
    const plain = setup({ parser: spikeParser() });
    expect(await json(await upload(plain.app))).toMatchObject({ state: 'DATED' }); // warms the caches, stores the result
    // The same database and CoinGecko client (its caches), now with the flag on.
    const flagged = createApp({
      commit: 'c',
      methodTag: 'method-test',
      method: loadMethodConfig(),
      db: plain.db,
      dbPath: ':memory:',
      cg: plain.cg, // its live cache is warm too
      now: plain.clock.now,
      solana: null,
      check: { vision: ocrWith('TESTSRC PRICE'), cropper: sameBytes, parsers: [spikeParser()], method: { ...loadMethodConfig().config, epsilon_level: 0.001 }, creditFloor: 50_000, testDataTimeout: true, newId: () => 'chk-flag' },
    });
    const before = dataCalls(plain.ff);
    expect(await json(await upload(flagged))).toMatchObject({ state: 'CANT_DATE', reason: 'data_timeout', cached: false });
    expect(await json(await upload(flagged, new Uint8Array([...PNG, 7])))).toMatchObject({ state: 'CANT_DATE', reason: 'data_timeout' }); // a new image of the same pool, caches warm
    expect(dataCalls(plain.ff)).toBe(before);
  });
});

describe('asynchronous checks: POST with Prefer: respond-async, then poll GET /v1/checks/{id} (builder, Dec 11)', () => {
  function uploadAsync(app: ReturnType<typeof setup>['app'], bytes: Uint8Array = PNG) {
    const fd = new FormData();
    fd.append('image', new File([bytes], 'x.png', { type: 'image/png' }));
    return app.request('/v1/checks', { method: 'POST', body: fd, headers: { Prefer: 'respond-async' } });
  }
  const poll = async (app: ReturnType<typeof setup>['app'], id: string) => json(await app.request(`/v1/checks/${id}`));
  async function untilDone(app: ReturnType<typeof setup>['app'], id: string, seen: string[] = []) {
    for (let i = 0; i < 500; i++) {
      const r = await poll(app, id);
      if (r.status !== 'running') return r;
      if (seen[seen.length - 1] !== r.stage) seen.push(r.stage);
      await new Promise((res) => setTimeout(res, 1));
    }
    throw new Error('check never finished');
  }

  it('202 with an id and the first stage at once; polling ends with the same result as a synchronous check', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const vision: Vision = { annotate: async () => (await gate, { text: 'TESTSRC PRICE', words: [], width: null, height: null }) };
    const { app } = setup({ parser: spikeParser(), vision });
    const res = await uploadAsync(app);
    expect(res.status).toBe(202);
    const started = await json(res);
    expect(started).toEqual({ id: expect.stringMatching(/^j_/), status: 'running', stage: 'reading', detail: {} });
    expect(res.headers.get('Location')).toBe(`/v1/checks/${started.id}`);
    expect(res.headers.get('Preference-Applied')).toBe('respond-async');
    expect(await poll(app, started.id)).toEqual({ id: started.id, status: 'running', stage: 'reading', detail: {} });
    release();
    const seen: string[] = ['reading'];
    const done = await untilDone(app, started.id, seen);
    expect(Object.keys(done).sort()).toEqual(['id', 'result', 'status']); // no stale stage once done
    expect(done).toMatchObject({ status: 'done', result: { state: 'DATED' } });
    expect(typeof done.result.bundle_hash).toBe('string');
    expect(typeof done.result.server_ms).toBe('number');
    // The result keeps its own (stored) id, which outlives the job.
    expect(await json(await app.request(`/v1/checks/${done.result.id}`))).toMatchObject({ id: done.result.id, state: 'DATED', cached: true });
    // Stages come from the pipeline in order; fast stages may be passed between two polls.
    const order = ['reading', 'finding_pool', 'matching', 'measuring_after'];
    expect(seen.map((s) => order.indexOf(s))).toEqual([...seen.map((s) => order.indexOf(s))].sort((a, b) => a - b));
    expect(seen.every((s) => order.includes(s))).toBe(true);

    const sync = await json(await upload(setup({ parser: spikeParser() }).app));
    expect(done.result.state).toBe(sync.state);
    expect(done.result.windows).toEqual(sync.windows);
  });

  it('a check that stops early reports done with its CANT_DATE result; a refused one reports the error with its HTTP status', async () => {
    const few = setup({ parser: testParser({ price: '$2.000', m5: '+100.0%' }) });
    const a = await json(await uploadAsync(few.app));
    expect(await untilDone(few.app, a.id)).toMatchObject({ status: 'done', result: { state: 'CANT_DATE', reason: 'too_few_readable_numbers' } });

    const down = setup({ parser: spikeParser(), vision: null });
    const b = await json(await uploadAsync(down.app));
    const err = await untilDone(down.app, b.id);
    expect(Object.keys(err).sort()).toEqual(['error', 'http_status', 'id', 'message', 'server_ms', 'status']);
    expect(err).toMatchObject({ status: 'error', error: 'ocr_unavailable', http_status: 503, message: expect.stringMatching(/Text recognition is unavailable/) });
  });

  it('upload checks (type, rate limit) still answer the POST directly; unknown ids are 404, lost job ids 410', async () => {
    const { app } = setup({ parser: spikeParser() });
    const fd = new FormData();
    fd.append('image', new File([new Uint8Array([1, 2, 3])], 'x.png', { type: 'image/png' }));
    expect((await app.request('/v1/checks', { method: 'POST', body: fd, headers: { Prefer: 'respond-async' } })).status).toBe(415);
    expect((await app.request('/v1/checks/nope')).status).toBe(404);
    const lost = await app.request('/v1/checks/j_00000000-0000-0000-0000-000000000000');
    expect(lost.status).toBe(410);
    expect(await json(lost)).toMatchObject({ error: 'check_lost' });

    const limited = setup({ parser: spikeParser() });
    let last: Response | undefined;
    for (let i = 0; i < 30 && last?.status !== 429; i++) last = await uploadAsync(limited.app, new Uint8Array([...PNG, i]));
    expect(last!.status).toBe(429);
    expect(last!.headers.get('Retry-After')).toMatch(/^\d+$/);
  });

  it('a finished job is readable for 10 minutes, then answers 410 check_lost', async () => {
    const { app, clock } = setup({ parser: spikeParser() });
    const id = (await json(await uploadAsync(app))).id;
    await untilDone(app, id);
    clock.advance(10 * 60_000);
    expect((await poll(app, id)).status).toBe('done');
    clock.advance(1);
    expect((await app.request(`/v1/checks/${id}`)).status).toBe(410);
  });

  it("a check that joins an identical running check reports that check's current and later stages", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const vision: Vision = { annotate: async () => (await gate, { text: 'TESTSRC PRICE', words: [], width: null, height: null }) };
    const { app } = setup({ parser: spikeParser(), vision });
    const first = (await json(await uploadAsync(app))).id;
    const second = (await json(await uploadAsync(app))).id;
    expect(await poll(app, second)).toMatchObject({ status: 'running', stage: 'reading' });
    release();
    const [a, b] = await Promise.all([untilDone(app, first), untilDone(app, second)]);
    expect(a.result.id).toBe(b.result.id);
    expect(b.result.cached).toBe(true);
  });

  it('an unexpected error ends the job as a generic internal error, logging the error name only', async () => {
    const boom: SourceParser = { ...spikeParser(), parse: () => { throw new Error('WALLET BALANCE 123'); } };
    const logged: string[] = [];
    const original = console.error;
    console.error = (...a: unknown[]) => { logged.push(a.map(String).join(' ')); };
    let done;
    try {
      const { app } = setup({ parser: boom });
      done = await untilDone(app, (await json(await uploadAsync(app))).id);
    } finally {
      console.error = original;
    }
    expect(done).toMatchObject({ status: 'error', error: 'server_error', http_status: 500 }); // the same code as the synchronous 500
    expect(JSON.stringify(done)).not.toContain('WALLET');
    expect(logged).toEqual(['check failed: Error']);
  });

  it('a stored check is still served by the same GET, unchanged', async () => {
    const { app } = setup({ parser: spikeParser() });
    const r = await json(await upload(app));
    const again = await json(await app.request(`/v1/checks/${r.id}`));
    expect(again).toMatchObject({ id: r.id, state: 'DATED', cached: true });
    expect(again.status).toBeUndefined();
  });
});

describe('pipeline stages (onStage), in the real order', () => {
  /** runCheck with setup()'s dependencies, collecting the stages it reports. */
  async function stages(parser: SourceParser | null, extra: Partial<Parameters<typeof runCheck>[1]> = {}, route?: SetupOpts['route']) {
    const { db, cg } = setup({ ...(parser ? { parser } : {}), ...(route ? { route } : {}) });
    const method = loadMethodConfig();
    const seen: CheckStage[] = [];
    let outcome: unknown;
    try {
      outcome = await runCheck(PNG, {
        db, cg, vision: ocrWith('TESTSRC PRICE'), cropper: sameBytes, parsers: parser ? [parser] : [],
        method: { ...method.config, epsilon_level: 0.001 }, methodVersion: 'm', creditFloor: 0, now: () => NOW_MS,
        onStage: (s) => seen.push(s), ...extra,
      });
    } catch (e) {
      outcome = e;
    }
    return { seen, outcome };
  }

  it('stage details are real values from the pipeline: read regions (coordinates only) and the pool count', async () => {
    const { db, cg } = setup({ parser: spikeParser() });
    const method = loadMethodConfig();
    const details: Array<[CheckStage, Record<string, unknown>]> = [];
    await runCheck(PNG, {
      db, cg, vision: ocrWith('TESTSRC PRICE'), cropper: sameBytes, parsers: [spikeParser()],
      method: { ...method.config, epsilon_level: 0.001 }, methodVersion: 'm', creditFloor: 0, now: () => NOW_MS,
      onStage: (s, d) => details.push([s, { ...d }]),
    });
    const at = (s: CheckStage) => details.find(([x]) => x === s)![1];
    expect(at('reading')).toEqual({});
    expect(at('finding_pool')).toHaveProperty('regions'); // the test parser gives no boxes: an empty list
    // Counts only: the pools sharing the ticker, and those kept for matching. Never the ticker itself.
    expect(at('matching')).toMatchObject({ named: 1, pools: 1 });
    expect(at('matching')).not.toHaveProperty('ticker');
    expect(JSON.stringify(details)).not.toMatch(/\$2\.000|100\.0%|TEST/); // never the screenshot's text
  });

  it('DATED: reading, finding the pool, matching, measuring after', async () => {
    const r = await stages(spikeParser());
    expect((r.outcome as { state: string }).state).toBe('DATED');
    expect(r.seen).toEqual(['reading', 'finding_pool', 'matching', 'measuring_after']);
  });

  it('stops where the check stops', async () => {
    expect((await stages(testParser({ price: '$2.000', m5: '+100.0%' }))).seen).toEqual(['reading']); // too_few_readable_numbers
    expect((await stages(null)).seen).toEqual(['reading']); // unsupported_source
    const none = await stages(spikeParser(), {}, (u) => (u.pathname.endsWith('/search/pools') ? { status: 200, body: { data: [], included: [] } } : undefined));
    expect(none.seen).toEqual(['reading', 'finding_pool']); // no_pools_for_ticker
    const flat = await stages(testParser({ price: '$9.000', m5: '+100.0%', h1: '+100.0%' }));
    expect((flat.outcome as { state: string }).state).toBe('CANT_DATE');
    expect(flat.seen).toEqual(['reading', 'finding_pool', 'matching']); // no AFTER without DATED
  });
});

describe('quiet minutes after the last trade (CoinGecko anchors series at the last trade; Dec 11 regression)', () => {
  const anchoredSetup = (resumeAt: number | null) => {
    const route = cgRoute(quietMarket(resumeAt), 'TOK', true);
    return setup({ parser: spikeParser(), route: (u) => route(u) });
  };

  it('a capture inside a quiet stretch is DATED when the pool traded again later (was incomplete_record)', async () => {
    const { app } = anchoredSetup(SPIKE + 100);
    const r = await json(await upload(app));
    expect(r).toMatchObject({ state: 'DATED', reason: null });
    expect(r.windows[0]).toMatchObject({ start: new Date((DAY0 + SPIKE * 60) * 1000).toISOString(), incomplete: false });
  });

  it('with no later trade (stopped, or indexing stalled) the quiet minutes stay unknown: never DATED, never no_match', async () => {
    const { app } = anchoredSetup(null);
    const r = await json(await upload(app));
    // The hours after the spike on Dec 6 have no record (no trade indexed after it): more unknown
    // hours than the cap, so CAN'T DATE incomplete_record. Never a stale-price DATED, never
    // no_match (the record does not contradict the screenshot; it is missing).
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'incomplete_record' });
  });
});
