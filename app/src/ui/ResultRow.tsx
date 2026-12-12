/** A result as a row (Home's Recent checks, Case files) and its pieces: state, verdict line, AFTER line, change since THEN. */
import { Pressable, View } from 'react-native'
import type { CheckResult } from '../api/types'
import { signedChange } from '../logic/change'
import { verdict } from '../logic/verdict'
import { color, hairline, radius, space, stateColor } from '../theme/tokens'
import { AppText } from './AppText'
import { Sparkline } from './Sparkline'
import { StateBadge } from './StateBadge'
import { phoneOffsetMinutes } from './time'

/** The series from the window onwards: the part the AFTER describes. */
export const afterPoints = (r: CheckResult) => {
  const c = r.bundle.chart
  return c ? c.points.filter(([t]) => t >= c.window.start) : null
}

export function ChangeText({ r }: { r: CheckResult }) {
  const since = r.bundle.after?.changeSince ?? null
  if (since === null) return null
  const c = signedChange(since)
  return (
    <AppText
      variant="bodyStrong"
      figures
      tone={c.tone === 'rise' ? 'rise' : c.tone === 'fall' ? 'fall' : 'textSecondary'}
      accessibilityLabel={`${c.spoken} since then`}
    >
      {`${c.arrow ? `${c.arrow} ` : ''}${c.text}`}
    </AppText>
  )
}

export const spokenRow = (r: CheckResult, now: number, label: string | null) => {
  const v = verdict(r, phoneOffsetMinutes, now)
  const since = r.bundle.after?.changeSince ?? null
  return [
    label,
    v.badge,
    v.kicker ? `${v.kicker} ${v.title}` : v.title,
    since !== null ? `${signedChange(since).spoken} since then` : null,
  ]
    .filter(Boolean)
    .join('. ')
}

/** A check run on this phone: state, the verdict line, the AFTER line and the change since THEN. */
export function ResultRow({ r, onPress, now }: { r: CheckResult; onPress: () => void; now: number }) {
  const v = verdict(r, phoneOffsetMinutes, now)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spokenRow(r, now, null)}
      style={({ pressed }) => ({
        gap: space.sm,
        padding: space.xl,
        borderRadius: radius.card,
        backgroundColor: pressed ? color.surface2 : color.surface1,
        borderWidth: hairline,
        borderColor: color.hairline,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <StateBadge state={r.state} />
        <View style={{ flex: 1 }} />
        <ChangeText r={r} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <AppText variant="bodyStrong" figures style={{ flex: 1 }}>
          {v.title}
        </AppText>
        <Sparkline points={afterPoints(r)} tone={stateColor[r.state]} />
      </View>
    </Pressable>
  )
}
