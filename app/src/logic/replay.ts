/**
 * "Try a sample" (v3 onboarding): a saved result shown through the Checking screen. The stages
 * it plays are the ones its record shows it went through, and the regions lit are the saved
 * extraction's boxes on the saved screenshot. Nothing is fetched or invented; the screen around it
 * labels it "Saved sample · analysed <date>". Pure.
 */
import type { StageDetail, UploadFile } from '../api/client'
import type { CheckResult } from '../api/types'
import type { StepKey } from './progress'

export function replayState(
  r: CheckResult,
  image: { uri: string; width: number; height: number } | null,
): { phase: 'done'; result: CheckResult; reached: StepKey; detail: StageDetail; file?: UploadFile } {
  const b = r.bundle
  const reached: StepKey =
    r.state === 'DATED' ? 'measuring_after' : b.search.length ? 'matching' : b.candidates ? 'finding_pool' : 'reading'
  const detail: StageDetail = {}
  if (image) {
    const x = b.extraction
    const regions: NonNullable<StageDetail['regions']> = []
    if (x) {
      for (const k of ['price_usd', 'market_cap_usd', 'change_m5', 'change_h1', 'change_h6', 'change_h24'] as const)
        if (x[k].status === 'read' && x[k].box) regions.push({ field: k, box: x[k].box! })
      if (x.ticker.status === 'read' && x.ticker.box) regions.push({ field: 'pair', box: x.ticker.box })
    }
    detail.image = { width: image.width, height: image.height }
    if (regions.length) detail.regions = regions
  }
  return {
    phase: 'done',
    result: r,
    reached,
    detail,
    ...(image ? { file: { uri: image.uri, type: 'image/png', size: null } } : {}),
  }
}
