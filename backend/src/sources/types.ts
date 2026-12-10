/**
 * Extraction output (B5 "Output schema") and the per-source parser interface.
 * Parsers are deterministic: label anchors plus box geometry, never interpretation.
 */
import type { AddressFragment } from '../candidates.ts';
import type { Interval, PassAgreement } from '../intervals.ts';
import type { Box, OcrResult } from '../ocr.ts';

export type FieldStatus = 'read' | 'unreadable' | 'absent';

export interface TextField {
  raw: string | null;
  value: string | null;
  box: Box | null;
  status: FieldStatus;
}

export interface NumberField {
  raw: string | null;
  value: number | null;
  interval: Interval | null;
  decimals: number | null;
  notation: 'plain' | 'suffix' | 'subscript' | null;
  box: Box | null;
  pass_agreement: PassAgreement | null;
  status: FieldStatus;
}

export interface Extraction {
  source: { id: string; anchors_found: string[] };
  ticker: TextField;
  quote_symbol: TextField;
  address_fragments: Array<{ raw: string; fragment: AddressFragment; box: Box }>;
  price_usd: NumberField;
  market_cap_usd: NumberField;
  change_m5: NumberField;
  change_h1: NumberField;
  change_h6: NumberField;
  change_h24: NumberField;
  /**
   * The chain the page names (DexScreener: `Solana` in `Solana > PumpSwap` under the pair),
   * lowercased; absent where the source prints none. Only Solana is in scope (builder, Dec 10).
   */
  chain?: TextField;
}

export interface SourceParser {
  id: string;
  /** Anchor labels unique to the source (fixed from the T03 survey). */
  anchors: readonly string[];
  /** True when pass 1 shows this source's anchors. */
  detect(pass1: OcrResult): boolean;
  /** Header region for the 2× pass (image coordinates), or null. */
  headerBox(pass1: OcrResult): Box | null;
  /** Fields from both passes; a field the passes disagree on is unreadable. */
  parse(pass1: OcrResult, pass2: OcrResult | null): Extraction;
}

export const ABSENT_NUMBER: NumberField = {
  raw: null,
  value: null,
  interval: null,
  decimals: null,
  notation: null,
  box: null,
  pass_agreement: null,
  status: 'absent',
};

export const ABSENT_TEXT: TextField = { raw: null, value: null, box: null, status: 'absent' };
