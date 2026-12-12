/**
 * Issue a receipt for a result (T31, v3 §10):
 * - the trust line first, before any signature;
 * - a stepper Sign → Anchor on devnet → Verified whose checks animate in as each step completes;
 * - once signed, a certificate-style card (logic/certificate.ts): the result, the evidence hash,
 *   when it was issued, the wallet, then the devnet transaction with its explorer link.
 * "Sign receipt" costs nothing (signMessages); anchoring is optional (one devnet memo
 * transaction). "Verified" and the Genesis badge appear only after the server's checks.
 * The certificate carries a QR of the receipt page's address (logic/qr.ts; `qr` approved Dec 12).
 */
import { LinearGradient } from 'expo-linear-gradient'
import { router, useLocalSearchParams } from 'expo-router'
import { Spinner } from 'heroui-native'
import { useEffect, useState } from 'react'
import { Linking, Switch, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated'
import { certificate, type CertificateInput } from '../../logic/certificate'
import { qrCode } from '../../logic/qr'
import { DEVNET_NOTE, receiptSteps, SEAL_NOTE, TRUST_LIMITS, TRUST_LINE, type ReceiptStage } from '../../logic/receipt'
import { stageOf, useReceipt } from '../../receipt/useReceipt'
import { useWalletPort } from '../../receipt/wallet'
import { recallResult } from '../../state/results'
import { color, hairline, radius, space } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Card } from '../../ui/Card'
import { Mark } from '../../ui/Mark'
import { Notice } from '../../ui/Notice'
import { SameFileCard } from '../../ui/SameFileCard'
import { Screen } from '../../ui/Screen'

/** One step's dot: a check that springs in when the step completes (still under Reduce Motion). */
function StepDot({ status }: { status: 'done' | 'active' | 'pending' }) {
  const reduced = useReducedMotion()
  const s = useSharedValue(status === 'done' ? 1 : 0)
  useEffect(() => {
    if (status !== 'done') {
      s.set(0)
      return
    }
    s.set(reduced ? 1 : withSequence(withSpring(1.2, { damping: 8, stiffness: 220 }), withSpring(1, { damping: 14 })))
  }, [status, reduced, s])
  const check = useAnimatedStyle(() => ({ transform: [{ scale: s.value }], opacity: Math.min(1, s.value) }))
  return (
    <View
      style={{
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: status === 'done' ? 0 : 1.5,
        borderColor: status === 'active' ? color.accent : color.hairline,
      }}
    >
      <Animated.View
        style={[
          {
            position: 'absolute',
            width: 28,
            height: 28,
            borderRadius: 14,
            backgroundColor: color.accent,
            alignItems: 'center',
            justifyContent: 'center',
          },
          check,
        ]}
      >
        <AppText variant="bodyStrong" tone="onAccent" maxFontSizeMultiplier={1}>
          ✓
        </AppText>
      </Animated.View>
      {status === 'active' ? (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.accent }} />
      ) : null}
    </View>
  )
}

