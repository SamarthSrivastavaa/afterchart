/**
 * The receipt's certificate card (v3 §10), from the receipt flow's state only:
 * - the result it covers (when this phone has it), the evidence hash, when it was issued (from
 *   the signed message), the signing wallet;
 * - once sent, the devnet transaction and its explorer page;
 * - "verified" and the Genesis badge only after the server's finality check (useReceipt's
 *   'anchored' state, whose badge comes from the server's Genesis check).
 * Pure.
 */
import type { CheckResult, ReceiptDraft } from '../api/types'
import { shortAddress } from './format'
import { explorerUrl, type AnchorResult } from './receipt'
import { utcShort, verdict } from './verdict'

export type CertificateInput =
  | { step: 'signed'; address: string; draft: ReceiptDraft }
  | { step: 'sent'; address: string; draft: ReceiptDraft; signature: string; pending: boolean; already: boolean }
  | { step: 'anchored'; address: string; draft: ReceiptDraft; anchor: Extract<AnchorResult, { status: 'verified' }> }

export interface CertificateRow {
  label: string
  value: string
  mono?: boolean
}

export interface Certificate {
  status: string
  verified: boolean
  rows: CertificateRow[]
  explorer: string | null
  genesis: string | null
}

const plain = (s: string) => s.replace(/⁠/g, '').replace(/ /g, ' ')

export function certificate(s: CertificateInput, result: CheckResult | null, nowMs: number): Certificate {
  const rows: CertificateRow[] = []
  if (result) {
    const v = verdict(result, 0, nowMs)
    rows.push({ label: 'Result', value: `${v.badge} · ${plain(v.kicker ? `${v.kicker} ${v.title}` : v.title)}` })
  }
  rows.push({ label: 'Evidence hash', value: s.draft.bundle_hash, mono: true })
  const issued = /\nissued: (\S+)$/.exec(s.draft.message)?.[1]
  const issuedMs = issued ? Date.parse(issued) : Number.NaN
  if (Number.isFinite(issuedMs)) rows.push({ label: 'Issued', value: utcShort(issuedMs, nowMs) })
  rows.push({ label: 'Signed by', value: shortAddress(s.address), mono: true })
  const signature = s.step === 'sent' ? s.signature : s.step === 'anchored' ? s.anchor.signature : null
  if (signature) rows.push({ label: 'Devnet transaction', value: shortAddress(signature), mono: true })
  return {
    status:
      s.step === 'anchored'
        ? 'Anchored on devnet · verified'
        : s.step === 'sent'
          ? s.already
            ? 'Already anchored by another transaction'
            : 'Sent to devnet · not yet final'
          : 'Signed · not anchored',
    verified: s.step === 'anchored',
    rows,
    explorer: signature ? explorerUrl(signature) : null,
    genesis: s.step === 'anchored' ? s.anchor.badge : null,
  }
}
