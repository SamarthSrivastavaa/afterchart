/**
 * Receipts (B8): a bundle hash signed as a message (any wallet, no SOL) and/or anchored in a
 * devnet Memo transaction. The server verifies the ed25519 signature, the transaction (memo,
 * signer, finality) and, for the transaction's signer, the Seeker Genesis Token on mainnet
 * with the official package. A signature shows who issued a receipt and when, not that the
 * screenshot or the analysis is true. A receipt is published only once verified.
 *
 * One of the I/O modules (CLAUDE.md): Solana RPC calls live here.
 */
import { createHash, createPublicKey, verify } from 'node:crypto';
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token';
import { address, createSolanaRpc, getBase58Encoder } from '@solana/kit';
import { canonicalJson } from './bundle.ts';

export const MEMO_PREFIX = 'afterchart:v1:';
/**
 * Every Memo program address (v1, v3, v4). The app builds with @solana-program/memo, whose
 * MEMO_PROGRAM_ADDRESS is v4; its SUPPORTED_MEMO_PROGRAM_ADDRESSES lists these three, and a test
 * keeps this set in step with it.
 */
export const MEMO_PROGRAMS = new Set([
  'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo',
  'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
  'Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH',
]);
export const GENESIS_BADGE_TEXT = 'Issued by a wallet holding a Seeker Genesis Token (minted once per Seeker device).';
export const TRUST_LIMITS = [
  'A signature shows who issued this receipt and when it was anchored, not that the screenshot or the analysis is true.',
  "The match is against CoinGecko's record, which can contain errors.",
  'If the image is not published, the extraction cannot be re-checked; only the market-data steps can.',
  "The backend's code at method_version is public, so anyone can re-run it.",
] as const;
export const TX_WAIT_MS = 60_000;

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/**
 * Small-order Ed25519 points (canonical and common non-canonical encodings). A public key or
 * signature R equal to one of these lets anyone "sign" for an address nobody holds a key for.
 */
const SMALL_ORDER = new Set(
  [
    '0100000000000000000000000000000000000000000000000000000000000000',
    'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
    '0000000000000000000000000000000000000000000000000000000000000080',
    '0000000000000000000000000000000000000000000000000000000000000000',
    'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
    'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
    '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
    '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
    '0100000000000000000000000000000000000000000000000000000000000080',
    'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
    'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
    'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
  ],
);
const isSmallOrder = (b: Uint8Array) => SMALL_ORDER.has(Buffer.from(b).toString('hex'));

/** Base58 → bytes; null when the string is not base58 or has the wrong length. */
export function base58Bytes(s: string, length?: number): Uint8Array | null {
  try {
    const b = getBase58Encoder().encode(s);
    return length === undefined || b.length === length ? new Uint8Array(b) : null;
  } catch {
    return null;
  }
}

/** A 32-byte base58 key that is not a small-order point. */
export function isPubkey(s: string): boolean {
  const b = base58Bytes(s, 32);
  return b !== null && !isSmallOrder(b);
}

export function memoFor(hash: string): string {
  return `${MEMO_PREFIX}${hash}`;
}

/** The message the wallet signs (B8 path 1). */
export function receiptMessage(hash: string, issuedIso: string): string {
  return `Afterchart receipt v1\nbundle: ${hash}\nissued: ${issuedIso}`;
}

/** The receipt bundle: the check's bundle with the issuer and the image choice; hashed once from its canonical form. */
export function receiptBundle(checkBundle: Record<string, unknown>, issuer: string, imagePublished: boolean): { hash: string; canonical: string } {
  const canonical = canonicalJson({ ...checkBundle, issuer_pubkey: issuer, image_published: imagePublished });
  return { hash: createHash('sha256').update(canonical, 'utf8').digest('hex'), canonical };
}

/**
 * ed25519 over the UTF-8 message bytes, key in base58. `signatureB58` is the 64-byte
 * signature, or the signed payload MWA `signMessages` returns (message followed by the
 * signature), whose message part must equal the message.
 */
export function verifyMessageSignature(message: string, signatureB58: string, pubkeyB58: string): boolean {
  const pub = base58Bytes(pubkeyB58, 32);
  const raw = base58Bytes(signatureB58);
  if (!pub || !raw || isSmallOrder(pub)) return false;
  const msg = Buffer.from(message, 'utf8');
  let sig: Uint8Array;
  if (raw.length === 64) sig = raw;
  else if (raw.length === msg.length + 64 && Buffer.from(raw.subarray(0, msg.length)).equals(msg)) sig = raw.subarray(msg.length);
  else return false;
  if (isSmallOrder(sig.subarray(0, 32))) return false;
  try {
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, pub]), format: 'der', type: 'spki' });
    return verify(null, msg, key, sig);
  } catch {
    return false;
  }
}

