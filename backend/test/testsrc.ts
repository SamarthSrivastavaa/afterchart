/** A fictional source (`testsrc`) for parser and pipeline tests: not a real app's layout. */
import type { OcrResult } from '../src/ocr.ts';
import type { SourceSpec } from '../src/sources/parser.ts';
import { line, ocr, word, type WordOpts } from './layout.ts';

export const SPEC: SourceSpec = {
  id: 'testsrc',
  anchors: ['TESTSRC', 'Txns'],
  rowAnchor: ['5M', '1H', '6H', '24H'],
  fields: {
    price_usd: { label: 'PRICE USD', placement: 'below', maxGap: 1.5, options: { dollar: 'required', suffix: 'forbidden', subscript: 'additional' } },
    market_cap_usd: { label: 'MKT CAP', placement: 'below', maxGap: 1.5, options: { dollar: 'required', suffix: 'required' } },
    change_m5: { label: '5M', placement: 'below', maxGap: 1.5, row: 'chg', options: {} },
    change_h1: { label: '1H', placement: 'below', maxGap: 1.5, row: 'chg', options: {} },
    change_h6: { label: '6H', placement: 'below', maxGap: 1.5, row: 'chg', options: {} },
    change_h24: { label: '24H', placement: 'below', maxGap: 1.5, row: 'chg', options: {} },
  },
  pair: { separator: '/' },
  fragments: [{ label: 'Pair', placement: 'right', maxGap: 3, kind: 'pool' }],
};

export interface Printed {
  price: [string, WordOpts?];
  mcap: string;
  m5: string;
  h1: string;
  h6: string;
  h24: string;
}
export const DEFAULT: Printed = { price: ['$0.045123', { sub: [4] }], mcap: '$1.2M', m5: '+1.25%', h1: '-3.1%', h6: '+12.0%', h24: '+150%' };

/** A full screen of the fictional source; `pair` and `fragment` null leave them out. */
export function screen(p: Partial<Printed> = {}, extra: OcrResult['words'] = [], o: { pair?: [string, string] | null; fragment?: string | null } = {}): OcrResult {
  const v = { ...DEFAULT, ...p };
  const pair: [string, string] | null = o.pair === undefined ? ['BONK', 'SOL'] : o.pair;
  const fragment = o.fragment === undefined ? '7xKX…gAsU' : o.fragment;
  return ocr([
    word('TESTSRC', 20, 40),
    ...(pair ? line(20, 100, [pair[0], '/', pair[1]]) : []),
    ...line(20, 160, ['PRICE', 'USD']),
    ...line(300, 160, ['MKT', 'CAP']),
    word(v.price[0], 20, 190, v.price[1]),
    word(v.mcap, 300, 190),
    word('5M', 20, 260),
    word('1H', 150, 260),
    word('6H', 280, 260),
    word('24H', 410, 260),
    word(v.m5, 20, 290),
    word(v.h1, 150, 290),
    word(v.h6, 280, 290),
    word(v.h24, 410, 290),
    ...(fragment ? line(20, 350, ['Pair', fragment], 30) : []),
    word('Txns', 20, 400),
    // a timeframe selector lower down: 5M and 1H again, but not a full change row
    ...line(20, 600, ['1m', '5M', '15m', '1H', '4h'], 40),
    ...extra,
  ]);
}
