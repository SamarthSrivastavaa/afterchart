/**
 * Case files (v3 §9): the results of checks run on this phone, kept on this phone only (MMKV,
 * results only, never the screenshot). Newest first, one entry per check, capped. Pure: the store
 * is in state/caseFiles.ts.
 */
import { validateCheck } from '../api/client'
import type { CheckResult, CheckState } from '../api/types'

export const CASE_CAP = 40

export type CaseFilter = 'all' | CheckState

export function addCase(list: readonly CheckResult[], r: CheckResult, opts: { sample?: boolean } = {}): CheckResult[] {
  if (opts.sample) return [...list]
  return [r, ...list.filter((x) => x.id !== r.id)].slice(0, CASE_CAP)
}

export const filterCases = (list: readonly CheckResult[], f: CaseFilter): CheckResult[] =>
  f === 'all' ? [...list] : list.filter((r) => r.state === f)

export function caseCounts(list: readonly CheckResult[]): Record<CaseFilter, number> {
  return {
    all: list.length,
    DATED: list.filter((r) => r.state === 'DATED').length,
    SEVERAL: list.filter((r) => r.state === 'SEVERAL').length,
    CANT_DATE: list.filter((r) => r.state === 'CANT_DATE').length,
  }
}

/** The stored list, each entry validated like a server answer; anything else is dropped. */
export function parseCases(raw: string | undefined | null): CheckResult[] {
  if (!raw) return []
  try {
    const v: unknown = JSON.parse(raw)
    if (!Array.isArray(v)) return []
    const out: CheckResult[] = []
    for (const x of v) {
      try {
        if (x && typeof x === 'object') out.push(validateCheck(x as Record<string, unknown>))
      } catch {
        // left out
      }
    }
    return out
  } catch {
    return []
  }
}
