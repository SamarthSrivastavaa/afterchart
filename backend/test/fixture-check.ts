/**
 * T09 acceptance check for one recorded dev capture: every parsed value equals the hand
 * label or is null. Returns the problems (empty = pass) and warnings. Used by
 * sources.fixtures.test.ts on real fixtures and tested on a synthetic one.
 *
 * Each number label gives the printed text and the value typed by hand as a plain decimal
 * (`0.0₄5123` → `0.000005123`, using the convention cross-checked against market cap ÷
 * supply), so a wrong subscript, sign or suffix convention in the spec cannot agree with
 * itself. List only pair and token address fragments (never wallet or transaction ones).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { mapFromCrop, type Box, type OcrResult } from '../src/ocr.ts';
import { detectSource } from '../src/sources/index.ts';
import { makeParser, NUMBER_KEYS, type SourceSpec } from '../src/sources/parser.ts';

/** Text exactly as shown, or null when not printed or not legible. */
const Printed = z.string().min(1).nullable();
/** A number as printed (subscript digits as ₀–₉) and its value as a plain decimal in USD or percentage points. */
const PrintedNumber = z.strictObject({ printed: z.string().min(1), value: z.string().regex(/^-?\d+(\.\d+)?$/) }).nullable();
export const LabelsSchema = z.strictObject({
  /** Source id as in sources/<id>.ts, or null for a screenshot from no surveyed source. */
  source: z.string().nullable(),
  ticker: Printed,
  quote: Printed,
  price_usd: PrintedNumber,
  market_cap_usd: PrintedNumber,
  change_m5: PrintedNumber,
  change_h1: PrintedNumber,
  change_h6: PrintedNumber,
  change_h24: PrintedNumber,
  /** Pair and token address fragments as printed, e.g. `7xKX…gAsU`. */
  fragments: z.array(z.string()),
  /** The chain name as printed under the pair (`Solana`), or null/omitted when not on screen. */
  chain: Printed.optional(),
});
export type Labels = z.infer<typeof LabelsSchema>;

const BoxSchema = z.object({ x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number() });
/** An OCR result exactly as the engine returned it (ocr.ts `OcrResult`, Q42). */
export const OcrResultSchema = z.object({
  text: z.string(),
  words: z.array(
    z.object({
      text: z.string(),
      box: BoxSchema,
      symbols: z.array(z.object({ text: z.string(), box: BoxSchema })),
      breakAfter: z.enum(['none', 'space', 'line']),
    }),
  ),
  width: z.number().nullable(),
  height: z.number().nullable(),
});
export const Pass2File = z.union([
  z.object({
    /** The header box the parser chose (what the stale check compares). */
    header_box: BoxSchema.optional(),
    crop_box: BoxSchema,
    scale: z.number().positive(),
    /** Pass 2 as the engine returned it, in crop coordinates (numeric re-read included). */
    result: OcrResultSchema,
  }),
  /** This image cannot have the crop (production's crop_unavailable): parsed with no pass 2, as production does. */
  z.object({ header_box: BoxSchema, status: z.literal('crop_unavailable') }),
]);

export interface FixtureCase {
  name: string;
  labels: Labels;
  pass1: OcrResult;
  pass2: OcrResult | null;
  /** The header box pass 2 was recorded for (crop_box in older files). */
  pass2Box: Box | null;
  /** True when pass2.json records that this image cannot have the crop. */
  cropUnavailable: boolean;
}

