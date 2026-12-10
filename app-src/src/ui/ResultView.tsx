/**
 * The result screen (T23): state badge, the headline sentence, THEN / NOW / AFTER, the
 * reason for CAN'T DATE, and "Data: CoinGecko". Everything shown comes from resultView().
 */
import { Pressable, Text, View } from 'react-native';
import type { CheckResult } from '../api/types';
import { SUPPORTED_SOURCES } from '../config/sources';
import { resultView, type Row } from '../logic/result';
import { badgeColor, colors, s } from './theme';

function RowView({ row }: { row: Row }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={s.row}>
        <Text style={s.body}>{row.label}</Text>
        <Text style={[s.body, { fontWeight: '600' }]}>{row.value}</Text>
      </View>
      {row.note ? <Text style={s.dim}>{row.note}</Text> : null}
    </View>
  );
}

export function ResultView({ result, offsetMinutes, savedLabel, onHowWeKnow, onRunAgain, onReceipt }: {
  result: CheckResult;
  /** Minutes east of UTC on this phone. */
  offsetMinutes: number;
  /** "Saved result · analysed {date}" for a sample; null for a live result. */
  savedLabel: string | null;
  onHowWeKnow: () => void;
  onRunAgain?: () => void;
  onReceipt?: () => void;
}) {
  const v = resultView(result, offsetMinutes, SUPPORTED_SOURCES);
  return (
    <View style={s.pad}>
      {savedLabel ? <Text style={[s.dim, { color: colors.several }]}>{savedLabel}</Text> : null}
      <Text style={[s.dim, { color: badgeColor[v.badge], fontWeight: '700', letterSpacing: 1 }]}>{v.badge}</Text>
      <Text style={s.h1}>{v.headline.title}</Text>
      {v.headline.lines.map((l, i) => (
        <Text key={i} style={s.body}>
          {l}
        </Text>
      ))}
      {v.pair ? <Text style={s.dim}>{v.pair}</Text> : null}

      {v.reason ? (
        <View style={s.card}>
          <Text style={s.body}>{v.reason.what}</Text>
          {v.reason.next ? <Text style={s.dim}>{v.reason.next}</Text> : null}
        </View>
      ) : null}

      {v.then || v.now ? (
        <View style={s.card}>
          {v.then ? <RowView row={v.then} /> : null}
          {v.now ? <RowView row={v.now} /> : null}
        </View>
      ) : null}

      {v.after.length ? (
        <View style={s.card}>
          <Text style={s.h2}>AFTER</Text>
          {v.after.map((r, i) => (
            <RowView key={i} row={r} />
          ))}
        </View>
      ) : null}
      {v.afterNote ? <Text style={s.dim}>{v.afterNote}</Text> : null}

      <Pressable onPress={onHowWeKnow} accessibilityRole="button">
        <Text style={s.link}>How we know →</Text>
      </Pressable>
      {onRunAgain ? (
        <Pressable onPress={onRunAgain} accessibilityRole="button">
          <Text style={s.link}>Run again live</Text>
        </Pressable>
      ) : null}
      {onReceipt ? (
        <Pressable onPress={onReceipt} accessibilityRole="button">
          <Text style={s.link}>Issue a receipt</Text>
        </Pressable>
      ) : null}

      <Text style={s.dim}>{v.analysed}</Text>
      <Text style={s.dim}>{v.attribution}</Text>
    </View>
  );
}
