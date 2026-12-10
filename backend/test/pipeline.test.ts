/**
 * Full pipeline through POST /v1/checks with the real OCR client and parser framework:
 * tesseract-shaped output (synthetic) → createTesseractOcr (grayscale, numeric re-read) →
 * twoPassOcr with the real image cropper → spec-built parser → candidates → matching →
 * AFTER → evidence bundle.
 * The source is the fictional `testsrc`; CoinGecko is the synthetic market of market.ts.
 */
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/bundle.ts';
import { createCoinGecko } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { createTesseractOcr, imageCropper, type Box, type OcrResult, type Recognizer } from '../src/ocr.ts';
import { createApp } from '../src/server.ts';
import { PARSERS } from '../src/sources/index.ts';
import { makeParser } from '../src/sources/parser.ts';
import { fakeFetch, manualClock, memDb } from './helpers.ts';
import { retext, tesseractPage, within } from './layout.ts';
import { cgRoute, DAY0, market, SPIKE } from './market.ts';
import { screen, SPEC } from './testsrc.ts';

const NOW_MS = Date.UTC(2026, 11, 8, 0, 0, 0);
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

/** What the spike minute shows on the fictional source: price 2, up 100% over every horizon. */
const SPIKE_SCREEN = () => screen({ price: ['$2.000'], m5: '+100.0%', h1: '+100.0%', h6: '+100.0%', h24: '+100.0%' }, [], { pair: ['TEST', 'SOL'], fragment: null });

let PNG: Uint8Array;
beforeAll(async () => {
  PNG = new Uint8Array(await sharp({ create: { width: 1080, height: 2400, channels: 3, background: '#000' } }).png().toBuffer());
});

interface Opts {
  /** Pass 1 words; pass 2 is the header crop of `pass2` (default: the same screen). */
  pass1?: OcrResult;
  pass2?: OcrResult;
  registry?: 'testsrc' | 'production';
}

function setup(o: Opts = {}) {
  const clock = manualClock(NOW_MS);
  const db = memDb();
  const cgFetch = fakeFetch(cgRoute(market([SPIKE])));
  const cg = createCoinGecko({ apiKey: 'k', baseUrl: 'https://cg.test/api/v3', db, fetch: cgFetch.fetch, now: clock.now, sleep: clock.sleep });
  const pass1 = o.pass1 ?? SPIKE_SCREEN();
  const pass2 = o.pass2 ?? pass1;
  const crops: Box[] = [];
  // Page calls (no rectangle): the first is pass 1, the next ones the 3× header crop (unrestricted,
  // then whitelisted). A rectangle call (pass-2 single-word veto re-read) returns the crop's words inside it.
  let pages = 0;
  const recognizer: Recognizer = {
    async recognize(_png, o) {
      const crop = crops.at(-1);
      if (!o.rectangle) {
        pages++;
        return pages === 1 ? tesseractPage(pass1.words) : tesseractPage(within(pass2, crop!).words, { scale: 3, origin: { x: crop!.x0, y: crop!.y0 } });
      }
      const r = o.rectangle;
      const inCrop = within(pass2, { x0: crop!.x0 + r.x0 / 3, y0: crop!.y0 + r.y0 / 3, x1: crop!.x0 + r.x1 / 3, y1: crop!.y0 + r.y1 / 3 });
      return tesseractPage(inCrop.words, { scale: 3, origin: { x: crop!.x0, y: crop!.y0 } });
    },
  };
  const vision = createTesseractOcr({ recognizer, now: clock.now });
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
    check: {
      vision,
      cropper: {
        async cropAndScale(image, box, scale) {
          const r = await imageCropper.cropAndScale(image, box, scale);
          crops.push(r.box);
          return r;
        },
      },
      parsers: o.registry === 'production' ? PARSERS : [makeParser(SPEC)],
      method: { ...method.config, epsilon_level: 0.001 },
      creditFloor: 50_000,
      newId: () => `chk-${++n}`,
    },
  });
  const upload = async () => {
    const fd = new FormData();
    fd.append('image', new File([PNG], 'Screenshot_20261208-221530.png', { type: 'image/png' }));
    const res = await app.request('/v1/checks', { method: 'POST', body: fd });
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  const cgDataCalls = () => cgFetch.requests.filter((q) => !q.url.pathname.endsWith('/key')).length;
  return { upload, crops, ocrPages: () => pages, cgDataCalls };
}

