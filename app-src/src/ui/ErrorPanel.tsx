/** An error state (T25): what happened, what to do, and "Try again" when it can help. */
import { Pressable, Text, View } from 'react-native';
import type { ErrorView } from '../logic/errors';
import { colors, s } from './theme';

export function ErrorPanel({ error, retryText, onRetry }: { error: ErrorView; retryText: string | null; onRetry?: () => void }) {
  return (
    <View style={[s.card, { borderLeftWidth: 3, borderLeftColor: colors.error }]} accessibilityRole="alert">
      <Text style={s.h2}>{error.title}</Text>
      <Text style={s.body}>{error.what}</Text>
      <Text style={s.dim}>{retryText ?? error.next}</Text>
      {error.retry && onRetry ? (
        <Pressable style={s.button} onPress={onRetry} accessibilityRole="button">
          <Text style={s.buttonText}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
