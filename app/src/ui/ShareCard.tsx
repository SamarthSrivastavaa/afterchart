/**
 * The share card (v3 §7): a 9:16 image of one result, made on the phone with view-shot and shared
 * through the system sheet (Telegram, X, anything that takes an image).
 * - Content: logic/shareCard.ts, only what the result holds: the verdict in UTC, THEN / NOW /
 *   change, the real series with the window band, a saved sample's label, "Data: CoinGecko" and
 *   "Every chart has an after".
 * - Size: drawn on a fixed 360×640 canvas at font scale 1, so the image is the same on every
 *   phone, and captured at 1080×1920.
 * - Fallback: when an image cannot be shared, the same words go as text.
 */
import { LinearGradient } from 'expo-linear-gradient'
import * as Sharing from 'expo-sharing'
import { useRef, useState, type ComponentRef, type Ref } from 'react'
import { Modal, Pressable, Share, View, useWindowDimensions } from 'react-native'
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { captureRef } from 'react-native-view-shot'
import type { CheckResult } from '../api/types'
import { lockGeometry } from '../logic/lockChart'
import { shareCard, type ShareCardModel } from '../logic/shareCard'
import { utcShort } from '../logic/verdict'
import { color, radius, space, stateColor } from '../theme/tokens'
import { ActionButton } from './ActionButton'
import { AppText, type AppTextProps } from './AppText'
import { Mark } from './Mark'

const W = 360
const H = 640
const PAD = 28
const CHART_W = W - PAD * 2
const CHART_H = 150

/** Text on the card: never scaled, so the image does not reflow with the phone's text size. */
const T = (p: AppTextProps) => <AppText allowFontScaling={false} {...p} />

function CardChart({ result }: { result: CheckResult }) {
  const g = lockGeometry(result, CHART_W, CHART_H)
  if (!g) return null
  return (
    <Svg width={CHART_W} height={CHART_H}>
      <Rect x={g.band.x} y={0} width={g.band.width} height={CHART_H} fill="rgba(203,251,69,0.20)" />
      <Rect x={g.band.x} y={0} width={1} height={CHART_H} fill={color.accent} />
      <Rect x={g.band.x + g.band.width - 1} y={0} width={1} height={CHART_H} fill={color.accent} />
      <Path d={g.before} stroke={color.textTertiary} strokeWidth={2} fill="none" strokeLinejoin="round" />
      <Path
        d={g.after}
        stroke={color.accent}
        strokeWidth={2.5}
        fill="none"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Circle cx={Math.min(g.end.x, CHART_W - 4)} cy={g.end.y} r={4} fill={color.accent} />
    </Svg>
  )
}

