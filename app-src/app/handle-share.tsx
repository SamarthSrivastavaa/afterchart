/**
 * Share intake (T22): Telegram, Photos or any app → Share → Afterchart lands here
 * (+native-intent.ts). The first shared image is checked; anything else is refused clearly.
 * The type is checked again by the server from the bytes, so an empty or odd MIME type from
 * the sharing app is not refused here.
 */
import { router } from 'expo-router';
import { useIncomingShare } from 'expo-sharing';
import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { ACCEPTED_TYPES, normaliseType } from '../src/api/client';
import { ERRORS, type ErrorView } from '../src/logic/errors';
import { useCheck } from '../src/state/useCheck';
import { ErrorPanel } from '../src/ui/ErrorPanel';
import { Progress } from '../src/ui/Progress';
import { s } from '../src/ui/theme';

const SHARE_FAILED: ErrorView = {
  title: "Couldn't open the shared image",
  what: 'Android did not hand the shared screenshot to Afterchart.',
  next: 'Share it again, or choose it from the gallery on the home screen.',
  retry: false,
};

/** An image type the server accepts; a missing or unknown one is sent as PNG for the server to check from the bytes. */
const typeFor = (mime: string | null | undefined) => {
  const t = normaliseType(mime);
  return ACCEPTED_TYPES[t] ? t : t === '' || t === 'image/*' ? 'image/png' : t;
};

export default function HandleShare() {
  const { resolvedSharedPayloads, isResolving, error, clearSharedPayloads } = useIncomingShare();
  const { state, run } = useCheck();
  const started = useRef(false);

  const image = resolvedSharedPayloads.find((p) => p.contentType === 'image');
  const uri = image && 'contentUri' in image && typeof image.contentUri === 'string' && image.contentUri ? image.contentUri : null;
  useEffect(() => {
    if (started.current || isResolving || !image || !uri) return;
    started.current = true;
    const size = (image as { contentSize?: number | null }).contentSize ?? null;
    void run({ uri, type: typeFor(image.contentMimeType), size });
  }, [image, uri, isResolving, run]);

  useEffect(() => {
    if (state.phase !== 'done') return;
    // The share is handled: clear it so it is not checked again, and keep Home under the result.
    clearSharedPayloads();
    router.replace('/');
    router.push(`/check/${state.result.id}`);
  }, [state, clearSharedPayloads]);

  const resolved = !isResolving;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Checking the shared screenshot</Text>
      {isResolving ? <Text style={s.dim}>Opening the shared image…</Text> : null}
      <Progress state={state} />
      {state.phase === 'error' ? <ErrorPanel error={state.error} retryText={state.retryText} onRetry={() => run(state.file)} /> : null}
      {resolved && state.phase === 'idle' && error ? <ErrorPanel error={SHARE_FAILED} retryText={null} /> : null}
      {resolved && state.phase === 'idle' && !error && !uri ? <ErrorPanel error={image ? SHARE_FAILED : ERRORS.unsupported_type} retryText={null} /> : null}
      <Pressable onPress={() => router.replace('/')} accessibilityRole="button">
        <Text style={s.link}>Home</Text>
      </Pressable>
    </ScrollView>
  );
}
