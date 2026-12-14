/**
 * Method & accuracy (v3 §11):
 * - the method in four illustrated steps (glyphs drawn in code);
 * - the benchmark, read only from the published summary (src/benchmark; null until T42, when
 *   the tab says when it publishes and shows no number);
 * - the rules the method keeps.
 */
import { Linking, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { PUBLISHED_BENCHMARK } from '../../benchmark'
import { benchmarkView } from '../../logic/benchmark'
import { color, hairline, radius, space } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Attribution } from '../../ui/Attribution'
import { Card } from '../../ui/Card'
import { Screen } from '../../ui/Screen'

type Glyph = 'read' | 'pool' | 'match' | 'after'

function StepGlyph({ kind }: { kind: Glyph }) {
  const s = { stroke: color.textTertiary, strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round' as const }
  return (
    <View
      style={{
        width: 56,
        height: 56,
        borderRadius: 16,
        backgroundColor: color.surface2,
        borderWidth: hairline,
        borderColor: color.hairline,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={36} height={36}>
        {kind === 'read' ? (
          <>
            <Rect x={8} y={3} width={20} height={30} rx={4} {...s} />
            <Rect x={11} y={8} width={14} height={5} rx={1.5} stroke={color.accent} strokeWidth={1.6} fill="none" />
            <Rect x={11} y={17} width={9} height={4} rx={1.5} stroke={color.accent} strokeWidth={1.6} fill="none" />
          </>
        ) : kind === 'pool' ? (
          <>
            <Circle cx={7} cy={8} r={3} {...s} />
            <Circle cx={18} cy={6} r={3} {...s} />
            <Circle cx={29} cy={8} r={3} {...s} />
            <Path d="M8 12 L17 25 M18 10 L18 25 M28 12 L19 25" {...s} />
            <Circle cx={18} cy={29} r={4} fill={color.accent} />
          </>
        ) : kind === 'match' ? (
          <>
            <Rect x={15} y={4} width={6} height={28} fill="rgba(203,251,69,0.25)" />
            <Path d="M3 26 L9 20 L14 23 L19 13 L25 17 L33 9" {...s} />
          </>
        ) : (
          <>
            <Path d="M3 24 L9 21 L14 23" {...s} />
            <Path
              d="M14 23 L20 14 L26 18 L31 8"
              stroke={color.accent}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
            />
            <Circle cx={31} cy={8} r={3} fill={color.accent} />
          </>
        )}
      </Svg>
    </View>
  )
}

const STEPS: { glyph: Glyph; title: string; body: string }[] = [
  {
    glyph: 'read',
    title: 'Read what is printed',
    body: 'The screenshot is read twice by OCR, with a parser for each supported page. A number is used only when both readings agree, and becomes the interval of every value that rounds to it.',
  },
  {
    glyph: 'pool',
    title: 'Find the pool',
    body: "CoinGecko's on-chain search lists every pool for the ticker. Address fragments and the quote token narrow it down; every pool and why it was kept or not is in How we know.",
  },
  {
    glyph: 'match',
    title: 'Match the record',
    body: 'Day by day, then hour by hour, then minute by minute, keeping only the minutes where every printed number fits at once. One window: DATED. Several: SEVERAL MOMENTS. None, or not enough to go on: CAN’T DATE, with the reason.',
  },
  {
    glyph: 'after',
    title: 'Measure the after',
    body: 'THEN is the median close in the window. NOW, and the highest and lowest hourly closes after THEN, come from the same pool’s record.',
  },
]

const RULES = [
  'No language model reads or matches anything: OCR and fixed parsers only.',
  'Every answer is a time window, never a single timestamp.',
  'File names, EXIF and file timestamps are never used.',
  'The code at each method version is public, so anyone can re-run a result.',
]

export default function Method() {
  const b = benchmarkView(PUBLISHED_BENCHMARK)
  return (
    <Screen>
      <View style={{ gap: space.xs }}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Method & accuracy
        </AppText>
        <AppText tone="textSecondary">How a screenshot is dated, and how often it is right.</AppText>
      </View>

      {STEPS.map((s, i) => (
        <Card key={s.title} style={{ flexDirection: 'row', gap: space.lg }}>
          <StepGlyph kind={s.glyph} />
          <View style={{ flex: 1, gap: space.xs }}>
            <AppText variant="label" tone="accent">{`Step ${i + 1}`}</AppText>
            <AppText variant="title" accessibilityRole="header">
              {s.title}
            </AppText>
            <AppText variant="caption" tone="textSecondary">
              {s.body}
            </AppText>
          </View>
        </Card>
      ))}

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
        Accuracy
      </AppText>
      {b.published ? (
        <Card style={{ gap: space.lg, padding: space.xxl }}>
          <AppText variant="headline" figures accessibilityRole="header">
            {b.headline}
          </AppText>
          <View>
            {b.rows.map((r, i) => (
              <View
                key={r.label}
                accessible
                accessibilityLabel={`${r.label}: ${r.count} of ${b.n}`}
                style={{
                  gap: space.xs,
                  paddingVertical: space.md,
                  borderTopWidth: i === 0 ? 0 : hairline,
                  borderTopColor: color.hairline,
                }}
              >
                <View style={{ flexDirection: 'row', gap: space.md }}>
                  <AppText style={{ flex: 1 }}>{r.label}</AppText>
                  <AppText variant="bodyStrong" figures>{`${r.count} of ${b.n}`}</AppText>
                </View>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: color.surface3, overflow: 'hidden' }}>
                  <View
                    style={{
                      width: `${b.n ? (r.count / b.n) * 100 : 0}%`,
                      height: '100%',
                      backgroundColor: color[r.tone],
                    }}
                  />
                </View>
              </View>
            ))}
          </View>
          <AppText variant="caption" tone="textTertiary" selectable>{`Method version ${b.methodVersion}`}</AppText>
          <ActionButton
            label="Read the full report"
            kind="secondary"
            onPress={() => void Linking.openURL(b.reportUrl)}
          />
        </Card>
      ) : (
        <Card style={{ gap: space.md, padding: space.xxl }}>
          <View
            style={{
              alignSelf: 'flex-start',
              paddingHorizontal: space.md,
              paddingVertical: space.xs,
              borderRadius: radius.chip,
              borderWidth: 1,
              borderColor: color.several,
            }}
          >
            <AppText variant="label" tone="several">
              Pending
            </AppText>
          </View>
          <AppText variant="headline">{b.title}</AppText>
          <AppText tone="textSecondary">
            The accuracy test runs once, on screenshots set aside before the method was frozen, with the scorer fixed in
            advance. Its headline is &ldquo;Confidently wrong: X of N&rdquo;, with every other outcome counted beside
            it. The numbers appear here when published, not before.
          </AppText>
        </Card>
      )}

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
        Rules
      </AppText>
      <Card>
        {RULES.map((r) => (
          <View key={r} style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.xs }}>
            <AppText tone="accent">•</AppText>
            <AppText variant="caption" tone="textSecondary" style={{ flex: 1 }}>
              {r}
            </AppText>
          </View>
        ))}
      </Card>
      <Attribution />
    </Screen>
  )
}
