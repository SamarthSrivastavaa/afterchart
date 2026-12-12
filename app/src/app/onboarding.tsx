/**
 * Onboarding (v3 §2): three pages, each with a glass illustration drawn in code, shown once after
 * the first intro. The last page's action is "Try a sample" (a saved result replayed through the
 * Checking screen, labelled) when the build has samples, and "Get started" when it has none.
 * Skip is on every page. Seen once (prefs), then never again unless reset.
 */
import { router } from 'expo-router'
import { useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { SAMPLES } from '../samples'
import { prefs } from '../state/prefs'
import { color, space } from '../theme/tokens'
import { ActionButton } from '../ui/ActionButton'
import { AppText } from '../ui/AppText'
import { GlassArt, type GlassKind } from '../ui/GlassArt'

const PAGES: { art: GlassKind; title: string; body: string }[] = [
  {
    art: 'share',
    title: 'Share a chart screenshot',
    body: 'From Telegram, X or your gallery. Afterchart reads the price and the changes printed on it. The screenshot is sent to our server to be read, then dropped; only its fingerprint is kept.',
  },
  {
    art: 'match',
    title: 'Find when it was taken',
    body: "Every number is checked against CoinGecko's minute-by-minute record. You get the window it fits, or the reason it can't be dated.",
  },
  {
    art: 'after',
    title: 'See what came after',
    body: 'THEN, NOW and the highs and lows in between, from the same record. Sign a receipt for your own chart, and you can show later that this exact file existed by then. Every chart has an after.',
  },
]

export default function Onboarding() {
  const { width } = useWindowDimensions()
  const [page, setPage] = useState(0)
  const pager = useRef<ComponentRef<typeof ScrollView>>(null)
  const sample = SAMPLES.samples[0] ?? null
  const last = page === PAGES.length - 1

  const finish = (to: 'home' | 'sample') => {
    prefs.markOnboardingSeen()
    if (to === 'sample' && sample) router.replace({ pathname: '/sample/[key]', params: { key: sample.key } })
    else router.replace('/')
  }
  const next = () => {
    if (last) return finish(sample ? 'sample' : 'home')
    pager.current?.scrollTo({ x: (page + 1) * width, animated: true })
    setPage(page + 1)
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: space.lg }}>
        <Pressable
          onPress={() => finish('home')}
          accessibilityRole="button"
          accessibilityLabel="Skip the introduction"
          style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' }}
        >
          <AppText tone="textSecondary">Skip</AppText>
        </Pressable>
      </View>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        style={{ flex: 1 }}
      >
        {PAGES.map((p, i) => (
          <View
            key={p.title}
            style={{ width, paddingHorizontal: space.xxl, justifyContent: 'center', gap: space.xl }}
            accessibilityElementsHidden={i !== page}
            importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}
          >
            <GlassArt kind={p.art} width={width - space.xxl * 2} height={260} />
            <View style={{ gap: space.sm }}>
              <AppText variant="label" tone="accent">{`${i + 1} of ${PAGES.length}`}</AppText>
              <AppText variant="largeTitle" accessibilityRole="header">
                {p.title}
              </AppText>
              <AppText tone="textSecondary">{p.body}</AppText>
            </View>
          </View>
        ))}
      </ScrollView>
      <View style={{ paddingHorizontal: space.xxl, paddingBottom: space.lg, gap: space.lg }}>
        <View
          style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'center' }}
          accessible
          accessibilityLabel={`Page ${page + 1} of ${PAGES.length}`}
        >
          {PAGES.map((p, i) => (
            <View
              key={p.title}
              style={{
                width: i === page ? 22 : 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: i === page ? color.accent : color.surface3,
              }}
            />
          ))}
        </View>
        <ActionButton label={last ? (sample ? 'Try a sample' : 'Get started') : 'Next'} onPress={next} />
        {last && sample ? <ActionButton label="Go to Home" kind="ghost" onPress={() => finish('home')} /> : null}
      </View>
    </SafeAreaView>
  )
}
