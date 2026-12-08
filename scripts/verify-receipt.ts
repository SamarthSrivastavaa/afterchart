/**
 * T33: verify an Afterchart receipt as a third party (B8 "How a third party verifies").
 * Fails closed: anything not verified is a FAIL, never a silent PASS.
 *
 *   1. Download /r/{hash}.json, canonicalise it with RFC 8785 (JCS), SHA-256, compare with {hash}.
 *   2. Download /r/{hash}/attestations.json; re-verify the issuer's message signature locally.
 *   3. Fetch the devnet transaction from a public RPC (not the backend): finalized, succeeded,
 *      exactly one memo `afterchart:v1:{hash}`, fee payer and signer = the issuer.
 *   4. At least one of 2 and 3 must verify: a hash alone says nothing about who issued it.
 *   5. (Optional) re-check the issuer's Seeker Genesis Token on mainnet.
 *
 * Usage (fresh clone, Node >= 22.18: `npm ci; cd backend; npm ci --omit=dev; cd ..`):
 *   npx tsx scripts/verify-receipt.ts <backend URL> <hash> [--tx <signature>] [--devnet <rpc url>] [--mainnet <rpc url>]
 * Without --tx, the transaction signature from the receipt's attestations is used.
 * Exit codes: 0 PASS, 1 FAIL, 2 usage.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bundleHash } from '../backend/src/bundle.ts';
import { TRUST_LIMITS, base58Bytes, checkTransaction, createSolana, memoFor, verifyMessageSignature } from '../backend/src/receipts.ts';

export interface VerifyOptions {
  base: string;
  hash: string;
  txSignature?: string;
  devnetUrl?: string;
  mainnetUrl?: string | null;
  fetch?: typeof fetch;
  /** Injected in tests. */
  txWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface VerifyReport {
  lines: string[];
  pass: boolean;
  /** What was verified, for the summary line. */
  verified: string[];
}

interface Attestations {
  issuer?: string;
  message?: string;
  message_signature?: string | null;
  tx?: { signature?: string } | null;
  genesis?: { holds?: boolean; checked?: boolean; checked_at?: string } | null;
}

