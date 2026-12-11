/**
 * The Result screen's timeline: the stretch of the pool's history the check searched, ending at
 * NOW (the analysis time), with each listed window placed on it and THEN marked. Pure: the
 * Timeline component only draws these fractions.
 */
import type { CheckResult } from '../api/types'
import { dateTimeText, dayDateText, type OffsetSource } from './format'

export type MarkKind = 'match' | 'weaker' | 'incomplete'

export interface TimelineMark {
  /** Position on the axis, 0 = start of the searched range, 1 = NOW. */
  start: number
  end: number
  kind: MarkKind
}

export interface TimelineView {
  fromLabel: string
  toLabel: 'Now'
  marks: TimelineMark[]
  /** THEN (the DATED window's middle), or null when there is no single dated window. */
  then: number | null
  /** For screen readers: what the timeline shows, in words. */
  description: string
}

const clamp = (x: number) => Math.min(1, Math.max(0, x))

/** `3 days`, `5 hours`, `12 minutes`: how long before NOW. */
function before(ms: number, nowMs: number): string {
  const m = Math.max(0, Math.round((nowMs - ms) / 60_000))
  const [n, u] = m >= 2880 ? [Math.round(m / 1440), 'day'] : m >= 120 ? [Math.round(m / 60), 'hour'] : [m, 'minute']
  return `${n} ${u}${n === 1 ? '' : 's'}`
}

export function timelineView(
  r: Pick<CheckResult, 'state' | 'windows' | 'analysis_time' | 'bundle'>,
  offset: OffsetSource = 0,
): TimelineView | null {
  const nowMs = Date.parse(r.analysis_time)
  const starts = r.bundle.search
    .map((t) => t.searchedFrom)
    .filter((x): x is number => x !== null)
    .map((s) => s * 1000)
  const windowStarts = r.windows.map((w) => Date.parse(w.start))
  const fromMs = Math.min(...starts, ...windowStarts)
  if (!Number.isFinite(fromMs) || fromMs >= nowMs) return null
  const at = (ms: number) => clamp((ms - fromMs) / (nowMs - fromMs))
  const marks = r.windows.map((w) => ({
    start: at(Date.parse(w.start)),
    end: at(Date.parse(w.end) + 60_000),
    kind: (w.incomplete ? 'incomplete' : w.weaker_fit ? 'weaker' : 'match') as MarkKind,
  }))
  const main = r.state === 'DATED' ? r.windows[0] : undefined
  const then = main ? at((Date.parse(main.start) + Date.parse(main.end) + 60_000) / 2) : null
  const fromLabel = `${dayDateText(fromMs)} (UTC)`
  const n = marks.length
  const description =
    n === 0
      ? `Searched from ${fromLabel} to now. No moment fits.`
      : main
        ? `Searched from ${fromLabel} to now. THEN is ${dateTimeText(Date.parse(main.start), offset)}, ${before(Date.parse(main.start), nowMs)} before now.`
        : `Searched from ${fromLabel} to now. ${n} moment${n === 1 ? '' : 's'} marked.`
  return { fromLabel, toLabel: 'Now', marks, then, description }
}
