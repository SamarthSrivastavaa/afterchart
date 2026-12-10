/** Samples (T25): saved results that open offline, each labelled as saved. */
import { router } from 'expo-router';
import { Pressable, ScrollView, Text } from 'react-native';
import { SAMPLES } from '../src/samples';
import { s } from '../src/ui/theme';

export default function Samples() {
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Samples</Text>
      <Text style={s.dim}>Saved results from real screenshots. They open without a connection; "Run again live" checks the same screenshot now.</Text>
      {SAMPLES.samples.length === 0 ? <Text style={s.dim}>No samples in this build.</Text> : null}
      {SAMPLES.samples.map((x) => (
        <Pressable key={x.key} style={s.card} onPress={() => router.push(`/check/${x.result.id}?sample=${encodeURIComponent(x.key)}`)} accessibilityRole="button">
          <Text style={s.body}>{x.result.source ?? 'Sample'}</Text>
          <Text style={s.dim}>{x.label}</Text>
        </Pressable>
      ))}
      <Text style={s.dim}>Data: CoinGecko</Text>
    </ScrollView>
  );
}