export type TxVerdict =
  | { ok: true; slot: number; blockTime: number | null }
  | { ok: false; reason: 'not_found' | 'failed' | 'memo_mismatch' | 'signer_mismatch' };

interface ParsedTx {
  slot?: number;
  blockTime?: number | null;
  meta?: { err?: unknown } | null;
  transaction?: {
    message?: {
      accountKeys?: Array<{ pubkey?: string; signer?: boolean }>;
      instructions?: Array<{ programId?: string; program?: string; parsed?: unknown }>;
    };
  };
}

/**
 * Check a `getTransaction` result (jsonParsed, finalized): it succeeded, the fee payer is the
 * issuer and signed, and exactly one top-level Memo instruction carries `afterchart:v1:{hash}`.
 */
export function checkTransaction(tx: unknown, memo: string, issuer: string): TxVerdict {
  const t = tx as ParsedTx | null;
  if (!t?.transaction?.message) return { ok: false, reason: 'not_found' };
  if (!t.meta || t.meta.err != null) return { ok: false, reason: 'failed' };
  const keys = t.transaction.message.accountKeys ?? [];
  if (!(keys[0]?.pubkey === issuer && keys[0]?.signer === true)) return { ok: false, reason: 'signer_mismatch' };
  const memos = (t.transaction.message.instructions ?? []).filter((i) => i.programId && MEMO_PROGRAMS.has(i.programId));
  if (memos.length !== 1 || memos[0]!.parsed !== memo) return { ok: false, reason: 'memo_mismatch' };
  return { ok: true, slot: t.slot ?? 0, blockTime: t.blockTime ?? null };
}

export const explorerUrl = (signature: string) => `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`;

// ---- RPC (I/O) ------------------------------------------------------------------------

async function rpcCall(url: string, method: string, params: unknown[], fetchImpl: typeof fetch, timeoutMs = 10_000): Promise<unknown> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
  });
  if (!res.ok) throw new Error(`rpc ${method} ${res.status}`);
  const j = (await res.json()) as { result?: unknown; error?: { code?: number } };
  if (j.error) throw new Error(`rpc ${method} error ${j.error.code ?? ''}`.trim());
  return j.result ?? null;
}

export interface GenesisResult {
  checked: boolean;
  holds: boolean;
  mint: string | null;
  member_number: string | null;
  rpc: string | null;
  reason: string | null;
}

export interface SolanaDeps {
  devnetUrl: string;
  mainnetUrl: string | null;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Injected in tests; defaults to the official package on a mainnet RPC. */
  genesis?: (owner: string) => Promise<Array<{ mint: string; memberNumber: bigint }>>;
}

export function createSolana(deps: SolanaDeps) {
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const mainnet = deps.mainnetUrl ? createSolanaRpc(deps.mainnetUrl) : null;
  const host = (u: string | null) => (u ? new URL(u).hostname.split('.').slice(-2).join('.') : null);
  return {
    devnetHost: host(deps.devnetUrl),

    async latestBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
      const r = (await rpcCall(deps.devnetUrl, 'getLatestBlockhash', [{ commitment: 'confirmed' }], f)) as { value?: { blockhash?: string; lastValidBlockHeight?: number } };
      if (!r?.value?.blockhash || typeof r.value.lastValidBlockHeight !== 'number') throw new Error('rpc getLatestBlockhash empty');
      return { blockhash: r.value.blockhash, lastValidBlockHeight: r.value.lastValidBlockHeight };
    },

    /** Devnet balance in lamports, for the app's fee check (the app holds no RPC). */
    async balance(owner: string): Promise<number> {
      const r = (await rpcCall(deps.devnetUrl, 'getBalance', [owner, { commitment: 'confirmed' }], f)) as { value?: number };
      if (typeof r?.value !== 'number') throw new Error('rpc getBalance empty');
      return r.value;
    },

    /**
     * The finalized transaction, polling until `maxWaitMs` of wall-clock time has passed
     * (B4: 60 s), through transient RPC errors; null if not finalized in time.
     */
    async finalizedTransaction(signature: string, maxWaitMs = TX_WAIT_MS, everyMs = 2_000): Promise<unknown> {
      const deadline = now() + maxWaitMs;
      for (;;) {
        const left = deadline - now();
        if (left <= 0) return null;
        try {
          const tx = await rpcCall(deps.devnetUrl, 'getTransaction', [signature, { commitment: 'finalized', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }], f, Math.min(10_000, left));
          if (tx) return tx;
        } catch {
          // transient: keep polling until the deadline
        }
        if (now() + everyMs >= deadline) return null;
        await sleep(everyMs);
      }
    },

    /** Genesis Token check on mainnet for the transaction's signer (read-only, 10 s). */
    async genesis(owner: string): Promise<GenesisResult> {
      if (!deps.genesis && !mainnet) return { checked: false, holds: false, mint: null, member_number: null, rpc: null, reason: 'no_mainnet_rpc' };
      try {
        const list = deps.genesis
          ? await deps.genesis(owner)
          : (await getSeekerGenesisTokens(mainnet!, address(owner), { commitment: 'finalized', abortSignal: AbortSignal.timeout(10_000) })).map((t) => ({ mint: String(t.mint), memberNumber: t.memberNumber }));
        const first = list[0];
        return { checked: true, holds: !!first, mint: first?.mint ?? null, member_number: first ? first.memberNumber.toString() : null, rpc: host(deps.mainnetUrl) ?? 'injected', reason: null };
      } catch (e) {
        console.error(`genesis check failed: ${e instanceof Error ? e.name : 'unknown'}`);
        return { checked: false, holds: false, mint: null, member_number: null, rpc: host(deps.mainnetUrl), reason: 'genesis_check_failed' };
      }
    },
  };
}

