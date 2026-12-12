/**
 * Display formatting. Pure: the time-zone offset is passed in (from the device at the screen
 * layer), so the same result always renders the same text in tests.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad2 = (n: number) => String(n).padStart(2, '0')

/** Minutes east of UTC (IST = 330). `new Date().getTimezoneOffset()` is the negative of this. */
export type OffsetMinutes = number

function parts(ms: number, offset: OffsetMinutes) {
  const d = new Date(ms + offset * 60_000)
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), day: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() }
}

const dayText = (p: ReturnType<typeof parts>) => `${MONTHS[p.mo]} ${p.day} ${p.y}`
const timeText = (p: ReturnType<typeof parts>) => `${pad2(p.h)}:${pad2(p.mi)}`

/** `UTC+5:30`, `UTC−4`, `UTC`. */
export function offsetLabel(offset: OffsetMinutes): string {
  if (offset === 0) return 'UTC'
  const sign = offset > 0 ? '+' : '−'
  const a = Math.abs(offset)
  return `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${pad2(a % 60)}` : ''}`
}

/**
 * A window of minute starts [start, end] covers [start, end + 1 min): `Dec 14 2026, 14:05–14:20`,
 * or with the date repeated when it crosses midnight. Always with the year.
 */
export function rangeText(startIso: string, endIso: string, offset: OffsetMinutes): string {
  const a = parts(Date.parse(startIso), offset)
  const b = parts(Date.parse(endIso) + 60_000, offset)
  const sameDay = a.y === b.y && a.mo === b.mo && a.day === b.day
  return sameDay
    ? `${dayText(a)}, ${timeText(a)}–${timeText(b)}`
    : `${dayText(a)}, ${timeText(a)} – ${dayText(b)}, ${timeText(b)}`
}

/** The window as a UTC range with the local time beside it (E: "reads as a UTC range, with the local time beside it"). */
export function windowText(
  startIso: string,
  endIso: string,
  localOffset: OffsetMinutes,
): { utc: string; local: string | null } {
  return {
    utc: `${rangeText(startIso, endIso, 0)} UTC`,
    local: localOffset === 0 ? null : `${rangeText(startIso, endIso, localOffset)} ${offsetLabel(localOffset)}`,
  }
}

/** The phone's offset, as one number or as a function of the moment (daylight saving then, not now). */
export type OffsetSource = OffsetMinutes | ((ms: number) => OffsetMinutes)
export const offsetAt = (offset: OffsetSource, ms: number): OffsetMinutes =>
  typeof offset === 'function' ? offset(ms) : offset

/**
 * A moment in UTC, with the phone's local time beside it (docs/design.md: every time in UTC with
 * local time beside it): `Dec 9 2026, 08:30 UTC · 14:00 UTC+5:30`, the local date repeated when
 * it differs. Just the UTC part when the phone is on UTC.
 */
export function dateTimeText(ms: number, offset: OffsetSource): string {
  const u = parts(ms, 0)
  const o = offsetAt(offset, ms)
  const utc = `${dayText(u)}, ${timeText(u)} UTC`
  if (o === 0) return utc
  const l = parts(ms, o)
  const sameDay = l.y === u.y && l.mo === u.mo && l.day === u.day
  return `${utc} · ${sameDay ? '' : `${MONTHS[l.mo]} ${l.day}, `}${timeText(l)} ${offsetLabel(o)}`
}

/** The UTC day: `Dec 5 2026`. */
export function dayDateText(ms: number): string {
  return dayText(parts(ms, 0))
}

/** A decimal written out in full (never `1e-7`), trailing zeros dropped. */
export function plainDecimal(v: number, decimals: number): string {
  return v
    .toFixed(Math.min(100, Math.max(0, decimals)))
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '')
}

/**
 * USD price to 4 significant digits, written out in full (`$0.000005123`): never subscript
 * notation, whose conventions differ between apps (Q15).
 */
export function usd(v: number): string {
  if (!Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  const sign = v < 0 ? '−' : ''
  if (a >= 1000) return `${sign}$${Math.round(a).toLocaleString('en-US')}`
  if (a >= 1) return `${sign}$${a.toFixed(2)}`
  if (a === 0) return '$0'
  const decimals = Math.min(30, Math.max(2, 3 - Math.floor(Math.log10(a))))
  const plain = a.toFixed(decimals).replace(/(\.\d*?[1-9])0+$/, '$1')
  // Four or more zeros after the point: written with a subscript count, as DexScreener prints it
  // (every zero after the point counted, Q43): 0.00004211 → 0.0₄4211.
  const m = /^0\.(0{4,})(\d+)$/.exec(plain)
  return m ? `${sign}$0.0${subscript(m[1]!.length)}${m[2]}` : `${sign}$${plain}`
}

const SUB = '₀₁₂₃₄₅₆₇₈₉'
const subscript = (n: number) => String(n).replace(/\d/g, (d) => SUB[Number(d)]!)

export interface PriceParts {
  sign: string
  /** `$0`, `$42,415`. */
  whole: string
  /** `.` when decimals follow, else empty. */
  point: string
  /** Subscript zeros (`0` and its count), drawn small; null when written out. */
  zeros: { lead: string; count: number } | null
  /** The digits after the point (after any subscript zeros), drawn lighter. */
  decimals: string
}

/** usd() split for a hero number: the whole part, then lighter decimals. Joined, it is usd(v). */
export function priceParts(v: number): PriceParts {
  const t = usd(v)
  const sign = t.startsWith('−') ? '−' : ''
  const body = sign ? t.slice(1) : t
  const dot = body.indexOf('.')
  if (dot < 0) return { sign, whole: body, point: '', zeros: null, decimals: '' }
  const rest = body.slice(dot + 1)
  const m = /^0([₀-₉]+)(\d+)$/.exec(rest)
  if (!m) return { sign, whole: body.slice(0, dot), point: '.', zeros: null, decimals: rest }
  const count = Number([...m[1]!].map((c) => SUB.indexOf(c)).join(''))
  return { sign, whole: body.slice(0, dot), point: '.', zeros: { lead: '0', count }, decimals: m[2]! }
}

const UNITS = [
  { at: 1e9, suffix: 'B', digits: 2 },
  { at: 1e6, suffix: 'M', digits: 2 },
  { at: 1e3, suffix: 'K', digits: 1 },
] as const

/**
 * Compact USD for large sums: `$264.8K`, `$1.20M`. `down` rounds toward zero, for a lower
 * bound ("at least"), so the shown sum never exceeds the measured one.
 */
export function usdCompact(v: number, round: 'nearest' | 'down' = 'nearest'): string {
  if (!Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  const sign = v < 0 ? '−' : ''
  const r = (x: number, d: number) => {
    const k = 10 ** d
    return (round === 'down' ? Math.floor(x * k + 1e-9) : Math.round(x * k)) / k
  }
  for (let i = 0; i < UNITS.length; i++) {
    const u = UNITS[i]!
    if (a < u.at) continue
    const x = r(a / u.at, u.digits)
    // 999,960 rounds to 1000.0K: write it in the next unit up instead.
    if (x >= 1000 && i > 0)
      return `${sign}$${r(a / UNITS[i - 1]!.at, UNITS[i - 1]!.digits).toFixed(UNITS[i - 1]!.digits)}${UNITS[i - 1]!.suffix}`
    return `${sign}$${x.toFixed(u.digits)}${u.suffix}`
  }
  const x = r(a, 2)
  return x >= 1000 ? `${sign}$1.0K` : usd(v < 0 ? -x : x)
}

/** A fraction as a signed percentage: 0.1234 → `+12.3%`, −0.05 → `−5.0%`. */
export function pct(fraction: number): string {
  if (!Number.isFinite(fraction)) return '—'
  const p = fraction * 100
  const r = Math.abs(p) >= 1000 ? p.toFixed(0) : p.toFixed(1)
  if (Number(r) === 0) return '0.0%'
  return `${p > 0 ? '+' : '−'}${r.replace('-', '')}%`
}

/** Percentage points (already ×100): `+12.25 pp`. */
export function pp(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—'
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`
}

/** `3 days 4 hours`, `5 hours`, `12 minutes`. */
export function durationText(seconds: number): string {
  const m = Math.max(0, Math.round(seconds / 60))
  const d = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  if (d > 0) return h ? `${plural(d, 'day')} ${plural(h, 'hour')}` : plural(d, 'day')
  if (h > 0) return plural(h, 'hour')
  return plural(m, 'minute')
}

/** `7xKX…gAsU` for long addresses. */
export function shortAddress(a: string): string {
  return a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a
}

/** A price read aloud: `$0.002119` → `0.002119 dollars`; `$1.2M` → `1.2 million dollars`. */
export function spokenUsd(text: string): string {
  const m = /^(−|-)?\$([\d.,]+)([KMB])?$/.exec(text.trim())
  if (!m) return text
  const scale = m[3] === 'K' ? ' thousand' : m[3] === 'M' ? ' million' : m[3] === 'B' ? ' billion' : ''
  return `${m[1] ? 'minus ' : ''}${m[2]}${scale} dollars`
}

/** Every dollar amount in a sentence, read as words (for screen-reader labels). */
export function speakPrices(text: string): string {
  return text.replace(/[−-]?\$[\d.,]+[KMB]?/g, (m) => spokenUsd(m))
}
