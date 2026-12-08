import { createVerify, generateKeyPairSync } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DeadlineExceededError } from '../src/errors.ts';
import {
  MAX_OCR_IMAGE_BYTES,
  OcrUnavailableError,
  VISION_URL,
  createVision,
  loadServiceAccount,
  mapFromCrop,
  parseVisionResponse,
  pngCropper,
  signAssertion,
  twoPassOcr,
  unavailableCropper,
  type OcrResult,
  type Vision,
} from '../src/ocr.ts';
import { cropScalePng, decodePng } from '../src/png.ts';
import { fakeFetch, manualClock, type FakeReply } from './helpers.ts';

// A throwaway key generated per test run; no real credentials are involved.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const sa = { client_email: 'ocr@test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };

const poly = (x0: number, y0: number, x1: number, y1: number) => ({ vertices: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
const word = (chars: string, x: number, y: number, brk?: string) => ({
  boundingBox: poly(x, y, x + chars.length * 10, y + 20),
  symbols: [...chars].map((ch, i) => ({
    text: ch,
    boundingBox: poly(x + i * 10, y, x + i * 10 + 10, y + 20),
    ...(brk && i === chars.length - 1 ? { property: { detectedBreak: { type: brk } } } : {}),
  })),
});
const visionBody = (blocks: Array<Array<ReturnType<typeof word>>>) => ({
  responses: [{ fullTextAnnotation: { text: 'PRICE $1.23', pages: [{ width: 1080, height: 2400, blocks: blocks.map((words) => ({ paragraphs: [{ words }] })) }] } }],
});

describe('parseVisionResponse', () => {
  it('reads words, symbol boxes, breaks and page size, in block order', () => {
    const r = parseVisionResponse(visionBody([[word('PRICE', 10, 5, 'SPACE')], [word('$1.23', 70, 5, 'EOL_SURE_SPACE'), word('%', 130, 5)]]));
    expect(r.words.map((w) => [w.text, w.breakAfter])).toEqual([['PRICE', 'space'], ['$1.23', 'line'], ['%', 'none']]);
    expect(r.words[1]!.box).toEqual({ x0: 70, y0: 5, x1: 120, y1: 25 });
    expect(r.words[1]!.symbols[2]).toEqual({ text: '.', box: { x0: 90, y0: 5, x1: 100, y1: 25 } });
    expect([r.width, r.height]).toEqual([1080, 2400]);
  });

  it('a missing x or y is 0; a word or symbol without a box is dropped, never placed', () => {
    const body = {
      responses: [{ fullTextAnnotation: { text: 'x', pages: [{ blocks: [{ paragraphs: [{ words: [
        { boundingBox: { vertices: [{ y: 5 }, { x: 10, y: 5 }, { x: 10, y: 9 }, {}] }, symbols: [{ text: 'a', boundingBox: { vertices: [{}, { x: 4 }] } }, { text: 'b' }] },
        { symbols: [{ text: 'c', boundingBox: poly(0, 0, 1, 1) }] },
      ] }] }] }] } }],
    };
    const r = parseVisionResponse(body);
    expect(r.words).toHaveLength(1);
    expect(r.words[0]!.box).toEqual({ x0: 0, y0: 0, x1: 10, y1: 9 });
    expect(r.words[0]!.symbols.map((s) => s.text)).toEqual(['a']);
  });

  it('empty image → no words; error entries and malformed bodies throw without quoting content', () => {
    expect(parseVisionResponse({ responses: [{}] }).words).toEqual([]);
    expect(() => parseVisionResponse({ responses: [{ error: { code: 7, message: 'WALLET BALANCE 123' } }] })).toThrow(/image error 7/);
    // INVALID_ARGUMENT means the file is not a decodable image (T20: 422 unreadable_image)
    expect(() => parseVisionResponse({ responses: [{ error: { code: 3, message: 'WALLET BALANCE 123' } }] })).toThrow(/^ocr bad_image$/);
    try {
      parseVisionResponse({ responses: 'WALLET BALANCE 123' });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain('WALLET');
    }
  });
});

describe('mapFromCrop', () => {
  it('maps word and symbol boxes from a 2× crop back to the image', () => {
    const r: OcrResult = { text: 'x', words: [{ text: 'x', box: { x0: 20, y0: 40, x1: 60, y1: 80 }, symbols: [{ text: 'x', box: { x0: 20, y0: 40, x1: 30, y1: 80 } }], breakAfter: 'none' }], width: null, height: null };
    const m = mapFromCrop(r, { x0: 100, y0: 200, x1: 300, y1: 260 }, 2);
    expect(m.words[0]!.box).toEqual({ x0: 110, y0: 220, x1: 130, y1: 240 });
    expect(m.words[0]!.symbols[0]!.box).toEqual({ x0: 110, y0: 220, x1: 115, y1: 240 });
  });
});

describe('service account', () => {
  it('signs an RS256 assertion for the Vision scope that verifies with the public key', () => {
    const jwt = signAssertion(sa, 1_800_000_000);
    const [h, c, s] = jwt.split('.');
    const v = createVerify('RSA-SHA256');
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(s!, 'base64url'))).toBe(true);
    expect(JSON.parse(Buffer.from(c!, 'base64url').toString())).toMatchObject({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-vision', aud: 'https://oauth2.googleapis.com/token', exp: 1_800_003_600 });
  });

  it('a malformed key file never quotes its contents', () => {
    expect(() => loadServiceAccount(new URL('./fixtures/search-blip.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))).toThrow(/^invalid service-account file$/);
  });
});

describe('Vision client', () => {
  type Reply = FakeReply;
  function setup(vision: Reply[], tokenReplies: Reply[] = [{ status: 200, body: { access_token: 'tok', expires_in: 3600 } }], key = sa) {
    const clock = manualClock();
    let v = 0;
    let t = 0;
    const ff = fakeFetch((u) => (u.hostname === 'oauth2.googleapis.com' ? tokenReplies[Math.min(t++, tokenReplies.length - 1)]! : vision[Math.min(v++, vision.length - 1)]!));
    const client = createVision({ serviceAccount: key, fetch: ff.fetch, now: clock.now, sleep: clock.sleep });
    const calls = (host: string) => ff.requests.filter((r) => r.url.hostname === host);
    return { ff, clock, client, vision: () => calls('vision.googleapis.com'), token: () => calls('oauth2.googleapis.com') };
  }
  const ok = { status: 200, body: visionBody([[word('PRICE', 0, 0)]]) };

  it('sends TEXT_DETECTION with the base64 image and a bearer token; the token request is a JWT bearer grant', async () => {
    const s = setup([ok]);
    await s.client.annotate(new Uint8Array([1, 2, 3]));
    const req = s.vision()[0]!;
    expect(req.url.toString()).toBe(VISION_URL);
    expect(req.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(req.body!)).toEqual({ requests: [{ image: { content: 'AQID' }, features: [{ type: 'TEXT_DETECTION' }] }] });
    const form = new URLSearchParams(s.token()[0]!.body!);
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [h, c, sig] = form.get('assertion')!.split('.');
    const v = createVerify('RSA-SHA256');
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig!, 'base64url'))).toBe(true);
  });

  it('caches the token, shares one token request between concurrent calls, and refreshes before expiry', async () => {
    const s = setup([ok]);
    await Promise.all([s.client.annotate(new Uint8Array([1])), s.client.annotate(new Uint8Array([1]))]);
    expect(s.token()).toHaveLength(1);
    s.clock.advance(3600_000 - 59_000);
    await s.client.annotate(new Uint8Array([1]));
    expect(s.token()).toHaveLength(2);
  });

  it('retries once on 5xx, 429 or a network error, then gives up', async () => {
    expect((await setup([{ status: 503 }, ok]).client.annotate(new Uint8Array([1]))).words).toHaveLength(1);
    expect((await setup([{ status: 429 }, ok]).client.annotate(new Uint8Array([1]))).words).toHaveLength(1);
    const b = setup([{ status: 0, fail: true }, { status: 500 }]);
    await expect(b.client.annotate(new Uint8Array([1]))).rejects.toBeInstanceOf(OcrUnavailableError);
    expect(b.vision()).toHaveLength(2);
  });

  it('a 401 drops the cached token and retries with a fresh one', async () => {
    const s = setup([{ status: 401 }, ok]);
    expect((await s.client.annotate(new Uint8Array([1]))).words).toHaveLength(1);
    expect(s.token()).toHaveLength(2);
  });

  it('retries a transient per-image error once; does not retry other 4xx', async () => {
    const transient = { status: 200, body: { responses: [{ error: { code: 14 } }] } };
    expect((await setup([transient, ok]).client.annotate(new Uint8Array([1]))).words).toHaveLength(1);
    const s = setup([{ status: 403 }]);
    await expect(s.client.annotate(new Uint8Array([1]))).rejects.toThrow(/403/);
    expect(s.vision()).toHaveLength(1);
  });

  it('token endpoint: retries 5xx, fails fast on 4xx and on an invalid key, never calling Vision', async () => {
    const a = setup([ok], [{ status: 503 }, { status: 200, body: { access_token: 'tok' } }]);
    expect((await a.client.annotate(new Uint8Array([1]))).words).toHaveLength(1);
    const b = setup([ok], [{ status: 400 }]);
    await expect(b.client.annotate(new Uint8Array([1]))).rejects.toThrow(/token endpoint 400/);
    expect(b.vision()).toHaveLength(0);
    const c = setup([ok], undefined, { ...sa, private_key: 'not a key' });
    await expect(c.client.annotate(new Uint8Array([1]))).rejects.toThrow(/service-account key invalid/);
    expect(c.token()).toHaveLength(0);
  });

  it('a malformed body is reported without its text', async () => {
    const s = setup([{ status: 200, body: 'WALLET BALANCE $12,345' }]);
    const err = await s.client.annotate(new Uint8Array([1])).catch((e: Error) => e);
    expect(err).toBeInstanceOf(OcrUnavailableError);
    expect((err as Error).message).not.toContain('WALLET');
  });

  it('refuses images whose base64 would exceed the request limit, and respects the deadline', async () => {
    const s = setup([ok]);
    await expect(s.client.annotate(new Uint8Array(MAX_OCR_IMAGE_BYTES + 1))).rejects.toThrow(/too_large/);
    await expect(s.client.annotate(new Uint8Array([1]), s.clock.now() - 1)).rejects.toBeInstanceOf(DeadlineExceededError);
    expect(s.vision()).toHaveLength(0);
  });
});

// ---- PNG crop ---------------------------------------------------------------------------

/** A PNG with the given RGBA pixels (filter type chosen per row to exercise unfiltering). */
function makePng(w: number, h: number, px: (x: number, y: number) => [number, number, number, number], filters = [0, 1, 2, 3, 4]): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, w);
  new DataView(ihdr.buffer).setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const stride = w * 4;
  const raw = new Uint8Array((stride + 1) * h);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const line = new Uint8Array(stride);
    for (let x = 0; x < w; x++) line.set(px(x, y), x * 4);
    const f = filters[y % filters.length]!;
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? line[i - 4]! : 0;
      const b = prev[i]!;
      const c = i >= 4 ? prev[i - 4]! : 0;
      const p = a + b - c;
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      raw[y * (stride + 1) + 1 + i] = (line[i]! - pred) & 0xff;
    }
    prev = line;
  }
  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())];
  return Uint8Array.from(parts.flatMap((p) => [...p]));
}