/** Every `<name>.labels.json` in `dir` with its `.pass1.json` and optional `.pass2.json`. */
export function loadFixtures(dir: string): FixtureCase[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.labels.json'))
    .sort()
    .map((f) => {
      const name = f.slice(0, -'.labels.json'.length);
      const read = (suffix: string) => JSON.parse(readFileSync(`${dir}/${name}${suffix}`, 'utf8')) as unknown;
      const p2 = existsSync(`${dir}/${name}.pass2.json`) ? Pass2File.parse(read('.pass2.json')) : null;
      return {
        name,
        labels: LabelsSchema.parse(read('.labels.json')),
        pass1: OcrResultSchema.parse(read('.pass1.json')),
        pass2: p2 && 'result' in p2 ? mapFromCrop(p2.result, p2.crop_box, p2.scale) : null,
        pass2Box: p2 ? (p2.header_box ?? ('crop_box' in p2 ? p2.crop_box : null)) : null,
        cropUnavailable: p2 !== null && 'status' in p2,
      };
    });
}

export interface CheckOutcome {
  /** Wrong values and unusable recordings: each fails the case. */
  problems: string[];
  /** Nulls worth a look (a surveyed source that was not detected). */
  warnings: string[];
}

/** Problems in one case under the given specs; nulls (unread fields, no source) are allowed. */
export function checkCase(c: FixtureCase, specs: readonly SourceSpec[]): CheckOutcome {
  const parsers = specs.map(makeParser);
  const parser = detectSource(c.pass1, parsers);
  const warnings: string[] = [];
  if (!parser) {
    if (specs.some((s) => s.id === c.labels.source)) warnings.push(`labelled ${c.labels.source}, not detected`);
    return { problems: [], warnings };
  }
  if (parser.id !== c.labels.source) return { problems: [`source: detected ${parser.id}, label ${c.labels.source}`], warnings };
  // A detected source needs its pass 2, recorded with the header box the parser chooses now.
  if (!c.pass2 && !c.cropUnavailable) return { problems: ['no pass2.json for a detected source: re-run scripts/ocr-dev.ts'], warnings };
  const want = parser.headerBox(c.pass1);
  const got = c.pass2Box;
  if (got && (!want || want.x0 !== got.x0 || want.y0 !== got.y0 || want.x1 !== got.x1 || want.y1 !== got.y1)) {
    return { problems: ['pass2.json was recorded with another header box: re-run scripts/ocr-dev.ts'], warnings };
  }
  const x = parser.parse(c.pass1, c.pass2);
  const problems: string[] = [];
  for (const k of NUMBER_KEYS) {
    const f = x[k];
    if (f.status !== 'read') continue;
    const label = c.labels[k];
    if (label === null) {
      problems.push(`${k}: read ${f.raw}, label says not printed`);
      continue;
    }
    const v = Number(label.value);
    const close = Math.abs(f.value! - v) <= 1e-12 * Math.max(1, Math.abs(v));
    const inside = f.interval![0] <= v && v <= f.interval![1];
    if (f.raw !== label.printed || !close || !inside) problems.push(`${k}: read ${f.raw} = ${f.value}, label ${label.printed} = ${label.value}`);
  }
  if (x.ticker.status === 'read' && x.ticker.value !== c.labels.ticker) problems.push(`ticker: read ${x.ticker.value}, label ${c.labels.ticker}`);
  if (x.quote_symbol.status === 'read' && x.quote_symbol.value !== c.labels.quote) problems.push(`quote: read ${x.quote_symbol.value}, label ${c.labels.quote}`);
  for (const fr of x.address_fragments) if (!c.labels.fragments.includes(fr.raw)) problems.push(`fragment: read ${fr.raw}`);
  if (x.chain?.status === 'read' && x.chain.value !== (c.labels.chain ?? null)?.toLowerCase()) problems.push(`chain: read ${x.chain.value}, label ${c.labels.chain ?? null}`);
  return { problems, warnings };
}

/** Fields read per case, for the coverage line in the decisions log. */
export function readCount(c: FixtureCase, specs: readonly SourceSpec[]): number {
  const parser = detectSource(c.pass1, specs.map(makeParser));
  if (!parser) return 0;
  const x = parser.parse(c.pass1, c.pass2);
  return NUMBER_KEYS.filter((k) => x[k].status === 'read').length;
}
