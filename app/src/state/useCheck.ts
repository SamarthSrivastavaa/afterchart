/**
 * Running one check from an image: the upload with its progress, then the stage the server
 * reports, polled from the backend (builder, Dec 11). No state sits silent and no step is
 * shown that the server did not report.
 */
import { useCallback, useRef, useState } from 'react'
import { createClient, type StageDetail, type UploadFile } from '../api/client'
import { rnTransport } from '../api/transport'
import { API_BASE_URL } from '../config/api'
import { errorView, retryText } from '../logic/errors'
import type { CheckState, StepKey } from '../logic/progress'
import { rememberResult } from './results'

export const client = createClient(API_BASE_URL, rnTransport)

export function useCheck() {
  const [state, setState] = useState<CheckState>({ phase: 'idle' })
  /** Ignore events from a run that a newer run replaced. */
  const runId = useRef(0)
  /** Changes with every run, so a view keyed on it starts each run afresh. */
  const [runKey, setRunKey] = useState(0)

  const run = useCallback(async (file: UploadFile) => {
    const id = ++runId.current
    setRunKey(id)
    let reached: StepKey = 'upload'
    let detail: StageDetail = {}
    const set = (s: CheckState) => {
      if (runId.current === id) setState(s)
    }
    set({ phase: 'uploading', fraction: 0, file })
    try {
      const result = await client.check(file, (e) => {
        if (e.phase === 'upload') {
          // The upload is complete: the server is reading until it reports a stage.
          if (e.fraction < 1) set({ phase: 'uploading', fraction: e.fraction, file })
          else {
            reached = 'reading'
            set({ phase: 'checking', stage: null, detail, file })
          }
        } else {
          reached = e.stage
          detail = { ...detail, ...e.detail }
          set({ phase: 'checking', stage: e.stage, detail, file })
        }
      })
      rememberResult(result, file)
      set({ phase: 'done', result, reached, detail, file })
      return result
    } catch (e) {
      set({ phase: 'error', error: errorView(e), retryText: retryText(e), file })
      return null
    }
  }, [])

  /** Back to idle (Home after an error): any running check's late events are ignored. */
  const reset = useCallback(() => {
    runId.current++
    setState({ phase: 'idle' })
  }, [])

  return { state, run, reset, runKey }
}
