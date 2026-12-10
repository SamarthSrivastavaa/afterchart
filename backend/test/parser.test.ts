/**
 * Source parser framework (T09, B5) on synthetic layouts of a fictional source. Real
 * sources are added from the T03 survey; their recorded fixtures are checked in
 * sources.fixtures.test.ts.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parsePrinted } from '../src/intervals.ts';
import type { Box, OcrResult } from '../src/ocr.ts';
import { detectSource } from '../src/sources/index.ts';
import { groupWords, makeParser, rowOnOneLine, symbolText, union, validateSpec } from '../src/sources/parser.ts';
import { checkCase, loadFixtures, readCount, type Labels } from './fixture-check.ts';
import { line, ocr, retext, shift, toCropCoords, within, word } from './layout.ts';
import { screen, SPEC } from './testsrc.ts';

const parser = makeParser(SPEC);
const HEADER = { x0: 0, y0: 0, x1: 1080, y1: 420 };
/** What pass 2 sees: the header, a pixel off after mapping back. */
const pass2Of = (r: OcrResult) => shift(within(r, HEADER), 1, 1);

describe('source detection', () => {
  it('needs every anchor in pass 1', () => {
    expect(parser.detect(screen())).toBe(true);
    const noTxns = ocr(screen().words.filter((w) => w.text !== 'Txns'));
    expect(parser.detect(noTxns)).toBe(false);
  });

  it('two sources matching the same screen is unsupported (null), one is that source', () => {
    const other = makeParser({ ...SPEC, id: 'other' });
    expect(detectSource(screen(), [parser])?.id).toBe('testsrc');
    expect(detectSource(screen(), [parser, other])).toBeNull();
  });

  it('anchors are matched exactly, case included', () => {
    const lower = ocr(screen().words.map((w) => (w.text === 'TESTSRC' ? word('testsrc', w.box.x0, w.box.y0) : w)));
    expect(parser.detect(lower)).toBe(false);
  });
});

