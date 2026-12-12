/** Replaying the opening intro from Settings: the root layout owns the intro and provides this. */
import { createContext, useContext } from 'react'

export const ReplayIntroContext = createContext<() => void>(() => undefined)
export const useReplayIntro = () => useContext(ReplayIntroContext)
