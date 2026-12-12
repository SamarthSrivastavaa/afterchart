/**
 * "Try a sample" (v3 onboarding): a saved result replayed through the Checking screen, with the
 * stages its record shows and the regions its extraction read, labelled as a saved sample. Then
 * the result opens like any sample.
 */
import { router, useLocalSearchParams } from 'expo-router'
import { Image } from 'react-native'
import type { CheckResult } from '../../api/types'
import { replayState } from '../../logic/replay'
import { SAMPLES } from '../../samples'
import { Card } from '../../ui/Card'
import { AppText } from '../../ui/AppText'
import { CheckingView } from '../../ui/CheckingView'
import { Notice } from '../../ui/Notice'
import { Screen } from '../../ui/Screen'

export default function SampleReplay() {
  const { key } = useLocalSearchParams<{ key: string }>()
  const sample = SAMPLES.samples.find((s) => s.key === key) ?? null
  const open = (r: CheckResult) => router.replace({ pathname: '/check/[id]', params: { id: r.id, sample: key } })
  if (!sample)
    return (
      <Screen>
        <Notice
          title="This sample is not in this build"
          reason="Saved samples come with the app; this one is missing."
          action={{ label: 'Go to Home', onPress: () => router.replace('/') }}
        />
      </Screen>
    )
  const a = typeof sample.image === 'number' ? Image.resolveAssetSource(sample.image) : null
  const state = replayState(
    sample.result,
    a?.uri && a.width && a.height ? { uri: a.uri, width: a.width, height: a.height } : null,
  )
  return (
    <Screen>
      <Card level={2}>
        <AppText variant="caption" tone="textSecondary">
          {`${sample.label}. This replays the saved result's own stages; nothing is sent.`}
        </AppText>
      </Card>
      <CheckingView state={state} onFinished={open} replay />
    </Screen>
  )
}
