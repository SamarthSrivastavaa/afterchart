/** How sharing works (centre sheet): three steps, plain words. */
import { router } from 'expo-router'
import { View } from 'react-native'
import { space } from '../theme/tokens'
import { ActionButton } from '../ui/ActionButton'
import { AppText } from '../ui/AppText'
import { Card } from '../ui/Card'
import { Screen } from '../ui/Screen'

const STEPS = [
  ['Open the screenshot', 'In Telegram, X, Photos or any app that shows the image.'],
  ['Tap Share', 'Choose Afterchart in the share sheet.'],
  ['Watch it check', 'Afterchart reads the numbers and matches them against CoinGecko’s record.'],
] as const

export default function Sharing() {
  return (
    <Screen footer={<ActionButton label="Done" kind="secondary" onPress={() => router.back()} />}>
      <AppText variant="largeTitle" accessibilityRole="header">
        How sharing works
      </AppText>
      {STEPS.map(([title, detail], i) => (
        <Card key={title} style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
          <AppText variant="stat" tone="accent">
            {i + 1}
          </AppText>
          <View style={{ flex: 1, gap: space.xs }}>
            <AppText variant="title">{title}</AppText>
            <AppText tone="textSecondary">{detail}</AppText>
          </View>
        </Card>
      ))}
      <AppText variant="caption" tone="textTertiary">
        The image is sent unchanged and is not stored, unless you choose to publish it with a receipt; only its fingerprint (SHA-256) is kept with the result.
      </AppText>
    </Screen>
  )
}
