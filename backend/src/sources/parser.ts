/**
 * Source parser framework (B5). A supported source is described by a `SourceSpec` (anchor
 * labels, field labels, where each value sits relative to its label, and how the source
 * prints numbers), all taken from the T03 survey in docs/sources.md. `makeParser` turns a
 * spec into a `SourceParser`. Pure functions, no I/O.
 *
 * Text in the image is never interpreted: labels are matched exactly against the spec, and
 * a value is the text group nearest its label by box geometry. Every doubt returns null
 * (unreadable) rather than a guess:
 * - a label found more than once (after the row rule below) is ambiguous;
 * - a value group bound by two labels, touching another group on its line, or not
 *   matching the field's pattern is unreadable;
 * - both OCR passes must read the field at overlapping positions and agree on every digit,
 *   the sign, the suffix and the notation (intervals.ts `passAgreement`, Q14).
 */
import type { AddressFragment } from '../candidates.ts';
import { parsePrinted, passAgreement, type ParseOptions, type ParsedNumber } from '../intervals.ts';
import type { Box, OcrResult, OcrSymbol, OcrWord } from '../ocr.ts';
import { ABSENT_NUMBER, ABSENT_TEXT, type Extraction, type NumberField, type SourceParser, type TextField } from './types.ts';

export type NumberKey = 'price_usd' | 'market_cap_usd' | 'change_m5' | 'change_h1' | 'change_h6' | 'change_h24';
export const NUMBER_KEYS: readonly NumberKey[] = ['price_usd', 'market_cap_usd', 'change_m5', 'change_h1', 'change_h6', 'change_h24'];

/** Where a value sits relative to its label. */
export interface Binding {
  /** Exact label text, case-sensitive; words separated by single spaces. */
  label: string;
  placement: 'below' | 'right';
  /**
   * Labels sharing a row id must appear on one line together (e.g. the 5M 1H 6H 24H row).
   * Used to tell a stats row from the same words elsewhere (a timeframe selector).
   */
  row?: string;
  /**
   * Largest gap between label and value, in label heights, measured on the survey screenshots
   * (no default: a loose reach can bind a farther, unrelated number when the value is unread).
   */
  maxGap: number;
}

export interface NumberFieldSpec extends Binding {
  /** How the source prints this number (survey); `kind` comes from the field. */
  options: Omit<ParseOptions, 'kind'>;
}

export interface FragmentSpec extends Binding {
  /** Q16: only pair (pool) and token addresses, never wallets or transactions. */
  kind: 'pool' | 'token';
}

export interface SourceSpec {
  id: string;
  /** Labels unique to the source (2 or more); every one must appear in pass 1. */
  anchors: readonly string[];
  fields: Partial<Record<NumberKey, NumberFieldSpec>>;
  /** Ticker and quote printed as `TICKER <separator> QUOTE` on one line, e.g. `BONK / SOL`. */
  pair?: { separator: string };
  fragments?: readonly FragmentSpec[];
}

// ---- geometry ----------------------------------------------------------------------------

const height = (b: Box) => b.y1 - b.y0;
const centerX = (b: Box) => (b.x0 + b.x1) / 2;
const centerY = (b: Box) => (b.y0 + b.y1) / 2;

export function union(boxes: readonly Box[]): Box {
  return {
    x0: Math.min(...boxes.map((b) => b.x0)),
    y0: Math.min(...boxes.map((b) => b.y0)),
    x1: Math.max(...boxes.map((b) => b.x1)),
    y1: Math.max(...boxes.map((b) => b.y1)),
  };
}

/** Same text line: vertical overlap of at least half the smaller height. */
export function sameLine(a: Box, b: Box): boolean {
  const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return overlap >= 0.5 * Math.min(height(a), height(b));
}

const overlaps = (a: Box, b: Box) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);
const xOverlaps = (a: Box, b: Box) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0);

// ---- text groups -------------------------------------------------------------------------

/** Words Vision printed with no break between them (`$`, `0.0`, `₄5123`), as one unit. */
export interface Group {
  words: OcrWord[];
  /** Index of the first word in the OCR word list. */
  first: number;
  box: Box;
  /** Text from symbols, with digits set small and low rewritten as subscript digits; null if a small digit is not set low. */
  text: string | null;
}

