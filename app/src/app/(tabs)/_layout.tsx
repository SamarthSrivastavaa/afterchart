/** The four tabs and the raised centre button with its sheet (v3). */
import { router } from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'
import { useState } from 'react'
import { useStartCheck } from '../../state/startCheck'
import { color } from '../../theme/tokens'
import { CentreSheet } from '../../ui/CentreSheet'
import { TabBar } from '../../ui/TabBar'

export default function TabsLayout() {
  const [sheet, setSheet] = useState(false)
  const { fromGallery, latest, busy } = useStartCheck()
  return (
    <>
      <Tabs
        screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}
        tabBar={(props) => <TabBar {...props} onCentre={() => setSheet(true)} />}
      >
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="cases" options={{ title: 'Case files' }} />
        <Tabs.Screen name="method" options={{ title: 'Method' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      </Tabs>
      <CentreSheet
        open={sheet}
        onClose={() => setSheet(false)}
        busy={busy}
        actions={[
          {
            icon: 'flash',
            title: 'Latest screenshot',
            detail: 'Your newest screenshot, checked in one tap',
            onPress: () => void latest(),
            startsCheck: true,
          },
          {
            icon: 'images',
            title: 'Choose from gallery',
            detail: 'Pick any chart screenshot',
            onPress: () => void fromGallery(),
            startsCheck: true,
          },
          {
            icon: 'share-social',
            title: 'How sharing works',
            detail: 'Share from Telegram, X or Photos',
            onPress: () => router.push('/sharing'),
          },
        ]}
      />
    </>
  )
}
