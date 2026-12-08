import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bundleHash, canonicalJson } from '../src/bundle.ts';
import { constraintsFrom } from '../src/check.ts';
import { createCoinGecko, type Candle } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { DeadlineExceededError } from '../src/errors.ts';
import { parsePrinted } from '../src/intervals.ts';
import { OcrUnavailableError, parseVisionResponse, unavailableCropper, type Cropper, type OcrResult, type Vision } from '../src/ocr.ts';
import { createApp, imageKind } from '../src/server.ts';
import { ABSENT_NUMBER, ABSENT_TEXT, type Extraction, type NumberField, type SourceParser } from '../src/sources/types.ts';
import { fakeFetch, manualClock, memDb, ohlcvBody, type FakeReply } from './helpers.ts';
import { aggregate } from './synthetic.ts';

const KEY = 'cg-secret-7f3a9c';
const DAY0 = Date.UTC(2026, 11, 5) / 1000;
const NOW_MS = Date.UTC(2026, 11, 8, 0, 0, 0);
const SPIKE = 2000; // minute index of the spike: price 2 for 3 minutes, 1 elsewhere
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

// ---- a synthetic market served like CoinGecko ------------------------------------------

function market(spikes: number[]) {
  const minute: Candle[] = [];
  for (let i = 0; i < 3 * 1440; i++) {
    const p = spikes.some((s) => i >= s && i < s + 3) ? 2 : 1;
    minute.push({ t: DAY0 + i * 60, o: p, h: p, l: p, c: p, v: 1 });
  }
  return { minute, hour: aggregate(minute, 3600), day: aggregate(minute, 86_400) };
}

const search = {
  data: [
    {
      id: 'solana_POOL',
      attributes: { address: 'POOL', name: 'TEST / SOL', reserve_in_usd: '1000', pool_created_at: '2026-12-05T00:00:00Z' },
      relationships: { base_token: { data: { id: 'solana_TOK' } }, quote_token: { data: { id: 'solana_SOL' } }, dex: { data: { id: 'orca' } } },
    },
  ],
  included: [
    { id: 'solana_TOK', type: 'token', attributes: { address: 'TOK', symbol: 'TEST' } },
    { id: 'solana_SOL', type: 'token', attributes: { address: 'SOL', symbol: 'SOL' } },
  ],
};

function cgRoute(m: ReturnType<typeof market>, base = 'TOK') {
  return (u: URL): FakeReply => {
    const p = u.pathname;
    if (p.endsWith('/key')) return { status: 200, body: { plan: 'Analyst', current_remaining_monthly_calls: 400_000 } };
    if (p.endsWith('/search/pools')) return { status: 200, body: search };
    if (p.includes('/pools/multi/')) return { status: 200, body: { data: [{ attributes: { address: 'POOL', base_token_price_usd: '1.5' } }] } };
    const tf = /ohlcv\/(day|hour|minute)$/.exec(p)?.[1] as 'day' | 'hour' | 'minute' | undefined;
    if (tf) {
      const before = u.searchParams.get('before_timestamp');
      const limit = Number(u.searchParams.get('limit'));
      const upTo = before === null ? m[tf] : m[tf].filter((c) => c.t <= Number(before));
      return { status: 200, body: ohlcvBody(upTo.slice(Math.max(0, upTo.length - limit)).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]), base) };
    }
    return { status: 404 };
  };
}

// ---- a test source parser (stands in for the T09 parser) -------------------------------

function field(raw: string, kind: 'level' | 'change', agreement: NumberField['pass_agreement'] = 'agree'): NumberField {
  const p = parsePrinted(raw, { kind })!;
  return { raw, value: p.value, interval: p.interval, decimals: p.decimals, notation: p.notation, box: null, pass_agreement: agreement, status: 'read' };
}

function testParser(printed: Partial<Record<'price' | 'm5' | 'h1', string>>, tickerStatus: 'read' | 'unreadable' = 'read'): SourceParser {
  return {
    id: 'testsrc',
    anchors: ['TESTSRC'],
    detect: (pass1) => pass1.text.includes('TESTSRC'),
    headerBox: () => ({ x0: 0, y0: 0, x1: 100, y1: 40 }),
    parse: (): Extraction => ({
      source: { id: 'testsrc', anchors_found: ['TESTSRC'] },
      ticker: { raw: 'TEST', value: 'TEST', box: null, status: tickerStatus },
      quote_symbol: ABSENT_TEXT,
      address_fragments: [],
      price_usd: printed.price ? field(printed.price, 'level') : ABSENT_NUMBER,
      market_cap_usd: ABSENT_NUMBER,
      change_m5: printed.m5 ? field(printed.m5, 'change') : ABSENT_NUMBER,
      change_h1: printed.h1 ? field(printed.h1, 'change') : ABSENT_NUMBER,
      change_h6: ABSENT_NUMBER,
      change_h24: ABSENT_NUMBER,
    }),
  };
}
const spikeParser = () => testParser({ price: '$2.000', m5: '+100.0%', h1: '+100.0%' });