const SUB = '₀₁₂₃₄₅₆₇₈₉';
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * Group text with subscript zeros detected from symbol boxes (B5): a digit smaller than
 * 0.75x the median digit height and set lower (centre below the full-size digits' median
 * centre) is a subscript digit. Anything unclear is null: a small digit not set lower, a
 * digit between 0.75x and 0.9x the median height (no clear size), a symbol that is not
 * exactly one character (its position cannot be told), or a hole between two characters
 * wider than HOLE digit heights (Q40: a subscript digit OCR dropped leaves a hole, and
 * `$0.0₅224` read as `$0.0224` would be a valid price 10⁴ times too high).
 */
export function symbolText(symbols: readonly OcrSymbol[]): string | null {
  const joined = symbols.map((s) => s.text).join('');
  if (symbols.some((s) => [...s.text].length !== 1)) return /[0-9]/.test(joined) ? null : joined;
  const digits = symbols.filter((s) => /^[0-9]$/.test(s.text));
  if (digits.length === 0) return joined;
  const h = median(digits.map((s) => height(s.box)));
  if (!(h > 0)) return null;
  for (let i = 1; i < symbols.length; i++) if (symbols[i]!.box.x0 - symbols[i - 1]!.box.x1 > HOLE * h) return null;
  if (digits.length < 2) return joined;
  const ratio = (s: OcrSymbol) => height(s.box) / h;
  if (digits.some((s) => ratio(s) >= SUB_MAX && ratio(s) < FULL_MIN)) return null;
  const full = digits.filter((s) => ratio(s) >= FULL_MIN);
  if (full.length === 0) return null;
  const cy = median(full.map((s) => centerY(s.box)));
  let out = '';
  for (const s of symbols) {
    if (/^[0-9]$/.test(s.text) && ratio(s) < SUB_MAX) {
      if (!(centerY(s.box) > cy)) return null;
      out += SUB[Number(s.text)];
    } else out += s.text;
  }
  return out;
}

/** Below this share of the median digit height a digit is small (B5); from it up to FULL_MIN it is unclear. */
const SUB_MAX = 0.75;
const FULL_MIN = 0.9;
/** Largest gap between two characters of a group with digits, in digit heights (Q40). */
const HOLE = 0.25;
/** Largest gap between words joined into one group, in text heights. */
const JOIN_GAP = 0.3;

/**
 * Consecutive words joined where Vision reports no break, they continue the line, and the
 * gap between them is at most 0.3 text heights (a missing break never joins distant text).
 */
export function groupWords(words: readonly OcrWord[], skip: ReadonlySet<number> = new Set()): Group[] {
  const groups: Group[] = [];
  let cur: { words: OcrWord[]; first: number } | null = null;
  const flush = () => {
    if (!cur) return;
    const symbols = cur.words.flatMap((w) => w.symbols);
    const joined = cur.words.map((w) => w.text).join('');
    // Symbols must account for every character, or subscript detection cannot be trusted.
    const text = symbols.length === [...joined].length ? symbolText(symbols) : /[0-9]/.test(joined) ? null : joined;
    groups.push({ words: cur.words, first: cur.first, box: union(cur.words.map((w) => w.box)), text });
    cur = null;
  };
  words.forEach((w, i) => {
    if (skip.has(i)) {
      flush();
      return;
    }
    const prev = cur?.words.at(-1);
    const close = prev ? w.box.x0 >= prev.box.x0 && w.box.x0 - prev.box.x1 <= JOIN_GAP * Math.min(height(prev.box), height(w.box)) : false;
    if (cur && prev && prev.breakAfter === 'none' && sameLine(prev.box, w.box) && close) cur.words.push(w);
    else {
      flush();
      cur = { words: [w], first: i };
    }
  });
  flush();
  return groups;
}

// ---- labels ------------------------------------------------------------------------------

interface LabelHit {
  box: Box;
  /** Word indices covered by the label. */
  indices: number[];
}

/** Every occurrence of a label: consecutive words equal to its tokens, on one line, left to right. */
export function findLabel(words: readonly OcrWord[], label: string): LabelHit[] {
  const tokens = label.split(' ');
  const hits: LabelHit[] = [];
  for (let i = 0; i + tokens.length <= words.length; i++) {
    const run = words.slice(i, i + tokens.length);
    if (!run.every((w, k) => w.text === tokens[k])) continue;
    if (!run.every((w, k) => k === 0 || (sameLine(run[k - 1]!.box, w.box) && w.box.x0 >= run[k - 1]!.box.x0))) continue;
    hits.push({ box: union(run.map((w) => w.box)), indices: run.map((_, k) => i + k) });
  }
  return hits;
}

