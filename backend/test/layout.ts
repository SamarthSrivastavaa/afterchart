/**
 * Synthetic OCR layouts for parser and pipeline tests. These are NOT recorded screenshots:
 * they place words with per-character boxes the way the OCR adapter reports them, for a
 * fictional source (`testsrc`). Real recorded fixtures go in test/fixtures/ocr/ (T08).
 */
import type { Box, OcrResult, OcrSymbol, OcrWord } from '../src/ocr.ts';

export interface WordOpts {
  /** Character height (default 20) and width (default 10). */
  h?: number;
  cw?: number;
  /** Break after the word (default space). */
  brk?: OcrWord['breakAfter'];
  /** Character indices drawn small and set low (subscript). */
  sub?: number[];
  /** Character indices drawn small and raised (superscript). */
  raised?: number[];
}

/** One word at (x, y) with one box per character. */
export function word(text: string, x: number, y: number, o: WordOpts = {}): OcrWord {
  const h = o.h ?? 20;
  const cw = o.cw ?? 10;
  const symbols: OcrSymbol[] = [...text].map((ch, i) => {
    const x0 = x + i * cw;
    if (o.sub?.includes(i)) return { text: ch, box: { x0, y0: y + 0.6 * h, x1: x0 + cw, y1: y + 1.15 * h } };
    if (o.raised?.includes(i)) return { text: ch, box: { x0, y0: y - 0.2 * h, x1: x0 + cw, y1: y + 0.35 * h } };
    return { text: ch, box: { x0, y0: y, x1: x0 + cw, y1: y + h } };
  });
  const box: Box = {
    x0: Math.min(...symbols.map((s) => s.box.x0)),
    y0: Math.min(...symbols.map((s) => s.box.y0)),
    x1: Math.max(...symbols.map((s) => s.box.x1)),
    y1: Math.max(...symbols.map((s) => s.box.y1)),
  };
  return { text, box, symbols, breakAfter: o.brk ?? 'space' };
}

/** Words on one line, left to right, `gap` pixels apart (each part: text or [text, opts]). */
export function line(x: number, y: number, parts: Array<string | [string, WordOpts]>, gap = 10): OcrWord[] {
  const out: OcrWord[] = [];
  let cx = x;
  for (const p of parts) {
    const [t, o] = typeof p === 'string' ? [p, {}] : p;
    const w = word(t, cx, y, o);
    out.push(w);
    cx = w.box.x1 + (o.brk === 'none' ? 0 : gap);
  }
  return out;
}

export function ocr(words: OcrWord[], width: number | null = 1080, height: number | null = 2400): OcrResult {
  return { text: words.map((w) => w.text).join(' '), words, width, height };
}

/** Keep only words inside a box (what a header crop would see), in image coordinates. */
export function within(r: OcrResult, b: Box): OcrResult {
  const words = r.words.filter((w) => w.box.x0 >= b.x0 && w.box.y0 >= b.y0 && w.box.x1 <= b.x1 && w.box.y1 <= b.y1);
  return { text: words.map((w) => w.text).join(' '), words, width: null, height: null };
}

/** Replace the text of the word whose text is `from` (first match) with `to`, keeping its box. */
export function retext(r: OcrResult, from: string, to: string): OcrResult {
  let done = false;
  const words = r.words.map((w) => {
    if (done || w.text !== from) return w;
    done = true;
    const symbols = [...to].map((ch, i) => ({ text: ch, box: w.symbols[Math.min(i, w.symbols.length - 1)]!.box }));
    return { ...w, text: to, symbols };
  });
  if (!done) throw new Error(`no word ${from}`);
  return { ...r, words, text: words.map((w) => w.text).join(' ') };
}

/** Shift every box (pass 2 lands a pixel or two off after mapping back from the crop). */
export function shift(r: OcrResult, dx: number, dy: number): OcrResult {
  const m = (b: Box): Box => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });
  return { ...r, words: r.words.map((w) => ({ ...w, box: m(w.box), symbols: w.symbols.map((s) => ({ ...s, box: m(s.box) })) })) };
}

/** Boxes of `words` in the coordinates of an image `scale` times larger, offset by `origin` (a header crop). */
function scaleWords(words: OcrWord[], o: { scale?: number; origin?: { x: number; y: number } }): OcrWord[] {
  const s = o.scale ?? 1;
  const ox = o.origin?.x ?? 0;
  const oy = o.origin?.y ?? 0;
  const m = (b: Box): Box => ({ x0: Math.round((b.x0 - ox) * s), y0: Math.round((b.y0 - oy) * s), x1: Math.round((b.x1 - ox) * s), y1: Math.round((b.y1 - oy) * s) });
  return words.map((w) => ({ ...w, box: m(w.box), symbols: w.symbols.map((sy) => ({ text: sy.text, box: m(sy.box) })) }));
}

/**
 * A tesseract.js `recognize` result (`blocks` output) for these words, in the coordinates of
 * an image `scale` times larger and offset by `origin`, so the real `fromTesseract` and
 * `mapFromCrop` are exercised. A word breaking with `line` ends a tesseract line.
 */
export function tesseractPage(words: OcrWord[], o: { scale?: number; origin?: { x: number; y: number } } = {}) {
  const lines: OcrWord[][] = [[]];
  for (const w of scaleWords(words, o)) {
    lines.at(-1)!.push(w);
    if (w.breakAfter === 'line') lines.push([]);
  }
  const bbox = (b: Box) => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
  return {
    blocks: [
      {
        paragraphs: [
          {
            lines: lines
              .filter((l) => l.length)
              .map((l) => ({ words: l.map((w) => ({ text: w.text, bbox: bbox(w.box), symbols: w.symbols.map((sy) => ({ text: sy.text, bbox: bbox(sy.box) })) })) })),
          },
        ],
      },
    ],
  };
}

/** An OcrResult of these words in crop coordinates (what a recorded pass-2 file holds). */
export function toCropCoords(words: OcrWord[], o: { scale: number; origin: { x: number; y: number } }): OcrResult {
  const ws = scaleWords(words, o);
  return { text: ws.map((w) => w.text).join(' '), words: ws, width: null, height: null };
}
