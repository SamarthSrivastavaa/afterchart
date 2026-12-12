/**
 * "Is this the file the receipt commits to?" (T31). The user picks an image; the server hashes it in memory and
 * answers only true or false. Used after a receipt is signed, so the answer is about a published receipt.
 */
import * as ImagePicker from 'expo-image-picker'
import { useState } from 'react'
import { View } from 'react-native'
import { normaliseType } from '../api/client'
import { errorView } from '../logic/errors'
import { SAME_FILE_LIMIT, sameFileOutcome } from '../logic/receipt'
import { client } from '../state/useCheck'
import { color, space } from '../theme/tokens'
import { ActionButton } from './ActionButton'
import { AppText } from './AppText'
import { Card } from './Card'

type State =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'answer'; match: boolean }
  | { kind: 'error'; title: string; what: string }

export function SameFileCard({ hash }: { hash: string }) {
  const [state, setState] = useState<State>({ kind: 'idle' })

  const pick = async () => {
    setState({ kind: 'busy' })
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        exif: false,
      })
      const a = res.canceled ? null : res.assets[0]
      if (!a) {
        setState({ kind: 'idle' })
        return
      }
      const match = await client.matchImage(hash, {
        uri: a.uri,
        type: normaliseType(a.mimeType) || 'image/png',
        size: a.fileSize ?? null,
      })
      setState({ kind: 'answer', match })
    } catch (e) {
      const v = errorView(e)
      setState({ kind: 'error', title: v.title, what: v.what })
    }
  }

  const out = state.kind === 'answer' ? sameFileOutcome(state.match) : null
  return (
    <Card style={{ gap: space.md }}>
      <AppText variant="title">Check a file against this receipt</AppText>
      <AppText tone="textSecondary">
        Pick a screenshot to see whether it is the exact file this receipt commits to.
      </AppText>
      <AppText variant="caption" tone="textTertiary">
        {SAME_FILE_LIMIT}
      </AppText>
      {out ? (
        <View accessibilityLiveRegion="polite" style={{ gap: space.xs }}>
          <AppText
            variant="bodyStrong"
            style={{ color: state.kind === 'answer' && state.match ? color.accent : color.text }}
          >
            {out.title}
          </AppText>
          <AppText tone="textSecondary">{out.body}</AppText>
        </View>
      ) : null}
      {state.kind === 'error' ? (
        <View accessibilityLiveRegion="assertive" style={{ gap: space.xs }}>
          <AppText variant="bodyStrong">{state.title}</AppText>
          <AppText tone="textSecondary">{state.what}</AppText>
        </View>
      ) : null}
      <ActionButton
        label={state.kind === 'busy' ? 'Checking…' : 'Choose a file'}
        kind="secondary"
        disabled={state.kind === 'busy'}
        onPress={() => void pick()}
      />
    </Card>
  )
}
