/**
 * Case files (v3 §9): the results of checks run on this phone, kept on this phone only (results,
 * never screenshots), newest first, filterable by state. Each opens its result; "How we know"
 * works offline from the stored bundle. Clearing asks first.
 */
import { router } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, View, useWindowDimensions } from 'react-native'
import { caseCounts, filterCases, type CaseFilter } from '../../logic/caseFiles'
import { clearCases, useCases } from '../../state/caseFiles'
import { color, hairline, radius, space } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Attribution } from '../../ui/Attribution'
import { GlassArt } from '../../ui/GlassArt'
import { ResultRow } from '../../ui/ResultRow'
import { Screen } from '../../ui/Screen'

const FILTERS: { key: CaseFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'DATED', label: 'Dated' },
  { key: 'SEVERAL', label: 'Several' },
  { key: 'CANT_DATE', label: "Can't date" },
]

export default function Cases() {
  const all = useCases()
  const { width } = useWindowDimensions()
  const [filter, setFilter] = useState<CaseFilter>('all')
  const [now] = useState(() => Date.now())
  const counts = caseCounts(all)
  const shown = filterCases(all, filter)
  const clear = () =>
    Alert.alert(
      'Clear case files?',
      'This removes every saved result from this phone. Receipts already issued stay public.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: clearCases },
      ],
    )

  return (
    <Screen>
      <View style={{ gap: space.xs }}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Case files
        </AppText>
        <AppText tone="textSecondary">Every check you run, kept on this phone only.</AppText>
      </View>

      {all.length ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="tablist">
            {FILTERS.map((f) => {
              const on = f.key === filter
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${f.label}, ${counts[f.key]}`}
                  style={{
                    minHeight: 44,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.xs,
                    paddingHorizontal: space.lg,
                    borderRadius: radius.chip,
                    borderWidth: hairline,
                    borderColor: on ? color.accent : color.hairline,
                    backgroundColor: on ? color.surface2 : color.surface1,
                  }}
                >
                  <AppText variant="caption" tone={on ? 'text' : 'textSecondary'}>
                    {f.label}
                  </AppText>
                  <AppText variant="monoSmall" tone={on ? 'accent' : 'textTertiary'}>
                    {String(counts[f.key])}
                  </AppText>
                </Pressable>
              )
            })}
          </View>
          {shown.length ? (
            shown.map((r) => (
              <ResultRow
                key={r.id}
                r={r}
                now={now}
                onPress={() => router.push({ pathname: '/check/[id]', params: { id: r.id } })}
              />
            ))
          ) : (
            <AppText tone="textSecondary">No case files with this result yet.</AppText>
          )}
          <ActionButton label="Clear case files" kind="ghost" onPress={clear} />
        </>
      ) : (
        <View style={{ alignItems: 'center', gap: space.lg, marginTop: space.xl }}>
          <GlassArt kind="empty" width={width - space.lg * 2} height={200} />
          <AppText variant="title" style={{ textAlign: 'center' }}>
            No case files yet
          </AppText>
          <AppText tone="textSecondary" style={{ textAlign: 'center' }}>
            Each check you run is saved here, with its evidence, so you can open it again offline.
          </AppText>
          <ActionButton label="Check a screenshot" onPress={() => router.navigate('/')} />
        </View>
      )}
      <Attribution />
    </Screen>
  )
}
