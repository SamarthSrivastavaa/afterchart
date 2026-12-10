/**
 * Home: check a screenshot from the gallery, or open a saved sample. No login anywhere (T25).
 */
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { normaliseType } from '../src/api/client';
import { ERRORS } from '../src/logic/errors';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SAMPLES } from '../src/samples';
import { useCheck } from '../src/state/useCheck';
import { ErrorPanel } from '../src/ui/ErrorPanel';
import { Progress } from '../src/ui/Progress';
import { s } from '../src/ui/theme';

export default function Home() {
  const { state, run } = useCheck();

  useEffect(() => {
    if (state.phase === 'done') router.push(`/check/${state.result.id}`);
  }, [state]);

  const [pickFailed, setPickFailed] = useState(false);
  const pick = async () => {
    setPickFailed(false);
    try {
      // The original file, never edited or recompressed (B3); no EXIF is read (CLAUDE.md).
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 1, exif: false });
      const a = r.canceled ? null : r.assets[0];
      if (a) await run({ uri: a.uri, type: normaliseType(a.mimeType), size: a.fileSize ?? null });
    } catch {
      setPickFailed(true);
    }
  };
  const busy = state.phase === 'uploading' || state.phase === 'checking';

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Afterchart</Text>
      <Text style={s.body}>Share a chart screenshot. Afterchart finds when it was taken from the numbers on it, and shows what happened next.</Text>
      <Text style={s.dim}>From a chart app: Share → Afterchart. Or choose one here.</Text>
      <Pressable style={[s.button, busy && { opacity: 0.5 }]} disabled={busy} onPress={pick} accessibilityRole="button">
        <Text style={s.buttonText}>Choose a screenshot</Text>
      </Pressable>
      <Progress state={state} />
      {state.phase === 'error' ? <ErrorPanel error={state.error} retryText={state.retryText} onRetry={() => run(state.file)} /> : null}
      {pickFailed ? <ErrorPanel error={ERRORS.unreadable_image} retryText={null} /> : null}

      <Text style={[s.h2, { marginTop: 12 }]}>Samples</Text>
      {SAMPLES.samples.length === 0 ? <Text style={s.dim}>No samples in this build.</Text> : null}
      {SAMPLES.samples.map((x) => (
        <Pressable key={x.key} style={s.card} onPress={() => router.push(`/check/${x.result.id}?sample=${encodeURIComponent(x.key)}`)} accessibilityRole="button">
          <Text style={s.body}>{x.result.state === 'DATED' ? 'Dated' : x.result.state === 'SEVERAL' ? 'Several moments' : "Can't date"}{x.result.source ? ` · ${x.result.source}` : ''}</Text>
          <Text style={s.dim}>{x.label}</Text>
        </Pressable>
      ))}
      <View style={{ height: 8 }} />
      <Text style={s.dim}>Data: CoinGecko</Text>
    </ScrollView>
  );
}
