/**
 * The DexScreener spec on a synthetic layout placed at the positions tesseract measured on the
 * T03 survey screenshot (src/sources/dexscreener.ts). Not a recorded fixture.
 */
import { describe, expect, it } from 'vitest';
import type { OcrResult, OcrWord } from '../src/ocr.ts';
import { DEXSCREENER } from '../src/sources/dexscreener.ts';
import { SPECS } from '../src/sources/index.ts';
import { makeParser } from '../src/sources/parser.ts';
import { line, ocr, shift, within, word } from './layout.ts';

const parser = makeParser(DEXSCREENER);

/** A word centred at x = cx (the screenshot centres values under labels). */
const centred = (text: string, cx: number, y: number, h = 29, cw = 22) => word(text, cx - (text.length * cw) / 2, y, { h, cw });

interface Printed {
  m5: string;
  h1: string;
  h6: string;
  h24: string;
}
const DEFAULT: Printed = { m5: '-4.26%', h1: '-0.36%', h6: '69.27%', h24: '932%' };
const COL = { m5: 161, h1: 413, h6: 667, h24: 919 };

function dexScreen(p: Partial<Printed> = {}, replace: Partial<Record<keyof Printed, OcrWord>> = {}): OcrResult {
  const v = { ...DEFAULT, ...p };
  return ocr([
    ...line(307, 399, ['TWO', '[©', '/', 'SOL', '#1', '#10'], 20),
    ...line(201, 657, [['PRICE', { h: 24, cw: 17 }], ['USD', { h: 24, cw: 21 }]], 14),
    word('PRICE', 756, 658, { h: 24, cw: 17 }),
    centred('$0.001999', 281, 708, 37, 23),
    centred('0.00003314', 755, 703, 32, 24),
    word('LIQUIDITY', 123, 812, { h: 28, cw: 16 }),
    word('FDV', 511, 812, { h: 24, cw: 20 }),
    ...line(816, 812, [['MKT', { h: 24, cw: 21 }], ['CAP', { h: 24, cw: 22 }]], 13),
    centred('$113K', 196, 863, 37, 22),
    centred('$1.9M', 540, 863, 37, 23),
    centred('$1.9M', 885, 863, 37, 23),
    word('5M', 139, 974, { h: 24, cw: 22 }),
    word('1H', 398, 974, { h: 24, cw: 15 }),
    word('6H', 647, 973, { h: 24, cw: 20 }),
    word('24H', 888, 973, { h: 24, cw: 20 }),
    ...(['m5', 'h1', 'h6', 'h24'] as const).map((k) => replace[k] ?? centred(v[k], COL[k], 1027)),
    ...line(66, 1132, [['TXNS', { h: 24, cw: 20 }], ['BUYS', { h: 24, cw: 19 }]], 226),
  ]);
}

const parse = (r: OcrResult, p2: OcrResult = r) => {
  const box = parser.headerBox(r);
  expect(box).not.toBeNull();
  return parser.parse(r, shift(within(p2, box!), 1, 1));
};

describe('DexScreener spec (T03 survey geometry)', () => {
  it('detects the Info view by its labels and change row; a GeckoTerminal-like page with the same row is not DexScreener', () => {
    expect(parser.detect(dexScreen())).toBe(true);
    const gecko = ocr([
      ...line(49, 1015, ['Score', '24h', 'Vol', 'Liquidity', 'Holders'], 40),
      ...line(51, 1145, ['Audits', 'Age', 'FDV', 'Market', 'Cap'], 40),
      word('5M', 135, 1325), word('1H', 378, 1325), word('6H', 614, 1325), word('24H', 843, 1325),
    ]);
    expect(parser.detect(gecko)).toBe(false);
    const without = (...t: string[]) => ocr(dexScreen().words.filter((w) => !t.includes(w.text)));
    expect(parser.detect(without('6H'))).toBe(true); // 3 of the row's 4 labels (OCR misreads small labels)
    expect(parser.detect(without('6H', '24H'))).toBe(false); // 2 are not a row
    expect(parser.detect(without('TXNS'))).toBe(false);
  });

  it('reads price, market cap and the four changes; unsigned changes are gains (the source omits +)', () => {
    const e = parse(dexScreen());
    expect(e.price_usd).toMatchObject({ status: 'read', value: 0.001999 });
    expect(e.market_cap_usd).toMatchObject({ status: 'read', value: 1.9e6 });
    expect(e.change_m5).toMatchObject({ status: 'read', value: -4.26 });
    expect(e.change_h1).toMatchObject({ status: 'read', value: -0.36 });
    expect(e.change_h6).toMatchObject({ status: 'read', value: 69.27 });
    expect(e.change_h24).toMatchObject({ status: 'read', value: 932 });
  });

  it('a minus OCR dropped never reads as a gain: off centre, or ink left without a character, is unreadable', () => {
    // `-4.26%` printed centred at 161 (x 95-227); OCR reports `4.26%` over x 117-227 only (box without the minus).
    const offCentre = word('4.26%', 95 + 22, 1027, { h: 29, cw: 22 });
    expect(parse(dexScreen({}, { m5: offCentre })).change_m5.status).toBe('unreadable');
    // the word box still covers the minus but no character accounts for it
    const full = centred('-4.26%', 161, 1027);
    const inkLeft: OcrWord = { ...full, text: '4.26%', symbols: full.symbols.slice(1) };
    expect(parse(dexScreen({}, { m5: inkLeft })).change_m5.status).toBe('unreadable');
    // the same in pass 1 only: pass 2 still disagrees
    expect(parse(dexScreen({}, { m5: inkLeft }), dexScreen()).change_m5.status).toBe('unreadable');
  });

  it('the ticker is not read (icon between ticker and separator; icons after the quote)', () => {
    expect(parse(dexScreen()).ticker.status).not.toBe('read');
  });

  it('is not registered until fixtures pass and it has a ticker (PLACEHOLDER(T09))', () => {
    expect(SPECS.map((s) => s.id)).not.toContain('dexscreener');
  });
});