describe('pipeline: screenshot → OCR → parse → candidates → match → AFTER → bundle', () => {
  it('DATED at the spike, with every number read by both passes and a bundle that re-hashes', async () => {
    const s = setup();
    const { status, body: r } = await s.upload();
    expect(status).toBe(200);
    expect(r).toMatchObject({ state: 'DATED', reason: null, source: 'testsrc', cached: false });
    expect(r.windows).toEqual([expect.objectContaining({ start: new Date((DAY0 + SPIKE * 60) * 1000).toISOString(), width_minutes: 3, token: 'TOK', pools: ['POOL'] })]);
    expect(r.windows[0].constraints_used).toBe(5);
    const x = r.bundle.extraction;
    expect(x.ticker).toMatchObject({ value: 'TEST', status: 'read' });
    for (const k of ['price_usd', 'change_m5', 'change_h1', 'change_h6', 'change_h24']) expect(x[k]).toMatchObject({ status: 'read', pass_agreement: 'agree' });
    expect(r.bundle.ocr.pass2).toBe('read');
    expect(r.bundle.ocr.header_box).toEqual(s.crops[0]);
    expect(r.bundle.after.then.price).toBe(2);
    expect(sha(canonicalJson(r.bundle))).toBe(r.bundle_hash);
    expect(s.ocrPages()).toBe(3); // pass 1, the crop, the crop with the numeric whitelist (veto)
    // the same image again: a cache hit, no OCR or data calls
    const before = s.cgDataCalls();
    const again = await s.upload();
    expect(again.body).toMatchObject({ id: r.id, cached: true, bundle_hash: r.bundle_hash });
    expect(s.ocrPages()).toBe(3);
    expect(s.cgDataCalls()).toBe(before);
  });

  it('numbers the second pass reads differently drop out; below three constraints it declines before any search', async () => {
    const p1 = SPIKE_SCREEN();
    let p2 = retext(p1, '$2.000', '$2.008');
    p2 = retext(p2, '+100.0%', '+108.0%');
    p2 = retext(p2, '+100.0%', '+180.0%');
    const s = setup({ pass1: p1, pass2: p2 });
    const { body: r } = await s.upload();
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'too_few_readable_numbers' });
    expect(r.bundle.extraction.price_usd).toMatchObject({ status: 'unreadable', pass_agreement: 'disagree' });
    expect(s.cgDataCalls()).toBe(0);
  });

  it('two numbers lost still leaves three: it dates on what both passes agree on', async () => {
    const p1 = SPIKE_SCREEN();
    const p2 = retext(retext(p1, '+100.0%', '+108.0%'), '+100.0%', '+180.0%');
    const { body: r } = await setup({ pass1: p1, pass2: p2 }).upload();
    expect(r.state).toBe('DATED');
    expect(r.windows[0].constraints_used).toBe(3);
  });

  it('an unreadable ticker ends as no_ticker without calling CoinGecko', async () => {
    const p1 = SPIKE_SCREEN();
    const s = setup({ pass1: p1, pass2: retext(p1, 'TEST', 'TE5T') });
    const { body: r } = await s.upload();
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'no_ticker' });
    expect(s.cgDataCalls()).toBe(0);
  });

  it('a screenshot without the source anchors is unsupported: one OCR pass, no crop', async () => {
    const p1 = { ...SPIKE_SCREEN(), words: SPIKE_SCREEN().words.filter((w) => w.text !== 'Txns') };
    const s = setup({ pass1: p1 });
    const { body: r } = await s.upload();
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'unsupported_source', source: null });
    expect(s.ocrPages()).toBe(1);
    expect(s.crops).toEqual([]);
  });

  it('the production registry holds DexScreener only and declines a screenshot from another layout', async () => {
    expect(PARSERS.map((p) => p.id)).toEqual(['dexscreener']);
    const { body: r } = await setup({ registry: 'production' }).upload();
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'unsupported_source' });
  });
});