export async function verifyReceipt(o: VerifyOptions): Promise<VerifyReport> {
  const f = o.fetch ?? fetch;
  const base = o.base.replace(/\/$/, '');
  const lines: string[] = [];
  const verified: string[] = [];
  let pass = true;
  const check = (ok: boolean, label: string) => {
    lines.push(`${ok ? 'PASS' : 'FAIL'} ${label}`);
    if (!ok) pass = false;
    return ok;
  };
  const getJson = async (path: string): Promise<{ status: number; body: unknown } | { error: string }> => {
    try {
      const res = await f(`${base}${path}`, { signal: AbortSignal.timeout(15_000) });
      const text = await res.text();
      return { status: res.status, body: res.status === 200 ? JSON.parse(text) : null };
    } catch (e) {
      return { error: e instanceof Error ? e.name : 'request failed' };
    }
  };

  // 1. The bundle re-hashes to its id (our own JCS of the parsed bundle, not the served bytes).
  const b = await getJson(`/r/${o.hash}.json`);
  if ('error' in b || b.status !== 200) {
    check(false, `bundle download (${'error' in b ? b.error : `HTTP ${b.status}`}; receipts are published once signed)`);
    return { lines, pass, verified };
  }
  const bundle = b.body as { issuer_pubkey?: string };
  const recomputed = bundleHash(bundle);
  if (check(recomputed === o.hash, `bundle hash: JCS + SHA-256 of /r/${o.hash}.json = ${recomputed}`)) verified.push('bundle hash');
  const issuer = typeof bundle.issuer_pubkey === 'string' ? bundle.issuer_pubkey : '';
  if (!check(issuer !== '', 'the bundle names an issuer')) return { lines, pass, verified };

  // 2. Attestations, and the message signature verified here.
  const a0 = await getJson(`/r/${o.hash}/attestations.json`);
  if ('error' in a0 || a0.status !== 200) {
    check(false, `attestations download (${'error' in a0 ? a0.error : `HTTP ${a0.status}`})`);
    return { lines, pass, verified };
  }
  const a = a0.body as Attestations;
  check(a.issuer === issuer, `attestations name the bundle's issuer ${issuer}`);
  let messageOk = false;
  if (a.message_signature) {
    const m = typeof a.message === 'string' ? new RegExp(`^Afterchart receipt v1\\nbundle: ${o.hash}\\nissued: (\\S+)$`).exec(a.message) : null;
    if (check(m !== null, 'the signed message is the receipt message for this bundle')) {
      lines.push(`INFO issued ${m![1]}`);
      messageOk = check(verifyMessageSignature(a.message!, a.message_signature, issuer), 'ed25519 message signature verifies for the issuer');
      if (messageOk) verified.push('message signature');
    }
  }

  // 3. The devnet anchor, from a public RPC.
  let anchorOk = false;
  const txSignature = o.txSignature ?? a.tx?.signature ?? undefined;
  if (txSignature) {
    const devnetUrl = o.devnetUrl ?? 'https://api.devnet.solana.com';
    const solana = createSolana({ devnetUrl, mainnetUrl: o.mainnetUrl ?? null, fetch: f, sleep: o.sleep, now: o.now });
    const tx = await solana.finalizedTransaction(txSignature, o.txWaitMs ?? 15_000);
    if (!tx) {
      check(false, `transaction ${txSignature} not returned as finalized by ${new URL(devnetUrl).host} within ${(o.txWaitMs ?? 15_000) / 1000} s (not found or RPC unavailable; retry or pass --devnet <rpc>)`);
    } else {
      const v = checkTransaction(tx, memoFor(o.hash), issuer);
      if (!v.ok) check(false, `transaction ${txSignature}: ${v.reason}`);
      else {
        check(true, 'transaction finalized and succeeded');
        check(true, `exactly one memo, equal to afterchart:v1:${o.hash}`);
        check(true, `fee payer and signer equal the issuer ${issuer}`);
        anchorOk = true;
        verified.push('devnet anchor (memo + signer)');
        if (a.genesis) lines.push(`INFO Genesis Token at issue: ${a.genesis.checked ? (a.genesis.holds ? 'held' : 'not held') : 'not checked'}${a.genesis.checked_at ? ` (checked ${a.genesis.checked_at})` : ''}`);
        if (o.mainnetUrl) {
          const g = await solana.genesis(issuer);
          lines.push(`INFO Genesis Token now: ${g.checked ? (g.holds ? `held (mint ${g.mint})` : 'not held') : `not checked (${g.reason})`}. Holdings can change after issue.`);
        } else {
          lines.push('INFO Genesis Token not re-checked (pass --mainnet <rpc>)');
        }
      }
    }
  } else if (messageOk) {
    lines.push('INFO no devnet anchor: this receipt is signed as a message only');
  }

  // 4. Somebody verifiably issued it.
  check(messageOk || anchorOk, 'issuer attestation verified (message signature or devnet anchor)');
  lines.push('INFO to re-check market data, re-run each data_calls entry with your own CoinGecko key and compare response hashes.');
  lines.push(`INFO ${TRUST_LIMITS[0]}`);
  return { lines, pass, verified };
}

function usage(): never {
  console.error('usage: npx tsx scripts/verify-receipt.ts <backend URL> <64-hex hash> [--tx <signature>] [--devnet <rpc url>] [--mainnet <rpc url>]');
  process.exit(2);
}

const invokedDirectly = (() => {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  const args = process.argv.slice(2);
  const flags = new Map<string, string>();
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith('--')) {
      const v = args[i + 1];
      if (!['--tx', '--devnet', '--mainnet'].includes(a) || !v || v.startsWith('--')) usage();
      flags.set(a, v);
      i++;
    } else positional.push(a);
  }
  const [base, hash] = positional;
  const isHttp = (u: string | undefined) => {
    try {
      return !!u && ['http:', 'https:'].includes(new URL(u).protocol);
    } catch {
      return false;
    }
  };
  if (positional.length !== 2 || !isHttp(base) || !/^[0-9a-f]{64}$/.test(hash ?? '')) usage();
  const tx = flags.get('--tx');
  if (tx !== undefined && !base58Bytes(tx, 64)) usage();
  for (const k of ['--devnet', '--mainnet']) if (flags.has(k) && !isHttp(flags.get(k))) usage();
  const r = await verifyReceipt({ base: base!, hash: hash!, txSignature: tx, devnetUrl: flags.get('--devnet'), mainnetUrl: flags.get('--mainnet') ?? null });
  for (const l of r.lines) console.log(l);
  console.log(r.pass ? `\nPASS (${r.verified.join(', ')})` : '\nFAIL');
  process.exitCode = r.pass ? 0 : 1;
}
