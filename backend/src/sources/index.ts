/**
 * Supported sources. A screenshot whose anchors match no parser, or match more than one,
 * ends as CAN'T DATE "unsupported source" (B3 step 3).
 *
 * Each source is a `SourceSpec` (parser.ts) in its own file, `sources/<source>.ts` (B9),
 * written only from the T03 survey (docs/sources.md) and checked against recorded dev
 * fixtures (test/sources.fixtures.test.ts).
 *
 * PLACEHOLDER(T09): no source is registered yet. Anchors, field labels, sign and subscript
 * conventions come from the T03 survey, which needs real screenshots. Until a spec is
 * registered here, every check is CAN'T DATE "unsupported source".
 */
import type { OcrResult } from '../ocr.ts';
import { makeParser, type SourceSpec } from './parser.ts';
import type { SourceParser } from './types.ts';

export const SPECS: readonly SourceSpec[] = [];

export const PARSERS: readonly SourceParser[] = SPECS.map(makeParser);

/** The single parser whose anchors pass 1 shows; ambiguity (two parsers) is unsupported. */
export function detectSource(pass1: OcrResult, parsers: readonly SourceParser[] = PARSERS): SourceParser | null {
  const hits = parsers.filter((p) => p.detect(pass1));
  return hits.length === 1 ? hits[0]! : null;
}