describe('fields by label geometry, both passes agreeing', () => {
  it('reads every field of a clean screen', () => {
    const s = screen();
    const x = parser.parse(s, pass2Of(s));
    expect(x.source).toEqual({ id: 'testsrc', anchors_found: ['TESTSRC', 'Txns'] });
    expect(x.ticker).toMatchObject({ value: 'BONK', status: 'read' });
    expect(x.quote_symbol).toMatchObject({ value: 'SOL', status: 'read' });
    expect(x.price_usd).toMatchObject({ raw: '$0.0₄5123', status: 'read', notation: 'subscript', pass_agreement: 'agree' });
    expect(x.price_usd.value).toBeCloseTo(0.000005123, 15);
    expect(x.market_cap_usd).toMatchObject({ value: 1.2e6, notation: 'suffix', status: 'read' });
    expect([x.change_m5.value, x.change_h1.value, x.change_h6.value, x.change_h24.value]).toEqual([1.25, -3.1, 12, 150]);
    for (const f of [x.price_usd, x.market_cap_usd, x.change_m5, x.change_h1, x.change_h6, x.change_h24]) {
      expect(f.interval![0]).toBeLessThanOrEqual(f.value!);
      expect(f.interval![1]).toBeGreaterThanOrEqual(f.value!);
    }
    expect(x.address_fragments).toEqual([{ raw: '7xKX…gAsU', fragment: { kind: 'ends', prefix: '7xKX', suffix: 'gAsU' }, box: expect.any(Object) }]);
  });

  it('without pass 2 nothing is read: every number unreadable, no ticker, no fragment', () => {
    const x = parser.parse(screen(), null);
    for (const f of [x.price_usd, x.market_cap_usd, x.change_m5, x.change_h1, x.change_h6, x.change_h24]) {
      expect(f).toMatchObject({ status: 'unreadable', value: null, interval: null, pass_agreement: 'pass2_unreadable' });
    }
    expect(x.ticker.status).toBe('unreadable');
    expect(x.address_fragments).toEqual([]);
  });

  it('a digit the passes disagree on makes that field unreadable, and only that field', () => {
    const s = screen();
    const x = parser.parse(s, retext(pass2Of(s), '-3.1%', '-3.7%'));
    expect(x.change_h1).toMatchObject({ status: 'unreadable', pass_agreement: 'disagree', value: null, raw: '-3.1%' });
    expect(x.change_m5.status).toBe('read');
    expect(x.change_h6.status).toBe('read');
  });

  it('a sign or suffix the passes disagree on is unreadable', () => {
    const s = screen();
    expect(parser.parse(s, retext(pass2Of(s), '-3.1%', '+3.1%')).change_h1.status).toBe('unreadable');
    expect(parser.parse(s, retext(pass2Of(s), '$1.2M', '$1.2B')).market_cap_usd.status).toBe('unreadable');
  });

  it('pass 2 reading the value at another place on screen is not a second reading', () => {
    const s = screen();
    const p2 = pass2Of(s);
    const moved = { ...p2, words: p2.words.map((w) => (w.text === '+12.0%' ? word('+12.0%', 280, 310) : w)) };
    // y 310: still bound to 6H (gap 30 = 1.5 label heights) but not overlapping pass 1's box (y 290–310)
    expect(parser.parse(s, moved).change_h6).toMatchObject({ status: 'unreadable', pass_agreement: 'pass2_unreadable' });
    const sameSpot = { ...p2, words: p2.words.map((w) => (w.text === '+12.0%' ? word('+12.0%', 280, 300) : w)) };
    expect(parser.parse(s, sameSpot).change_h6.status).toBe('read');
  });

  it('a letter inside a number is unreadable, never corrected', () => {
    const s = screen({ m5: '+1.2S%' });
    const x = parser.parse(s, pass2Of(screen()));
    expect(x.change_m5).toMatchObject({ status: 'unreadable', pass_agreement: 'pass1_unreadable', raw: '+1.2S%' });
  });

  it('a field the survey says has no + sign is refused unless the source omits +', () => {
    const s = screen({ h6: '12.0%' });
    expect(parser.parse(s, pass2Of(s)).change_h6.status).toBe('unreadable');
    const omits = makeParser({ ...SPEC, fields: { ...SPEC.fields, change_h6: { ...SPEC.fields.change_h6!, options: { plusOmitted: true } } } });
    expect(omits.parse(s, pass2Of(s)).change_h6).toMatchObject({ status: 'read', value: 12 });
  });

  it('a missing label is absent; a duplicated label is unreadable', () => {
    const noCap = ocr(screen().words.filter((w) => w.text !== 'MKT' && w.text !== 'CAP'));
    expect(parser.parse(noCap, pass2Of(noCap)).market_cap_usd).toEqual(expect.objectContaining({ status: 'absent', raw: null }));
    const twice = screen({}, [...line(600, 160, ['MKT', 'CAP']), word('$9.9M', 600, 190)]);
    expect(parser.parse(twice, pass2Of(twice)).market_cap_usd.status).toBe('unreadable');
  });

  it('a second full change row (a selector with every label) makes the change fields unreadable', () => {
    const s = screen({}, [word('6H', 400, 640), word('24H', 460, 640)].map((w) => ({ ...w, box: { ...w.box, y0: 600, y1: 620 } })));
    const x = parser.parse(s, pass2Of(s));
    expect(x.change_m5.status).toBe('unreadable');
    expect(x.change_h24.status).toBe('unreadable');
    expect(x.price_usd.status).toBe('read');
  });

  it('the row rule picks the stats row over a partial selector', () => {
    const s = screen();
    expect(s.words.filter((w) => w.text === '5M')).toHaveLength(2);
    expect(parser.parse(s, pass2Of(s)).change_m5.status).toBe('read');
  });

  it('no value below the label within its maxGap (1.5 label heights) is unreadable', () => {
    const s = ocr(screen().words.map((w) => (w.text === '+150%' ? word('+150%', 410, 360) : w)));
    expect(parser.parse(s, pass2Of(s)).change_h24.status).toBe('unreadable');
  });

  it('a value touching another group on its line (a split number) is unreadable', () => {
    const s = screen({}, []);
    const split = ocr(s.words.flatMap((w) => (w.text === '$1.2M' ? [word('$1.2', 300, 190), word('3M', 345, 190)] : [w])));
    expect(parser.parse(split, pass2Of(split)).market_cap_usd.status).toBe('unreadable');
  });

  it('one value bound by two labels is unreadable for both', () => {
    // one wide value under both 5M (x 20–40) and 1H (x 150–170): x 25–175
    const s = ocr(screen().words.filter((w) => w.text !== '-3.1%' && w.text !== '+1.25%').concat([word('+77.7%', 25, 290, { cw: 25 })]));
    const x = parser.parse(s, pass2Of(s));
    expect(x.change_m5.status).toBe('unreadable');
    expect(x.change_h1.status).toBe('unreadable');
    // with only 5M in the spec the same value is read: the single-binding rule is what refused it
    const only5m = makeParser({ ...SPEC, fields: { change_m5: { ...SPEC.fields.change_m5!, row: undefined } } });
    const noSelector = ocr(s.words.filter((w) => w.box.y0 < 500)); // the selector's second 5M would be ambiguous
    expect(only5m.parse(noSelector, pass2Of(noSelector)).change_m5).toMatchObject({ status: 'read', value: 77.7 });
  });

  it('words Vision prints with no break form one value; with a space they do not', () => {
    const joined = ocr(screen().words.flatMap((w) => (w.text === '+1.25%' ? line(20, 290, [['+1.25', { brk: 'none' }], '%']) : [w])));
    expect(parser.parse(joined, pass2Of(joined)).change_m5).toMatchObject({ status: 'read', value: 1.25 });
    const spaced = ocr(screen().words.flatMap((w) => (w.text === '+1.25%' ? line(20, 290, ['+1.25', '%'], 2) : [w])));
    expect(parser.parse(spaced, pass2Of(spaced)).change_m5.status).toBe('unreadable');
  });

  it('a level of zero is not a price', () => {
    const s = screen({ price: ['$0.00'] });
    expect(parser.parse(s, pass2Of(s)).price_usd.status).toBe('unreadable');
  });
});

describe('subscript zeros from symbol boxes (B5)', () => {
  it('a small digit set low becomes a subscript digit', () => {
    expect(symbolText(word('$0.045123', 0, 0, { sub: [4] }).symbols)).toBe('$0.0₄5123');
    expect(symbolText(word('$0.045123', 0, 0).symbols)).toBe('$0.045123');
  });

  it('a small digit that is raised is unexplained: unreadable', () => {
    expect(symbolText(word('$0.045123', 0, 0, { raised: [4] }).symbols)).toBeNull();
    const s = screen({ price: ['$0.045123', { raised: [4] }] });
    expect(parser.parse(s, pass2Of(s)).price_usd.status).toBe('unreadable');
  });

  it('a subscript only one pass sees is unreadable', () => {
    const s = screen();
    const flat = screen({ price: ['$0.045123'] });
    expect(parser.parse(s, pass2Of(flat)).price_usd.pass_agreement).toBe('disagree');
  });

  it('a source with no subscript convention never reads one', () => {
    const noSub = makeParser({ ...SPEC, fields: { ...SPEC.fields, price_usd: { ...SPEC.fields.price_usd!, options: { dollar: 'required' } } } });
    const s = screen();
    expect(noSub.parse(s, pass2Of(s)).price_usd.status).toBe('unreadable');
  });

  it('subscript digits Vision returns as characters are kept', () => {
    const s = screen({ price: ['$0.0₄5123'] });
    expect(parser.parse(s, pass2Of(s)).price_usd).toMatchObject({ status: 'read', notation: 'subscript' });
  });
});

