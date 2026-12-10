/**
 * Issue a receipt for a result (T31). The route's hash is the result's bundle hash; the
 * receipt's own hash (the bundle with the issuer) is shown once signed. The trust line is
 * on screen before any signature.
 */
import { useLocalSearchParams } from 'expo-router';
import { Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { DEVNET_NOTE, TRUST_LIMITS, TRUST_LINE } from '../../src/logic/receipt';
import { useReceipt } from '../../src/receipt/useReceipt';
import { colors, s } from '../../src/ui/theme';

function Button({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) {
  return (
    <Pressable style={[s.button, disabled && { opacity: 0.5 }]} disabled={disabled} onPress={onPress} accessibilityRole="button">
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
}

export default function Receipt() {
  const { check } = useLocalSearchParams<{ hash: string; check: string }>();
  const r = useReceipt(check);
  const st = r.state;
  const page = (hash: string) => (
    <Pressable onPress={() => Linking.openURL(r.pageUrl(hash))} accessibilityRole="link">
      <Text style={s.link}>Open the receipt page</Text>
    </Pressable>
  );

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Receipt</Text>
      <View style={[s.card, { borderLeftWidth: 3, borderLeftColor: colors.several }]}>
        <Text style={s.body}>{TRUST_LINE}</Text>
        {TRUST_LIMITS.slice(1).map((t) => (
          <Text key={t} style={s.dim}>
            {t}
          </Text>
        ))}
      </View>

      {st.step === 'busy' ? <Text style={s.dim}>{st.what}</Text> : null}
      {r.error ? <Text style={[s.body, { color: colors.error }]}>{r.error}</Text> : null}

      {st.step === 'start' ? <Button label="Connect wallet" onPress={r.connect} /> : null}

      {st.step === 'connected' ? (
        <>
          <Text style={s.dim}>Connected: {st.address}</Text>
          <Text style={s.body}>"Sign receipt" signs a short text naming this result's evidence hash. It costs nothing and sends no transaction.</Text>
          {r.canPublishImage ? (
            <View style={s.row}>
              <Text style={[s.body, { flex: 1 }]}>Publish the screenshot with the receipt (it can show balances; public and permanent once signed)</Text>
              <Switch value={r.publishImage} onValueChange={r.setPublishImage} accessibilityLabel="Publish the screenshot with the receipt" />
            </View>
          ) : null}
          <Text style={s.dim}>
            {!r.canPublishImage
              ? 'The screenshot is not on this phone in this session (a sample, or a result opened later), so it cannot be published; only its hash is in the receipt.'
              : r.publishImage
                ? 'The screenshot will be published with the receipt.'
                : 'The screenshot is not published; only its hash is in the receipt.'}
          </Text>
          <Text style={s.dim}>A signed receipt, with this wallet's address, is public and permanent.</Text>
          <Button label="Sign receipt" onPress={r.sign} />
        </>
      ) : null}

      {st.step === 'signed' ? (
        <>
          <Text style={s.body}>Signed. Receipt {st.draft.bundle_hash.slice(0, 12)}…</Text>
          {page(st.draft.bundle_hash)}
          <Text style={s.body}>Optionally, anchor it on Solana: one memo transaction with the hash.</Text>
          <Text style={s.dim}>{DEVNET_NOTE}</Text>
          {st.fee ? <Text style={[s.dim, !st.fee.ok && { color: colors.error }]}>{st.fee.text}</Text> : null}
          {st.fee && !st.fee.ok ? (
            <Pressable onPress={r.refreshBalance} accessibilityRole="button">
              <Text style={s.link}>Check the balance again</Text>
            </Pressable>
          ) : null}
          {/* Never disabled: pressing it reads the balance again before anything is sent. */}
          <Button label="Anchor on Solana (devnet)" onPress={r.anchor} />
        </>
      ) : null}

      {st.step === 'sent' ? (
        <>
          <Text style={s.body}>
            {st.pending
              ? 'Sent; not finalized on devnet yet. The receipt shows as anchored only after a check succeeds: check again in a minute.'
              : 'Sent. The finality check did not complete; check again (the same transaction is checked, nothing is sent twice).'}
          </Text>
          <Text style={s.mono} selectable>
            {st.signature}
          </Text>
          <Button label="Check again" onPress={r.checkAgain} />
          {page(st.draft.bundle_hash)}
        </>
      ) : null}

      {st.step === 'anchored' ? (
        <>
          <Text style={s.body}>Anchored on devnet and verified.</Text>
          <Text style={s.mono} selectable>
            {st.anchor.signature}
          </Text>
          {st.anchor.badge ? <Text style={[s.body, { color: colors.dated }]}>{st.anchor.badge}</Text> : null}
          {page(st.draft.bundle_hash)}
        </>
      ) : null}
    </ScrollView>
  );
}
