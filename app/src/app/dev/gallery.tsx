/**
 * Development only: every Result state, from saved dev results and labelled synthetic examples,
 * for screenshots on the phone (builder's design brief). Not reachable in a release build.
 */
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { GALLERY_STATES } from '../../dev/states'
import { color, radius, space } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Card } from '../../ui/Card'
import { Intro } from '../../ui/Intro'
import { ResultSkeleton } from '../../ui/Loading'
import { CheckingView } from '../../ui/CheckingView'
import { ErrorNotice } from '../../ui/ErrorNotice'
import { HowWeKnowView } from '../../ui/HowWeKnowView'
import { ShareCardView } from '../../ui/ShareCard'
import { shareCard } from '../../logic/shareCard'
import { ResultView } from '../../ui/ResultView'
import { Screen } from '../../ui/Screen'
import { ERRORS } from '../../logic/errors'

/** Every service error the app can show (logic/errors.ts), plus the loading state. */
const ERROR_KEYS = Object.keys(ERRORS) as (keyof typeof ERRORS)[]
const EXTRA = [
  'Intro (full)',
  'Intro (short)',
  'Checking: matching',
  'Checking: done (DATED)',
  'Loading',
  ...ERROR_KEYS.map((k) => `Error: ${k}`),
]

export default function Gallery() {
  const [pick, setPick] = useState(0)
  const [how, setHow] = useState(false)
  const [replay, setReplay] = useState(0)
  const [now] = useState(() => Date.now())
  if (!__DEV__)
    return (
      <Screen>
        <AppText>Not available in this build.</AppText>
      </Screen>
    )
  const names = [...GALLERY_STATES.map((g) => g.name), ...EXTRA]
  const g = GALLERY_STATES[pick]
  return (
    <Screen>
      <AppText variant="label" tone="textSecondary">
        State gallery (development only)
      </AppText>
      <ActionButton label="Open onboarding" kind="ghost" onPress={() => router.push('/onboarding')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {names.map((n, i) => (
          <Pressable
            key={n}
            onPress={() => setPick(i)}
            accessibilityRole="button"
            accessibilityState={{ selected: i === pick }}
            style={{
              minHeight: 44,
              justifyContent: 'center',
              paddingHorizontal: space.md,
              borderRadius: radius.chip,
              borderWidth: 1,
              borderColor: i === pick ? color.accent : color.hairline,
              backgroundColor: i === pick ? color.surface2 : color.surface1,
            }}
          >
            <AppText variant="caption" tone={i === pick ? 'text' : 'textSecondary'}>
              {n}
            </AppText>
          </Pressable>
        ))}
      </View>
      {g ? (
        <>
          <Card level={2}>
            <AppText variant="caption" tone="several">
              {g.provenance}
            </AppText>
          </Card>
          {how ? (
            <HowWeKnowView result={g.result} offsetMinutes={330} />
          ) : (
            <>
              <ResultView result={g.result} offsetMinutes={330} savedLabel={null} />
              <ActionButton label="How we know" kind="secondary" onPress={() => setHow(true)} />
              <AppText variant="label" tone="textSecondary">
                Share card (360×640, shown at 75 %)
              </AppText>
              <View style={{ width: 270, height: 480, overflow: 'hidden', borderRadius: radius.card }}>
                <View style={{ transform: [{ translateX: -45 }, { translateY: -80 }, { scale: 0.75 }] }}>
                  <ShareCardView result={g.result} model={shareCard(g.result, now, null)} />
                </View>
              </View>
            </>
          )}
          {how ? (
            <Pressable
              onPress={() => setHow(false)}
              accessibilityRole="button"
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <AppText tone="accent">Back to the result</AppText>
            </Pressable>
          ) : null}
        </>
      ) : names[pick] === 'Checking: matching' ? (
        <CheckingView state={{ phase: 'checking', stage: 'matching', detail: { named: 5, pools: 3 } }} />
      ) : names[pick] === 'Checking: done (DATED)' ? (
        <CheckingView
          key={replay}
          state={{
            phase: 'done',
            result: GALLERY_STATES[0]!.result,
            reached: 'measuring_after',
            detail: { named: 2, pools: 1 },
          }}
          onFinished={() => setTimeout(() => setReplay((n) => n + 1), 1500)}
        />
      ) : (names[pick] ?? '').startsWith('Intro') ? (
        <View style={{ height: 640 }}>
          <Intro
            key={replay}
            short={names[pick] === 'Intro (short)'}
            onDone={() => setTimeout(() => setReplay((n) => n + 1), 1500)}
          />
        </View>
      ) : names[pick] === 'Loading' ? (
        <ResultSkeleton />
      ) : (
        <ErrorNotice
          error={ERRORS[(names[pick] ?? '').replace('Error: ', '') as keyof typeof ERRORS] ?? ERRORS.unknown}
          onRetry={() => {}}
          onHome={() => {}}
        />
      )}
    </Screen>
  )
}