describe('ticker and pair', () => {
  it('two different pairs on screen: unreadable', () => {
    const s = screen({}, line(20, 700, ['WIF', '/', 'SOL']));
    const x = parser.parse(s, pass2Of(s));
    expect(x.ticker.status).toBe('unreadable');
    expect(x.quote_symbol.status).toBe('unreadable');
  });

  it('passes reading different tickers: unreadable', () => {
    const s = screen();
    expect(parser.parse(s, retext(pass2Of(s), 'BONK', 'BOINK')).ticker).toMatchObject({ status: 'unreadable', value: null, raw: 'BONK / SOL' });
  });

  it('pair printed as one word is read', () => {
    const s = ocr(screen().words.filter((w) => !['BONK', '/', 'SOL'].includes(w.text)).concat([word('BONK/SOL', 20, 100)]));
    expect(parser.parse(s, pass2Of(s)).ticker).toMatchObject({ status: 'read', value: 'BONK' });
  });

  it('no pair on screen: absent', () => {
    const s = ocr(screen().words.filter((w) => w.text !== '/'));
    expect(parser.parse(s, pass2Of(s)).ticker.status).toBe('absent');
  });
});

describe('address fragments', () => {
  it('a fragment the passes read differently is dropped', () => {
    const s = screen();
    expect(parser.parse(s, retext(pass2Of(s), '7xKX…gAsU', '7xKX…gA5U')).address_fragments).toEqual([]);
  });

  it('text that is not a base58 fragment is dropped', () => {
    const s = ocr(screen().words.map((w) => (w.text === '7xKX…gAsU' ? word('0xKX…gAsU', w.box.x0, w.box.y0) : w)));
    expect(parser.parse(s, pass2Of(s)).address_fragments).toEqual([]);
  });
});

describe('header box', () => {
  it('covers labels, values and the pair, padded by a label height, clamped to the page', () => {
    const b = parser.headerBox(screen())!;
    expect(b).toEqual({ x0: 0, y0: 80, x1: expect.any(Number), y1: 390 });
    expect(b.x1).toBeGreaterThan(450);
    expect(Number.isInteger(b.x1)).toBe(true);
  });

  it('is null when no label is found', () => {
    expect(parser.headerBox(ocr([word('TESTSRC', 0, 0), word('Txns', 0, 40)]))).toBeNull();
  });
});

describe('spec validation', () => {
  it('refuses specs that cannot be applied deterministically', () => {
    expect(() => validateSpec({ ...SPEC, anchors: ['TESTSRC'] })).toThrow(/anchors/);
    expect(() => validateSpec({ ...SPEC, id: 'Test Src' })).toThrow(/id/);
    expect(() => validateSpec({ ...SPEC, fields: { ...SPEC.fields, change_h1: { ...SPEC.fields.change_h1!, label: '5M' } } })).toThrow(/share a label/);
    expect(() => validateSpec({ ...SPEC, fields: { ...SPEC.fields, change_h1: { ...SPEC.fields.change_h1!, label: '1H ' } } })).toThrow(/spacing/);
  });
});

describe('grouping', () => {
  it('keeps label words out of values', () => {
    const g = groupWords(line(0, 0, [['PRICE', { brk: 'none' }], '$1.00']), new Set([0]));
    expect(g.map((x) => x.text)).toEqual(['$1.00']);
  });
});

describe('never a wrong value (property)', () => {
  const change = fc
    .tuple(fc.constantFrom('+', '-'), fc.integer({ min: 0, max: 9999 }), fc.integer({ min: 0, max: 2 }))
    .map(([s, n, d]) => `${s}${(n / 10 ** d).toFixed(d)}%`)
    .filter((t) => parsePrinted(t, { kind: 'change' }) !== null);
  const corrupt = (t: string, i: number, ch: string) => {
    const k = i % t.length;
    return t.slice(0, k) + ch + t.slice(k + 1);
  };

  it('a read field always equals the printed truth; corrupting one pass only ever gives null', () => {
    fc.assert(
      fc.property(
        fc.tuple(change, change, change, change),
        fc.constantFrom('m5', 'h1', 'h6', 'h24'),
        fc.nat(),
        fc.constantFrom('0', '1', '7', 'O', 'l', 'S', '.', ',', '-', '+', ''),
        fc.boolean(),
        ([m5, h1, h6, h24], which, pos, ch, inPass1) => {
          const truth = { m5, h1, h6, h24 };
          const clean = screen(truth);
          // not vacuous: the clean screen reads every change
          const ok = parser.parse(clean, pass2Of(clean));
          expect([ok.change_m5, ok.change_h1, ok.change_h6, ok.change_h24].every((f) => f.status === 'read')).toBe(true);
          const bad = screen({ ...truth, [which]: corrupt(truth[which], pos, ch) || '+' });
          const x = inPass1 ? parser.parse(bad, pass2Of(clean)) : parser.parse(clean, pass2Of(bad));
          for (const k of ['m5', 'h1', 'h6', 'h24'] as const) {
            const f = x[`change_${k}`];
            if (f.status !== 'read') continue;
            const t = parsePrinted(truth[k], { kind: 'change' })!;
            expect(f.value).toBe(t.value);
            expect(f.interval).toEqual(t.interval);
          }
        },
      ),
      { numRuns: 400 },
    );
  });
});

