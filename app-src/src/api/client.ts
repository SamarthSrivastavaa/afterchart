/**
 * The app's only network code: it calls the Afterchart backend and nothing else (B9; no RPC
 * or API key in the app). Uploads are the original bytes (B3: no resizing) under a fixed
 * field name; the user's file name is never sent (CLAUDE.md: no file names).
 */
import type { Blockhash, CheckResult, Genesis, ReceiptDraft } from './types';

export type ApiErrorKind =
  | 'offline'
  | 'timeout'
  | 'rate_limited'
  | 'too_large'
  | 'unsupported_type'
  | 'unreadable_image'
  | 'paused'
  | 'service_unavailable'
  | 'server_error'
  | 'not_found'
  | 'conflict'
  | 'bad_request'
  | 'bad_signature'
  | 'bad_response';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  /** Seconds to wait before trying again (429). */
  readonly retryAfterS: number | null;
  /** The server's own `error` code (e.g. `already_anchored`, `memo_mismatch`), when it sent one. */
  readonly code: string | null;
  constructor(kind: ApiErrorKind, status: number | null = null, retryAfterS: number | null = null, code: string | null = null) {
    super(kind);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.retryAfterS = retryAfterS;
    this.code = code;
  }
}

export interface UploadFile {
  uri: string;
  /** MIME type from the picker or share intent: image/png, image/jpeg or image/webp. */
  type: string;
  /** Size in bytes when the picker or share intent knows it (checked against MAX_UPLOAD_BYTES before upload). */
  size?: number | null;
}

/** The picker's or share intent's MIME type, normalised (`image/jpg` is JPEG; case and parameters ignored). */
export function normaliseType(mime: string | null | undefined): string {
  const t = (mime ?? '').split(';')[0]!.trim().toLowerCase();
  return t === 'image/jpg' || t === 'image/pjpeg' ? 'image/jpeg' : t;
}

export interface RawResponse {
  status: number;
  body: string;
  retryAfter: string | null;
}

/** Network primitives, injected so the client is testable and RN-specific code stays in one place. */
export interface Transport {
  /** Multipart POST of one file field; rejects with 'offline' or 'timeout' ApiErrors. */
  upload(url: string, field: string, file: UploadFile & { name: string }, onProgress: (fraction: number) => void, timeoutMs: number): Promise<RawResponse>;
  request(url: string, init: { method: 'GET' | 'POST'; json?: unknown }, timeoutMs: number): Promise<RawResponse>;
}

export const ACCEPTED_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** The server's 30 s deadline plus upload and margin. */
export const CHECK_TIMEOUT_MS = 60_000;
export const SMALL_TIMEOUT_MS = 20_000;
/** /tx polls the chain for up to 60 s (B4). */
export const TX_TIMEOUT_MS = 75_000;
/** A receipt draft carrying the image (up to 8 MB, about 11 MB as base64 JSON) over mobile data. */
export const RECEIPT_IMAGE_TIMEOUT_MS = 180_000;

function errorFor(r: RawResponse, code: string | null): ApiError {
  const retry = r.retryAfter !== null && r.retryAfter.trim() !== '' && Number.isFinite(Number(r.retryAfter)) ? Number(r.retryAfter) : null;
  const e = (kind: ApiErrorKind) => new ApiError(kind, r.status, kind === 'rate_limited' ? retry : null, code);
  if (r.status === 429) return e('rate_limited');
  if (r.status === 413) return e('too_large');
  if (r.status === 415) return e('unsupported_type');
  if (r.status === 422) return e('unreadable_image');
  if (r.status === 404) return e('not_found');
  if (r.status === 409) return e('conflict');
  if (r.status === 400) return e(code === 'bad_signature' ? 'bad_signature' : 'bad_request');
  if (r.status === 504) return e('timeout');
  if (r.status === 503) return e(code === 'credit_floor' ? 'paused' : 'service_unavailable');
  return e('server_error');
}

function parse(r: RawResponse): Record<string, unknown> {
  let body: unknown;
  try {
    body = JSON.parse(r.body);
  } catch {
    body = null;
  }
  const obj = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (r.status < 200 || r.status >= 300) throw errorFor(r, typeof obj?.error === 'string' ? obj.error : null);
  if (!obj) throw new ApiError('bad_response', r.status);
  return obj;
}

