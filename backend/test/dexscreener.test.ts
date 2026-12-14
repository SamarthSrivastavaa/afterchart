/**
 * The DexScreener spec on a synthetic layout placed at the positions tesseract measured on the
 * T03 survey screenshot (src/sources/dexscreener.ts). Not a recorded fixture.
 */
import { describe, expect, it } from 'vitest';
import type { OcrResult, OcrWord } from '../src/ocr.ts';
import { DEXSCREENER } from '../src/sources/dexscreener.ts';
import { SPECS } from '../src/sources/index.ts';
import { makeParser } from '../src/sources/parser.ts';
import { checkCase, type FixtureCase, type Labels } from './fixture-check.ts';
import { line, ocr, shift, within, word } from './layout.ts';

const NO_LABELS: Labels = { source: null, ticker: null, quote: null, price_usd: null, market_cap_usd: null, change_m5: null, change_h1: null, change_h6: null, change_h24: null, fragments: [] };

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

  describe('pair line with the copy icon and the trending badge (geometry of dev capture S1-01)', () => {
    /** A word with exact pixel bounds, as tesseract reported them on S1-01 (y moved by -111 to this layout). */
    const at = (text: string, x0: number, y0: number, x1: number, y1: number): OcrWord => {
      const n = [...text].length;
      const cw = (x1 - x0) / n;
      return { text, box: { x0, y0: y0 - 111, x1, y1: y1 - 111 }, symbols: [...text].map((ch, i) => ({ text: ch, box: { x0: x0 + i * cw, y0: y0 - 111, x1: x0 + (i + 1) * cw, y1: y1 - 111 } })), breakAfter: 'space' };
    };
    const TWO = at('TWO', 307, 510, 401, 543);
    const ICON = at('[©', 415, 506, 441, 556);
    const SLASH = at('/', 462, 510, 480, 551);
    const SOL = at('SOL', 502, 510, 582, 543);
    const BADGE = [at('¢', 611, 512, 628, 544), at('#1', 646, 513, 684, 538), at('#10', 707, 511, 772, 544)];
    const screen = (pair: OcrWord[]) => {
      const base = dexScreen();
      return ocr([...pair, ...base.words.filter((w) => w.box.y0 > 600)]);
    };

    it('reads TWO / SOL: one icon-sized glyph without letters or digits between the ticker and "/" is skipped, badge glyphs after the quote do not crowd it', () => {
      const x = parse(screen([TWO, ICON, SLASH, SOL, ...BADGE]));
      expect(x.ticker).toMatchObject({ status: 'read', value: 'TWO' });
      expect(x.quote_symbol).toMatchObject({ status: 'read', value: 'SOL' });
    });

    it('the flame before the rank badge read as one character (pass 2 of S1-01 read it as `0`) does not crowd the quote; without the rank after it, it does', () => {
      const flame0 = at('0', 611, 512, 633, 544);
      expect(parse(screen([TWO, ICON, SLASH, SOL, flame0, ...BADGE.slice(1)])).ticker).toMatchObject({ status: 'read', value: 'TWO' });
      expect(parse(screen([TWO, ICON, SLASH, SOL, flame0])).ticker.status).not.toBe('read');
      expect(parse(screen([TWO, ICON, SLASH, SOL, at('0X', 611, 512, 655, 544), ...BADGE.slice(1)])).ticker.status).not.toBe('read');
      // a letter before the rank may be the quote's last letter split off (`USD` `C`): never set aside
      expect(parse(screen([TWO, ICON, SLASH, SOL, at('C', 590, 512, 610, 544), ...BADGE.slice(1)])).ticker.status).not.toBe('read');
    });

    it('the pool-age badge after the quote (sprout + `13h`, Dec 14 captures) does not crowd it, in the forms OCR read it', () => {
      // Read on Dec 14 captures: `w13h`, `¥i5h`, and `¥` + `4h` as two groups.
      const forms: OcrWord[][] = [
        [at('w13h', 611, 512, 700, 544)],
        [at('¥i5h', 611, 512, 700, 544)],
        [at('¥', 611, 512, 628, 544), at('4h', 636, 512, 680, 544)],
        [at('13h', 611, 512, 670, 544)],
        [at('¥', 611, 512, 628, 544), at('2d', 636, 512, 680, 544)],
        [at('3mo', 611, 512, 680, 544)],
      ];
      for (const f of forms) {
        const x = parse(screen([TWO, ICON, SLASH, SOL, ...f]));
        expect(x.ticker, f.map((w) => w.text).join(' ')).toMatchObject({ status: 'read', value: 'TWO' });
        expect(x.quote_symbol).toMatchObject({ status: 'read', value: 'SOL' });
      }
      // the header crop then includes the pair line, so pass 2 can confirm it
      expect(parser.headerBox(screen([TWO, ICON, SLASH, SOL, ...forms[0]!]))!.y0).toBeLessThanOrEqual(TWO.box.y0);
    });

    it('real Dec 14 geometry: an age badge OCR left without a text value, and a ticker box running into the copy icon', () => {
      // t152246: `w13h` with no per-character symbols (its group text is null)
      const noSymbols = (w: OcrWord): OcrWord => ({ ...w, symbols: [] });
      const two = [at('TWO', 345, 510, 439, 543), at('©', 457, 506, 479, 556), at('/', 500, 510, 518, 551), at('SOL', 540, 510, 620, 543), noSymbols(at('w13h', 641, 513, 733, 543))];
      expect(parse(screen(two)).ticker).toMatchObject({ status: 'read', value: 'TWO' });
      // t152303: the OGDOGE box ends 23 px inside the icon (h = 34)
      const og = [at('OGDOGE', 307, 510, 518, 544), at('©', 495, 504, 519, 559), at('/', 538, 510, 557, 551), at('SOL', 578, 510, 658, 543), at('¥i5h', 680, 513, 773, 543)];
      expect(parse(screen(og)).ticker).toMatchObject({ status: 'read', value: 'OGDOGE' });
      // but an icon starting before the ticker's middle is not a separate icon
      const deep = [at('OGDOGE', 307, 510, 518, 544), at('©', 420, 504, 444, 559), at('/', 538, 510, 557, 551), at('SOL', 578, 510, 658, 543)];
      expect(parse(screen(deep)).ticker.status).not.toBe('read');
    });

    it('real Dec 14 geometry: an age badge with its digits misread as letters, before the flame and rank', () => {
      // 153609: sprout + `6h` read `veh`, then the flame `©` and `#8`; the BCAT box runs 29 px into the `()` copy icon
      const bcat = [at('BCAT', 295, 510, 443, 544), at('()', 414, 506, 449, 557), at('/', 462, 510, 481, 551), at('SOL', 502, 510, 582, 543), at('veh', 604, 513, 685, 543), at('©', 711, 512, 729, 545), at('#8', 747, 514, 785, 540)];
      expect(parse(screen(bcat)).ticker).toMatchObject({ status: 'read', value: 'BCAT' });
      expect(parse(screen(bcat)).quote_symbol).toMatchObject({ status: 'read', value: 'SOL' });
      // the rank directly after it (no flame read) also places it
      expect(parse(screen([...bcat.slice(0, 5), at('#8', 711, 514, 749, 540)])).ticker).toMatchObject({ status: 'read', value: 'BCAT' });
      expect(parser.headerBox(screen(bcat))!.y0).toBeLessThanOrEqual(bcat[0]!.box.y0);
    });

    it('real Dec 14 pass-2 geometry: the ticker box ending where the icon ends, and the icon read as three glyphs', () => {
      const p1 = (pair: OcrWord[]) => screen(pair);
      // 153558 pass 2 (2×): GLOOSH x 265-473, its `©` 445.5-473 (pass 1: GLOOSH 265-431, `(©` 444-468)
      const glooshP1 = [at('GLOOSH', 265, 510, 431, 543), at('(©', 444, 504, 468, 559), at('/', 492, 510, 511, 551), at('SOL', 532, 510, 612, 543), at('¥5h', 634, 513, 715, 543), at('©', 742, 512, 757, 545), at('#5', 777, 514, 815, 540)];
      const glooshP2 = [at('GLOOSH', 265, 510, 473, 544), at('©', 445.5, 508, 473, 561.5), ...glooshP1.slice(2)];
      expect(parse(p1(glooshP1), p1(glooshP2)).ticker).toMatchObject({ status: 'read', value: 'GLOOSH' });
      // 153609 pass 2 (2×): the copy icon read `([)`, the badge `we6h`
      const bcatP1 = [at('BCAT', 295, 510, 443, 544), at('()', 414, 506, 449, 557), at('/', 462, 510, 481, 551), at('SOL', 502, 510, 582, 543), at('veh', 604, 513, 685, 543), at('©', 711, 512, 729, 545), at('#8', 747, 514, 785, 540)];
      const bcatP2 = [bcatP1[0]!, at('([)', 413.5, 506.5, 451.5, 556.5), bcatP1[2]!, bcatP1[3]!, at('we6h', 604, 513, 685, 543), at('©', 709.5, 512, 726.5, 545), bcatP1[6]!];
      const x = parse(p1(bcatP1), p1(bcatP2));
      expect(x.ticker).toMatchObject({ status: 'read', value: 'BCAT' });
      expect(x.quote_symbol).toMatchObject({ status: 'read', value: 'SOL' });
    });

    it('null-not-guess: four icon glyphs, or an icon ending inside the ticker box, are not skipped', () => {
      const rest = [at('/', 462, 510, 481, 551), at('SOL', 502, 510, 582, 543)];
      expect(parse(screen([at('BCAT', 295, 510, 443, 544), at('([)]', 414, 506, 449, 557), ...rest])).ticker.status).not.toBe('read');
      expect(parse(screen([at('BCAT', 295, 510, 443, 544), at('[|', 414, 506, 440, 557), ...rest])).ticker.status).not.toBe('read');
    });

    it('null-not-guess: a misread age badge counts only with the flame and rank right after it', () => {
      const pair = [TWO, ICON, SLASH, SOL];
      const after = (w: OcrWord, ...rest: OcrWord[]) => parse(screen([...pair, w, ...rest])).ticker.status;
      const veh = at('veh', 604, 513, 685, 543);
      expect(after(veh)).not.toBe('read'); // nothing after it
      expect(after(veh, at('©', 711, 512, 729, 545))).not.toBe('read'); // flame, no rank
      expect(after(veh, at('©', 711, 512, 729, 545), at('ABC', 747, 514, 805, 540))).not.toBe('read'); // not a rank
      expect(after(veh, at('#8', 900, 514, 938, 540))).not.toBe('read'); // rank too far away
      expect(after(veh, at('X', 711, 512, 729, 545), at('#8', 747, 514, 785, 540))).not.toBe('read'); // a letter is not the flame
      for (const w of [at('abch', 604, 513, 690, 543), at('vex', 604, 513, 685, 543), at('h', 604, 513, 622, 543)]) {
        expect(after(w, at('©', 711, 512, 729, 545), at('#8', 747, 514, 785, 540)), w.text).not.toBe('read'); // not a short `..h`
      }
    });

    it('real Dec 14 geometry: the copy icon read into the ticker word (`SI-01©`)', () => {
      // 153622: one word `SI-01©` (x 280-426), then `/`, `SOL`, `woh` (sprout + `10h`), flame, `#16`
      const si = [at('SI-01©', 280, 510, 426, 544), at('/', 445, 510, 463, 551), at('SOL', 485, 510, 565, 543), at('woh', 586, 513, 680, 543), at('©', 705, 512, 723, 545), at('#16', 742, 514, 800, 540)];
      const x = parse(screen(si));
      expect(x.ticker).toMatchObject({ status: 'read', value: 'SI-01', raw: 'SI-01© / SOL' });
      expect(x.quote_symbol).toMatchObject({ status: 'read', value: 'SOL' });
      // `[©` glued, at the 153558 positions (GLOOSH x 265-431, its icon to 468, `/` at 492)
      const gloosh = [at('GLOOSH[©', 265, 510, 468, 544), at('/', 492, 510, 511, 551), at('SOL', 532, 510, 612, 543), at('¥5h', 634, 513, 715, 543)];
      expect(parse(screen(gloosh)).ticker).toMatchObject({ status: 'read', value: 'GLOOSH' });
    });

    it('null-not-guess: only an icon glyph is split off a ticker word, and only right before the separator', () => {
      const rest = [at('/', 445, 510, 463, 551), at('SOL', 485, 510, 565, 543)];
      // `|`, `(`, `]` and a bare `[` can be a letter (`l`, `I`, `C`, `J`): the word is not a symbol, no pair
      for (const t of ['PEP|', 'SI-01(', 'SI-01]', 'SI-01[', 'SI-01©©©', '©']) {
        expect(parse(screen([at(t, 280, 510, 426, 544), ...rest])).ticker.status, t).toBe('absent');
      }
      // a word ending in `©` that is not followed by the separator is not a ticker
      expect(parse(screen([at('SI-01©', 280, 510, 426, 544), at('SOL', 485, 510, 565, 543)])).ticker.status).toBe('absent');
    });

    it('null-not-guess: text after the quote that is not an age badge still crowds it', () => {
      for (const w of [at('13hx', 611, 512, 700, 544), at('ANA4', 611, 512, 700, 544), at('abc13h', 611, 512, 720, 544), at('13', 611, 512, 650, 544), at('h', 611, 512, 628, 544)]) {
        expect(parse(screen([TWO, ICON, SLASH, SOL, w])).ticker.status, w.text).not.toBe('read');
      }
      // a lone letter before the age may be the quote's own last letter split off: still crowds
      expect(parse(screen([TWO, ICON, SLASH, SOL, at('C', 590, 512, 610, 544), at('4h', 636, 512, 680, 544)])).ticker.status).not.toBe('read');
    });

    it('the header crop includes the pair line, so pass 2 can confirm it', () => {
      const s = screen([TWO, ICON, SLASH, SOL, ...BADGE]);
      expect(parser.headerBox(s)!.y0).toBeLessThanOrEqual(TWO.box.y0);
    });

    it('still reads a pair printed without the icon', () => {
      // without the icon the separator sits closer (the icon's own 61 px span closed up)
      expect(parse(screen([TWO, at('/', 420, 510, 438, 551), at('SOL', 460, 510, 540, 543)])).ticker).toMatchObject({ status: 'read', value: 'TWO' });
      // the icon's span with no icon in it is too wide a gap for one pair: not read
      expect(parse(screen([TWO, SLASH, SOL])).ticker.status).not.toBe('read');
    });

    it('null-not-guess: an icon read with a letter or digit, two icons, or an over-wide glyph is not skipped', () => {
      // `!` and `.` are not icon readings seen on DexScreener: they may be a ticker's last letter split off
      for (const icon of [at('[O', 415, 506, 441, 556), at('©1', 415, 506, 441, 556), at('Ⓘ', 415, 506, 441, 556), at('!', 415, 506, 441, 556), at('.', 415, 506, 441, 556)]) {
        expect(parse(screen([TWO, icon, SLASH, SOL, ...BADGE])).ticker.status, icon.text).not.toBe('read');
      }
      expect(parse(screen([TWO, at('[', 407, 506, 413, 556), at('©', 418, 506, 441, 556), SLASH, SOL])).ticker.status).not.toBe('read');
      expect(parse(screen([TWO, at('[©', 415, 506, 500, 556), at('/', 515, 510, 533, 551), at('SOL', 555, 510, 635, 543)])).ticker.status).not.toBe('read');
    });

    it('null-not-guess: a glyph with letters touching the quote, or text touching the ticker, still refuses the pair', () => {
      expect(parse(screen([TWO, ICON, SLASH, SOL, at('ANA', 592, 510, 660, 543)])).ticker.status).not.toBe('read');
      expect(parse(screen([at('BI', 250, 510, 298, 543), TWO, ICON, SLASH, SOL])).ticker.status).not.toBe('read');
    });

    describe('chain line under the pair (`Solana > PumpSwap`, S1-01 geometry)', () => {
      // `>` follows the name by the 27 px seen on S1-01
      const chainLine = (name: string, x1 = 318) => [at('=', 129, 575, 173, 609), at(name, 187, 577, x1, 606), at('>', x1 + 27, 580, x1 + 41, 604), at('4&8', x1 + 68, 572, x1 + 109, 614), at('PumpSwap', x1 + 124, 578, x1 + 343, 616)];
      const pairWords = [TWO, ICON, SLASH, SOL, ...BADGE];

      it('reads the chain name before `>`, lowercased, when both passes agree; the header crop includes the line', () => {
        const s = screen([...pairWords, ...chainLine('Solana')]);
        expect(parse(s).chain).toMatchObject({ status: 'read', value: 'solana', raw: 'Solana' });
        expect(parser.headerBox(s)!.y1).toBeGreaterThanOrEqual(606 - 111);
        expect(parse(screen([...pairWords, ...chainLine('BSC', 260)])).chain).toMatchObject({ status: 'read', value: 'bsc' });
      });

      it('null-not-guess: passes disagreeing, a name with punctuation, or no `>` leave it unread or absent', () => {
        expect(parse(screen([...pairWords, ...chainLine('Solana')]), screen([...pairWords, ...chainLine('Soiana')])).chain!.status).toBe('unreadable');
        // a name too far from `>` is not taken as its chain
        expect(parse(screen([...pairWords, at('BSC', 187, 577, 260, 606), at('>', 345, 580, 359, 604)])).chain!.status).toBe('absent');
        expect(parse(screen([...pairWords, ...chainLine('Sol.ana')])).chain!.status).not.toBe('read');
        expect(parse(screen([...pairWords, at('Solana', 187, 577, 318, 606)])).chain!.status).toBe('absent');
      });

      it('null-not-guess: a word both passes agree on but that is not a known chain name (a misread `Soiana`, an icon fused as `eSolana`) is unreadable, never a chain', () => {
        for (const name of ['Soiana', 'eSolana', 'Solano']) {
          const s = screen([...pairWords, ...chainLine(name)]);
          expect(parse(s, s).chain!.status, name).toBe('unreadable');
        }
      });

      it('the fixture check reports a chain read that differs from its label (T09: zero wrong values)', () => {
        const s = screen([...pairWords, ...chainLine('Solana')]);
        const box = parser.headerBox(s)!;
        const c: FixtureCase = { name: 'synthetic', labels: { ...NO_LABELS, source: 'dexscreener', ticker: 'TWO', quote: 'SOL', chain: 'BSC' }, pass1: s, pass2: s, pass2Box: box, cropUnavailable: false };
        expect(checkCase(c, [DEXSCREENER]).problems).toContain('chain: read solana, label BSC');
        expect(checkCase({ ...c, labels: { ...c.labels, chain: 'Solana' } }, [DEXSCREENER]).problems.filter((p) => p.startsWith('chain'))).toEqual([]);
      });

      it('without a pair line on screen there is no chain line to read', () => {
        expect(parse(screen([...chainLine('Solana')])).chain!.status).toBe('absent');
      });
    });

    it('pass 2 reading the icon with a letter leaves the ticker unread (both passes must agree)', () => {
      const s = screen([TWO, ICON, SLASH, SOL, ...BADGE]);
      const p2 = screen([TWO, at('[O', 415, 506, 441, 556), SLASH, SOL, ...BADGE]);
      expect(parse(s, p2).ticker.status).toBe('unreadable');
    });
  });

  it('is registered (dev fixtures pass with zero wrong values; the ticker is readable)', () => {
    expect(SPECS.map((s) => s.id)).toEqual(['dexscreener']);
    // the app's list of the same sources by display name is checked in app-client.test.ts
  });
});
