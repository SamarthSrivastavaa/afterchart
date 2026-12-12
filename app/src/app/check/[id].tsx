/**
 * One result (T23): a result just received, a sample, or one fetched by id. Designed loading,
 * error and offline states; "How we know" is one tap away.
 */
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import type { CheckResult } from '../../api/types'
import { errorView, type ErrorView } from '../../logic/errors'
import { cachedNote, receiptAllowed } from '../../logic/result'
import { SAMPLES } from '../../samples'
import { recallResult } from '../../state/results'
import { client } from '../../state/useCheck'
import Ionicons from '@expo/vector-icons/Ionicons'
import { Pressable, Share, View } from 'react-native'
import { verdict } from '../../logic/verdict'
import { color, radius, space, touch } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { ErrorNotice } from '../../ui/ErrorNotice'
import { ResultSkeleton } from '../../ui/Loading'
import { ResultView } from '../../ui/ResultView'
import { Screen } from '../../ui/Screen'
import { phoneOffsetMinutes } from '../../ui/time'

export default function CheckScreen() {
  const { id, sample } = useLocalSearchParams<{ id: string; sample?: string }>()
  const saved = sample ? (SAMPLES.samples.find((x) => x.key === sample) ?? null) : null
  const [result, setResult] = useState<CheckResult | null>(saved?.result ?? recallResult(id))
  const [loadError, setLoadError] = useState<ErrorView | null>(null)

  const fetchResult = useCallback(() => client.getCheck(id).then(setResult, (e) => setLoadError(errorView(e))), [id])
  const retry = () => {
    setLoadError(null)
    void fetchResult()
  }
  useEffect(() => {
    if (!result && !saved) void fetchResult()
  }, [result, saved, fetchResult])

  // The phone's offset at each moment shown (daylight saving then, not now).
  const offset = phoneOffsetMinutes
  const live = saved ? null : recallResult(id)
  const note = live ? cachedNote(live, 0) : null
  const home = () => (router.canGoBack() ? router.back() : router.replace('/'))

  const howWeKnow = () =>
    result && router.push({ pathname: '/how/[id]', params: { id: result.id, ...(saved ? { sample: saved.key } : {}) } })
  const receipt =
    result && !saved && receiptAllowed(result)
      ? () => router.push({ pathname: '/receipt/[hash]', params: { hash: result.bundle_hash, check: result.id } })
      : null
  const share = () => {
    if (!result) return
    const v = verdict(result, 0, Date.now())
    void Share.share({
      message: `${v.kicker ? `${v.kicker} ` : ''}${v.title.replace(/\u2060/g, '').replace(/\u00A0/g, ' ')}${v.detail ? `. ${v.detail}` : ''}. Data: CoinGecko. Every chart has an after.`,
    })
  }
  const actionBar = result ? (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
        <ActionButton label="How we know" kind="secondary" flex onPress={() => void howWeKnow()} />
        {receipt ? <ActionButton label="Create receipt" flex onPress={receipt} /> : null}
        <Pressable
          onPress={share}
          accessibilityRole="button"
          accessibilityLabel="Share result"
          style={{
            width: touch.primary,
            height: touch.primary,
            borderRadius: radius.button,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color.surface2,
            borderWidth: 1,
            borderColor: color.textTertiary,
          }}
        >
          <Ionicons name="share-outline" size={22} color={color.text} />
        </Pressable>
      </View>
      {!receipt && !saved ? (
        <AppText variant="caption" tone="textTertiary">
          A receipt needs a stored result; this one ended on a data error, so check again first.
        </AppText>
      ) : null}
    </View>
  ) : null

  return (
    <Screen footer={actionBar}>
      {loadError ? <ErrorNotice error={loadError} onRetry={retry} onHome={home} /> : null}
      {!result && !loadError ? <ResultSkeleton /> : null}
      {result ? <ResultView result={result} offsetMinutes={offset} savedLabel={saved?.label ?? null} /> : null}
      {note ? (
        <AppText variant="caption" tone="textTertiary">
          {note}
        </AppText>
      ) : null}
    </Screen>
  )
}
