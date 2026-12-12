/**
 * The Method tab's benchmark (v3 §11), only as published by the frozen run (T42, PROTOCOL.md
 * section 2): the categories' counts, N, the method version and the report's address. Until a
 * published summary is bundled, the tab says when it publishes and shows no number. A summary
 * whose counts do not add up to N is refused, never shown. Pure.
 */

export interface BenchmarkSummary {
  n: number
  dated_correct: number
  confidently_wrong: number
  several_containing: number
  several_missing: number
  cant_date: number
  error: number
  method_version: string
  published_at: string
  report_url: string
}

const COUNTS = [
  'dated_correct',
  'confidently_wrong',
  'several_containing',
  'several_missing',
  'cant_date',
  'error',
] as const

export function readBenchmark(x: unknown): BenchmarkSummary | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
  if (!whole(o.n) || !COUNTS.every((k) => whole(o[k]))) return null
  const sum = COUNTS.reduce((a, k) => a + (o[k] as number), 0)
  if (sum !== o.n) return null
  if (typeof o.method_version !== 'string' || !o.method_version) return null
  if (typeof o.published_at !== 'string' || Number.isNaN(Date.parse(o.published_at))) return null
  if (typeof o.report_url !== 'string' || !/^https:\/\//.test(o.report_url)) return null
  return o as unknown as BenchmarkSummary
}

export type BenchmarkView =
  | { published: false; title: string }
  | {
      published: true
      headline: string
      rows: { label: string; count: number; tone: 'accent' | 'several' | 'cantDate' | 'fall' | 'textTertiary' }[]
      n: number
      methodVersion: string
      reportUrl: string
    }

export function benchmarkView(b: BenchmarkSummary | null): BenchmarkView {
  if (!b) return { published: false, title: 'Benchmark publishes Dec 13' }
  return {
    published: true,
    headline: `Confidently wrong: ${b.confidently_wrong} of ${b.n}`,
    rows: [
      { label: 'Dated, correct window', count: b.dated_correct, tone: 'accent' },
      { label: 'Several moments, one correct', count: b.several_containing, tone: 'several' },
      { label: 'Several moments, none correct', count: b.several_missing, tone: 'several' },
      { label: "Can't date (declined with a reason)", count: b.cant_date, tone: 'cantDate' },
      { label: 'Confidently wrong', count: b.confidently_wrong, tone: 'fall' },
      { label: 'Errors (crash or timeout)', count: b.error, tone: 'textTertiary' },
    ],
    n: b.n,
    methodVersion: b.method_version,
    reportUrl: b.report_url,
  }
}