function Stepper({ stage }: { stage: ReceiptStage }) {
  const steps = receiptSteps(stage)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start' }} accessibilityRole="list">
      {steps.map((s, i) => (
        <View key={s.label} style={{ flex: 1, alignItems: 'center', gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' }}>
            <View
              style={{
                flex: 1,
                height: 2,
                backgroundColor: i === 0 ? 'transparent' : s.status === 'pending' ? color.hairline : color.accent,
              }}
            />
            <View
              accessible
              accessibilityLabel={`Step ${i + 1}, ${s.label}: ${s.status === 'done' ? 'done' : s.status === 'active' ? 'current' : 'not yet'}`}
            >
              <StepDot status={s.status} />
            </View>
            <View
              style={{
                flex: 1,
                height: 2,
                backgroundColor:
                  i === steps.length - 1
                    ? 'transparent'
                    : steps[i + 1]!.status === 'pending'
                      ? color.hairline
                      : color.accent,
              }}
            />
          </View>
          <AppText
            variant="caption"
            tone={s.status === 'pending' ? 'textTertiary' : 'text'}
            style={{ textAlign: 'center' }}
            importantForAccessibility="no"
          >
            {s.label}
          </AppText>
        </View>
      ))}
    </View>
  )
}

/** The receipt page as a QR: dark on white with a 4-module quiet zone, so any scanner reads it. */
function ReceiptQr({ url }: { url: string }) {
  const q = qrCode(url)
  const quiet = 4
  const side = q.size + quiet * 2
  return (
    <View style={{ alignItems: 'center', gap: space.sm }}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel="QR code of the receipt page address"
        style={{ backgroundColor: '#FFFFFF', borderRadius: radius.chip, padding: 4 }}
      >
        <Svg width={176} height={176} viewBox={`${-quiet} ${-quiet} ${side} ${side}`}>
          <Path d={q.path} fill="#000000" />
        </Svg>
      </View>
      <AppText variant="caption" tone="textSecondary" style={{ textAlign: 'center' }}>
        Scan to open the receipt page
      </AppText>
    </View>
  )
}

function CertificateCard({
  input,
  checkId,
  onOpen,
  pageUrl,
}: {
  input: CertificateInput
  checkId: string
  onOpen: (url: string) => void
  /** The public receipt page, opened by the button and encoded in the QR. */
  pageUrl: string
}) {
  const [now] = useState(() => Date.now())
  const c = certificate(input, recallResult(checkId), now)
  const tone = c.verified ? color.accent : input.step === 'sent' ? color.several : color.textSecondary
  return (
    // A 1 px aurora edge around the certificate.
    <LinearGradient
      colors={c.verified ? [color.accent, color.accentDeep, color.hairline] : [color.hairline, color.hairline]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ borderRadius: radius.card, padding: 1 }}
    >
      <View
        style={{ borderRadius: radius.card - 1, backgroundColor: color.surface1, padding: space.xxl, gap: space.lg }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Mark size={32} />
          <View style={{ flex: 1 }}>
            <AppText variant="label" tone="textTertiary">
              Certificate
            </AppText>
            <AppText variant="title">Afterchart receipt v1</AppText>
          </View>
        </View>
        <View
          accessible
          accessibilityLabel={`Status: ${c.status}`}
          style={{
            alignSelf: 'flex-start',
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
          <AppText variant="label" style={{ color: tone }}>
            {c.status}
          </AppText>
        </View>
        <View>
          {c.rows.map((r, i) => (
            <View
              key={r.label}
              accessible
              accessibilityLabel={`${r.label}: ${r.value}`}
              style={{
                gap: 2,
                paddingVertical: space.md,
                borderTopWidth: i === 0 ? 0 : hairline,
                borderTopColor: color.hairline,
              }}
            >
              <AppText variant="label" tone="textTertiary">
                {r.label}
              </AppText>
              <AppText variant={r.mono ? 'mono' : 'bodyStrong'} figures selectable>
                {r.value}
              </AppText>
            </View>
          ))}
        </View>
        {c.genesis ? (
          <View
            style={{
              padding: space.lg,
              borderRadius: radius.chip,
              backgroundColor: color.surface2,
              borderWidth: hairline,
              borderColor: color.accent,
              gap: space.xs,
            }}
          >
            <AppText variant="label" tone="accent">
              Seeker Genesis · verified by the server
            </AppText>
            <AppText variant="caption">{c.genesis}</AppText>
          </View>
        ) : null}
        <ReceiptQr url={pageUrl} />
        <View style={{ gap: space.sm }}>
          <ActionButton label="Open the receipt page" kind="secondary" onPress={() => onOpen(pageUrl)} />
          {c.explorer ? (
            <ActionButton label="View on the devnet explorer" kind="ghost" onPress={() => onOpen(c.explorer!)} />
          ) : null}
        </View>
      </View>
    </LinearGradient>
  )
}

export default function Receipt() {
  const { check } = useLocalSearchParams<{ hash: string; check?: string }>()
  const wallet = useWalletPort()
  const r = useReceipt(check ?? '', wallet)
  const st = r.state
  const stage: ReceiptStage = stageOf(st)
  const [linkFailed, setLinkFailed] = useState(false)
  const open = (url: string) => void Linking.openURL(url).catch(() => setLinkFailed(true))
  if (!check)
    return (
      <Screen>
        <Notice
          title="No result to issue a receipt for"
          reason="Open a result first, then choose “Create receipt”."
          action={{ label: 'Back to home', onPress: () => router.replace('/') }}
        />
      </Screen>
    )
  const cert: CertificateInput | null = st.step === 'signed' || st.step === 'sent' || st.step === 'anchored' ? st : null

  return (
    <Screen footer={<ActionButton label="Back to the result" kind="ghost" onPress={() => router.back()} />}>
      <View style={{ gap: space.xs }}>
        <AppText variant="label" tone="textTertiary">
          Receipt
        </AppText>
        <AppText variant="largeTitle" accessibilityRole="header">
          Sign this result
        </AppText>
      </View>

      {/* The trust line first: what a signature shows, before anything is signed. */}
      <Card style={{ borderLeftWidth: 3, borderLeftColor: color.accent }}>
        <AppText variant="bodyStrong">{TRUST_LINE}</AppText>
        {TRUST_LIMITS.slice(1).map((t) => (
          <AppText key={t} variant="caption" tone="textSecondary">
            {t}
          </AppText>
        ))}
      </Card>

      <Stepper stage={stage} />

      {r.error ? (
        <View accessibilityLiveRegion="assertive">
          <Notice title="That didn't go through" reason={r.error} />
        </View>
      ) : null}
      {linkFailed ? (
        <AppText variant="caption" tone="textSecondary">
          No browser could open the page. The receipt page and the explorer show the same hash as the certificate.
        </AppText>
      ) : null}
      {st.step === 'busy' ? (
        <Card accessible accessibilityLabel={st.what} accessibilityLiveRegion="polite">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Spinner size="sm" color={color.accent} />
            <AppText tone="textSecondary" style={{ flex: 1 }}>
              {st.what}
            </AppText>
          </View>
        </Card>
      ) : null}

      {st.step === 'start' ? (
        <Card>
          <AppText variant="title">Connect a wallet</AppText>
          <AppText tone="textSecondary">
            It signs this result&apos;s evidence hash. Nothing is signed or published until you approve it in the
            wallet.
          </AppText>
          <ActionButton label="Connect wallet" onPress={r.connect} />
        </Card>
      ) : null}

      {st.step === 'connected' ? (
        <Card style={{ gap: space.md }}>
          <AppText variant="label" tone="textTertiary">
            Connected
          </AppText>
          <AppText variant="mono" tone="textSecondary" selectable>
            {st.address}
          </AppText>
          <AppText>
            &ldquo;Sign receipt&rdquo; signs a short text naming this result&apos;s evidence hash. It costs nothing and
            sends no transaction.
          </AppText>
          <View
            style={{
              gap: space.sm,
              padding: space.lg,
              borderRadius: radius.chip,
              backgroundColor: color.surface2,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <AppText style={{ flex: 1 }}>Publish the screenshot with the receipt</AppText>
              <Switch
                value={r.publishImage}
                onValueChange={r.setPublishImage}
                disabled={!r.canPublishImage}
                trackColor={{ true: color.accent, false: color.surface3 }}
                accessibilityLabel="Publish the screenshot with the receipt"
                accessibilityHint="If on, the screenshot becomes public and permanent with the receipt"
              />
            </View>
            <AppText variant="caption" tone="textSecondary">
              {!r.canPublishImage
                ? 'The screenshot is not on this phone in this session, so only its hash goes in the receipt.'
                : r.publishImage
                  ? 'The screenshot will be public and permanent. It can show balances or other details.'
                  : 'Only the screenshot’s hash goes in the receipt.'}
            </AppText>
          </View>
          <AppText variant="caption" tone="textTertiary">
            A signed receipt, with this wallet&apos;s address, is public and permanent.
          </AppText>
          <ActionButton label="Sign receipt" onPress={() => void r.sign()} />
        </Card>
      ) : null}

      {cert ? (
        <CertificateCard input={cert} checkId={check} onOpen={open} pageUrl={r.pageUrl(cert.draft.bundle_hash)} />
      ) : null}

      {cert ? <SameFileCard hash={cert.draft.bundle_hash} /> : null}

      {st.step === 'signed' ? (
        <Card style={{ gap: space.md }}>
          <AppText variant="title">Anchor it on Solana (optional)</AppText>
          <AppText tone="textSecondary">One memo transaction holding the hash.</AppText>
          <AppText variant="caption" tone="textSecondary">
            {SEAL_NOTE}
          </AppText>
          <AppText variant="caption" tone="textTertiary">
            {DEVNET_NOTE}
          </AppText>
          {st.fee ? (
            <AppText variant="caption" tone={st.fee.ok ? 'textSecondary' : 'several'} figures>
              {st.fee.text}
            </AppText>
          ) : null}
          {st.fee && !st.fee.ok ? (
            <ActionButton label="Check the balance again" kind="ghost" onPress={() => void r.refreshBalance()} />
          ) : null}
          <AppText variant="caption" tone="textTertiary">
            Anchoring also checks this wallet for a Seeker Genesis Token on mainnet; the result, with its mint and
            member number, is published with the receipt.
          </AppText>
          <AppText variant="caption" tone="textTertiary">
            If the wallet closes after sending, the transaction may still have gone through: check the explorer before
            anchoring again.
          </AppText>
          {/* Never disabled: pressing it reads the balance again before anything is sent. */}
          <ActionButton label="Anchor on Solana (devnet)" onPress={() => void r.anchor()} />
        </Card>
      ) : null}

      {st.step === 'sent' ? (
        <Card style={{ gap: space.md }}>
          <AppText>
            {st.already
              ? 'Another transaction already anchors this receipt. The receipt page shows it.'
              : st.pending
                ? 'Sent, not yet finalized on devnet. It shows as anchored only once a check succeeds; check again in a minute.'
                : 'Sent. The finality check did not complete. Checking again looks at the same transaction; nothing is sent twice.'}
          </AppText>
          {st.already ? null : <ActionButton label="Check again" onPress={() => void r.checkAgain()} />}
        </Card>
      ) : null}
    </Screen>
  )
}
