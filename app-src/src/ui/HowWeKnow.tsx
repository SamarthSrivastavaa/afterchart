/** "How we know" (T24): the sections from howWeKnow(), as readable lists, then "Data: CoinGecko". */
import { Text, View } from 'react-native';
import type { CheckResult } from '../api/types';
import { howWeKnow } from '../logic/howWeKnow';
import { ATTRIBUTION } from '../logic/result';
import { s } from './theme';

export function HowWeKnow({ result, offsetMinutes }: { result: CheckResult; offsetMinutes: number }) {
  return (
    <View style={s.pad}>
      {howWeKnow(result, offsetMinutes).map((sec) => (
        <View key={sec.title} style={s.card}>
          <Text style={s.h2}>{sec.title}</Text>
          <Text style={s.dim}>{sec.intro}</Text>
          {sec.lines.map((l, i) => (
            <View key={`${l.label}-${i}`} style={{ gap: 2 }}>
              <View style={s.row}>
                <Text style={s.body}>{l.label}</Text>
                <Text style={[s.mono, { flexShrink: 1, textAlign: 'right' }]} selectable>
                  {l.value}
                </Text>
              </View>
              {l.note ? <Text style={s.dim}>{l.note}</Text> : null}
            </View>
          ))}
        </View>
      ))}
      <Text style={s.dim}>{ATTRIBUTION}</Text>
    </View>
  );
}
