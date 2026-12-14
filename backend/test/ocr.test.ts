import { deflateSync, crc32 } from 'node:zlib';
import fc from 'fast-check';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { DeadlineExceededError } from '../src/errors.ts';
import {
  HEADER_SCALE,
  headerScale,
  MAX_OCR_IMAGE_BYTES,
  OCR_MAX_PIXELS,
  MAX_REREADS,
  NUMERIC_WHITELIST,
  OcrUnavailableError,
  SHARP_EXPECTED,
  TESSDATA_DIR,
  assertSharpPinned,
  assertTessdataPinned,
  createTesseractOcr,
  fromTesseract,
  imageCropper,
  mapFromCrop,
  pngCropper,
  sharpCropper,
  sharpInfo,
  twoPassOcr,
  unavailableCropper,
  VALUE_SHAPED,
  type OcrResult,
  type RecognizeOptions,
  type Recognizer,
  type Vision,
} from '../src/ocr.ts';
import { cropScalePng, decodePng } from '../src/png.ts';
import { groupWords } from '../src/sources/parser.ts';
import { manualClock } from './helpers.ts';
import { line, tesseractPage, word as lword } from './layout.ts';

const tword = (text: string, x: number, y: number) => ({
  text,
  bbox: { x0: x, y0: y, x1: x + text.length * 10, y1: y + 20 },
  symbols: [...text].map((ch, i) => ({ text: ch, bbox: { x0: x + i * 10, y0: y, x1: x + i * 10 + 10, y1: y + 20 } })),
});
const page = (lines: Array<Array<{ text: string; bbox: unknown; symbols: unknown[] }>>) => ({ blocks: [{ paragraphs: [{ lines: lines.map((words) => ({ words })) }] }] });

