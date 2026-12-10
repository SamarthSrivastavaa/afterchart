/**
 * The real tesseract.js engine with the bundled model (review of the Cloud Vision swap, Q42):
 * engine errors reject the call instead of ending the process, a call over the time limit
 * rejects instead of hanging, an expired call is skipped, rectangle results come back in
 * full-image coordinates, and a changed model file is refused. Synthetic images only.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { DeadlineExceededError } from '../src/errors.ts';
import { assertTessdataPinned, createTesseractOcr, fromTesseract, tesseractRecognizer } from '../src/ocr.ts';

const rec = tesseractRecognizer();
afterAll(() => rec.close());

/** Dark text on white, drawn by librsvg; one line per entry at (x, y baseline). */
async function render(lines: Array<[string, number, number]>, w = 900, h = 300): Promise<Uint8Array> {
  const text = lines.map(([t, x, y]) => `<text x="${x}" y="${y}" font-family="sans-serif" font-size="40" fill="#111">${t}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#fff"/>${text}</svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).grayscale().toColourspace('b-w').png().toBuffer());
}

describe('tesseract.js engine (real, bundled model)', { timeout: 60_000 }, () => {
  it('an undecodable input rejects the call; the process goes on, the worker is replaced and the next call works', async () => {
    const img = await render([['PRICE 42', 40, 100]]);
    await rec.recognize(img, {});
    const before = rec.workersCreated();
    await expect(rec.recognize(new Uint8Array([1, 2, 3, 4]), {})).rejects.toBeDefined();
    const words = fromTesseract(await rec.recognize(img, {}), null).words.map((w) => w.text);
    expect(words).toContain('PRICE');
    expect(rec.workersCreated()).toBe(before + 1);
  });

  it('a rectangle re-read reports boxes in full-image coordinates', async () => {
    const img = await render([['Total 1.25%', 40, 100], ['Price $0.0224', 400, 220]]);
    const full = fromTesseract(await rec.recognize(img, {}), null).words;
    const price = full.find((w) => w.text.startsWith('$'))!;
    expect(price).toBeDefined();
    const pad = 10;
    const rect = { x0: price.box.x0 - pad, y0: price.box.y0 - pad, x1: price.box.x1 + pad, y1: price.box.y1 + pad };
    const again = fromTesseract(await rec.recognize(img, { rectangle: rect, singleWord: true }), null).words;
    expect(again).toHaveLength(1);
    for (const k of ['x0', 'y0', 'x1', 'y1'] as const) expect(Math.abs(again[0]!.box[k] - price.box[k])).toBeLessThanOrEqual(3);
  });

  it('the whitelist is reset between calls: letters are read again after a whitelisted call', async () => {
    const img = await render([['Holders 25', 40, 100]]);
    await rec.recognize(img, { whitelist: '0123456789' });
    const words = fromTesseract(await rec.recognize(img, {}), null).words.map((w) => w.text);
    expect(words).toContain('Holders');
  });

  it('an expired call is skipped when its turn comes (DeadlineExceededError), through createTesseractOcr too', async () => {
    await expect(rec.recognize(await render([['1', 40, 100]]), { expired: () => true })).rejects.toBeInstanceOf(DeadlineExceededError);
    let t = 0;
    const ocr = createTesseractOcr({ recognizer: rec, now: () => t });
    const img = await render([['1', 40, 100]]);
    const job = ocr.annotate(img, 1);
    t = 5; // the deadline passes before the queued call starts
    await expect(job).rejects.toBeInstanceOf(DeadlineExceededError);
  });

  it('a call over its time (job limit or the check deadline) rejects, never hangs; the worker is replaced and the next call works', async () => {
    const own = tesseractRecognizer();
    try {
      const img = await render([['PRICE 42', 40, 100]]);
      await own.recognize(img, {});
      expect(own.workersCreated()).toBe(1);
      await expect(own.recognize(img, { remainingMs: () => 1 })).rejects.toThrow(/time limit/);
      const words = fromTesseract(await own.recognize(img, {}), null).words.map((w) => w.text);
      expect(words).toContain('PRICE');
      expect(own.workersCreated()).toBe(2);
      const tight = tesseractRecognizer(undefined, 1);
      await expect(tight.recognize(img, {})).rejects.toThrow(/time limit/);
      await tight.close();
    } finally {
      await own.close();
    }
  });

  it('a changed model file is refused, a missing one too', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tessdata-'));
    expect(() => assertTessdataPinned(dir)).toThrow(/missing/);
    writeFileSync(join(dir, 'eng.traineddata.gz'), 'not the model');
    expect(() => assertTessdataPinned(dir)).toThrow(/changed/);
  });
});
