/**
 * GMGN (gmgn.ai token page, mobile Chrome), source #1 from the T03 survey (docs/sources.md,
 * screenshot `Screenshot_20261210_184739_Chrome.png`, 1080 × 2340).
 *
 * Measured on that screenshot (pixel ink boxes; label height = cap height of the label):
 * - change chips `5m +31.41%` … `24h +31.41%`: labels 22 px tall, value 15–16 px right of
 *   its label (0.7 label heights), next chip 97 px on (4.4 heights). maxGap 1.5.
 * - `Price $0.0₅224`: label 23 px tall, value 16 px to its right (0.7 heights). maxGap 1.5.
 * - The timeframe selector (`1s 15s 30s 1m 5m 15m 1h`) repeats `5m` and `1h` but never all
 *   four change labels on one line, so the row rule keeps it out.
 * - Subscript zeros count every zero after the point (`total`), a provisional reading:
 *   `$0.0₅224` = 0.00000224; the unlabelled `$2.25K` is the market cap (toolbar `MC`
 *   selected, axis `2.26K`) and 0.00000224 × an assumed supply of 10⁹ = $2.24K, whereas
 *   `additional` gives $224. The supply is not on screen: confirm it in the app (Q15).
 *
 * Not read (Q39): the market cap (`$2.25K`, printed with no label), the ticker (no label,
 * no `TICKER / QUOTE` pair) and the address fragment (`9c7…ump`, no label, 6 characters).
 * Without a ticker the pool
 * search returns `no_ticker`, so this spec alone dates nothing.
 *
 * PLACEHOLDER(T09): not registered in `SPECS` until recorded OCR fixtures of GMGN dev
 * captures pass the fixture check (zero wrong values). Open points for those fixtures:
 * whether OCR splits the toolbar's `Price/MC` into a second `Price` word (that would
 * make the price ambiguous, so unreadable), whether both anchors appear on every page, and
 * whether OCR drops the subscript digit (a hole: unreadable, Q40).
 */
import type { SourceSpec } from './parser.ts';

const change = (label: string) => ({ label, placement: 'right' as const, maxGap: 1.5, row: 'chg', options: {} });

export const GMGN: SourceSpec = {
  id: 'gmgn',
  // Q43: never the logo (tesseract does not read the pixel-font `GMGN.AI`); provisional, from one screenshot.
  anchors: ['Total Tax', 'Price/MC'],
  rowAnchor: ['5m', '1h', '6h', '24h'],
  fields: {
    price_usd: { label: 'Price', placement: 'right', maxGap: 1.5, options: { dollar: 'required', suffix: 'forbidden', subscript: 'total' } },
    change_m5: change('5m'),
    change_h1: change('1h'),
    change_h6: change('6h'),
    change_h24: change('24h'),
  },
};
