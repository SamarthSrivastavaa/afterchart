/** Settings (v3 §12). Built in its own step. */
import { useReplayIntro } from '../../state/intro'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Attribution } from '../../ui/Attribution'
import { Screen } from '../../ui/Screen'

export default function Settings() {
  const replay = useReplayIntro()
  return (
    <Screen>
      <AppText variant="largeTitle" accessibilityRole="header">
        Settings
      </AppText>
      <ActionButton label="Replay the intro" kind="secondary" onPress={replay} />
      <Attribution />
    </Screen>
  )
}
