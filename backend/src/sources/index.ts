/**
 * Supported sources. A screenshot whose anchors match no parser ends as CAN'T DATE
 * "unsupported source" (B3 step 3).
 *
 * PLACEHOLDER(T09): no source parser yet. Anchors, field labels, sign and subscript
 * conventions come from the T03 survey (docs/sources.md), which needs real screenshots.
 * Until a parser is registered here, every check is CAN'T DATE "unsupported source".
 */
import type { OcrResult } from '../ocr.ts';
import type { SourceParser } from './types.ts';

export const PARSERS: readonly SourceParser[] = [];

/** The single parser whose anchors pass 1 shows; ambiguity (two parsers) is unsupported. */
export function detectSource(pass1: OcrResult, parsers: readonly SourceParser[] = PARSERS): SourceParser | null {
  const hits = parsers.filter((p) => p.detect(pass1));
  return hits.length === 1 ? hits[0]! : null;
}
