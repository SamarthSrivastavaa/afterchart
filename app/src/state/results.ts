/**
 * Results held for this app session, by check id, so a route can show a result it was just
 * given without fetching it again, and the image a result came from (only to publish it with
 * a receipt, if chosen). Nothing is persisted: no login, no history (B1).
 */
import type { UploadFile } from '../api/client'
import type { CheckResult } from '../api/types'

const results = new Map<string, CheckResult>()
const images = new Map<string, UploadFile>()

export const rememberResult = (r: CheckResult, image?: UploadFile) => {
  results.set(r.id, r)
  if (image) images.set(r.id, image)
}
export const recallResult = (id: string) => results.get(id) ?? null
export const recallImage = (id: string) => images.get(id) ?? null

/** This session's results, newest first (Home's "Recent checks"; nothing outlives the session). */
export const recentResults = (limit = 5): CheckResult[] => [...results.values()].reverse().slice(0, limit)
