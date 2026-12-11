/**
 * The Checking screen's steps (logic/progress.ts STEPS): each one done, active, pending or
 * skipped, from the upload's progress and the stage the server reports. No timer drives it.
 */
import { Spinner } from 'heroui-native'
import { View } from 'react-native'
import { STEPS, stepStatuses, type CheckState, type StepStatus } from '../logic/progress'
import { color, space } from '../theme/tokens'
import { AppText } from './AppText'

const SPOKEN: Record<StepStatus, string> = {
  done: 'done',
  active: 'in progress',
  pending: 'not started',
  skipped: 'not needed',
}

function Marker({ status }: { status: StepStatus }) {
  if (status === 'active') return <Spinner size="sm" color={color.accent} />
  const box = {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  }
  if (status === 'done')
    return (
      <View style={[box, { backgroundColor: color.accent }]}>
        <AppText variant="caption" tone="onAccent" style={{ fontWeight: '700' }}>
          ✓
        </AppText>
      </View>
    )
  return (
    <View
      style={[
        box,
        { borderWidth: 1.5, borderColor: color.hairline, borderStyle: status === 'skipped' ? 'dashed' : 'solid' },
      ]}
    />
  )
}

export function Steps({ state }: { state: CheckState }) {
  const statuses = stepStatuses(state)
  return (
    <View style={{ gap: space.lg }} accessibilityRole="list">
      {STEPS.map((s) => {
        const st = statuses[s.key]
        const pct = s.key === 'upload' && state.phase === 'uploading' ? ` ${Math.round(state.fraction * 100)}%` : ''
        return (
          <View
            key={s.key}
            accessible
            accessibilityLabel={`${s.label}${pct}: ${SPOKEN[st]}`}
            style={{ flexDirection: 'row', gap: space.md }}
          >
            <View style={{ width: 24, alignItems: 'center', paddingTop: 2 }}>
              <Marker status={st} />
            </View>
            <View style={{ flex: 1, gap: space.xs }}>
              <AppText variant="title" tone={st === 'pending' || st === 'skipped' ? 'textTertiary' : 'text'} figures>
                {`${s.label}${pct}`}
              </AppText>
              {st === 'active' ? (
                <AppText variant="caption" tone="textSecondary">
                  {s.detail}
                </AppText>
              ) : null}
            </View>
          </View>
        )
      })}
    </View>
  )
}