describe('PNG crop (Node built-ins only)', () => {
  const pixel = (x: number, y: number): [number, number, number, number] => [(x * 7 + y) & 255, (x * 3 + y * 5) & 255, (x ^ y) & 255, 255];

  it('crops and doubles exactly: every output pixel equals its source pixel (all five filter types)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 24 }), fc.integer({ min: 1, max: 24 }), fc.nat(), fc.nat(), fc.nat(), fc.nat(), (w, h, a, b, c, d) => {
        const png = makePng(w, h, pixel);
        const x0 = a % w, y0 = b % h;
        const x1 = x0 + 1 + (c % (w - x0)), y1 = y0 + 1 + (d % (h - y0));
        const r = cropScalePng(png, { x0, y0, x1, y1 }, 2)!;
        const out = decodePng(r.bytes)!;
        if (out.width !== (x1 - x0) * 2 || out.height !== (y1 - y0) * 2) return false;
        for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
          const got = [...out.rows[y]!.subarray(x * 4, x * 4 + 4)];
          if (got.join() !== pixel(x0 + (x >> 1), y0 + (y >> 1)).join()) return false;
        }
        return true;
      }),
      { numRuns: 200 },
    );
  });

  it('clamps fractional and out-of-range boxes and reports the box actually used', () => {
    const r = cropScalePng(makePng(10, 8, pixel), { x0: -3.5, y0: 2.4, x1: 7.2, y1: 99 }, 2)!;
    expect(r.box).toEqual({ x0: 0, y0: 2, x1: 8, y1: 8 });
  });

  it('refuses images above 25 MP before inflating anything', () => {
    const huge = makePng(1, 1, pixel);
    // Rewrite IHDR to claim 6000 × 5000 (30 MP); the tiny IDAT is never inflated.
    new DataView(huge.buffer).setUint32(16, 6000);
    new DataView(huge.buffer).setUint32(20, 5000);
    expect(cropScalePng(huge, { x0: 0, y0: 0, x1: 10, y1: 10 }, 2)).toBeNull();
    expect(decodePng(huge)).toBeNull();
  });

  it('refuses non-PNG, empty boxes and corrupted data instead of guessing', () => {
    expect(cropScalePng(new Uint8Array([0xff, 0xd8, 0xff]), { x0: 0, y0: 0, x1: 1, y1: 1 }, 2)).toBeNull();
    expect(cropScalePng(makePng(4, 4, pixel), { x0: 3, y0: 3, x1: 3, y1: 9 }, 2)).toBeNull();
    const bad = makePng(4, 4, pixel);
    bad[bad.length - 20] = bad[bad.length - 20]! ^ 0xff; // inside IDAT
    expect(cropScalePng(bad, { x0: 0, y0: 0, x1: 4, y1: 4 }, 2)).toBeNull();
  });
});