describe('recorded-fixture check (T09 acceptance tool) on a synthetic fixture in the recorded format', () => {
  const LABELS: Labels = {
    source: 'testsrc',
    ticker: 'BONK',
    quote: 'SOL',
    price_usd: { printed: '$0.0₄5123', value: '0.000005123' },
    market_cap_usd: { printed: '$1.2M', value: '1200000' },
    change_m5: { printed: '+1.25%', value: '1.25' },
    change_h1: { printed: '-3.1%', value: '-3.1' },
    change_h6: { printed: '+12.0%', value: '12.0' },
    change_h24: { printed: '+150%', value: '150' },
    fragments: ['7xKX…gAsU'],
  };

  function writeFixture(labels: Labels, o: { pass2?: boolean; crop?: (b: Box) => Box; unavailable?: boolean } = {}): string {
    const dir = mkdtempSync(join(tmpdir(), 'ac-fixture-'));
    const s = screen();
    const crop = (o.crop ?? ((b) => b))(parser.headerBox(s)!);
    writeFileSync(join(dir, 'cap-01.png.pass1.json'), JSON.stringify(s));
    if (o.unavailable) {
      writeFileSync(join(dir, 'cap-01.png.pass2.json'), JSON.stringify({ header_box: crop, status: 'crop_unavailable' }));
    } else if (o.pass2 !== false) {
      writeFileSync(join(dir, 'cap-01.png.pass2.json'), JSON.stringify({ crop_box: crop, scale: 3, result: toCropCoords(within(s, crop).words, { scale: 3, origin: { x: crop.x0, y: crop.y0 } }) }));
    }
    writeFileSync(join(dir, 'cap-01.png.labels.json'), JSON.stringify(labels));
    return dir;
  }
  const check = (labels: Labels, o?: Parameters<typeof writeFixture>[1], specs = [SPEC]) => checkCase(loadFixtures(writeFixture(labels, o))[0]!, specs);

  it('passes when every read value equals its label, through the recorded format and mapFromCrop', () => {
    const [c] = loadFixtures(writeFixture(LABELS));
    expect(readCount(c!, [SPEC])).toBe(6);
    expect(checkCase(c!, [SPEC])).toEqual({ problems: [], warnings: [] });
  });

  it('reports a value that differs from its label, one read where none is printed, a wrong ticker and a wrong source', () => {
    expect(check({ ...LABELS, change_h1: { printed: '-3.1%', value: '-3.2' }, market_cap_usd: null, ticker: 'BONC' }).problems).toEqual([
      'market_cap_usd: read $1.2M, label says not printed',
      'change_h1: read -3.1% = -3.1, label -3.1% = -3.2',
      'ticker: read BONK, label BONC',
    ]);
    expect(check({ ...LABELS, source: 'othersrc' }).problems).toEqual(['source: detected testsrc, label othersrc']);
  });

  it('catches a wrong subscript convention: the label carries the value typed by hand', () => {
    const total = { ...SPEC, fields: { ...SPEC.fields, price_usd: { ...SPEC.fields.price_usd!, options: { ...SPEC.fields.price_usd!.options, subscript: 'total' as const } } } };
    expect(check(LABELS, undefined, [total]).problems).toEqual(['price_usd: read $0.0₄5123 = 0.00005123, label $0.0₄5123 = 0.000005123']);
  });

  it('a detected source without pass 2, or with a pass 2 recorded for another header box, fails instead of passing empty', () => {
    expect(check(LABELS, { pass2: false }).problems).toEqual(['no pass2.json for a detected source: re-run scripts/ocr-dev.ts']);
    expect(check(LABELS, { crop: (b) => ({ ...b, y1: b.y1 - 5 }) }).problems).toEqual(['pass2.json was recorded with another header box: re-run scripts/ocr-dev.ts']);
  });

  it('a recorded crop_unavailable is parsed as production does (no pass 2: nulls, no problem), still checked for staleness', () => {
    const [c] = loadFixtures(writeFixture(LABELS, { unavailable: true }));
    expect(c!.pass2).toBeNull();
    expect(checkCase(c!, [SPEC])).toEqual({ problems: [], warnings: [] });
    expect(readCount(c!, [SPEC])).toBe(0);
    expect(check(LABELS, { unavailable: true, crop: (b) => ({ ...b, y1: b.y1 - 5 }) }).problems).toEqual(['pass2.json was recorded with another header box: re-run scripts/ocr-dev.ts']);
  });

  it('warns when a labelled, supported source is not detected', () => {
    const other = { ...SPEC, id: 'othersrc', anchors: ['OTHERSRC', 'Txns'] };
    expect(check({ ...LABELS, source: 'othersrc' }, undefined, [other])).toEqual({ problems: [], warnings: ['labelled othersrc, not detected'] });
  });

  it('refuses a labels file with unknown keys or a number without its value', () => {
    expect(() => loadFixtures(writeFixture({ ...LABELS, extra: 1 } as Labels))).toThrow();
    expect(() => loadFixtures(writeFixture({ ...LABELS, change_m5: { printed: '+1.25%' } } as unknown as Labels))).toThrow();
  });
});