describe('fromTesseract', () => {
  it('reads words, symbol boxes and breaks (line at the end of each tesseract line), in reading order', () => {
    const r = fromTesseract(page([[tword('PRICE', 10, 5), tword('$1.23', 70, 5)], [tword('5m', 10, 40)]]), { width: 1080, height: 2400 });
    expect(r.words.map((w) => [w.text, w.breakAfter])).toEqual([['PRICE', 'space'], ['$1.23', 'line'], ['5m', 'line']]);
    expect(r.words[1]!.symbols[0]).toEqual({ text: '$', box: { x0: 70, y0: 5, x1: 80, y1: 25 } });
    expect([r.width, r.height, r.text]).toEqual([1080, 2400, 'PRICE $1.23 5m']);
  });

  it('a word without text or box is dropped; a symbol without a usable box leaves the word with no symbols, never a shorter text', () => {
    const w = tword('$12', 0, 0);
    const noBox = { ...tword('X', 50, 0), bbox: null };
    const noText = { ...tword('Y', 80, 0), text: undefined } as unknown as ReturnType<typeof tword>;
    const flat = { ...w, symbols: [w.symbols[0]!, { text: '1', bbox: { x0: 10, y0: 0, x1: 10, y1: 20 } }, w.symbols[2]!] };
    const r = fromTesseract(page([[noBox, noText, flat]]), null);
    expect(r.words.map((x) => x.text)).toEqual(['$12']);
    expect(r.words[0]!.symbols).toEqual([]);
    expect(groupWords(r.words)[0]!.text).toBeNull(); // so the number is unreadable, not `$2`
  });

  it('symbols that do not spell the word exactly are not kept (no character silently lost)', () => {
    const w = tword('$1.234', 0, 0);
    const lost = { ...w, symbols: w.symbols.filter((sy) => sy.text !== '.') };
    expect(fromTesseract(page([[lost]]), null).words[0]).toMatchObject({ text: '$1.234', symbols: [] });
    expect(fromTesseract(page([[w]]), null).words[0]!.symbols).toHaveLength(6);
  });

  it('whitespace around a word is trimmed (dev capture S1-23: tesseract gave " -89.09%" with symbols spelling "-89.09%"); a blank word is dropped', () => {
    const w = tword('-89.09%', 0, 0);
    const r = fromTesseract(page([[{ ...w, text: ' -89.09%' }, { ...tword('X', 100, 0), text: '  ' }]]), null);
    expect(r.words.map((x) => x.text)).toEqual(['-89.09%']);
    expect(r.words[0]!.symbols).toHaveLength(7);
  });

  it('no text → no words; an unexpected shape throws without quoting content', () => {
    expect(fromTesseract({ blocks: null }, null).words).toEqual([]);
    expect(fromTesseract({}, null).words).toEqual([]);
    try {
      fromTesseract({ blocks: 'WALLET BALANCE 123' }, null);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(OcrUnavailableError);
      expect(String(e)).not.toContain('WALLET');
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

describe('tesseract engine', () => {
  const png = async (w = 300, h = 100, bg = '#3a6') => new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: bg } }).png().toBuffer());
  /** A recognizer that records each call and answers from `answer`. */
  function fake(answer: (o: RecognizeOptions, n: number) => unknown) {
    const calls: Array<{ o: RecognizeOptions; channels: number; width: number }> = [];
    const r: Recognizer = {
      async recognize(img, o) {
        const m = await sharp(img).metadata();
        calls.push({ o, channels: m.channels ?? 0, width: m.width ?? 0 });
        return answer(o, calls.length);
      },
    };
    return { r, calls };
  }
  const screen = [...line(10, 10, ['Price', '$0.0224'], 20), ...line(10, 50, ['+1.5%', '24h', '29d'], 20)];

  it('pass 1: one unrestricted call on the grayscale image, no re-read', async () => {
    const f = fake(() => tesseractPage(screen));
    const r = await createTesseractOcr({ recognizer: f.r }).annotate(await png(), undefined, { pass: 1 });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({ o: {}, channels: 1, width: 300 });
    expect(r.words.map((w) => w.text)).toEqual(['Price', '$0.0224', '+1.5%', '24h', '29d']);
    expect([r.width, r.height]).toEqual([300, 100]);
  });

  const unrestricted = (o: RecognizeOptions) => !o.whitelist;
  const symbolsOf = (r: { words: Array<{ text: string; symbols: unknown[] }> }) => r.words.map((w) => [w.text, w.symbols.length > 0]);

  it('pass 2: the whitelisted crop confirms number-shaped words; the whitelist never supplies a reading (veto only)', async () => {
    // The whitelisted page agrees on `+1.5%` and forces `$0.0224` to `$0.05224`.
    const forced = [...line(10, 10, ['8', '$0.05224'], 20), ...line(10, 50, ['+1.5%', '24', '294'], 20)];
    const f = fake((o) => (o.rectangle ? page([[tword('$0.05224', o.rectangle.x0, o.rectangle.y0)]]) : unrestricted(o) ? tesseractPage(screen) : tesseractPage(forced)));
    const r = await createTesseractOcr({ recognizer: f.r }).annotate(await png(), undefined, { pass: 2 });
    expect(f.calls.map((c) => [!!c.o.whitelist, !!c.o.rectangle])).toEqual([[false, false], [true, false], [true, true]]);
    expect(f.calls[1]!.o.whitelist).toBe(NUMERIC_WHITELIST);
    expect(f.calls[2]!.o).toMatchObject({ whitelist: NUMERIC_WHITELIST, singleWord: true });
    expect(f.calls[2]!.o.rectangle!.x0).toBeLessThan(screen[1]!.box.x0); // padded around the word
    // the text is always the unrestricted reading; `$0.0224` is vetoed (no symbols), labels untouched
    expect(symbolsOf(r)).toEqual([['Price', true], ['$0.0224', false], ['+1.5%', true], ['24h', true], ['29d', true]]);
    expect(r.words.map((w) => w.breakAfter)).toEqual(['space', 'space', 'space', 'space', 'line']);
  });

  it('pass 2: a single-word re-read with the same text keeps the word; none, two or another text vetoes it', async () => {
    const cases: Array<[unknown, boolean]> = [
      [page([[tword('$0.0224', 0, 0)]]), true],
      [page([]), false],
      [page([[tword('$0', 0, 0), tword('0224', 30, 0)]]), false],
      [page([[tword('$0.0274', 0, 0)]]), false],
    ];
    for (const [reread, kept] of cases) {
      const f = fake((o) => (o.rectangle ? reread : unrestricted(o) ? tesseractPage(screen) : page([])));
      const r = await createTesseractOcr({ recognizer: f.r }).annotate(await png(), undefined, { pass: 2 });
      expect(r.words[1]).toMatchObject({ text: '$0.0224' });
      expect(r.words[1]!.symbols.length > 0).toBe(kept);
    }
  });

  it('number-shaped means whitelist characters only: labels and address fragments are never re-read or vetoed', () => {
    for (const t of ['$0.0224', '+1.5%', '-4.26%', '$1.9M', '932%', '\u22122.1%', '\u20134.26%', '\uff0d4.26%']) expect(VALUE_SHAPED.test(t), t).toBe(true);
    for (const t of ['5m', '24h', '1H', 'Price', '7xKq...3fPa', '9c7..ump', '$0.0s224', '1234']) expect(VALUE_SHAPED.test(t), t).toBe(false);
  });

  it('pass 2: at most MAX_REREADS single-word re-reads; further unconfirmed numbers are vetoed', async () => {
    const many = Array.from({ length: MAX_REREADS + 3 }, (_, i) => lword(`+${i}.5%`, 10 + (i % 10) * 60, 10 + Math.floor(i / 10) * 40));
    const f = fake((o) => (o.rectangle ? page([]) : unrestricted(o) ? tesseractPage(many) : page([])));
    const r = await createTesseractOcr({ recognizer: f.r }).annotate(await png(800, 200), undefined, { pass: 2 });
    expect(f.calls.filter((c) => c.o.rectangle)).toHaveLength(MAX_REREADS);
    expect(r.words.every((w) => w.symbols.length === 0)).toBe(true);
  });

  it('pass 2 with no number-shaped word makes no whitelisted call; an opaque RGBA image reaches the engine as one channel', async () => {
    const f = fake(() => tesseractPage(line(10, 10, ['Price', 'USD'])));
    const rgba = new Uint8Array(await sharp({ create: { width: 300, height: 100, channels: 4, background: { r: 40, g: 200, b: 90, alpha: 1 } } }).png().toBuffer());
    await createTesseractOcr({ recognizer: f.r }).annotate(rgba, undefined, { pass: 2 });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.channels).toBe(1);
  });

  it('an image with any pixel not fully opaque is refused (bad_image) before any call: what it shows depends on the background', async () => {
    const f = fake(() => tesseractPage(screen));
    const base = sharp({ create: { width: 300, height: 100, channels: 4, background: { r: 40, g: 200, b: 90, alpha: 1 } } });
    const dot = await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const oneClear = new Uint8Array(await base.composite([{ input: dot, left: 5, top: 5, blend: 'source' }]).png().toBuffer());
    await expect(createTesseractOcr({ recognizer: f.r }).annotate(oneClear)).rejects.toThrow(/^ocr bad_image$/);
    expect(f.calls).toHaveLength(0);
  });

  it('pass 2: two whitelisted words over a number veto it, even when one has the same text', async () => {
    const two = [lword('$0.0224', 80, 10), lword('$0.0224', 84, 12)];
    const f = fake((o) => (o.rectangle ? page([]) : unrestricted(o) ? tesseractPage(screen) : tesseractPage(two)));
    const r = await createTesseractOcr({ recognizer: f.r }).annotate(await png(), undefined, { pass: 2 });
    expect(r.words[1]).toMatchObject({ text: '$0.0224', symbols: [] });
  });

  it('the call gets the time left before the check deadline', async () => {
    const clock = manualClock(1000);
    let left: number | undefined;
    const f: Recognizer = { recognize: async (_img, o) => { left = o.remainingMs?.(); return tesseractPage(screen); } };
    await createTesseractOcr({ recognizer: f, now: clock.now }).annotate(await png(), 1600);
    expect(left).toBe(600);
  });

  it('an image over the pixel cap is too_large before any call', async () => {
    const f = fake(() => tesseractPage(screen));
    const big = new Uint8Array(await sharp({ create: { width: 6000, height: 4200, channels: 3, background: '#000' } }).png().toBuffer());
    await expect(createTesseractOcr({ recognizer: f.r }).annotate(big)).rejects.toThrow(/^ocr too_large$/);
    expect(f.calls).toHaveLength(0);
  });

  it('a queued call whose deadline has passed when its turn comes is skipped (expired)', async () => {
    const clock = manualClock(1000);
    let seen: boolean | undefined;
    const f: Recognizer = {
      async recognize(_img, o) {
        clock.advance(50); // another check's job ran first
        seen = o.expired?.();
        if (seen) throw new DeadlineExceededError();
        return tesseractPage(screen);
      },
    };
    await expect(createTesseractOcr({ recognizer: f, now: clock.now }).annotate(await png(), 1020)).rejects.toBeInstanceOf(DeadlineExceededError);
    expect(seen).toBe(true);
  });

  it('deadline: none past it, checked before and after every call', async () => {
    const clock = manualClock(1000);
    const f = fake(() => {
      clock.advance(10);
      return tesseractPage(screen);
    });
    const ocr = createTesseractOcr({ recognizer: f.r, now: clock.now });
    await expect(ocr.annotate(await png(), 1000)).rejects.toBeInstanceOf(DeadlineExceededError);
    expect(f.calls).toHaveLength(0);
    await expect(ocr.annotate(await png(), 1005)).rejects.toBeInstanceOf(DeadlineExceededError); // the call overran
    await expect(ocr.annotate(await png(), 1025, { pass: 2 })).rejects.toBeInstanceOf(DeadlineExceededError); // during re-reads
  });

  it('an undecodable image is bad_image; an engine failure is engine, without its message', async () => {
    const f = fake(() => tesseractPage(screen));
    await expect(createTesseractOcr({ recognizer: f.r }).annotate(new Uint8Array([1, 2, 3]))).rejects.toThrow(/^ocr bad_image$/);
    const broken: Recognizer = { recognize: async () => { throw new Error('WALLET BALANCE 123'); } };
    await expect(createTesseractOcr({ recognizer: broken }).annotate(await png())).rejects.toThrow(/^ocr engine$/);
  });

  it('the bundled model is present and pinned; a changed or missing file is refused', () => {
    expect(() => assertTessdataPinned()).not.toThrow();
    expect(() => assertTessdataPinned(`${TESSDATA_DIR}/../nowhere`)).toThrow(/OCR model missing/);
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

  it('pass 2 reads a real 3× PNG crop and maps back through the box actually used', async () => {
    const png = makePng(40, 30, () => [0, 0, 0, 255]);
    const seen: number[] = [];
    const v: Vision = { annotate: async (img) => { seen.push(decodePng(img)?.width ?? -1); return read(seen.length === 1 ? 'pass1' : 'pass2'); } };
    const r = await twoPassOcr(png, v, pngCropper, () => ({ x0: 10.5, y0: 5, x1: 30, y1: 15 }));
    expect(HEADER_SCALE).toBe(3);
    expect(seen).toEqual([40, 60]); // pass 1: 40 px wide; pass 2: (30 − 10) × 3 = 60 px wide
    expect(r.pass2Status).toBe('read');
    expect(r.headerBox).toEqual({ x0: 10, y0: 5, x1: 30, y1: 15 });
    expect(r.pass2!.words[0]!.box).toEqual({ x0: 10 + 20 / 3, y0: 5 + 10 / 3, x1: 10 + 40 / 3, y1: 5 + 20 / 3 });
  });

  it('a header box too large for OCR at 3× is read at 2×, never above OCR_MAX_PIXELS; too large at 2× is crop_unavailable', async () => {
    // 153558 (Dec 14): the box with the pair line was 1080 × 1037 px, 10.08 MP at 3×
    expect(headerScale({ x0: 0, y0: 370, x1: 1080, y1: 1407 })).toBe(2);
    expect(headerScale({ x0: 0, y0: 948, x1: 1080, y1: 1407 })).toBe(3);
    expect(headerScale({ x0: 0.5, y0: 0, x1: 1080, y1: 1028.4 })).toBe(2); // the crop rounds outward: 1080 × 1029 px (1080 × 1028 fits at 3×)
    expect(headerScale({ x0: 0, y0: 0, x1: 1580, y1: 1580 })).toBe(2);
    expect(headerScale({ x0: 0, y0: 0, x1: 1582, y1: 1581 })).toBeNull();
    for (const [w, h] of [[1080, 1028], [1081, 1028], [1200, 900], [1580, 1580]] as const) {
      const s = headerScale({ x0: 0, y0: 0, x1: w, y1: h })!;
      expect(w * s * h * s).toBeLessThanOrEqual(OCR_MAX_PIXELS);
      if (s < 3) expect(w * 3 * h * 3).toBeGreaterThan(OCR_MAX_PIXELS);
    }
    const png = makePng(1100, 1100, () => [0, 0, 0, 255]);
    const seen: number[] = [];
    const v: Vision = { annotate: async (img) => { seen.push(decodePng(img)?.width ?? -1); return read('p'); } };
    const r = await twoPassOcr(png, v, pngCropper, () => ({ x0: 10, y0: 20, x1: 1090, y1: 1057 }));
    expect(seen).toEqual([1100, 2160]);
    expect(r.pass2Status).toBe('read');
    expect(r.pass2!.words[0]!.box).toEqual({ x0: 10 + 20 / 2, y0: 20 + 10 / 2, x1: 10 + 40 / 2, y1: 20 + 20 / 2 }); // mapped back at the scale used
    const big = makePng(1700, 1700, () => [0, 0, 0, 255]);
    expect(await twoPassOcr(big, v, pngCropper, () => ({ x0: 0, y0: 0, x1: 1700, y1: 1700 }))).toMatchObject({ pass2: null, pass2Status: 'crop_unavailable' });
  });

  it('missing pass 2 is a status code, never fabricated', async () => {
    const png = new Uint8Array([0x89, 1]);
    expect(await twoPassOcr(png, vision, unavailableCropper, () => ({ x0: 0, y0: 0, x1: 1, y1: 1 }))).toMatchObject({ pass2: null, pass2Status: 'crop_unavailable' });
    expect(await twoPassOcr(png, vision, unavailableCropper, () => null)).toMatchObject({ pass2: null, pass2Status: 'no_header' });
    const failing: Vision = { annotate: async (_i, d) => { if (d === 1) throw new DeadlineExceededError(); return read('p'); } };
    const ok = { cropAndScale: async (i: Uint8Array, box: { x0: number; y0: number; x1: number; y1: number }) => ({ bytes: i, box }) };
    let n = 0;
    const second: Vision = { annotate: async () => { if (n++ === 1) throw new OcrUnavailableError('engine'); return read('p'); } };
    expect((await twoPassOcr(png, second, ok, () => ({ x0: 0, y0: 0, x1: 1, y1: 1 }))).pass2Status).toBe('ocr_unavailable');
    await expect(twoPassOcr(png, failing, ok, () => null, 1)).rejects.toBeInstanceOf(DeadlineExceededError); // pass 1 failures throw
  });
});

describe('JPEG and WebP crop (sharp)', () => {
  const W = 24;
  const H = 16;
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set([(x * 10) & 255, (y * 15) & 255, ((x + y) * 7) & 255], (y * W + x) * 3);
  const rgb = () => sharp(raw, { raw: { width: W, height: H, channels: 3 } });
  const jpeg = async () => new Uint8Array(await rgb().jpeg({ quality: 95 }).toBuffer());
  const webp = async () => new Uint8Array(await rgb().webp({ lossless: true }).toBuffer());

  it('crops and doubles with nearest neighbour: each output pixel equals its decoded source pixel', async () => {
    for (const img of [await jpeg(), await webp()]) {
      const decoded = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const r = await imageCropper.cropAndScale(img, { x0: 3.4, y0: 2, x1: 15.2, y1: 9 }, 2);
      expect(r.box).toEqual({ x0: 3, y0: 2, x1: 16, y1: 9 });
      const out = await sharp(r.bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      expect([out.info.width, out.info.height]).toEqual([26, 14]);
      for (let y = 0; y < 14; y++) for (let x = 0; x < 26; x++) {
        const o = (y * 26 + x) * 3;
        const i = ((2 + (y >> 1)) * W + 3 + (x >> 1)) * 3;
        expect([out.data[o], out.data[o + 1], out.data[o + 2]]).toEqual([decoded.data[i], decoded.data[i + 1], decoded.data[i + 2]]);
      }
    }
  });

  it('clamps boxes partly outside the image; a box wholly outside, or a non-integer scale, is crop_unavailable', async () => {
    const img = await jpeg();
    expect((await imageCropper.cropAndScale(img, { x0: -5, y0: -2.5, x1: 99, y1: 8 }, 2)).box).toEqual({ x0: 0, y0: 0, x1: W, y1: 8 });
    await expect(imageCropper.cropAndScale(img, { x0: 100, y0: 100, x1: 120, y1: 120 }, 2)).rejects.toThrow(/crop_unavailable/);
    await expect(imageCropper.cropAndScale(img, { x0: 0, y0: 0, x1: 4, y1: 4 }, 1.5)).rejects.toThrow(/crop_unavailable/);
  });

  it('keeps alpha for WebP', async () => {
    const rgba = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } }).webp({ lossless: true }).toBuffer());
    const r = await imageCropper.cropAndScale(rgba, { x0: 0, y0: 0, x1: 4, y1: 4 }, 2);
    expect((await sharp(r.bytes).metadata()).channels).toBe(4);
  });

  it('refuses outputs above 25 MP and inputs above 25 MP', async () => {
    const flat = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 9, g: 9, b: 9 } } }).jpeg().toBuffer();
    const big = new Uint8Array(await flat(5000, 5000));
    await expect(imageCropper.cropAndScale(big, { x0: 0, y0: 0, x1: 5000, y1: 5000 }, 2)).rejects.toThrow(/crop_unavailable/); // 100 MP out
    expect((await imageCropper.cropAndScale(big, { x0: 0, y0: 0, x1: 1000, y1: 300 }, 2)).box.x1).toBe(1000);
    const tooBig = new Uint8Array(await flat(5001, 5000));
    await expect(imageCropper.cropAndScale(tooBig, { x0: 0, y0: 0, x1: 10, y1: 10 }, 2)).rejects.toThrow(/crop_unavailable/);
  }, 30_000);

  it('refuses images whose orientation tag is not 1, and formats other than JPEG and WebP', async () => {
    const rotated = new Uint8Array(await rgb().jpeg().withMetadata({ orientation: 6 }).toBuffer());
    await expect(imageCropper.cropAndScale(rotated, { x0: 0, y0: 0, x1: 4, y1: 4 }, 2)).rejects.toThrow(/crop_unavailable/);
    const gif = new Uint8Array(await rgb().gif().toBuffer());
    await expect(sharpCropper.cropAndScale(gif, { x0: 0, y0: 0, x1: 4, y1: 4 }, 2)).rejects.toThrow(/crop_unavailable/);
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
    await expect(sharpCropper.cropAndScale(svg, { x0: 0, y0: 0, x1: 4, y1: 4 }, 2)).rejects.toThrow(/crop_unavailable/);
  });

  it('a truncated JPEG: a header above the damage still crops (two-pass agreement still applies); a box in the damaged part is crop_unavailable', async () => {
    const noisy = Buffer.alloc(64 * 512 * 3);
    for (let i = 0; i < noisy.length; i++) noisy[i] = (i * 7919) % 251;
    const tall = new Uint8Array(await sharp(noisy, { raw: { width: 64, height: 512, channels: 3 } }).jpeg({ quality: 90 }).toBuffer());
    const cut = tall.subarray(0, Math.floor(tall.length * 0.5));
    expect((await imageCropper.cropAndScale(cut, { x0: 0, y0: 0, x1: 64, y1: 16 }, 2)).box.y1).toBe(16);
    await expect(imageCropper.cropAndScale(cut, { x0: 0, y0: 480, x1: 64, y1: 500 }, 2)).rejects.toThrow(/crop_unavailable/);
  });

  it('PNG takes the exact built-in path (byte-identical to png.ts); garbage is crop_unavailable', async () => {
    const png = makePng(10, 8, (x, y) => [x, y, 0, 255]);
    const r = await imageCropper.cropAndScale(png, { x0: 0, y0: 0, x1: 4, y1: 4 }, 2);
    expect(Array.from(r.bytes)).toEqual(Array.from(cropScalePng(png, { x0: 0, y0: 0, x1: 4, y1: 4 }, 2)!.bytes));
    await expect(imageCropper.cropAndScale(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), { x0: 0, y0: 0, x1: 4, y1: 4 }, 2)).rejects.toThrow(/crop_unavailable/);
  });

  it('the pinned native libvips is loaded', () => {
    expect(sharpInfo()).toEqual({ sharp: SHARP_EXPECTED.sharp, vips: SHARP_EXPECTED.vips, native: true });
    expect(() => assertSharpPinned()).not.toThrow();
  });

  it('pass 2 refused by OCR for size or decoding is a result (crop_unavailable), not an outage', async () => {
    let n = 0;
    const v: Vision = { annotate: async () => { if (n++ === 1) throw new OcrUnavailableError('too_large'); return { text: 'p', words: [], width: null, height: null }; } };
    const ok = { cropAndScale: async (i: Uint8Array, box: { x0: number; y0: number; x1: number; y1: number }) => ({ bytes: i, box }) };
    expect((await twoPassOcr(new Uint8Array([1]), v, ok, () => ({ x0: 0, y0: 0, x1: 1, y1: 1 }))).pass2Status).toBe('crop_unavailable');
  });
});