/**
 * The single occurrence of each binding's label, or null when it is missing or ambiguous.
 * Labels sharing a row id keep only occurrences that sit on one line with an occurrence of
 * every other label in that row.
 */
function resolveLabels(words: readonly OcrWord[], bindings: ReadonlyMap<string, Binding>): Map<string, { hit: LabelHit | null; found: boolean }> {
  const all = new Map<string, LabelHit[]>();
  for (const [key, b] of bindings) all.set(key, findLabel(words, b.label));
  const out = new Map<string, { hit: LabelHit | null; found: boolean }>();
  for (const [key, b] of bindings) {
    let hits = all.get(key)!;
    const found = hits.length > 0;
    if (b.row !== undefined) {
      const peers = [...bindings].filter(([k, p]) => k !== key && p.row === b.row).map(([k]) => all.get(k)!);
      hits = hits.filter((h) => peers.every((ph) => ph.some((p) => sameLine(p.box, h.box))));
    }
    out.set(key, { hit: hits.length === 1 ? hits[0]! : null, found });
  }
  return out;
}

/** The value group for a label by box geometry, or null. */
function bindValue(label: Box, b: Binding, groups: readonly Group[]): Group | null {
  const h = height(label);
  if (!(h > 0)) return null;
  let candidates: Array<{ g: Group; d: number }>;
  if (b.placement === 'below') {
    const maxGap = b.maxGap * h;
    candidates = groups
      .filter((g) => g.box.y0 >= label.y1 - 0.25 * h && g.box.y0 - label.y1 <= maxGap && xOverlaps(g.box, label))
      .map((g) => ({ g, d: g.box.y0 - label.y1 }));
    if (candidates.length === 0) return null;
    // The nearest row below; within it, the group centred nearest the label.
    const top = Math.min(...candidates.map((c) => c.d));
    const row = candidates.filter((c) => c.d <= top + 0.5 * h);
    row.sort((p, q) => Math.abs(centerX(p.g.box) - centerX(label)) - Math.abs(centerX(q.g.box) - centerX(label)));
    if (row.length > 1 && Math.abs(centerX(row[0]!.g.box) - centerX(label)) === Math.abs(centerX(row[1]!.g.box) - centerX(label))) return null;
    return row[0]!.g;
  }
  const maxGap = b.maxGap * h;
  candidates = groups
    .filter((g) => sameLine(g.box, label) && g.box.x0 >= label.x1 - 0.25 * h && g.box.x0 - label.x1 <= maxGap)
    .map((g) => ({ g, d: g.box.x0 - label.x1 }));
  candidates.sort((p, q) => p.d - q.d);
  return candidates[0]?.g ?? null;
}

/** A value touching another group on its line may be a split number (`$1.2` `3M`): unreadable. */
function isolated(g: Group, groups: readonly Group[]): boolean {
  const h = height(g.box);
  return !groups.some((o) => o !== g && sameLine(o.box, g.box) && Math.max(o.box.x0 - g.box.x1, g.box.x0 - o.box.x1) < 0.5 * h);
}

/**
 * A printed clock is never read (Q41). A clock word has digits on both sides of a colon
 * (`13:15:52`, `15:52`) or `UTC` as a token (`(UTC)`, `(UTC+1)`, `52(UTC)`). A value with a
 * clock word on its line within CLOCK_REACH value heights is unreadable, so the digits of a
 * clock OCR split apart are never bound while a part with its colon, or `UTC`, survives.
 */
const CLOCK_WORD = /\d\s*:\s*\d|(^|[^A-Z])UTC([^A-Z]|$)/i;
/** A split `hh mm ss (UTC)` spans about 10 digit heights. */
const CLOCK_REACH = 12;
function nearClock(g: Group, words: readonly OcrWord[]): boolean {
  const h = height(g.box);
  const near = (b: Box) => Math.max(b.x0 - g.box.x1, g.box.x0 - b.x1) <= CLOCK_REACH * h;
  return g.words.some((w) => CLOCK_WORD.test(w.text)) || words.some((w) => CLOCK_WORD.test(w.text) && sameLine(w.box, g.box) && near(w.box));
}

