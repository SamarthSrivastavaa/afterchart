import '../global.css'

import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { Providers } from '../providers'
import { CheckProvider } from '../state/CheckContext'
import { ReplayIntroContext } from '../state/intro'
import { prefs } from '../state/prefs'
import { color } from '../theme/tokens'
import { Intro } from '../ui/Intro'

// The intro hides the native splash on its first frame (no line playing behind the splash).
SplashScreen.preventAutoHideAsync().catch(() => undefined)

export default function Layout() {
  // The intro plays over the app on every launch: the full version once, then the short one.
  const [intro, setIntro] = useState<'full' | 'short' | null>(() => (prefs.introSeen() ? 'short' : 'full'))
  // Safety net: the splash never outlives 3 s, whatever happens to the intro.
  useEffect(() => {
    const t = setTimeout(() => SplashScreen.hideAsync().catch(() => undefined), 3000)
    return () => clearTimeout(t)
  }, [])
  const done = useCallback(() => {
    prefs.markIntroSeen()
    setIntro(null)
  }, [])
  const replay = useCallback(() => setIntro('full'), [])
  return (
    <Providers>
      <CheckProvider>
        <ReplayIntroContext.Provider value={replay}>
          <StatusBar style="light" />
          <View style={{ flex: 1, backgroundColor: color.bg }}>
            {/* While the intro plays, the app underneath is hidden from screen readers. */}
            <View style={{ flex: 1 }} importantForAccessibility={intro ? 'no-hide-descendants' : 'auto'}>
              <Stack
                screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg }, animation: 'fade' }}
              />
            </View>
            {intro ? <Intro short={intro === 'short'} onDone={done} /> : null}
          </View>
        </ReplayIntroContext.Provider>
      </CheckProvider>
    </Providers>
  )
}
