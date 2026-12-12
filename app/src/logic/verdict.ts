/**
 * The verdict card (v3 Result): the state, one deterministic sentence, the moment in UTC once,
 * the local time underneath with the zone's abbreviation, and how long ago. Pure: `now` and the
 * local offset/zone are passed in, so the same result renders the same text in tests.
 */
import type { CheckResult } from '../api/types'
import { offsetAt, offsetLabel, type OffsetSource } from './format'
import { reasonText } from './reasons'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

function at(ms: number, offsetMin: number) {
  const d = new Date(ms + offsetMin * 60_000)
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth(),
    day: d.getUTCDate(),
    hm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
  }
}

/** `Dec 5, 09:20–09:23`, the year added when it is not this year; the date repeated across midnight. */
export function momentRange(startMs: number, endMs: number, offsetMin: number, nowMs: number): string {
  const a = at(startMs, offsetMin)
  const b = at(endMs, offsetMin)
  const year = a.y !== at(nowMs, offsetMin).y ? ` ${a.y}` : ''
  const day = (p: typeof a) => `${MONTHS[p.mo]} ${p.day}`
  return a.y === b.y && a.mo === b.mo && a.day === b.day
    ? `${day(a)}${year}, ${a.hm}–${b.hm}`
    : `${day(a)}${year}, ${a.hm} – ${day(b)}, ${b.hm}`
}

/** Keeps a time range on one line: word joiners around the en dash. */
const unbreakable = (range: string) => range.replace(/–/g, '\u2060–\u2060')

/** `4 days ago`, `3 hours ago`, `just now`: how long before now the moment ended. */
export function ago(ms: number, nowMs: number): string {
  const m = Math.max(0, Math.floor((nowMs - ms) / 60_000))
  if (m < 1) return 'just now'
  const [n, u] = m >= 2 * 1440 ? [Math.round(m / 1440), 'day'] : m >= 120 ? [Math.round(m / 60), 'hour'] : [m, 'minute']
  return `${n} ${u}${n === 1 ? '' : 's'} ago`
}

export interface Verdict {
  state: CheckResult['state']
  badge: 'DATED' | 'SEVERAL MOMENTS' | "CAN'T DATE"
  /** A small label above the title (`Taken`), or null. */
  kicker: string | null
  /**
   * From a template: `Dec 5, 09:20–09:23 UTC` for DATED. Word joiners around the dash and a
   * no-break space before UTC keep the range from breaking mid-way on narrow screens.
   */
  title: string
  /** The local time with the zone abbreviation, or null when the phone is on UTC. */
  local: string | null
  /** `4 days ago` (DATED only). */
  ago: string | null
  /** SEVERAL: how many moments; CAN'T DATE: what the record shows. */
  detail: string | null
}

/**
 * `zone`: the phone's zone abbreviation at that moment (`IST`), from ui/time.ts; any string the
 * platform gives, falling back to the offset (`UTC+5:30`).
 */
export function verdict(
  r: Pick<CheckResult, 'state' | 'reason' | 'windows'>,
  offset: OffsetSource,
  nowMs: number,
  zone?: (ms: number) => string | null,
): Verdict {
  const w = r.windows[0]
  if (r.state === 'DATED' && w) {
    const s = Date.parse(w.start)
    const e = Date.parse(w.end) + 60_000
    const o = offsetAt(offset, s)
    return {
      state: r.state,
      badge: 'DATED',
      kicker: 'Taken',
      title: `${unbreakable(momentRange(s, e, 0, nowMs))}\u00A0UTC`,
      local: o === 0 ? null : `${momentRange(s, e, o, nowMs)} ${zone?.(s) ?? offsetLabel(o)}`,
      ago: ago(e, nowMs),
      detail: null,
    }
  }
  if (r.state === 'SEVERAL') {
    const n = r.windows.length
    return {
      state: r.state,
      badge: 'SEVERAL MOMENTS',
      kicker: null,
      title: 'Several moments fit',
      local: null,
      ago: null,
      detail: `${n} separate windows fit these numbers; none can be ruled out.`,
    }
  }
  return {
    state: 'CANT_DATE',
    badge: "CAN'T DATE",
    kicker: null,
    title: "Can't date this screenshot",
    local: null,
    ago: null,
    detail: reasonText(r.reason).what,
  }
}

/** One moment in UTC, short: `Dec 6, 03:00 UTC` (the year when it is not this year). Rows use this; the local time is shown once, on the verdict card. */
export function utcShort(ms: number, nowMs: number): string {
  const a = at(ms, 0)
  return `${MONTHS[a.mo]} ${a.day}${a.y !== at(nowMs, 0).y ? ` ${a.y}` : ''}, ${a.hm} UTC`
}
