/**
 * One result (T23/T24): a sample (opened from the bundled file, no network), a result just
 * received, or one fetched by id. "How we know" is one tap away on every result.
 */
import { Asset } from 'expo-asset';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import type { CheckResult } from '../../src/api/types';
import { ERRORS, errorView, type ErrorView } from '../../src/logic/errors';
import { cachedNote, receiptAllowed } from '../../src/logic/result';
import { SAMPLES } from '../../src/samples';
import { recallResult } from '../../src/state/results';
import { client, useCheck } from '../../src/state/useCheck';
import { ErrorPanel } from '../../src/ui/ErrorPanel';
import { HowWeKnow } from '../../src/ui/HowWeKnow';
import { Progress } from '../../src/ui/Progress';
import { ResultView } from '../../src/ui/ResultView';
import { s } from '../../src/ui/theme';
import { phoneOffsetMinutes } from '../../src/ui/time';

export default function CheckScreen() {
  const { id, sample } = useLocalSearchParams<{ id: string; sample?: string }>();
  const saved = sample ? (SAMPLES.samples.find((x) => x.key === sample) ?? null) : null;
  const [result, setResult] = useState<CheckResult | null>(saved?.result ?? recallResult(id));
  const [loadError, setLoadError] = useState<ErrorView | null>(null);
  const [panel, setPanel] = useState<'result' | 'how'>('result');
  const live = useCheck();

  const load = useCallback(() => {
    setLoadError(null);
    client.getCheck(id).then(setResult, (e) => setLoadError(errorView(e)));
  }, [id]);
  useEffect(() => {
    if (!result && !saved) load();
  }, [result, saved, load]);

  useEffect(() => {
    if (live.state.phase === 'done') router.replace(`/check/${live.state.result.id}`);
  }, [live.state]);

  // "Run again live": the sample's own screenshot, sent as a check. One at a time.
  const [assetFailed, setAssetFailed] = useState(false);
  const running = live.state.phase === 'uploading' || live.state.phase === 'checking';
  const runAgain = saved
    ? async () => {
        if (running) return;
        setAssetFailed(false);
        try {
          const [asset] = await Asset.loadAsync(saved.image as number);
          if (!asset?.localUri) throw new Error('no_local_uri');
          await live.run({ uri: asset.localUri, type: saved.imageType });
        } catch {
          setAssetFailed(true);
        }
      }
    : undefined;

  // The phone's offset at the result's own moment (daylight saving may differ from today's).
  const offset = phoneOffsetMinutes(result ? Date.parse(result.windows[0]?.start ?? result.analysis_time) : Date.now());
  // Only for a result returned by a live check in this session (a result fetched by id is always marked cached).
  const liveResult = saved ? null : recallResult(id);
  const note = liveResult ? cachedNote(liveResult, offset) : null;
  return (
    <ScrollView style={s.screen}>
      {router.canGoBack() ? null : (
        <Pressable onPress={() => router.replace('/')} style={{ paddingHorizontal: 16, paddingTop: 16 }} accessibilityRole="button">
          <Text style={s.link}>← Home</Text>
        </Pressable>
      )}
      {loadError ? <ErrorPanel error={loadError} retryText={null} onRetry={loadError.retry ? load : undefined} /> : null}
      {note ? <Text style={[s.dim, { paddingHorizontal: 16, paddingTop: 12 }]}>{note}</Text> : null}
      {!result && !loadError ? <Text style={[s.dim, { padding: 16 }]}>Loading the result…</Text> : null}
      {result && panel === 'result' ? (
        <ResultView
          result={result}
          offsetMinutes={offset}
          savedLabel={saved?.label ?? null}
          onHowWeKnow={() => setPanel('how')}
          onRunAgain={running ? undefined : runAgain}
          onReceipt={saved || !receiptAllowed(result) ? undefined : () => router.push(`/receipt/${result.bundle_hash}?check=${encodeURIComponent(result.id)}`)}
        />
      ) : null}
      {result && panel === 'how' ? (
        <>
          <Pressable onPress={() => setPanel('result')} style={{ padding: 16 }} accessibilityRole="button">
            <Text style={s.link}>← Result</Text>
          </Pressable>
          <HowWeKnow result={result} offsetMinutes={offset} />
        </>
      ) : null}
      <Progress state={live.state} />
      {live.state.phase === 'error' ? <ErrorPanel error={live.state.error} retryText={live.state.retryText} onRetry={runAgain} /> : null}
      {assetFailed ? <ErrorPanel error={ERRORS.unreadable_image} retryText={null} /> : null}
    </ScrollView>
  );
}
