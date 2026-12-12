/**
 * Samples (T25): saved results that open offline, each labelled "Saved sample · analysed
 * {date}", with "Run again live" re-sending the same screenshot. Each sample is a real
 * result saved from the backend (`GET /v1/checks/{id}` JSON) and its screenshot; see
 * assets/samples/README.md. A file that does not validate is left out, never patched.
 */
import { validateCheck } from '../api/client'
import type { CheckResult } from '../api/types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface SampleSource {
  key: string
  /** Parsed JSON of the saved result. */
  json: unknown
  /** The screenshot, as the platform's asset reference (require()). */
  image: unknown
  /** MIME type of that screenshot. */
  imageType: 'image/png' | 'image/jpeg' | 'image/webp'
}

export interface Sample {
  key: string
  result: CheckResult
  image: unknown
  imageType: SampleSource['imageType']
  /** "Saved sample · analysed Dec 9, 2026". */
  label: string
}

/** The analysis date in UTC, so the label does not move with the phone's time zone. */
export function sampleLabel(r: Pick<CheckResult, 'analysis_time'>): string {
  const d = new Date(r.analysis_time)
  return `Saved sample · analysed ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}

export function loadSamples(sources: readonly SampleSource[]): { samples: Sample[]; rejected: string[] } {
  const samples: Sample[] = []
  const rejected: string[] = []
  for (const s of sources) {
    try {
      if (!s.json || typeof s.json !== 'object') throw new Error('not an object')
      const result = validateCheck(s.json as Record<string, unknown>)
      samples.push({
        key: s.key,
        result: { ...result, cached: true },
        image: s.image,
        imageType: s.imageType,
        label: sampleLabel(result),
      })
    } catch {
      rejected.push(s.key)
    }
  }
  return { samples, rejected }
}