describe('review regressions: paths that once gave a wrong read value', () => {
  it('a missing break does not join a number to a distant number (A)', () => {
    const s = ocr(screen().words.flatMap((w) => (w.text === '$1.2M' ? [word('$1.23', 300, 190, { brk: 'none' }), word('45', 380, 190)] : [w])));
    expect(parser.parse(s, pass2Of(s)).market_cap_usd.raw).not.toBe('$1.2345');
    expect(parser.parse(s, pass2Of(s)).market_cap_usd.status).toBe('unreadable');
  });

  it('a split ticker is not read as its last piece (D)', () => {
    const split = (a: string[], gap: number) => ocr(screen({}, [], { pair: null }).words.concat(line(20, 100, a, gap)));
    // Gaps from 0.4 to 0.95 text heights (h = 20): every gap a pair may span is also "touching".
    for (const gap of [8, 12, 15, 19]) {
      for (const parts of [['BON', 'K', '/', 'SOL'], ['BONK', '/', 'SO', 'L'], ['MOO', 'DENG', '/', 'SOL']]) {
        const s = split(parts, gap);
        const x = parser.parse(s, pass2Of(s));
        expect(x.ticker.status, `${parts.join(' ')} gap ${gap}`).toBe('unreadable');
        expect(x.quote_symbol.status, `${parts.join(' ')} gap ${gap}`).toBe('unreadable');
      }
    }
    // A taller neighbour counts within its own height (BONK / SO at h 20, then L at h 30, 22 px away).
    // The run spans x 20–110; L starts at 132 (gap 22 > 20, < 30).
    const tall = ocr(screen({}, [], { pair: null }).words.concat(line(20, 100, ['BONK', '/', 'SO'], 10), [word('L', 132, 95, { h: 30 })]));
    expect(parser.parse(tall, pass2Of(tall)).quote_symbol.status).toBe('unreadable');
    // Control: the same pair with nothing beside it is read.
    const s = split(['BONK', '/', 'SOL'], 12);
    expect(parser.parse(s, pass2Of(s)).ticker.value).toBe('BONK');
  });

  it('a date such as 12/09 is not a pair and does not make the real pair unreadable', () => {
    for (const date of ['12/09', '12 / 09']) {
      const s = ocr(screen().words.concat(line(700, 1500, date.split(' '))));
      const x = parser.parse(s, pass2Of(s));
      expect(x.ticker.value, date).toBe('BONK');
      expect(x.quote_symbol.value, date).toBe('SOL');
    }
  });

  it('a symbol with no text in a number makes it unreadable, never a plain reading of a subscript price (C)', () => {
    const w = word('$0.045123', 20, 190, { sub: [4] });
    const blank = { ...w, symbols: [...w.symbols, { text: '', box: { x0: 110, y0: 190, x1: 112, y1: 210 } }] };
    expect(symbolText(blank.symbols)).toBeNull();
    const s = ocr(screen().words.map((x) => (x.text === '$0.045123' ? blank : x)));
    expect(parser.parse(s, pass2Of(s)).price_usd.status).toBe('unreadable');
  });

  it('a digit between 0.75 and 0.9 of the median height is unclear: unreadable (B)', () => {
    const w = word('$0.045123', 0, 0);
    const shrink = (ratio: number) => w.symbols.map((sym, i) => (i === 4 ? { ...sym, box: { ...sym.box, y0: sym.box.y1 - 20 * ratio + 2, y1: sym.box.y1 + 2 } } : sym));
    expect(symbolText(shrink(0.78))).toBeNull();
    expect(symbolText(shrink(0.6))).toBe('$0.0₄5123');
    expect(symbolText(shrink(0.95))).toBe('$0.045123');
  });

  it('a label whose own value is unread does not reach an unrelated number beyond its maxGap (E)', () => {
    const right = makeParser({ ...SPEC, fields: { price_usd: { label: 'PRICE USD', placement: 'right', maxGap: 2, options: { dollar: 'required' } } } });
    const s = ocr(screen().words.filter((w) => w.text !== '$0.045123').concat([word('$3.21', 400, 160)]));
    expect(right.parse(s, pass2Of(s)).price_usd.status).toBe('unreadable');
    const near = ocr(screen().words.filter((w) => w.text !== '$0.045123').concat([word('$3.21', 130, 160)]));
    expect(right.parse(near, pass2Of(near)).price_usd).toMatchObject({ status: 'read', value: 3.21 });
  });

  it('two different values equally near in the row below are a tie: unreadable', () => {
    // 1H spans x 150–170 (centre 160). Both values overlap it, do not touch each other (gap 16 px),
    // and sit 28 px from its centre: a tie. Moving one 2 px away breaks the tie.
    const at = (x2: number) => ocr(screen().words.filter((w) => w.text !== '-3.1%').concat([word('-1.0%', 112, 290, { cw: 8 }), word('-2.0%', x2, 290, { cw: 8 })]));
    const tie = at(168);
    expect(parser.parse(tie, pass2Of(tie)).change_h1.status).toBe('unreadable');
    const near = at(170);
    expect(parser.parse(near, pass2Of(near)).change_h1).toMatchObject({ status: 'read', value: -1 });
  });

  it('a pair shown twice on screen is unreadable, even when it is the same pair', () => {
    const s = screen({}, line(20, 700, ['BONK', '/', 'SOL']));
    expect(parser.parse(s, pass2Of(s)).ticker.status).toBe('unreadable');
  });
});

