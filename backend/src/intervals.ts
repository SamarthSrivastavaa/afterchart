/**
 * Printed numbers → intervals (B5). Pure functions, no I/O.
 *
 * Every printed number becomes a closed interval (a superset of B5's half-open one) that
 * contains every true value the source could have printed this way. Until a source's
 * rounding rule is measured (T14), the conservative union is used:
 *   positive v: [v − u/2, v + u]   (rounding ∪ truncation)
 *   negative v: [v − u,   v + u]   (rounding ∪ truncation toward zero ∪ floor)
 *   zero:       [−u, u]
 * where u is one unit in the last printed place. Intervals are widened outward by a
 * relative 1e-12 so floating-point error can never exclude a boundary value.
 *
 * Anything ambiguous returns null (unreadable) rather than a value. Options that depend
 * on how a source prints (currency sign, suffixes, thousands commas, subscript zeros) come
 * from the T03 survey and default to the strict choice.
 */

export type Interval = readonly [lo: number, hi: number];

/** Rounding rule of a source, measured in T14. `union` until then. */
export type RoundingRule = 'union' | 'round' | 'truncate' | 'floor';

/**
 * Subscript-zero convention, fixed per source from a T03 capture (cross-checked against
 * market cap ÷ supply). Not known yet for any source.
 * `total`:      0.0₄5123 = 4 zeros after the point, then 5123 = 0.00005123.
 * `additional`: 0.0₄5123 = 0.0, then 4 more zeros, then 5123 = 0.000005123.
 */
export type SubscriptConvention = 'additional' | 'total';

export type Presence = 'required' | 'forbidden' | 'optional';

export interface ParseOptions {
  /** `level`: a price or market cap (no sign, no %). `change`: a % change (sign, %). */
  kind: 'level' | 'change';
  rule?: RoundingRule;
  /** `$` before a level. Default `optional`; set `required` when the source prints it. */
  dollar?: Presence;
  /** K/M/B suffix. Default `optional`; `forbidden` where the source never abbreviates (B and 8 look alike). */
  suffix?: Presence;
  /** Accept thousands commas (`1,234.5`). Default false: OCR swaps `.` and `,`. */
  grouping?: boolean;
  /** Required to read subscript zeros (levels only); without it a subscript is unreadable. */
  subscript?: SubscriptConvention;
  /** Fewest zeros a subscript may stand for (formatters use it only when it saves space). Default 3. */
  minSubscriptZeros?: number;
  /** The source is known to omit `+` on positive changes (B5). */
  plusOmitted?: boolean;
}

export interface ParsedNumber {
  raw: string;
  /** Signed value in the field's unit (USD, or percentage points). */
  value: number;
  interval: Interval;
  /** Printed decimal places after expanding subscript zeros. */
  decimals: number;
  /** One unit in the last printed place, in the field's unit. */
  unit: number;
  notation: 'plain' | 'suffix' | 'subscript';
  /** Canonical digits for two-pass comparison: sign, expanded digits, exponent, notation. */
  key: string;
}

const SUFFIX_EXP = new Map([
  ['K', 3],
  ['M', 6],
  ['B', 9],
]);
const SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
/** No leading zeros; commas only in valid groups (and only when grouping is allowed). */
const PLAIN = /^(0|[1-9]\d*)(?:\.(\d+))?$/;
const GROUPED = /^([1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d+))?$/;
const SUBSCRIPT = /^0\.0([₀-₉]+)([1-9]\d*)$/;
const MINUS = /[−–‐‑﹣－]/g;
const REL_PAD = 1e-12;
/** Below this unit the value is outside any real price and doubles lose precision. */
const MIN_UNIT = 1e-30;

function pad(lo: number, hi: number): Interval {
  return [lo - Math.abs(lo) * REL_PAD, hi + Math.abs(hi) * REL_PAD];
}

