/**
 * The GMGN spec on a synthetic layout placed at the positions measured on the T03 survey
 * screenshot (src/sources/gmgn.ts). Not a recorded fixture: real OCR of dev captures is
 * checked in sources.fixtures.test.ts once recorded.
 */
import { describe, expect, it } from 'vitest';
import type { OcrResult, OcrWord } from '../src/ocr.ts';
import { GMGN } from '../src/sources/gmgn.ts';
import { SPECS } from '../src/sources/index.ts';
import { makeParser } from '../src/sources/parser.ts';
import { line, ocr, shift, within, word } from './layout.ts';

const parser = makeParser(GMGN);
const H = { h: 22, cw: 15 };

/** `$0.0₅224` as OCR would report it with the subscript `5` left out: `$0.0224` and a hole. */
function droppedSubscript(): OcrWord {
  const w = word('$0.05224', 912, 589, { h: 28, cw: 17, sub: [4] });
  const symbols = w.symbols.filter((_, i) => i !== 4);
  return { ...w, text: symbols.map((x) => x.text).join(''), symbols };
}

function gmgnScreen(o: { m5?: string; price?: string; toolbarPrice?: boolean; dropSub?: boolean } = {}): OcrResult {
  return ocr([
    word('GMGN.AI', 420, 430, { h: 22, cw: 22 }),
    word('USELLUGAY', 182, 511, { h: 28, cw: 23 }),
    ...line(183, 570, ['14s', 'DS', '29d', '9c7...ump'], 16),
    ...line(597, 530, ['Total', 'Tax'], 12),
    ...line(600, 590, ['1.25%', '/', '1.25%'], 12),
    word('$2.25K', 865, 524, { h: 50, cw: 30 }),
    word('Price', 826, 591, { h: 23, cw: 14 }),
    o.dropSub ? droppedSubscript() : word(o.price ?? '$0.05224', 912, 589, { h: 28, cw: 17, sub: o.price ? [] : [4] }),
    word('5m', 62, 821, { h: 22, cw: 20 }),
    word(o.m5 ?? '+31.41%', 118, 820, H),
    word('1h', 330, 821, { h: 22, cw: 15 }),
    word('+31.41%', 375, 820, H),
    word('6h', 590, 821, { h: 22, cw: 15 }),
    word('+31.41%', 636, 820, H),
    word('24h', 842, 821, { h: 22, cw: 16 }),
    word('+31.41%', 907, 820, H),
    // the chart's timeframe selector: 5m and 1h again, never the whole change row
    ...line(50, 974, ['1s', '15s', '30s', '1m', '5m', '15m', '1h'], 50),
    ...(o.toolbarPrice ? line(913, 974, ['Price', '/', 'MC'], 0) : [word('Price/MC', 913, 974)]),
  ]);
}

const parse = (r: OcrResult) => {
  const box = parser.headerBox(r);
  expect(box).not.toBeNull();
  return parser.parse(r, shift(within(r, box!), 1, 1));
};

describe('GMGN spec (T03 survey geometry)', () => {
  it('detects the page by its labels and change row, never the logo (Q43)', () => {
    const without = (t: string) => ocr(gmgnScreen().words.filter((w) => w.text !== t));
    expect(parser.detect(gmgnScreen())).toBe(true);
    expect(parser.detect(without('GMGN.AI'))).toBe(true); // tesseract does not read the logo
    expect(parser.detect(without('Price/MC'))).toBe(false);
    expect(parser.detect(without('Total'))).toBe(false);
    expect(parser.detect(without('24h'))).toBe(true); // 3 of 4 row labels still make the row
    expect(parser.detect(ocr(gmgnScreen().words.filter((w) => !(w.text === '24h' || w.text === '6h'))))).toBe(false); // the selector's 5m 1h never do
  });

  it('reads the subscript price (total zeros) and the four change chips', () => {
    const e = parse(gmgnScreen());
    expect(e.price_usd.status).toBe('read');
    expect(e.price_usd.notation).toBe('subscript');
    expect(e.price_usd.value).toBeCloseTo(0.00000224, 12);
    for (const k of ['change_m5', 'change_h1', 'change_h6', 'change_h24'] as const) {
      expect(e[k].status).toBe('read');
      expect(e[k].value).toBeCloseTo(31.41, 9);
    }
  });

  it('never reads the unlabelled market cap, ticker or fragment', () => {
    const e = parse(gmgnScreen());
    expect(e.market_cap_usd.status).toBe('absent');
    expect(e.ticker.status).toBe('absent');
    expect(e.address_fragments).toEqual([]);
  });

  it('the timeframe selector does not bind: the 5m chip is read from the change row only', () => {
    const e = parse(gmgnScreen({ m5: '-2.10%' }));
    expect(e.change_m5.value).toBeCloseTo(-2.1, 9);
  });

  it('a toolbar "Price" read as its own word makes the price ambiguous (unreadable), never another value', () => {
    const e = parse(gmgnScreen({ toolbarPrice: true }));
    expect(e.price_usd.status).toBe('unreadable');
    expect(e.price_usd.value).toBeNull();
  });

  it('a subscript digit OCR left out leaves a hole: unreadable, never $0.0224 (Q40)', () => {
    expect(droppedSubscript().text).toBe('$0.0224');
    const e = parse(gmgnScreen({ dropSub: true }));
    expect(e.price_usd.status).toBe('unreadable');
    expect(e.price_usd.value).toBeNull();
  });

  it('a price without $ or with a suffix is unreadable', () => {
    expect(parse(gmgnScreen({ price: '0.00000224' })).price_usd.status).toBe('unreadable');
    expect(parse(gmgnScreen({ price: '$2.25K' })).price_usd.status).toBe('unreadable');
  });

  it('is not registered until recorded fixtures pass (PLACEHOLDER(T09))', () => {
    expect(SPECS.some((s) => s.id === 'gmgn')).toBe(false);
  });
});
