/**
 * Home (T25): one primary action, the three samples, and this session's checks. No login, no
 * history kept (B1). A check started here shows its steps in place, then opens the result.
 */
import * as ImagePicker from 'expo-image-picker'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { normaliseType } from '../api/client'
import type { CheckResult } from '../api/types'
import { SUPPORTED_SOURCES, supportedLine } from '../config/sources'
import { headline } from '../logic/headline'
import { SAMPLES } from '../samples'
import { recentResults } from '../state/results'
import { useCheck } from '../state/useCheck'
import { color, space } from '../theme/tokens'
import { ActionButton } from '../ui/ActionButton'
import { AppText } from '../ui/AppText'
import { Card } from '../ui/Card'
import { CheckingView } from '../ui/CheckingView'
import { Screen } from '../ui/Screen'
import { StateBadge } from '../ui/StateBadge'
import { phoneOffsetMinutes } from '../ui/time'

const STATE_SPOKEN: Record<CheckResult['state'], string> = {
  DATED: 'Dated',
  SEVERAL: 'Several moments',
  CANT_DATE: "Can't date",
}

function ResultCard({ r, label, onPress }: { r: CheckResult; label: string | null; onPress: () => void }) {
  const h = headline(r, phoneOffsetMinutes)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label ? `${label}. ` : ''}${STATE_SPOKEN[r.state]}. ${h.title}. ${h.lines.join('. ')}`}
      style={{ minHeight: 44 }}
    >
      {({ pressed }) => (
        <Card style={{ backgroundColor: pressed ? color.surface2 : color.surface1 }}>
          <StateBadge state={r.state} />
          <AppText variant="title">{h.title}</AppText>
          {h.lines[0] ? (
            <AppText variant="caption" tone="textSecondary" figures>
              {h.lines[0]}
            </AppText>
          ) : null}
          {label ? (
            <AppText variant="caption" tone="textTertiary">
              {label}
            </AppText>
          ) : null}
        </Card>
      )}
    </Pressable>
  )
}

export default function Home() {
  const { state, run, reset } = useCheck()
  const [pickFailed, setPickFailed] = useState(false)
  const busy = state.phase === 'uploading' || state.phase === 'checking' || state.phase === 'done'

  const pick = async () => {
    setPickFailed(false)
    try {
      // The original file, no editing or re-encoding (B3: the bytes the server hashes).
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        exif: false,
      })
      const a = res.canceled ? null : res.assets[0]
      if (!a) return
      await run({ uri: a.uri, type: normaliseType(a.mimeType) || 'image/png', size: a.fileSize ?? null })
    } catch {
      setPickFailed(true)
    }
  }

  const recent = recentResults()
  if (busy || state.phase === 'error')
    return (
      <Screen>
        <CheckingView
          state={state}
          onRetry={state.phase === 'error' ? () => void run(state.file) : undefined}
          onHome={reset}
          onFinished={(r) => {
            router.push({ pathname: '/check/[id]', params: { id: r.id } })
            reset()
          }}
        />
      </Screen>
    )

  return (
    <Screen
      footer={
        <ActionButton
          label="Check a screenshot"
          onPress={pick}
          hint="Opens your gallery to choose a chart screenshot"
        />
      }
    >
      <View style={{ gap: space.sm, marginTop: space.lg }}>
        <AppText variant="headline" accessibilityRole="header">
          When was this chart taken, and what happened after?
        </AppText>
        <AppText tone="textSecondary">
          Afterchart matches the numbers on a token screenshot against CoinGecko&apos;s record. It names the moment, or
          says why it can&apos;t.
        </AppText>
        <AppText variant="caption" tone="textTertiary">
          {`${supportedLine(SUPPORTED_SOURCES)} Solana pools. You can also share a screenshot to Afterchart from any app.`}
        </AppText>
      </View>
      {pickFailed ? (
        <Card>
          <AppText>The gallery could not be opened. Try again, or share the screenshot to Afterchart instead.</AppText>
        </Card>
      ) : null}

      <AppText variant="label" tone="textSecondary" style={{ marginTop: space.md }}>
        Samples
      </AppText>
      {SAMPLES.samples.length ? (
        SAMPLES.samples.map((s) => (
          <ResultCard
            key={s.key}
            r={s.result}
            label={s.label}
            onPress={() => router.push({ pathname: '/check/[id]', params: { id: s.result.id, sample: s.key } })}
          />
        ))
      ) : (
        <Card level={2}>
          <AppText tone="textSecondary">No saved samples in this build yet.</AppText>
        </Card>
      )}

      <AppText variant="label" tone="textSecondary" style={{ marginTop: space.md }}>
        Checked this session
      </AppText>
      {recent.length ? (
        recent.map((r) => (
          <ResultCard
            key={r.id}
            r={r}
            label={null}
            onPress={() => router.push({ pathname: '/check/[id]', params: { id: r.id } })}
          />
        ))
      ) : (
        <Card level={2}>
          <AppText tone="textSecondary">Nothing yet. Results are kept only until the app closes.</AppText>
        </Card>
      )}
      {__DEV__ ? (
        <ActionButton label="State gallery (development)" kind="ghost" onPress={() => router.push('/dev/gallery')} />
      ) : null}
    </Screen>
  )
}
