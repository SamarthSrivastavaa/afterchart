/** Case files (v3 §9): the local history of checks. Built in its own step; this is its empty state. */
import { space } from '../../theme/tokens'
import { AppText } from '../../ui/AppText'
import { Card } from '../../ui/Card'
import { Screen } from '../../ui/Screen'

export default function Cases() {
  return (
    <Screen>
      <AppText variant="largeTitle" accessibilityRole="header">
        Case files
      </AppText>
      <Card style={{ gap: space.sm }}>
        <AppText variant="title">No case files yet</AppText>
        <AppText tone="textSecondary">Your checks from this session appear on Home under Recent checks. Saved case files arrive in this tab next.</AppText>
      </Card>
    </Screen>
  )
}
