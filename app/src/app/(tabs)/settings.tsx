/** Settings (v3 §12). Built in its own step. */
import { router } from 'expo-router'
import { prefs } from '../../state/prefs'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Attribution } from '../../ui/Attribution'
import { Screen } from '../../ui/Screen'

export default function Settings() {
  return (
    <Screen>
      <AppText variant="largeTitle" accessibilityRole="header">
        Settings
      </AppText>
      <ActionButton
        label="Replay the intro"
        kind="secondary"
        onPress={() => {
          prefs.resetIntro()
          router.replace('/')
        }}
      />
      <Attribution />
    </Screen>
  )
}
