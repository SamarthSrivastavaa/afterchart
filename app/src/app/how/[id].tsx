/** How we know (T24): the evidence behind one result; designed loading and missing states. */
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import type { CheckResult } from '../../api/types'
import { errorView, type ErrorView } from '../../logic/errors'
import { SAMPLES } from '../../samples'
import { recallResult } from '../../state/results'
import { client } from '../../state/useCheck'
import { ActionButton } from '../../ui/ActionButton'
import { ErrorNotice } from '../../ui/ErrorNotice'
import { HowWeKnowView } from '../../ui/HowWeKnowView'
import { ResultSkeleton } from '../../ui/Loading'
import { Screen } from '../../ui/Screen'
import { phoneOffsetMinutes } from '../../ui/time'

export default function HowScreen() {
  const { id, sample } = useLocalSearchParams<{ id: string; sample?: string }>()
  const saved = sample ? (SAMPLES.samples.find((x) => x.key === sample)?.result ?? null) : null
  const [result, setResult] = useState<CheckResult | null>(saved ?? recallResult(id))
  const [loadError, setLoadError] = useState<ErrorView | null>(null)
  const fetchResult = useCallback(() => client.getCheck(id).then(setResult, (e) => setLoadError(errorView(e))), [id])
  useEffect(() => {
    if (!result) void fetchResult()
  }, [result, fetchResult])
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'))

  return (
    <Screen footer={<ActionButton label="Back to the result" kind="secondary" onPress={back} />}>
      {loadError ? (
        <ErrorNotice
          error={loadError}
          onRetry={() => {
            setLoadError(null)
            void fetchResult()
          }}
        />
      ) : null}
      {!result && !loadError ? <ResultSkeleton label="Loading the evidence" /> : null}
      {result ? <HowWeKnowView result={result} offsetMinutes={phoneOffsetMinutes} /> : null}
    </Screen>
  )
}