const ocrWith = (text: string): Vision => ({ annotate: async () => parseVisionResponse({ responses: [{ fullTextAnnotation: { text, pages: [] } }] }) as OcrResult });
const sameBytes: Cropper = { cropAndScale: async (img, box) => ({ bytes: img, box }) };

interface SetupOpts {
  parser?: SourceParser;
  vision?: Vision | null;
  cropper?: Cropper;
  spikes?: number[];
  /** Route override: return a reply to replace the default for that URL. */
  route?: (u: URL) => FakeReply | undefined;
  remaining?: () => number;
}

function setup(o: SetupOpts = {}) {
  const clock = manualClock(NOW_MS);
  const db = memDb();
  const base = cgRoute(market(o.spikes ?? [SPIKE]));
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
    check: {
      vision: o.vision === undefined ? ocrWith('TESTSRC PRICE') : o.vision,
      cropper: o.cropper ?? sameBytes,
      parsers: o.parser ? [o.parser] : [],
      method: { ...method.config, epsilon_level: 0.001 },
      creditFloor: 50_000,
      newId: () => `chk-${++n}`,
    },
  });
  return { app, ff, db, clock };
}

function upload(app: ReturnType<typeof setup>['app'], bytes: Uint8Array = PNG, name = 'Screenshot_20261208-221530.png', type = 'image/png') {
  const fd = new FormData();
  fd.append('image', new File([bytes], name, { type }));
  return app.request('/v1/checks', { method: 'POST', body: fd });
}
const json = async (r: Response) => (await r.json()) as Record<string, any>;
const dataCalls = (ff: ReturnType<typeof setup>['ff']) => ff.requests.filter((q) => !q.url.pathname.endsWith('/key')).length;

describe('POST /v1/checks end to end', () => {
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
    expect(sha(canonicalJson(r.bundle))).toBe(r.bundle_hash);
    expect(r.calls).toBeLessThanOrEqual(60);
    expect(r.bundle.data_calls.length).toBe(r.calls);
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(ff.requests.every((q) => !q.url.toString().includes(KEY))).toBe(true);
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
  });
});

describe("CAN'T DATE and data failures (Q19)", () => {
  it('unsupported_source when no parser recognises the image (the state until T09), without data calls', async () => {
    const { app, ff } = setup();
    expect(await json(await upload(app))).toMatchObject({ state: 'CANT_DATE', reason: 'unsupported_source', windows: [] });
    expect(dataCalls(ff)).toBe(0);
  });

  it('too_few_readable_numbers below 3 fields read by both passes in agreement', async () => {
    const { app, ff } = setup({ parser: testParser({ price: '$2.000', m5: '+100.0%' }) });
    expect(await json(await upload(app))).toMatchObject({ state: 'CANT_DATE', reason: 'too_few_readable_numbers' });
    expect(ff.requests.some((q) => q.url.pathname.endsWith('/search/pools'))).toBe(false);
  });

  it('an unreadable ticker is not searched', async () => {
    const { app } = setup({ parser: testParser({ price: '$2.000', m5: '+100.0%', h1: '+100.0%' }, 'unreadable') });
    expect((await json(await upload(app))).reason).toBe('no_ticker');
  });

  it('a transient data failure is not cached and runs again next time', async () => {
    let fail = true;
    const { app } = setup({ parser: spikeParser(), route: (u) => (fail && u.pathname.endsWith('/ohlcv/day') ? { status: 500 } : undefined) });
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
    const failing: Vision = { annotate: async () => { throw new OcrUnavailableError('http'); } };
    expect((await upload(setup({ parser: spikeParser(), vision: failing }).app)).status).toBe(503);
    const slow: Vision = { annotate: async () => { throw new DeadlineExceededError(); } };
    const r = await upload(setup({ parser: spikeParser(), vision: slow }).app);
    expect(r.status).toBe(504);
    expect((await json(r)).error).toBe('data_timeout');
  });

  it("a second OCR pass lost to the deadline or an outage is 504/503, never a cached CAN'T DATE", async () => {
    for (const [err, status] of [[new DeadlineExceededError(), 504], [new OcrUnavailableError('http'), 503]] as const) {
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
