/**
 * The states of one running check and the steps the Checking screen shows. Every step's status
 * comes from the upload's progress or the stage the server reports (builder, Dec 11: driven by
 * the real pipeline, never a timer).
 */
import type { CheckStage, StageDetail, UploadFile } from '../api/client'
import type { CheckResult } from '../api/types'
import type { ErrorView } from './errors'

export type CheckState =
  | { phase: 'idle' }
  | { phase: 'uploading'; fraction: number; file?: UploadFile }
  /** `detail`: what the server reported so far (read regions, pool count); `file`: the image being checked. */
  | { phase: 'checking'; stage: CheckStage | null; detail?: StageDetail; file?: UploadFile }
  /** `reached`: the last step the check actually entered (a check may end before AFTER). */
  | { phase: 'done'; result: CheckResult; reached: StepKey; detail?: StageDetail; file?: UploadFile }
  | { phase: 'error'; error: ErrorView; retryText: string | null; file: UploadFile }

export type StepKey = 'upload' | CheckStage
/** `skipped`: the check ended before this step (e.g. no AFTER without a DATED result). */
export type StepStatus = 'done' | 'active' | 'pending' | 'skipped'

export interface Step {
  key: StepKey
  label: string
  /** Shown under the active step only. */
  detail: string
}

/** The steps in order, as the user reads them. */
export const STEPS: readonly Step[] = [
  { key: 'upload', label: 'Uploading', detail: 'Sending the original image, unchanged.' },
  { key: 'reading', label: 'Reading', detail: 'Reading the price and the changes printed on the screenshot.' },
  { key: 'finding_pool', label: 'Finding the pool', detail: 'Looking up pools with this ticker on CoinGecko.' },
  {
    key: 'matching',
    label: 'Matching history',
    detail: "Searching CoinGecko's record for the moments that fit every number.",
  },
  { key: 'measuring_after', label: 'Measuring after', detail: 'Measuring what the price did after that moment.' },
]

/** Each step's status in a state: the steps before the current one are done. */
export function stepStatuses(s: CheckState): Record<StepKey, StepStatus> {
  const current: StepKey | null =
    s.phase === 'uploading'
      ? 'upload'
      : s.phase === 'checking'
        ? (s.stage ?? 'reading')
        : s.phase === 'done'
          ? s.reached
          : null
  const out = {} as Record<StepKey, StepStatus>
  const at = current === null ? -1 : STEPS.findIndex((x) => x.key === current)
  STEPS.forEach((step, i) => {
    if (s.phase === 'done') out[step.key] = i <= at ? 'done' : 'skipped'
    else out[step.key] = at < 0 ? 'pending' : i < at ? 'done' : i === at ? 'active' : 'pending'
  })
  return out
}

/** One line for screen readers and the notification area: the active step, with the upload percentage. */
export function progressText(s: CheckState): string | null {
  if (s.phase === 'uploading') return `Uploading the screenshot, ${Math.round(s.fraction * 100)}%`
  if (s.phase === 'checking') {
    const step = STEPS.find((x) => x.key === (s.stage ?? 'reading'))!
    return `${step.label}. ${step.detail}`
  }
  return null
}
