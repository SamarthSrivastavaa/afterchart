/** One running check for the whole app (v3): Home, the centre sheet and share intake share it. */
import { createContext, useContext, type ReactNode } from 'react'
import { useCheck } from './useCheck'

type CheckApi = ReturnType<typeof useCheck>
const Ctx = createContext<CheckApi | null>(null)

export function CheckProvider({ children }: { children: ReactNode }) {
  const api = useCheck()
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function useSharedCheck(): CheckApi {
  const api = useContext(Ctx)
  if (!api) throw new Error('useSharedCheck outside CheckProvider')
  return api
}