/** The 360×640 card itself. `capture` gets the view to snapshot. */
export function ShareCardView({
  result,
  model,
  capture,
}: {
  result: CheckResult
  model: ShareCardModel
  capture?: Ref<ComponentRef<typeof View>>
}) {
  const tone = stateColor[model.state]
  return (
    <View
      ref={capture}
      collapsable={false}
      style={{ width: W, height: H, backgroundColor: color.bg, overflow: 'hidden', padding: PAD }}
    >
      {/* The one glow: the aurora behind the top corner. */}
      <LinearGradient
        colors={['rgba(203,251,69,0.22)', 'rgba(166,219,33,0.06)', 'rgba(0,0,0,0)']}
        start={{ x: 1, y: 0 }}
        end={{ x: 0.2, y: 0.55 }}
        style={{ position: 'absolute', left: 0, top: 0, width: W, height: H * 0.6 }}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Mark size={28} />
        <T variant="title">Afterchart</T>
      </View>

      <View style={{ marginTop: 44, gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.sm,
              paddingHorizontal: space.md,
              paddingVertical: space.xs,
              borderRadius: radius.chip,
              borderWidth: 1,
              borderColor: tone,
            }}
          >
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone }} />
            <T variant="label" style={{ color: tone }}>
              {model.badge}
            </T>
          </View>
          {model.pair ? (
            <T variant="bodyStrong" tone="textSecondary">
              {model.pair}
            </T>
          ) : null}
        </View>
        <T variant="largeTitle" figures style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.8 }}>
          {model.headline}
        </T>
        {model.detail ? <T tone="textSecondary">{model.detail}</T> : null}
      </View>

      {result.state === 'SEVERAL' && result.windows.length ? (
        <View
          style={{
            marginTop: space.xxl,
            borderRadius: radius.chip,
            backgroundColor: color.surface1,
            borderWidth: 1,
            borderColor: color.hairline,
            paddingHorizontal: space.lg,
          }}
        >
          {result.windows.slice(0, 4).map((w, i) => (
            <View
              key={i}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                paddingVertical: space.md,
                borderTopWidth: i ? 1 : 0,
                borderTopColor: color.hairline,
              }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone }} />
              <T variant="bodyStrong" figures style={{ flex: 1 }}>
                {utcShort(Date.parse(w.start), Date.parse(result.analysis_time))}
              </T>
              <T variant="caption" tone="textSecondary">
                {w.weaker_fit ? 'widened tolerances' : `${w.width_minutes} min`}
              </T>
            </View>
          ))}
        </View>
      ) : null}

      {model.series ? (
        <View style={{ marginTop: space.xxl }}>
          <CardChart result={result} />
        </View>
      ) : null}

      {model.figures.length ? (
        <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.xl }}>
          {model.figures.map((f) => (
            <View
              key={f.label}
              style={{
                flex: 1,
                gap: 2,
                padding: space.md,
                borderRadius: radius.chip,
                backgroundColor: color.surface1,
                borderWidth: 1,
                borderColor: color.hairline,
              }}
            >
              <T variant="label" tone="textTertiary">
                {f.label}
              </T>
              <T
                variant="bodyStrong"
                figures
                numberOfLines={1}
                adjustsFontSizeToFit
                tone={f.tone === 'rise' ? 'rise' : f.tone === 'fall' ? 'fall' : 'text'}
              >
                {f.value}
              </T>
            </View>
          ))}
        </View>
      ) : null}

      {model.saved ? (
        <T variant="caption" tone="textSecondary" style={{ marginTop: space.lg }}>
          {model.saved}
        </T>
      ) : null}

      <View style={{ flex: 1 }} />
      <View style={{ gap: space.xs }}>
        <T variant="headline" tone="accent">
          {model.tagline}
        </T>
        <T variant="caption" tone="textTertiary">
          {model.attribution}
        </T>
      </View>
    </View>
  )
}

/** The sheet: a preview of the card, "Share image", and the text as a fallback. */
export function ShareSheet({
  result,
  savedLabel,
  open,
  onClose,
}: {
  result: CheckResult
  savedLabel: string | null
  open: boolean
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const { width, height } = useWindowDimensions()
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [now] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const model = shareCard(result, now, savedLabel)
  // The preview fits the screen above the buttons; the captured view keeps its own 360×640.
  const scale = Math.min(1, (width - space.xl * 2) / W, (height - insets.top - insets.bottom - 220) / H)

  const shareText = () => void Share.share({ message: model.message })
  const shareImage = async () => {
    setBusy(true)
    setFailed(false)
    try {
      if (!ref.current || !(await Sharing.isAvailableAsync())) throw new Error('unavailable')
      const uri = await captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile', width: 1080, height: 1920 })
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share this result', UTI: 'public.png' })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      visible={open}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View
        style={{
          flex: 1,
          backgroundColor: color.bg,
          paddingTop: insets.top + space.lg,
          paddingBottom: insets.bottom + space.lg,
          paddingHorizontal: space.xl,
          gap: space.lg,
        }}
        accessibilityViewIsModal
      >
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <AppText variant="headline" accessibilityRole="header" style={{ flex: 1 }}>
            Share card
          </AppText>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <AppText variant="bodyStrong" tone="textSecondary">
              Close
            </AppText>
          </Pressable>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View
            entering={reduced ? undefined : FadeIn.duration(220)}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Share card preview. ${model.message}`}
            style={{
              width: W * scale,
              height: H * scale,
              borderRadius: radius.card,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: color.hairline,
            }}
          >
            <View
              style={{
                width: W,
                height: H,
                transform: [{ translateX: (W * scale - W) / 2 }, { translateY: (H * scale - H) / 2 }, { scale }],
              }}
            >
              <ShareCardView result={result} model={model} capture={ref} />
            </View>
          </Animated.View>
        </View>
        {failed ? (
          <AppText variant="caption" tone="textSecondary" accessibilityLiveRegion="polite">
            The image could not be shared from this phone. Share the result as text instead.
          </AppText>
        ) : null}
        <View style={{ gap: space.sm }}>
          <ActionButton label={busy ? 'Making the image…' : 'Share image'} onPress={() => void shareImage()} />
          <ActionButton label="Share as text" kind="secondary" onPress={shareText} />
        </View>
      </View>
    </Modal>
  )
}