const STATES = new Set(['DATED', 'SEVERAL', 'CANT_DATE']);
const iso = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** A check result the screens can rely on; anything else is a bad response, never shown half-read. */
export function validateCheck(o: Record<string, unknown>): CheckResult {
  const ok =
    typeof o.id === 'string' &&
    STATES.has(o.state as string) &&
    (o.reason === null || typeof o.reason === 'string') &&
    Array.isArray(o.windows) &&
    (o.windows as unknown[]).every((w) => {
      const x = w as Record<string, unknown>;
      return x && iso(x.start) && iso(x.end) && Date.parse(x.start as string) <= Date.parse(x.end as string) && typeof x.token === 'string' && Array.isArray(x.pools);
    }) &&
    iso(o.analysis_time) &&
    typeof o.bundle_hash === 'string' &&
    /^[0-9a-f]{64}$/.test(o.bundle_hash) &&
    !!o.bundle &&
    typeof o.bundle === 'object' &&
    // Every state but CAN'T DATE lists at least one window; CAN'T DATE always has a reason.
    (o.state === 'CANT_DATE' ? typeof o.reason === 'string' : (o.windows as unknown[]).length > 0);
  if (!ok) throw new ApiError('bad_response');
  return o as unknown as CheckResult;
}

export function createClient(baseUrl: string, transport: Transport) {
  const base = baseUrl.replace(/\/+$/, '');
  const post = async (path: string, json: unknown, timeout = SMALL_TIMEOUT_MS) => parse(await transport.request(`${base}${path}`, { method: 'POST', json }, timeout));
  const get = async (path: string) => parse(await transport.request(`${base}${path}`, { method: 'GET' }, SMALL_TIMEOUT_MS));

  return {
    /** POST /v1/checks with the original bytes. Refuses other types and oversized files before uploading. */
    async check(file: UploadFile, onProgress: (fraction: number) => void = () => {}): Promise<CheckResult> {
      const ext = ACCEPTED_TYPES[file.type];
      if (!ext) throw new ApiError('unsupported_type');
      if (typeof file.size === 'number' && file.size > MAX_UPLOAD_BYTES) throw new ApiError('too_large');
      const r = await transport.upload(`${base}/v1/checks`, 'image', { uri: file.uri, type: file.type, name: `image.${ext}` }, onProgress, CHECK_TIMEOUT_MS);
      return validateCheck(parse(r));
    },

    async getCheck(id: string): Promise<CheckResult> {
      return validateCheck(await get(`/v1/checks/${encodeURIComponent(id)}`));
    },

    /** POST /v1/receipts: the bundle hash, memo text and message to sign. */
    async createReceipt(checkId: string, issuerPubkey: string, imageBase64: string | null = null): Promise<ReceiptDraft> {
      // Publishing the image is opt-in on each receipt (B1 Privacy); the server checks it is the checked image.
      const o = imageBase64
        ? await post('/v1/receipts', { check_id: checkId, issuer_pubkey: issuerPubkey, include_image: true, image_base64: imageBase64 }, RECEIPT_IMAGE_TIMEOUT_MS)
        : await post('/v1/receipts', { check_id: checkId, issuer_pubkey: issuerPubkey, include_image: false });
      if (typeof o.bundle_hash !== 'string' || typeof o.memo !== 'string' || typeof o.message !== 'string') throw new ApiError('bad_response');
      return { bundle_hash: o.bundle_hash, memo: o.memo, message: o.message };
    },

    async postMessageSignature(hash: string, signatureBase58: string): Promise<{ verified: boolean }> {
      const o = await post(`/v1/receipts/${encodeURIComponent(hash)}/message-signature`, { signature: signatureBase58 });
      return { verified: o.verified === true };
    },

    /** 200 verified, or 202 pending (not finalized yet). */
    async postTx(hash: string, txSignature: string): Promise<{ status: 'verified'; genesis: Genesis | null } | { status: 'pending' }> {
      const o = await post(`/v1/receipts/${encodeURIComponent(hash)}/tx`, { signature: txSignature }, TX_TIMEOUT_MS);
      if (o.status === 'pending') return { status: 'pending' };
      if (o.verified !== true) throw new ApiError('bad_response');
      return { status: 'verified', genesis: (o.genesis as Genesis | undefined) ?? null };
    },

    /** Devnet blockhash and the wallet's devnet balance, through the backend (no RPC in the app). */
    async blockhash(pubkey: string): Promise<Blockhash> {
      const o = await get(`/v1/solana/blockhash?pubkey=${encodeURIComponent(pubkey)}`);
      if (typeof o.blockhash !== 'string') throw new ApiError('bad_response');
      return o as unknown as Blockhash;
    },

    receiptPageUrl: (hash: string) => `${base}/r/${hash}`,
  };
}

export type Client = ReturnType<typeof createClient>;
