/**
 * DexScreener (dexscreener.com pair page, mobile Chrome, `Info` tab), source #1 (T03 survey,
 * docs/sources.md, screenshot `Screenshot_20261210_193536_Chrome.png`, 1080 × 2340).
 *
 * Measured on that screenshot with tesseract (word boxes; label height = cap height, 24 px):
 * - `PRICE USD` over `$0.001999`, `MKT CAP` over `$1.9M`: value 27 px below its label
 *   (1.1 label heights); centres within 2 px (0.1 heights). maxGap 1.5, center 0.2.
 * - `5M 1H 6H 24H` over `-4.26%  -0.36%  69.27%  932%`: 29 px below (1.2 heights); centres
 *   within 1.5 px. maxGap 1.5, center 0.2.
 * - Positive changes have no `+` (`69.27%`, `932%`), so `plusOmitted`. A minus OCR dropped
 *   would read as a gain: the value is then off centre by about half a label height (the
 *   minus is about 20 px wide), so `center` makes it unreadable, and a minus left inside the
 *   word box with no character is caught by the edge rule (parser.ts, Q43).
 * - The right-hand box `PRICE` (in SOL) never matches the two-word label `PRICE USD`.
 *
 * Detection (Q43): labels tesseract read on every dev capture, never the logo: `PRICE USD`,
 * `TXNS`, and 3 or more of `5M 1H 6H 24H` in order on one line (`1H` is often read `TH`,
 * `5M` as `SY`; `MKT CAP` was missed on 3 of 9, so it is not an anchor). GeckoTerminal
 * prints the same row in capitals but neither anchor.
 *
 * Ticker: `TWO [© / SOL ¢ #1`. The copy icon between the ticker and `/` and the badge icons
 * after the quote are set aside by the pair rule's `icons` option (Q44); a glyph read with a
 * letter or digit there still refuses the pair. Not read: the address fragment (only in the
 * URL bar, Q16). The market cap is read but used only with a fixed supply (B6).
 * Small prices: 10 of 26 dev captures print subscript zeros in `PRICE USD` (`$0.0₄4065`, every
 * zero after the point counted, Q43). OCR reads the subscript as `,` or merges it, so these
 * prices are refused (null), never guessed; no subscript convention is set.
 *
 * Registered in `SPECS` (Dec 10): the recorded OCR fixtures of the 26 dev captures pass the
 * fixture check with zero wrong values, and the ticker is read past the copy icon.
 */
import type { SourceSpec } from './parser.ts';

/** DexScreener prints 0 decimal places from 100% up (`319%`, `1,023%`) and 2 below (`2.53%`, `0.07%`): 11 dev captures, Q43. */
const CHANGE_DECIMALS = [[100, [0]], [0, [2]]] as const;
const change = (label: string) => ({
  label,
  placement: 'below' as const,
  maxGap: 1.5,
  center: 0.2,
  row: 'chg',
  options: { plusOmitted: true, grouping: true },
  decimals: CHANGE_DECIMALS,
});

export const DEXSCREENER: SourceSpec = {
  id: 'dexscreener',
  anchors: ['PRICE USD', 'TXNS'],
  rowAnchor: ['5M', '1H', '6H', '24H'],
  pair: { separator: '/', icons: true },
  // Chain names as DexScreener prints them (`Solana > PumpSwap`). Only `solana` is in scope;
  // the others are listed so that a page on them is refused as another chain (Q45), and any
  // word not listed is unreadable, never a chain.
  chainLine: {
    separator: '>',
    names: ['solana', 'bsc', 'ethereum', 'base', 'arbitrum', 'polygon', 'avalanche', 'optimism', 'robinhood', 'elysium', 'hyperevm', 'sui', 'ton', 'tron', 'sonic', 'abstract', 'blast', 'linea'],
  },
  fields: {
    price_usd: { label: 'PRICE USD', placement: 'below', maxGap: 1.5, center: 0.2, options: { dollar: 'required', suffix: 'forbidden' } },
    market_cap_usd: { label: 'MKT CAP', placement: 'below', maxGap: 1.5, center: 0.2, options: { dollar: 'required', suffix: 'required' } },
    change_m5: change('5M'),
    change_h1: change('1H'),
    change_h6: change('6H'),
    change_h24: change('24H'),
  },
};