export type Solana = ReturnType<typeof createSolana>;

// ---- receipt page -------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STATE_WORDS: Record<string, string> = { DATED: 'DATED', SEVERAL: 'SEVERAL MOMENTS', CANT_DATE: "CAN'T DATE" };

export interface ReceiptView {
  hash: string;
  issuer: string;
  state: string;
  reason: string | null;
  afterError: string | null;
  windows: Array<{ start: string; end: string; pools: string[] }>;
  messageSignature: string | null;
  tx: { signature: string; slot: number; blockTime: number | null } | null;
  genesisHolds: boolean;
  imagePublished: boolean;
}

/** A plain HTML page; the badge appears only when the server check passed for a finalized transaction's signer. */
export function receiptHtml(v: ReceiptView): string {
  const windows = v.windows.map((w) => `<li>${esc(w.start)} – ${esc(w.end)} (pool ${esc(w.pools.join(' or '))})</li>`).join('');
  const badge = v.tx && v.genesisHolds ? `<p class="badge">${esc(GENESIS_BADGE_TEXT)}</p>` : '';
  const when = v.tx?.blockTime ? ` at ${esc(new Date(v.tx.blockTime * 1000).toISOString())}` : '';
  const tx = v.tx
    ? `<p>Anchored on Solana devnet${when}: <a href="${esc(explorerUrl(v.tx.signature))}"><code>${esc(v.tx.signature)}</code></a>, slot ${v.tx.slot}.</p>`
    : '<p>Not anchored on Solana.</p>';
  const signed = v.messageSignature ? `<p>Message signature <code>${esc(v.messageSignature)}</code>.</p>` : '';
  const state = STATE_WORDS[v.state] ?? v.state;
  const reason = v.reason ? ` (reason: ${esc(v.reason)})` : '';
  const afterError = v.afterError ? `<p>AFTER could not be computed: ${esc(v.afterError)}.</p>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Afterchart receipt</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#111;background:#fff}code{word-break:break-all}.badge{border:1px solid #888;padding:.5rem}</style></head><body>
<h1>Afterchart receipt</h1>
<p>Bundle <code>${esc(v.hash)}</code> · <a href="/r/${esc(v.hash)}.json">canonical JSON</a> · <a href="/r/${esc(v.hash)}/attestations.json">signatures</a>${v.imagePublished ? ` · <a href="/r/${esc(v.hash)}/image">image</a>` : ''}</p>
<p>Result: ${esc(state)}${reason}</p><ul>${windows}</ul>${afterError}
<p>Issuer <code>${esc(v.issuer)}</code>${v.messageSignature ? ' signed this receipt.' : '.'}</p>
${signed}${tx}${badge}
<h2>Limits</h2><ul>${TRUST_LIMITS.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<p>Data: CoinGecko.</p></body></html>`;
}

export const PRIVACY_TEXT = `Afterchart privacy policy

- A screenshot you check is sent to the Afterchart server over HTTPS and read there; no outside text-recognition service receives it. The token and pool names read from it are sent to CoinGecko as search terms, never the image.
- Screenshots are processed in memory and dropped. Only their SHA-256 hash is kept, unless you publish a receipt with "include image" on.
- Logs never contain images or the text read from them.
- Check records (without images) are deleted on Jan 31, 2027.
- Receipts are public and permanent by design once you sign or anchor them: the bundle (including the values read from your screenshot), any published image, the issuing wallet address, its signatures, and the wallet's Seeker Genesis Token result (mint and member number). A receipt you never sign is not published.
- The app has no login and no analytics.
`;
