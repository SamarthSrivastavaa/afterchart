/**
 * One running check for the whole app (v3): Home, the centre sheet and share intake share it,
 * together with the latest-screenshot card's state and a one-line notice (a gallery that would
 * not open, photo access that is off), so an action taken from the sheet shows its outcome on Home.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { status, type LatestState } from './latestScreenshot'
import { useCheck } from './useCheck'

type CheckApi = ReturnType<typeof useCheck> & {
  latest: LatestState
  setLatest: (s: LatestState) => void
  /** Reads the latest screenshot's state again, without prompting. */
  refreshLatest: () => Promise<LatestState>
  notice: string | null
  setNotice: (n: string | null) => void
}
const Ctx = createContext<CheckApi | null>(null)

export function CheckProvider({ children }: { children: ReactNode }) {
  const { state, run, reset, runKey } = useCheck()
  const [latest, setLatest] = useState<LatestState>({ kind: 'unknown' })
  const [notice, setNotice] = useState<string | null>(null)
  const refreshLatest = useCallback(async () => {
    const s = await status()
    setLatest(s)
    return s
  }, [])
  const value = useMemo(
    () => ({ state, run, reset, runKey, latest, setLatest, refreshLatest, notice, setNotice }),
    [state, run, reset, runKey, latest, refreshLatest, notice],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSharedCheck(): CheckApi {
  const api = useContext(Ctx)
  if (!api) throw new Error('useSharedCheck outside CheckProvider')
  return api
}