describe('fragments and header box details', () => {
  it('reads the "..." form and a full address; never a fragment under a label the spec does not name (Q16)', () => {
    const dots = ocr(screen({}, [], { fragment: '7xKX...gAsU' }).words);
    expect(parser.parse(dots, pass2Of(dots)).address_fragments.map((f) => f.fragment)).toEqual([{ kind: 'ends', prefix: '7xKX', suffix: 'gAsU' }]);
    const addr = 'So11111111111111111111111111111111111111112';
    const full = ocr(screen({}, [], { fragment: addr }).words);
    expect(parser.parse(full, pass2Of(full)).address_fragments.map((f) => f.fragment)).toEqual([{ kind: 'full', address: addr }]);
    const wallet = ocr(screen({}, [...line(20, 380, ['Maker', '9xKX…hBsU'], 30)], { fragment: null }).words);
    expect(parser.parse(wallet, pass2Of(wallet)).address_fragments).toEqual([]);
  });

  it('spans the full image width; without a page size it pads the content instead', () => {
    expect(parser.headerBox(screen())).toMatchObject({ x0: 0, x1: 1080 });
    const noSize = { ...screen(), width: null, height: null };
    const b = parser.headerBox(noSize)!;
    expect(b.x0).toBe(0);
    expect(b.y1).toBe(390);
  });
});

describe('spec validation (review additions)', () => {
  it('refuses a label inside another label or an anchor, a missing maxGap and a spaced separator', () => {
    expect(() => validateSpec({ ...SPEC, fields: { ...SPEC.fields, change_h1: { ...SPEC.fields.change_h1!, label: 'CAP' } } })).toThrow(/inside "MKT CAP"/);
    expect(() => validateSpec({ ...SPEC, anchors: ['TESTSRC', 'Txns 5M'] })).toThrow(/inside "Txns 5M"/);
    expect(() => validateSpec({ ...SPEC, fields: { ...SPEC.fields, change_h1: { ...SPEC.fields.change_h1!, maxGap: 0 } } })).toThrow(/maxGap/);
    expect(() => validateSpec({ ...SPEC, pair: { separator: ' / ' } })).toThrow(/separator/);
  });
});

describe('never a wrong value under geometry noise (property)', () => {
  it('random subscript sizes and word gaps: a read price is always the drawn price', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.3, max: 1.2, noNaN: true }), fc.double({ min: -0.4, max: 0.6, noNaN: true }), fc.integer({ min: 0, max: 60 }), (ratio, drop, gap) => {
        // "$0.0" + one digit "4" of a given size and vertical drop + "5123" after a gap
        const head = word('$0.0', 20, 190, { brk: 'none' });
        const four = { text: '4', box: { x0: 60, y0: 190 + 20 * (1 - ratio) + 20 * drop, x1: 70, y1: 210 + 20 * drop } };
        const tail = word('5123', 70 + gap, 190);
        const w = { text: '$0.045123', box: union([head.box, four.box, tail.box]), symbols: [...head.symbols, four, ...tail.symbols], breakAfter: 'space' as const };
        const s = ocr(screen().words.map((x) => (x.text === '$0.045123' ? w : x)));
        const f = parser.parse(s, pass2Of(s)).price_usd;
        if (f.status !== 'read') return;
        // a small digit reads only as a subscript, a full-size one only as a plain digit; nothing in between
        if (ratio < 0.75) expect(f.value).toBeCloseTo(0.000005123, 15);
        else if (ratio >= 0.9) expect(f.value).toBeCloseTo(0.045123, 12);
        else expect.unreachable(`read ${f.raw} from a digit at ${ratio} of the height`);
      }),
      { numRuns: 400 },
    );
  });
});

describe('holes inside a number (Q40)', () => {
  it('symbolText: a hole over 0.25 digit heights between characters is null; tighter spacing reads', () => {
    const at = (x: number, t = '2') => ({ text: t, box: { x0: x, y0: 0, x1: x + 10, y1: 20 } });
    expect(symbolText([at(0), at(10), at(25)])).toBe('222'); // gaps 0 and 5 (0.25 × 20)
    expect(symbolText([at(0), at(10), at(26)])).toBeNull(); // gap 6
    expect(symbolText([at(0, '$'), at(16, '5')])).toBeNull(); // one digit is enough to apply it
    expect(symbolText([at(0, 'A'), at(40, 'B')])).toBe('AB'); // text without digits is not affected
  });
});

describe('a printed clock is never read (Q41)', () => {
  // The same fictional source with a price that needs no $, so bare clock digits would parse.
  const loose = makeParser({ ...SPEC, id: 'testsrc-loose', fields: { ...SPEC.fields, price_usd: { ...SPEC.fields.price_usd!, options: { subscript: 'additional' } } } });
  const read = (s: OcrResult) => loose.parse(s, pass2Of(s));
  // Below PRICE USD at y 190; the market cap sits on the same line at x 300, so these tests
  // move it off the line unless they are about it.
  const priceLine = (price: string, extra: ReturnType<typeof word>[]) =>
    ocr([...screen({ price: [price] }).words.map((w) => (w.text === '$1.2M' ? word('$1.2M', 300, 230) : w)), ...extra]);

  it('control: a bare number below PRICE USD reads when no clock is near', () => {
    expect(read(priceLine('13', [])).price_usd.value).toBe(13);
  });

  // Each case fails without the rule: the bound `13` is isolated (gaps over 0.5 heights).
  it.each([
    ['(UTC)', [word('(UTC)', 140, 190)]],
    ['(UTC+1)', [word('(UTC+1)', 140, 190)]],
    ['52(UTC)', [word('52(UTC)', 140, 190)]],
    ['a surviving 15:52', [word('15:52', 140, 190)]],
    ['a split 13 : 15 : 52 (UTC) with wide gaps', line(140, 190, [':', '15', ':', '52', '(UTC)'], 12)],
  ])('a value with a clock word near it on its line is unreadable: %s', (_, extra) => {
    const x = read(priceLine('13', extra));
    expect(x.price_usd.status).toBe('unreadable');
    expect(x.price_usd.value).toBeNull();
  });

  it('a clock word farther than 12 value heights along the line does not affect the value', () => {
    expect(read(priceLine('13', [word('(UTC)', 20 + 20 + 12 * 20 + 30, 190)])).price_usd.value).toBe(13);
  });

  it('on the default screen the clock also nulls the market cap on its line (a false null, allowed)', () => {
    const x = read(screen({}, [word('(UTC)', 140, 190)]));
    expect(x.price_usd.status).toBe('unreadable');
    expect(x.market_cap_usd.status).toBe('unreadable');
    expect(x.change_m5.status).toBe('read');
  });

  it('the number format alone refuses a whole clock as the value', () => {
    expect(read(priceLine('13:15:52', [])).price_usd.status).toBe('unreadable');
    expect(read(priceLine('13:15', [])).price_usd.status).toBe('unreadable');
  });
});

