import { describe, expect, it } from 'vitest'
import { benchmarkView, readBenchmark } from '../src/logic/benchmark'

const GOOD = {
  n: 50,
  dated_correct: 30,
  confidently_wrong: 1,
  several_containing: 5,
  several_missing: 2,
  cant_date: 10,
  error: 2,
  method_version: 'method-v1.0.0+config.abc',
  published_at: '2026-12-13T12:00:00Z',
  report_url: 'https://github.com/example/afterchart/blob/main/benchmark/results/test/REPORT.md',
}

describe('Method: the benchmark, only as published', () => {
  it('nothing published: the pending state, no numbers', () => {
    expect(benchmarkView(null)).toEqual({ published: false, title: 'Benchmark publishes Dec 13' })
  })

  it('published: the headline in the protocol words, and every category from the file', () => {
    const v = benchmarkView(readBenchmark(GOOD))
    expect(v.published).toBe(true)
    if (!v.published) return
    expect(v.headline).toBe('Confidently wrong: 1 of 50')
    expect(v.rows.map((r) => [r.label, r.count])).toEqual([
      ['Dated, correct window', 30],
      ['Several moments, one correct', 5],
      ['Several moments, none correct', 2],
      ["Can't date (declined with a reason)", 10],
      ['Confidently wrong', 1],
      ['Errors (crash or timeout)', 2],
    ])
  })

  it('a file whose counts do not add up to N, or are not whole numbers, is refused rather than shown', () => {
    expect(readBenchmark({ ...GOOD, cant_date: 11 })).toBeNull()
    expect(readBenchmark({ ...GOOD, dated_correct: 29.5 })).toBeNull()
    expect(readBenchmark({ ...GOOD, report_url: 'javascript:alert(1)' })).toBeNull()
    expect(readBenchmark(null)).toBeNull()
  })
})
