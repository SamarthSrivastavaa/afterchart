/**
 * Supported sources. A screenshot whose anchors match no parser, or match more than one,
 * ends as CAN'T DATE "unsupported source" (B3 step 3).
 *
 * Each source is a `SourceSpec` (parser.ts) in its own file, `sources/<source>.ts` (B9),
 * written only from the T03 survey (docs/sources.md) and checked against recorded dev
 * fixtures (test/sources.fixtures.test.ts).
 *
 * Registered: DexScreener (`Info` tab), source #1 (builder, Dec 10). Its recorded dev fixtures
 * (26 captures, Dec 10) pass the fixture check with zero wrong values, and its pair rule reads
 * the ticker past the copy icon (Q44). GMGN (gmgn.ts) stays unregistered (skipped, Dec 10).
 */
import type { OcrResult } from '../ocr.ts';
import { DEXSCREENER } from './dexscreener.ts';
import { makeParser, type SourceSpec } from './parser.ts';
import type { SourceParser } from './types.ts';

export const SPECS: readonly SourceSpec[] = [DEXSCREENER];

export const PARSERS: readonly SourceParser[] = SPECS.map(makeParser);

/** The single parser whose anchors pass 1 shows; ambiguity (two parsers) is unsupported. */
export function detectSource(pass1: OcrResult, parsers: readonly SourceParser[] = PARSERS): SourceParser | null {
  const hits = parsers.filter((p) => p.detect(pass1));
  return hits.length === 1 ? hits[0]! : null;
}
