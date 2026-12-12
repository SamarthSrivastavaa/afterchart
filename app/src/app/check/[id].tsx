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
  const note = live ? cachedNote(live, offset) : null
  const home = () => (router.canGoBack() ? router.back() : router.replace('/'))

  const howWeKnow = () =>
    result && router.push({ pathname: '/how/[id]', params: { id: result.id, ...(saved ? { sample: saved.key } : {}) } })
  const receipt =
    result && !saved && receiptAllowed(result)
      ? () => router.push({ pathname: '/receipt/[hash]', params: { hash: result.bundle_hash, check: result.id } })
      : null
  const actionBar = result ? (
    <View style={{ flexDirection: 'row', gap: space.md }}>
      <ActionButton label="How we know" kind="secondary" flex onPress={() => void howWeKnow()} />
      {receipt ? <ActionButton label="Create receipt" flex onPress={receipt} /> : null}
    </View>
  ) : null

  return (
    <Screen footer={actionBar}>
      {loadError ? <ErrorNotice error={loadError} onRetry={retry} onHome={home} /> : null}
      {!result && !loadError ? <ResultSkeleton /> : null}
      {note ? (
        <AppText variant="caption" tone="textTertiary">
          {note}
        </AppText>
      ) : null}
      {result ? <ResultView result={result} offsetMinutes={offset} savedLabel={saved?.label ?? null} /> : null}
    </Screen>
  )
}
