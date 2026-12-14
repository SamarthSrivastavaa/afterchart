/**
 * A result as a list row (Home's samples and recent checks, Case files), like an asset row in a
 * trading app: a state icon (or the screenshot), the pair and the verdict line, and on the right
 * the state chip or the change since THEN with its sparkline.
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { Image, Pressable, View, type ImageSourcePropType } from 'react-native'
import type { CheckResult } from '../api/types'
import { signedChange } from '../logic/change'
import { verdict } from '../logic/verdict'
import { color, radius, space, stateColor } from '../theme/tokens'
import { AppText } from './AppText'
import { Sparkline } from './Sparkline'
import { StateBadge } from './StateBadge'
import { phoneOffsetMinutes } from './time'

/** The series from the window onwards: the part the AFTER describes. */
export const afterPoints = (r: CheckResult) => {
  const c = r.bundle.chart
  return c ? c.points.filter(([t]) => t >= c.window.start) : null
}

/** `GLOOSH / SOL` when both symbols were read, else null. */
export const pairOf = (r: CheckResult) => {
  const x = r.bundle.extraction
  return x?.ticker.value && x.quote_symbol.value ? `${x.ticker.value} / ${x.quote_symbol.value}` : null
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
    pairOf(r),
    v.badge,
    v.kicker ? `${v.kicker} ${v.title}` : v.title,
    since !== null ? `${signedChange(since).spoken} since then` : null,
  ]
    .filter(Boolean)
    .join('. ')
}

const STATE_ICON: Record<CheckResult['state'], keyof typeof Ionicons.glyphMap> = {
  DATED: 'checkmark',
  SEVERAL: 'git-branch-outline',
  CANT_DATE: 'remove',
}

/** The state as a tinted circle with an icon (the row's leading element when there is no image). */
export function StateIcon({ state, size = 44 }: { state: CheckResult['state']; size?: number }) {
  const c = stateColor[state]
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.surface2,
        borderWidth: 1,
        borderColor: color.hairline,
      }}
    >
      <Ionicons name={STATE_ICON[state]} size={size * 0.45} color={c} />
    </View>
  )
}

export function ResultRow({
  r,
  onPress,
  now,
  image,
  label,
}: {
  r: CheckResult
  onPress: () => void
  now: number
  /** A saved sample's screenshot, shown instead of the state icon. */
  image?: unknown
  label?: string | null
}) {
  const v = verdict(r, phoneOffsetMinutes, now)
  const pair = pairOf(r)
  const since = r.bundle.after?.changeSince ?? null
  const line = v.kicker ? `${v.kicker} ${v.title}` : v.title
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spokenRow(r, now, label ?? null)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingVertical: space.md,
        paddingHorizontal: space.lg,
        borderRadius: radius.card - 4,
        backgroundColor: pressed ? color.surface2 : color.surface1,
      })}
    >
      {image ? (
        <Image
          source={image as ImageSourcePropType}
          resizeMode="cover"
          style={{ width: 44, height: 64, borderRadius: 10, backgroundColor: color.surface2 }}
        />
      ) : (
        <StateIcon state={r.state} />
      )}
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <AppText variant="title" numberOfLines={1}>
          {pair ?? (r.state === 'CANT_DATE' ? 'Not dated' : 'Chart screenshot')}
        </AppText>
        <AppText variant="caption" tone="textSecondary" figures numberOfLines={1}>
          {line}
        </AppText>
        {label ? (
          <AppText variant="caption" tone="textTertiary" numberOfLines={1} style={{ fontSize: 12 }}>
            {label}
          </AppText>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: space.xs }}>
        {since !== null ? (
          <>
            <Sparkline points={afterPoints(r)} width={64} tone={stateColor[r.state]} />
            <ChangeText r={r} />
          </>
        ) : (
          <StateBadge state={r.state} small />
        )}
      </View>
    </Pressable>
  )
}
