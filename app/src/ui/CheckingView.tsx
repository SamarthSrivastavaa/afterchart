/** A running check: the real steps, then the error (with one action) if it fails. */
import { View } from 'react-native'
import type { CheckState } from '../logic/progress'
import { progressText } from '../logic/progress'
import { space } from '../theme/tokens'
import { AppText } from './AppText'
import { Attribution } from './Attribution'
import { Card } from './Card'
import { ErrorNotice } from './ErrorNotice'
import { Steps } from './Steps'

export function CheckingView({
  state,
  onRetry,
  onHome,
}: {
  state: CheckState
  onRetry?: () => void
  onHome?: () => void
}) {
  if (state.phase === 'error')
    return <ErrorNotice error={state.error} retryText={state.retryText} onRetry={onRetry} onHome={onHome} />
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="headline" accessibilityRole="header">
          Checking the screenshot
        </AppText>
        <AppText tone="textSecondary">Each step appears as the server reaches it.</AppText>
      </View>
      <Card>
        <Steps state={state} />
      </Card>
      {/* Announced once per step (not per upload tick): the active step's name and detail. */}
      <AppText variant="caption" tone="textTertiary" accessibilityLiveRegion="polite">
        {state.phase === 'uploading' ? 'Uploading the screenshot.' : (progressText(state) ?? '')}
      </AppText>
      <Attribution />
    </View>
  )
}
