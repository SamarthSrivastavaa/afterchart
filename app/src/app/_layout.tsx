import '../global.css'

import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { Providers } from '../providers'
import { prefs } from '../state/prefs'
import { color } from '../theme/tokens'
import { Intro } from '../ui/Intro'

export default function Layout() {
  // The intro plays over the app on every launch: the full version once, then the short one.
  const [intro, setIntro] = useState<'full' | 'short' | null>(() => (prefs.introSeen() ? 'short' : 'full'))
  const done = useCallback(() => {
    prefs.markIntroSeen()
    setIntro(null)
  }, [])
  return (
    <Providers>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: color.bg }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg }, animation: 'fade' }} />
        {intro ? <Intro short={intro === 'short'} onDone={done} /> : null}
      </View>
    </Providers>
  )
}