function intervalFor(v: number, u: number, rule: RoundingRule): Interval {
  if (rule === 'round') return pad(v - u / 2, v + u / 2);
  if (rule === 'floor') return pad(v, v + u);
  if (v === 0) return pad(-u, u);
  if (rule === 'truncate') return v > 0 ? pad(v, v + u) : pad(v - u, v);
  return v > 0 ? pad(v - u / 2, v + u) : pad(v - u, v + u);
}

/** Parse one printed number. Returns null (unreadable) rather than guess. */
export function parsePrinted(raw: string, opts: ParseOptions): ParsedNumber | null {
  let s = raw.trim().replace(MINUS, '-');
  let sign: '+' | '-' | '' = '';
  if (s.startsWith('+') || s.startsWith('-')) {
    sign = s[0] as '+' | '-';
    s = s.slice(1);
  }

  if (opts.kind === 'level') {
    if (sign || s.endsWith('%')) return null;
    const hasDollar = s.startsWith('$');
    const dollar = opts.dollar ?? 'optional';
    if ((dollar === 'required' && !hasDollar) || (dollar === 'forbidden' && hasDollar)) return null;
    if (hasDollar) s = s.slice(1);
  } else {
    if (!s.endsWith('%')) return null;
    s = s.slice(0, -1);
  }

  let exp = 0;
  const exponent = SUFFIX_EXP.get(s.slice(-1));
  if (exponent !== undefined) {
    exp = exponent;
    s = s.slice(0, -1);
  }
  const suffix = opts.suffix ?? 'optional';
  if ((suffix === 'required' && !exp) || (suffix === 'forbidden' && exp)) return null;

  let digits: string; // expanded decimal string, e.g. "0.000005123"
  let decimals: number;
  let notation: ParsedNumber['notation'] = exp ? 'suffix' : 'plain';
  const plain = PLAIN.exec(s) ?? (opts.grouping ? GROUPED.exec(s) : null);
  const sub = plain ? null : SUBSCRIPT.exec(s);
  if (plain) {
    const int = plain[1]!.replace(/,/g, '');
    const frac = plain[2] ?? '';
    digits = frac ? `${int}.${frac}` : int;
    decimals = frac.length;
  } else if (sub) {
    if (!opts.subscript || opts.kind !== 'level' || exp) return null;
    const n = Number([...sub[1]!].map((ch) => SUBSCRIPT_DIGITS.indexOf(ch)).join(''));
    const zeros = opts.subscript === 'additional' ? 1 + n : n;
    if (zeros < (opts.minSubscriptZeros ?? 3)) return null;
    const mant = sub[2]!;
    digits = `0.${'0'.repeat(zeros)}${mant}`;
    decimals = zeros + mant.length;
    notation = 'subscript';
  } else {
    return null;
  }

  const magnitude = Number(`${digits}e${exp}`);
  const unit = Number(`1e${exp - decimals}`);
  if (!Number.isFinite(magnitude) || !(unit >= MIN_UNIT)) return null;

  if (opts.kind === 'change' && !sign && magnitude !== 0 && !opts.plusOmitted) return null;
  const value = magnitude === 0 ? 0 : sign === '-' ? -magnitude : magnitude;

  return {
    raw,
    value,
    interval: intervalFor(value, unit, opts.rule ?? 'union'),
    decimals,
    unit,
    notation,
    key: `${value < 0 ? '-' : ''}|${digits}|${exp}|${notation}`,
  };
}

export type PassAgreement = 'agree' | 'pass1_unreadable' | 'pass2_unreadable' | 'disagree';

/**
 * Two-pass agreement (B5): both OCR passes must read the field and agree on every digit,
 * the sign, the suffix and the notation. Strict: one pass never decides a digit alone
 * (docs/decisions/questions.md Q14).
 */
export function passAgreement(a: ParsedNumber | null, b: ParsedNumber | null): PassAgreement {
  if (!a) return 'pass1_unreadable';
  if (!b) return 'pass2_unreadable';
  return a.key === b.key ? 'agree' : 'disagree';
}

export function agreePasses(a: ParsedNumber | null, b: ParsedNumber | null): ParsedNumber | null {
  return passAgreement(a, b) === 'agree' ? a : null;
}
