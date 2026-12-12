/**
 * The published benchmark summary, bundled with the app (Method tab).
 * PLACEHOLDER(T42): null until the frozen run publishes. Then the builder sets it to
 * `readBenchmark(require('../../assets/benchmark.json'))`, with the JSON produced from
 * benchmark/results/test (counts per PROTOCOL.md section 2). Never typed in by hand.
 */
import type { BenchmarkSummary } from '../logic/benchmark'

export const PUBLISHED_BENCHMARK: BenchmarkSummary | null = null