describe('twoPassOcr', () => {
  const read = (text: string): OcrResult => ({ text, words: [{ text, box: { x0: 20, y0: 10, x1: 40, y1: 20 }, symbols: [], breakAfter: 'none' }], width: null, height: null });
  const vision: Vision = { annotate: async (img) => (img[0] === 0x89 && img.length < 100 ? read('pass1') : read('pass2')) };

  it('pass 2 reads a real 2× PNG crop and maps back through the box actually used', async () => {
    const png = makePng(40, 30, () => [0, 0, 0, 255]);
    const seen: number[] = [];
    const v: Vision = { annotate: async (img) => { seen.push(decodePng(img)?.width ?? -1); return read(seen.length === 1 ? 'pass1' : 'pass2'); } };
    const r = await twoPassOcr(png, v, pngCropper, () => ({ x0: 10.5, y0: 5, x1: 30, y1: 15 }));
    expect(seen).toEqual([40, 40]); // pass 1: 40 px wide; pass 2: (30 − 10) × 2 = 40 px wide
    expect(r.pass2Status).toBe('read');
    expect(r.headerBox).toEqual({ x0: 10, y0: 5, x1: 30, y1: 15 });
    expect(r.pass2!.words[0]!.box).toEqual({ x0: 20, y0: 10, x1: 30, y1: 15 });
  });

  it('missing pass 2 is a status code, never fabricated', async () => {
    const png = new Uint8Array([0x89, 1]);
    expect(await twoPassOcr(png, vision, unavailableCropper, () => ({ x0: 0, y0: 0, x1: 1, y1: 1 }))).toMatchObject({ pass2: null, pass2Status: 'crop_unavailable' });
    expect(await twoPassOcr(png, vision, unavailableCropper, () => null)).toMatchObject({ pass2: null, pass2Status: 'no_header' });
    const failing: Vision = { annotate: async (_i, d) => { if (d === 1) throw new DeadlineExceededError(); return read('p'); } };
    const ok = { cropAndScale: async (i: Uint8Array, box: { x0: number; y0: number; x1: number; y1: number }) => ({ bytes: i, box }) };
    let n = 0;
    const second: Vision = { annotate: async () => { if (n++ === 1) throw new OcrUnavailableError('http'); return read('p'); } };
    expect((await twoPassOcr(png, second, ok, () => ({ x0: 0, y0: 0, x1: 1, y1: 1 }))).pass2Status).toBe('ocr_unavailable');
    await expect(twoPassOcr(png, failing, ok, () => null, 1)).rejects.toBeInstanceOf(DeadlineExceededError); // pass 1 failures throw
  });
});