interface PassRead {
  /** Bound value group per binding key (null when the label is missing or ambiguous, or no value binds). */
  values: Map<string, Group | null>;
  labels: Map<string, { hit: LabelHit | null; found: boolean }>;
}

/** Labels and their value groups for one pass. A group bound by two labels is dropped for both. */
function readPass(r: OcrResult, bindings: ReadonlyMap<string, Binding>): PassRead {
  const labels = resolveLabels(r.words, bindings);
  // Words of every label occurrence, resolved or not, are never part of a value.
  const labelWords = new Set<number>();
  for (const b of bindings.values()) for (const h of findLabel(r.words, b.label)) h.indices.forEach((i) => labelWords.add(i));
  const groups = groupWords(r.words, labelWords);
  const values = new Map<string, Group | null>();
  for (const [key, b] of bindings) {
    const hit = labels.get(key)!.hit;
    const g = hit ? bindValue(hit.box, b, groups) : null;
    values.set(key, g && isolated(g, groups) && !nearClock(g, r.words) ? g : null);
  }
  const uses = new Map<Group, number>();
  for (const g of values.values()) if (g) uses.set(g, (uses.get(g) ?? 0) + 1);
  for (const [key, g] of values) if (g && uses.get(g)! > 1) values.set(key, null);
  return { values, labels };
}

// ---- fields ------------------------------------------------------------------------------

const KIND: Record<NumberKey, 'level' | 'change'> = {
  price_usd: 'level',
  market_cap_usd: 'level',
  change_m5: 'change',
  change_h1: 'change',
  change_h6: 'change',
  change_h24: 'change',
};

function parseGroup(g: Group | null, key: NumberKey, spec: NumberFieldSpec): ParsedNumber | null {
  if (!g || g.text === null) return null;
  const p = parsePrinted(g.text, { ...spec.options, kind: KIND[key] });
  // A level of zero is not a price or a market cap.
  if (p && KIND[key] === 'level' && !(p.value > 0)) return null;
  return p;
}

function numberField(key: NumberKey, spec: NumberFieldSpec, p1: PassRead, p2: PassRead | null): NumberField {
  const label = p1.labels.get(key)!;
  if (!label.found) return ABSENT_NUMBER;
  const g1 = p1.values.get(key) ?? null;
  const g2 = p2?.values.get(key) ?? null;
  const a = parseGroup(g1, key, spec);
  // Pass 2 must read the same place on the screen, or it is not a second reading of this value.
  const b = g1 && g2 && overlaps(g1.box, g2.box) ? parseGroup(g2, key, spec) : null;
  const agreement = passAgreement(a, b);
  const raw = g1?.text ?? null;
  if (agreement !== 'agree' || !a) {
    return { ...ABSENT_NUMBER, raw, box: g1?.box ?? null, pass_agreement: label.hit ? agreement : null, status: 'unreadable' };
  }
  return { raw: a.raw, value: a.value, interval: a.interval, decimals: a.decimals, notation: a.notation, box: g1!.box, pass_agreement: 'agree', status: 'read' };
}

// ---- ticker and quote --------------------------------------------------------------------

const SYMBOL_CHARS = /^[\p{L}\p{N}$._-]{1,32}$/u;
/** A plausible ticker or quote: symbol characters with at least one letter (`12/09` is a date, not a pair). */
const isSymbol = (s: string) => SYMBOL_CHARS.test(s) && /\p{L}/u.test(s);

interface PairRead {
  ticker: string;
  quote: string;
  raw: string;
  box: Box;
  /** Other text touches the run: the ticker or quote may be part of a split word. */
  crowded: boolean;
}

/**
 * Every `TICKER sep QUOTE` on one line, from 1–3 consecutive groups at most one text height
 * apart, with no other text within one text height of either end (Vision may split a word:
 * `BON` `K / SOL` must not read as K; the radius is at least the gap allowed inside a pair, so
 * a piece close enough to join the run always counts as touching it).
 */
