/**
 * The one-sentence headline (PLAN A "Narration": template sentences, no language model; a
 * sentence containing a number not in the facts is rejected). Templates hold no digits; every
 * number comes from a fact slot, and `numbersNotInFacts` re-checks the rendered text.
 */
import type { CheckResult } from '../api/types'
import { offsetAt, shortAddress, windowText, type OffsetSource } from './format'
import { reasonText } from './reasons'

export const TEMPLATES = {
  dated: 'Taken {utc}',
  datedLocal: '{local} on this phone',
  several: 'Several moments fit these numbers',
  severalCount: '{count} separate windows fit; none can be ruled out',
  severalWindow: '{utc}',
  severalLocal: '{local} on this phone',
  severalWeaker: 'fits only with widened tolerances',
  severalToken: 'token {token}',
  cantDate: "Can't date this screenshot",
  cantDateReason: '{reason}',
  /** Shown instead of a sentence that failed the facts check (never expected). */
  fallback: 'Result',
} as const

export interface Headline {
  title: string
  lines: string[]
}

type Facts = Record<string, string>

/** Every run of digits (with `.`, `,` or `:` inside it) in the text. */
export function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,:]\d+)*/g) ?? []
}

/** Numbers in `text` that are not numbers of some fact value. */
export function numbersNotInFacts(text: string, facts: Facts): string[] {
  const allowed = new Set(Object.values(facts).flatMap(numbersIn))
  return numbersIn(text).filter((n) => !allowed.has(n))
}

export function fill(template: string, facts: Facts): string {
  const out = template.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!Object.hasOwn(facts, k)) throw new Error(`headline: no fact ${k}`)
    return facts[k]!
  })
  if (numbersNotInFacts(out, facts).length > 0) throw new Error('headline: number not in the facts')
  return out
}

function build(r: Pick<CheckResult, 'state' | 'reason' | 'windows'>, offset: OffsetSource): Headline {
  if (r.state === 'DATED' && r.windows.length === 1) {
    const w = windowText(r.windows[0]!.start, r.windows[0]!.end, offsetAt(offset, Date.parse(r.windows[0]!.start)))
    const facts: Facts = { utc: w.utc, ...(w.local ? { local: w.local } : {}) }
    return { title: fill(TEMPLATES.dated, facts), lines: w.local ? [fill(TEMPLATES.datedLocal, facts)] : [] }
  }
  if (r.state === 'SEVERAL' && r.windows.length > 1) {
    const count = { count: String(r.windows.length) }
    // Windows on different tokens are named, so a reader sees which token each moment is for.
    const tokens = new Set(r.windows.map((w) => w.token)).size > 1
    const line = (w: CheckResult['windows'][number]) => {
      const t = windowText(w.start, w.end, offsetAt(offset, Date.parse(w.start)))
      return [
        fill(TEMPLATES.severalWindow, { utc: t.utc }),
        t.local ? fill(TEMPLATES.severalLocal, { local: t.local }) : null,
        w.weaker_fit ? fill(TEMPLATES.severalWeaker, {}) : null,
        tokens ? fill(TEMPLATES.severalToken, { token: shortAddress(w.token) }) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    }
    return { title: fill(TEMPLATES.several, {}), lines: [fill(TEMPLATES.severalCount, count), ...r.windows.map(line)] }
  }
  // CANT_DATE, and any state whose windows do not fit it: never claim a moment.
  return {
    title: fill(TEMPLATES.cantDate, {}),
    lines: [fill(TEMPLATES.cantDateReason, { reason: reasonText(r.reason).what })],
  }
}

export function headline(r: Pick<CheckResult, 'state' | 'reason' | 'windows'>, offset: OffsetSource): Headline {
  try {
    return build(r, offset)
  } catch {
    return { title: TEMPLATES.fallback, lines: [] }
  }
}