describe('layout detection, centring and number edges (Q43)', () => {
  const noRow = (drop: string) => ocr(screen().words.filter((w) => !(w.text === drop && w.box.y0 === 260)));
  it('detection needs the change-label row on one line, left to right, besides the anchors', () => {
    expect(parser.detect(screen())).toBe(true);
    expect(parser.detect(noRow('24H'))).toBe(true); // 3 of 4 (OCR misreads small labels: `1H` as `TH`)
    expect(parser.detect(ocr(noRow('24H').words.filter((w) => !(w.text === '6H' && w.box.y0 === 260))))).toBe(false); // the selector has 5M and 1H only
    // at least 3 labels, in the row's order, on one line
    const r = (y6: number, x6: number, y24: number) => [word('5M', 20, 260), word('1H', 150, 260), word('6H', x6, y6), word('24H', 410, y24)];
    expect(rowOnOneLine(r(260, 280, 260), SPEC.rowAnchor)).toBe(true);
    expect(rowOnOneLine(r(260, 280, 300), SPEC.rowAnchor)).toBe(true); // 24H on another line: 3 remain
    expect(rowOnOneLine(r(300, 280, 300), SPEC.rowAnchor)).toBe(false); // 2 + 2 on two lines
    expect(rowOnOneLine(r(260, 100, 300), SPEC.rowAnchor)).toBe(false); // 6H out of order, 24H elsewhere
    expect(rowOnOneLine([word('TH', 150, 260), word('5M', 20, 260), word('6H', 280, 260), word('24H', 410, 260)], SPEC.rowAnchor)).toBe(true); // `1H` misread
  });

  it('row rule: one misread row label loses only its own value; two labels alone (a timeframe selector) never bind', () => {
    const oneGone = ocr(screen().words.map((w) => (w.text === '1H' && w.box.y0 === 260 ? word('TH', w.box.x0, w.box.y0) : w)));
    const x = parser.parse(oneGone, pass2Of(oneGone));
    expect(x.change_h1.status).not.toBe('read');
    expect(x.change_m5).toMatchObject({ status: 'read', value: 1.25 });
    expect(x.change_h6).toMatchObject({ status: 'read', value: 12 });
    expect(x.change_h24).toMatchObject({ status: 'read', value: 150 });
    // only the selector's `5M` and `1H` remain: no change binds
    const twoLeft = ocr(screen().words.filter((w) => !(w.box.y0 === 260)));
    const y = parser.parse(twoLeft, pass2Of(twoLeft));
    for (const k of ['change_m5', 'change_h1', 'change_h6', 'change_h24'] as const) expect(y[k].status, k).not.toBe('read');
  });

  it('decimals by magnitude: a thousands comma read as a point (`1.023%`) is unreadable; printed forms read', () => {
    const spec = { ...SPEC, fields: { ...SPEC.fields, change_h24: { ...SPEC.fields.change_h24!, options: { grouping: true }, decimals: [[100, [0]], [0, [2]]] as const } } };
    const p = makeParser(spec);
    const h24 = (t: string) => {
      const r = ocr(screen().words.map((w) => (w.text === '+150%' ? word(t, 410, 290) : w)));
      return p.parse(r, pass2Of(r)).change_h24;
    };
    expect(h24('+1,023%')).toMatchObject({ status: 'read', value: 1023 });
    expect(h24('+150%')).toMatchObject({ status: 'read', value: 150 });
    expect(h24('+25.80%')).toMatchObject({ status: 'read', value: 25.8 });
    expect(h24('+1.023%').status).toBe('unreadable'); // 3 places: never printed
    expect(h24('+102.3%').status).toBe('unreadable'); // over 100 with a decimal
    expect(h24('+25.8%').status).toBe('unreadable'); // under 100 with 1 place
  });

  it('validation: rowAnchor needs 3+ distinct one-word labels; center only for below, > 0', () => {
    expect(() => validateSpec({ ...SPEC, rowAnchor: ['5M', '1H'] })).toThrow(/rowAnchor/);
    expect(() => validateSpec({ ...SPEC, rowAnchor: ['5M', '5M', '1H'] })).toThrow(/rowAnchor/);
    expect(() => validateSpec({ ...SPEC, rowAnchor: ['5M 1H', '6H', '24H'] })).toThrow(/rowAnchor/);
    const f = SPEC.fields;
    expect(() => validateSpec({ ...SPEC, fields: { ...f, change_m5: { ...f.change_m5!, center: 0 } } })).toThrow(/center/);
    expect(() => validateSpec({ ...SPEC, fields: { ...f, change_m5: { ...f.change_m5!, placement: 'right', center: 0.2 } } })).toThrow(/center/);
  });

  // A source that omits `+` and centres values under labels: a dropped leading minus must not read as a gain.
  const centred = makeParser({ ...SPEC, fields: { ...SPEC.fields, change_m5: { ...SPEC.fields.change_m5!, center: 0.2, options: { plusOmitted: true } } } });
  const m5Screen = (m5: ReturnType<typeof word>) => ocr(screen().words.map((w) => (w.text === '+1.25%' ? m5 : w)));
  const read = (r: OcrResult) => centred.parse(r, pass2Of(r)).change_m5;
  // label `5M` spans x 20-40 (centre 30); `-1.25%` (6 chars, 10 px each) centred under it starts at 0.
  it('center: a value centred under its label reads; the same value with its minus dropped is off centre, unreadable', () => {
    expect(read(m5Screen(word('-1.25%', 0, 290)))).toMatchObject({ status: 'read', value: -1.25 });
    expect(read(m5Screen(word('1.25%', 5, 290)))).toMatchObject({ status: 'read', value: 1.25 }); // centred (5-55), unsigned: a gain
    // `-1.25%` printed at x 0-60, OCR reports only `1.25%` at x 10-60: centre 35, off by 5 > 0.2 x 20
    expect(read(m5Screen(word('1.25%', 10, 290))).status).toBe('unreadable');
  });

  it('pass 2 reads the value at pass 1\'s place: it needs no labels of its own; two groups there, or none, give no second reading', () => {
    const r = screen();
    const noLabels = ocr(pass2Of(r).words.filter((w) => !['5M', '1H', '6H', '24H', 'PRICE', 'USD', 'MKT', 'CAP'].includes(w.text)));
    const x = parser.parse(r, noLabels);
    expect(x.change_h1).toMatchObject({ status: 'read', value: -3.1, pass_agreement: 'agree' });
    expect(x.price_usd.status).toBe('read');
    // `-3.1%` at x 150-200, y 290: pass 2 shows two groups over it (`-3.` and `1%`, 40 px apart), or nothing there
    const split = ocr([...noLabels.words.filter((w) => w.text !== '-3.1%'), word('-3.', 150, 290), word('1%', 175, 290)]);
    expect(parser.parse(r, split).change_h1).toMatchObject({ status: 'unreadable', pass_agreement: 'pass2_unreadable' });
    const gone = ocr(noLabels.words.filter((w) => w.text !== '-3.1%'));
    expect(parser.parse(r, gone).change_h1).toMatchObject({ status: 'unreadable', pass_agreement: 'pass2_unreadable' });
  });

  it('pass 2 at pass 1\'s place: two same-text groups there, a touching neighbour, a nearby clock, or a mere sliver of overlap give no second reading', () => {
    const r = screen();
    const base = ocr(pass2Of(r).words.filter((w) => w.text !== '-3.1%'));
    const h1 = (extra: ReturnType<typeof word>[]) => parser.parse(r, ocr([...base.words, ...extra])).change_h1;
    expect(h1([word('-3.1%', 151, 291)])).toMatchObject({ status: 'read', value: -3.1 }); // control
    expect(h1([word('-3.1%', 151, 291), word('-3.1%', 155, 293)]).status).toBe('unreadable'); // two there
    expect(h1([word('-3.1%', 151, 291), word('77', 203, 291)]).status).toBe('unreadable'); // not isolated
    expect(h1([word('-3.1%', 151, 291), word('12:30', 260, 291)]).status).toBe('unreadable'); // clock on the line
    expect(h1([word('-3.1%', 190, 291)]).status).toBe('unreadable'); // overlaps 11 of 50 px
  });

  it('a digit too wide for one glyph (two merged into one box) is unreadable: tesseract read `$113K` as `$13K` (Q43)', () => {
    const real = (spec: Array<[string, number]>) => {
      let x = 0;
      return spec.map(([t, w]) => {
        const sym = { text: t, box: { x0: x, y0: 0, x1: x + w, y1: 37 } };
        x += w + 4;
        return sym;
      });
    };
    // widths measured on the DexScreener screenshot
    expect(symbolText(real([['$', 22], ['1', 10], ['.', 8], ['9', 22], ['M', 32]]))).toBe('$1.9M');
    expect(symbolText(real([['$', 22], ['1', 25], ['3', 21], ['K', 24]]))).toBeNull();
    expect(symbolText(real([['$', 22], ['1', 25], ['M', 24]]))).toBeNull(); // no other digit: 25 > 0.6 x 37
    expect(symbolText(real([['$', 22], ['1', 10], ['M', 24]]))).toBe('$1M');
    expect(symbolText(real([['$', 22], ['0', 23], ['.', 8], ['0', 45], ['5', 22]]))).toBeNull(); // `00` in one box
  });

  it('edges: ink beyond the first or last character (a dropped minus inside the word box) is unreadable', () => {
    const w = word('-1.25%', 0, 290);
    const dropped = { ...w, text: '1.25%', symbols: w.symbols.slice(1) }; // box still covers the minus
    expect(groupWords([dropped])[0]!.text).toBeNull();
    const lastDropped = { ...w, text: '-1.25', symbols: w.symbols.slice(0, -1) };
    expect(groupWords([lastDropped])[0]!.text).toBeNull();
    expect(groupWords([w])[0]!.text).toBe('-1.25%');
    expect(read(m5Screen(dropped)).status).toBe('unreadable');
  });
});
