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
import { View } from 'react-native'
import { space } from '../../theme/tokens'
import { AppText } from '../../ui/AppText'
import { ErrorNotice } from '../../ui/ErrorNotice'
import { ResultSkeleton } from '../../ui/Loading'
import { pairOf } from '../../ui/ResultRow'
import { ResultView } from '../../ui/ResultView'
import { IconButton, RoundAction, RoundActions } from '../../ui/Round'
import { Screen } from '../../ui/Screen'
import { ShareSheet } from '../../ui/ShareCard'
import { phoneOffsetMinutes } from '../../ui/time'

export default function CheckScreen() {
  const { id, sample } = useLocalSearchParams<{ id: string; sample?: string }>()
  const saved = sample ? (SAMPLES.samples.find((x) => x.key === sample) ?? null) : null
  const [result, setResult] = useState<CheckResult | null>(saved?.result ?? recallResult(id))
  const [loadError, setLoadError] = useState<ErrorView | null>(null)
  const [sharing, setSharing] = useState(false)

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
  const share = () => setSharing(true)
  const pair = result ? pairOf(result) : null
  const actions = result ? (
    <View style={{ gap: space.sm }}>
      <RoundActions>
        <RoundAction icon="search" label="How we know" onPress={() => void howWeKnow()} />
        {saved ? null : (
          <RoundAction
            icon="ribbon-outline"
            label="Receipt"
            primary
            disabled={!receipt}
            onPress={() => receipt?.()}
            hint="Sign this result with your wallet"
          />
        )}
        <RoundAction icon="share-social-outline" label="Share" onPress={share} />
      </RoundActions>
      {!receipt && !saved ? (
        <AppText variant="caption" tone="textTertiary" style={{ textAlign: 'center' }}>
          A receipt needs a stored result; this one ended on a data error, so check again first.
        </AppText>
      ) : null}
    </View>
  ) : null

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <IconButton icon="chevron-back" label="Back" onPress={home} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <AppText variant="title" numberOfLines={1}>
            {pair ?? 'Result'}
          </AppText>
          {saved ? (
            <AppText variant="caption" tone="textTertiary" style={{ fontSize: 12 }}>
              Sample
            </AppText>
          ) : null}
        </View>
        <IconButton icon="share-outline" label="Share result as an image" onPress={share} />
      </View>
      {loadError ? <ErrorNotice error={loadError} onRetry={retry} onHome={home} /> : null}
      {!result && !loadError ? <ResultSkeleton /> : null}
      {result ? (
        <ResultView result={result} offsetMinutes={offset} savedLabel={saved?.label ?? null} actions={actions} />
      ) : null}
      {note ? (
        <AppText variant="caption" tone="textTertiary">
          {note}
        </AppText>
      ) : null}
      {result ? (
        <ShareSheet
          result={result}
          savedLabel={saved?.label ?? null}
          open={sharing}
          onClose={() => setSharing(false)}
        />
      ) : null}
    </Screen>
  )
}
