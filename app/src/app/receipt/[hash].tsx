/**
 * Issue a receipt for a result (T31). The trust line is on screen before any signature; the
 * steps Sign → Anchor on devnet → Verified show where the flow is. "Sign receipt" costs nothing
 * (signMessages); anchoring is optional (one devnet memo transaction). The Genesis badge appears
 * only when the server verified it on the transaction's signer.
 */
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Spinner } from 'heroui-native'
import { Linking, Switch, View } from 'react-native'
import {
  DEVNET_NOTE,
  explorerUrl,
  receiptSteps,
  TRUST_LIMITS,
  TRUST_LINE,
  type ReceiptStage,
} from '../../logic/receipt'
import { stageOf, useReceipt } from '../../receipt/useReceipt'
import { useWalletPort } from '../../receipt/wallet'
import { color, space } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Card } from '../../ui/Card'
import { Notice } from '../../ui/Notice'
import { Screen } from '../../ui/Screen'

function StepBar({ stage }: { stage: ReceiptStage }) {
  const steps = receiptSteps(stage)
  return (
    <View style={{ flexDirection: 'row', gap: space.sm }} accessibilityRole="list">
      {steps.map((s, i) => (
        <View
          key={s.label}
          accessible
          accessibilityLabel={`Step ${i + 1}, ${s.label}: ${s.status === 'done' ? 'done' : s.status === 'active' ? 'current' : 'not yet'}`}
          style={{ flex: 1, gap: space.xs }}
        >
          <View
            style={{
              height: 4,
              borderRadius: 2,
              backgroundColor: s.status === 'pending' ? color.hairline : color.accent,
              opacity: s.status === 'active' ? 0.6 : 1,
            }}
          />
          <AppText variant="caption" tone={s.status === 'pending' ? 'textTertiary' : 'text'}>
            {s.label}
          </AppText>
        </View>
      ))}
    </View>
  )
}

export default function Receipt() {
  const { check } = useLocalSearchParams<{ hash: string; check?: string }>()
  const wallet = useWalletPort()
  const r = useReceipt(check ?? '', wallet)
  const st = r.state
  const stage: ReceiptStage = stageOf(st)
  const [linkFailed, setLinkFailed] = useState(false)
  const open = (url: string) => Linking.openURL(url).catch(() => setLinkFailed(true))
  const openPage = (hash: string) => void open(r.pageUrl(hash))
  if (!check)
    return (
      <Screen>
        <Notice
          title="No result to issue a receipt for"
          reason="Open a result first, then choose “Create a receipt”."
          action={{ label: 'Back to home', onPress: () => router.replace('/') }}
        />
      </Screen>
    )

  return (
    <Screen footer={<ActionButton label="Back to the result" kind="ghost" onPress={() => router.back()} />}>
      <AppText variant="headline" accessibilityRole="header">
        Receipt
      </AppText>
      <StepBar stage={stage} />

      <Card style={{ borderLeftWidth: 3, borderLeftColor: color.accent }}>
        <AppText>{TRUST_LINE}</AppText>
        {TRUST_LIMITS.slice(1).map((t) => (
          <AppText key={t} variant="caption" tone="textSecondary">
            {t}
          </AppText>
        ))}
      </Card>

      {r.error ? (
        <View accessibilityLiveRegion="assertive">
          <Notice title="That didn't go through" reason={r.error} />
        </View>
      ) : null}
      {linkFailed ? (
        <AppText variant="caption" tone="textSecondary">
          No browser could open the page. The receipt page and the explorer show the same hash as above.
        </AppText>
      ) : null}
      {st.step === 'busy' ? (
        <Card accessible accessibilityLabel={st.what} accessibilityLiveRegion="polite">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Spinner size="sm" color={color.accent} />
            <AppText tone="textSecondary">{st.what}</AppText>
          </View>
        </Card>
      ) : null}

      {st.step === 'start' ? (
        <View style={{ gap: space.sm }}>
          <AppText tone="textSecondary">
            Connect a wallet to sign this result&apos;s evidence hash. Nothing is signed or published until you approve
            it in the wallet.
          </AppText>
          <ActionButton label="Connect wallet" onPress={r.connect} />
        </View>
      ) : null}

      {st.step === 'connected' ? (
        <View style={{ gap: space.md }}>
          <AppText variant="mono" tone="textSecondary" selectable>
            {`Connected: ${st.address}`}
          </AppText>
          <AppText>
            &ldquo;Sign receipt&rdquo; signs a short text naming this result&apos;s evidence hash. It costs nothing and
            sends no transaction.
          </AppText>
          <Card level={2}>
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
          </Card>
          <AppText variant="caption" tone="textTertiary">
            A signed receipt, with this wallet&apos;s address, is public and permanent.
          </AppText>
          <ActionButton label="Sign receipt" onPress={() => void r.sign()} />
        </View>
      ) : null}

      {st.step === 'signed' ? (
        <View style={{ gap: space.md }}>
          <AppText>Signed. The receipt page is live.</AppText>
          <ActionButton label="Open the receipt page" kind="secondary" onPress={() => openPage(st.draft.bundle_hash)} />
          <AppText tone="textSecondary">
            Optionally, anchor it on Solana: one memo transaction holding the hash.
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
        </View>
      ) : null}

      {st.step === 'sent' ? (
        <View style={{ gap: space.md }}>
          <AppText>
            {st.already
              ? 'Another transaction already anchors this receipt. The receipt page shows it.'
              : st.pending
                ? 'Sent, not yet finalized on devnet. It shows as anchored only once a check succeeds; check again in a minute.'
                : 'Sent. The finality check did not complete. Checking again looks at the same transaction; nothing is sent twice.'}
          </AppText>
          <AppText variant="mono" tone="textSecondary" selectable>
            {st.signature}
          </AppText>
          {st.already ? (
            <ActionButton label="Open the receipt page" onPress={() => openPage(st.draft.bundle_hash)} />
          ) : (
            <ActionButton label="Check again" onPress={() => void r.checkAgain()} />
          )}
          <ActionButton
            label="View on the devnet explorer"
            kind="ghost"
            onPress={() => void open(explorerUrl(st.signature))}
          />
        </View>
      ) : null}

      {st.step === 'anchored' ? (
        <View style={{ gap: space.md }}>
          <AppText variant="title">Anchored on devnet and verified.</AppText>
          {st.anchor.badge ? (
            <Card level={2}>
              <AppText variant="label" tone="accent">
                Seeker Genesis
              </AppText>
              <AppText>{st.anchor.badge}</AppText>
            </Card>
          ) : null}
          <AppText variant="mono" tone="textSecondary" selectable>
            {st.anchor.signature}
          </AppText>
          <ActionButton label="Open the receipt page" kind="secondary" onPress={() => openPage(st.draft.bundle_hash)} />
          <ActionButton
            label="View on the devnet explorer"
            kind="ghost"
            onPress={() => void open(explorerUrl(st.anchor.signature))}
          />
        </View>
      ) : null}
    </Screen>
  )
}
