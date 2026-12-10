import { ActivityIndicator, Text, View } from 'react-native';
import { progressText, type CheckState } from '../logic/progress';
import { colors, s } from './theme';

export function Progress({ state }: { state: CheckState }) {
  const text = progressText(state);
  if (!text) return null;
  return (
    <View style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: 12 }]} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.accent} />
      <Text style={[s.body, { flexShrink: 1 }]}>{text}</Text>
    </View>
  );
}
