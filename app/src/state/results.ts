/**
 * Results by check id, so a route can show a result without fetching it again, and the image a
 * result came from (this session only; only to publish it with a receipt, if chosen). Since v3
 * the results (never the images) are also kept in Case files, on this phone only.
 */
import type { UploadFile } from '../api/client'
import type { CheckResult } from '../api/types'
import { cases, saveCase } from './caseFiles'

const results = new Map<string, CheckResult>()
const images = new Map<string, UploadFile>()

export const rememberResult = (r: CheckResult, image?: UploadFile) => {
  results.set(r.id, r)
  if (image) images.set(r.id, image)
  saveCase(r)
}
export const recallResult = (id: string) => results.get(id) ?? cases().find((r) => r.id === id) ?? null
export const recallImage = (id: string) => images.get(id) ?? null

/** The newest results from Case files (Home's "Recent checks"). */
export const recentResults = (limit = 3): CheckResult[] => cases().slice(0, limit)