function findPairs(r: OcrResult, sep: string): PairRead[] {
  const groups = groupWords(r.words);
  const esc = sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^(\\S+?) ?${esc} ?(\\S+)$`, 'u');
  const out: PairRead[] = [];
  for (let i = 0; i < groups.length; i++) {
    for (let n = 1; n <= 3 && i + n <= groups.length; n++) {
      const run = groups.slice(i, i + n);
      if (run.some((g) => g.text === null)) break;
      const gapOk = (g: Group, k: number) => {
        if (k === 0) return true;
        const prev = run[k - 1]!.box;
        const gap = g.box.x0 - prev.x1;
        return sameLine(prev, g.box) && gap >= -0.25 * height(g.box) && gap <= height(g.box);
      };
      if (!run.every(gapOk)) break;
      const raw = run.map((g) => g.text).join(' ');
      const m = re.exec(raw);
      if (!m) continue;
      const [, ticker, quote] = m as unknown as [string, string, string];
      if (ticker.includes(sep) || quote.includes(sep) || !isSymbol(ticker) || !isSymbol(quote)) continue;
      const box = union(run.map((g) => g.box));
      const h = height(box);
      // The radius is the taller of the run and the neighbour: a gap that could join them in a pair.
      const crowded = groups.some((o) => {
        const r = Math.max(h, height(o.box));
        return !run.includes(o) && sameLine(o.box, box) && o.box.x1 >= box.x0 - r && o.box.x0 <= box.x1 + r;
      });
      out.push({ ticker, quote, raw: crowded ? `${raw} (touching other text)` : raw, box, crowded });
    }
  }
  return out;
}

/**
 * The single pair occurrence in a pass (runs of 1–3 groups over the same place count once),
 * null when there is none, 'ambiguous' for two places on screen (even the same pair twice)
 * or a pair touching other text.
 */
function onePair(r: OcrResult, sep: string): PairRead | null | 'ambiguous' {
  const pairs = findPairs(r, sep);
  if (pairs.length === 0) return null;
  const first = pairs[0]!;
  if (pairs.some((p) => p.crowded)) return 'ambiguous';
  return pairs.every((p) => p.ticker === first.ticker && p.quote === first.quote && overlaps(p.box, first.box)) ? first : 'ambiguous';
}

function pairFields(spec: SourceSpec, pass1: OcrResult, pass2: OcrResult | null): { ticker: TextField; quote: TextField } {
  if (!spec.pair) return { ticker: ABSENT_TEXT, quote: ABSENT_TEXT };
  const a = onePair(pass1, spec.pair.separator);
  if (a === null) return { ticker: ABSENT_TEXT, quote: ABSENT_TEXT };
  if (a === 'ambiguous') {
    const u: TextField = { raw: null, value: null, box: null, status: 'unreadable' };
    return { ticker: u, quote: u };
  }
  const b = pass2 ? onePair(pass2, spec.pair.separator) : null;
  const agree = b !== null && b !== 'ambiguous' && overlaps(a.box, b.box);
  const field = (v: string, other: string | undefined): TextField =>
    agree && v === other && isSymbol(v) ? { raw: a.raw, value: v, box: a.box, status: 'read' } : { raw: a.raw, value: null, box: a.box, status: 'unreadable' };
  return { ticker: field(a.ticker, agree ? (b as PairRead).ticker : undefined), quote: field(a.quote, agree ? (b as PairRead).quote : undefined) };
}

// ---- address fragments -------------------------------------------------------------------

const B58 = '[1-9A-HJ-NP-Za-km-z]';
const FRAGMENT = new RegExp(`^(${B58}+)(?:…|\\.\\.\\.)(${B58}+)$`);
const FULL = new RegExp(`^${B58}{32,44}$`);

function toFragment(text: string | null): AddressFragment | null {
  if (text === null) return null;
  if (FULL.test(text)) return { kind: 'full', address: text };
  const m = FRAGMENT.exec(text);
  return m ? { kind: 'ends', prefix: m[1]!, suffix: m[2]! } : null;
}

const sameFragment = (a: AddressFragment, b: AddressFragment) =>
  a.kind === 'full' ? b.kind === 'full' && a.address === b.address : b.kind === 'ends' && a.prefix === b.prefix && a.suffix === b.suffix;

// ---- the parser --------------------------------------------------------------------------

function bindingsOf(spec: SourceSpec): Map<string, Binding> {
  const m = new Map<string, Binding>();
  for (const k of NUMBER_KEYS) {
    const f = spec.fields[k];
    if (f) m.set(k, f);
  }
  (spec.fragments ?? []).forEach((f, i) => m.set(`fragment:${i}`, f));
  return m;
}

/** Throws on a spec that could not be applied deterministically (checked once at registration). */
export function validateSpec(spec: SourceSpec): void {
  if (!/^[a-z0-9-]+$/.test(spec.id)) throw new Error(`source id: ${spec.id}`);
  if (spec.anchors.length < 2 || spec.anchors.some((a) => !/^\S+( \S+)*$/.test(a))) throw new Error(`${spec.id}: needs 2 or more anchors`);
  const labels = [...bindingsOf(spec).values()].map((b) => b.label);
  if (labels.some((l) => !/^\S+( \S+)*$/.test(l))) throw new Error(`${spec.id}: label spacing`);
  if (new Set(labels).size !== labels.length) throw new Error(`${spec.id}: two fields share a label`);
  if (spec.pair && !/^\S+$/.test(spec.pair.separator)) throw new Error(`${spec.id}: pair separator`);
  for (const b of bindingsOf(spec).values()) if (!(Number.isFinite(b.maxGap) && b.maxGap > 0)) throw new Error(`${spec.id}: ${b.label} needs a maxGap from the survey`);
  // A label inside another label or an anchor would match there and bind that phrase's value.
  const contains = (outer: string, inner: string) => ` ${outer} `.includes(` ${inner} `);
  for (const l of labels) {
    for (const o of [...labels, ...spec.anchors]) if (o !== l && contains(o, l)) throw new Error(`${spec.id}: label "${l}" is inside "${o}"`);
  }
}

export function makeParser(spec: SourceSpec): SourceParser {
  validateSpec(spec);
  const bindings = bindingsOf(spec);
  const anchorsIn = (r: OcrResult) => spec.anchors.filter((a) => findLabel(r.words, a).length > 0);

  return {
    id: spec.id,
    anchors: spec.anchors,
    detect: (pass1) => anchorsIn(pass1).length === spec.anchors.length,

    headerBox(pass1) {
      const p = readPass(pass1, bindings);
      const boxes: Box[] = [];
      for (const [key] of bindings) {
        const hit = p.labels.get(key)!.hit;
        if (hit) boxes.push(hit.box);
        const g = p.values.get(key);
        if (g) boxes.push(g.box);
      }
      if (boxes.length === 0) return null;
      if (spec.pair) {
        const pr = onePair(pass1, spec.pair.separator);
        if (pr && pr !== 'ambiguous') boxes.push(pr.box);
      }
      const u = union(boxes);
      const pad = median(boxes.map(height));
      // Full image width: a value cut at the header's edge in pass 1 must not be cut the same way in pass 2.
      const x0 = 0;
      const y0 = Math.max(0, Math.floor(u.y0 - pad));
      const x1 = Math.ceil(pass1.width === null ? u.x1 + pad : pass1.width);
      const y1 = Math.ceil(pass1.height === null ? u.y1 + pad : Math.min(pass1.height, u.y1 + pad));
      return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
    },

    parse(pass1, pass2) {
      const p1 = readPass(pass1, bindings);
      const p2 = pass2 ? readPass(pass2, bindings) : null;
      const num = (k: NumberKey) => (spec.fields[k] ? numberField(k, spec.fields[k], p1, p2) : ABSENT_NUMBER);
      const { ticker, quote } = pairFields(spec, pass1, pass2);
      const address_fragments: Extraction['address_fragments'] = [];
      (spec.fragments ?? []).forEach((_, i) => {
        const key = `fragment:${i}`;
        const g1 = p1.values.get(key) ?? null;
        const g2 = p2?.values.get(key) ?? null;
        const f1 = toFragment(g1?.text ?? null);
        const f2 = g1 && g2 && overlaps(g1.box, g2.box) ? toFragment(g2.text) : null;
        if (f1 && f2 && sameFragment(f1, f2)) address_fragments.push({ raw: g1!.text!, fragment: f1, box: g1!.box });
      });
      return {
        source: { id: spec.id, anchors_found: anchorsIn(pass1) },
        ticker,
        quote_symbol: quote,
        address_fragments,
        price_usd: num('price_usd'),
        market_cap_usd: num('market_cap_usd'),
        change_m5: num('change_m5'),
        change_h1: num('change_h1'),
        change_h6: num('change_h6'),
        change_h24: num('change_h24'),
      };
    },
  };
}
