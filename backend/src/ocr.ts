/**
 * OCR adapter (B2, B5): Google Cloud Vision `images:annotate` with TEXT_DETECTION.
 * Pass 1 reads the whole image; pass 2 reads a 2× crop of the header region chosen by the
 * source parser. Both passes must agree on every digit (intervals.ts).
 *
 * The only module that talks to Cloud Vision. 10 s timeout per request, one retry (B4),
 * all within the check deadline. Images, OCR text and key material are never logged or put
 * in error messages.
 */
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { z } from 'zod';
import { DeadlineExceededError, OcrUnavailableError } from './errors.ts';
import { MAX_PIXELS, cropScalePng } from './png.ts';

// One thread and no decoded-image cache: bounded memory on a 512 MB instance, and nothing of
// an upload kept after the request (B4: images processed in memory and dropped).
sharp.cache(false);
sharp.concurrency(1);

/** The pinned image library (B2 addition); checked at startup and shown by /health. */
export const SHARP_EXPECTED = { sharp: '0.35.5', vips: '8.18.7' } as const;

export function sharpInfo(): { sharp: string; vips: string; native: boolean } {
  const v = sharp.versions as Record<string, string | undefined>;
  return { sharp: v.sharp ?? 'unknown', vips: v.vips ?? 'unknown', native: !('emscripten' in v) };
}

/** Throws unless the pinned native build is loaded (never the WebAssembly fallback). */
export function assertSharpPinned(): void {
  const i = sharpInfo();
  if (i.vips !== SHARP_EXPECTED.vips || !i.native) throw new Error(`image library mismatch: vips ${i.vips}, native ${i.native}`);
}

export { OcrUnavailableError };

export const VISION_URL = 'https://vision.googleapis.com/v1/images:annotate';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const VISION_SCOPE = 'https://www.googleapis.com/auth/cloud-vision';
export const VISION_TIMEOUT_MS = 10_000;
export const HEADER_SCALE = 2;
/** Inline base64 grows bytes by 4/3; Vision's JSON request limit is 10 MB (docs/decisions/questions.md Q21). */
export const MAX_OCR_IMAGE_BYTES = 7_800_000;
/** Per-image error codes in a 200 response worth one retry (DEADLINE_EXCEEDED, INTERNAL, UNAVAILABLE). */
const TRANSIENT_IMAGE_CODES = new Set([4, 13, 14]);

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrSymbol {
  text: string;
  box: Box;
}

export interface OcrWord {
  text: string;
  box: Box;
  /** Character boxes, used for subscript-zero detection (B5). */
  symbols: OcrSymbol[];
  /** Break after the word, from Vision's detectedBreak (joins `$`, `%`, `+` to digits). */
  breakAfter: 'none' | 'space' | 'line';
}

export interface OcrResult {
  text: string;
  words: OcrWord[];
  /** Page size in pixels, when Vision reports it. */
  width: number | null;
  height: number | null;
}

// ---- response parsing ---------------------------------------------------------------

const Vertex = z.object({ x: z.number().optional(), y: z.number().optional() });
const Poly = z.object({ vertices: z.array(Vertex).optional() }).optional();
const SymbolSchema = z.object({
  text: z.string().optional(),
  boundingBox: Poly,
  property: z.object({ detectedBreak: z.object({ type: z.string().optional() }).optional() }).optional(),
});
const WordSchema = z.object({ symbols: z.array(SymbolSchema).optional(), boundingBox: Poly });
const VisionResponse = z.object({
  responses: z.array(
    z.object({
      error: z.object({ code: z.number().optional() }).optional(),
      fullTextAnnotation: z
        .object({
          text: z.string().optional(),
          pages: z
            .array(
              z.object({
                width: z.number().optional(),
                height: z.number().optional(),
                blocks: z
                  .array(z.object({ paragraphs: z.array(z.object({ words: z.array(WordSchema).optional() })).optional() }))
                  .optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    }),
  ),
});

/** A box from vertices (a missing x or y is 0, per the API); null when there are no vertices. */
function toBox(poly: z.infer<typeof Poly>): Box | null {
  const vs = poly?.vertices ?? [];
  if (vs.length === 0) return null;
  const xs = vs.map((v) => v.x ?? 0);
  const ys = vs.map((v) => v.y ?? 0);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function breakOf(type: string | undefined): OcrWord['breakAfter'] {
  if (type === 'SPACE' || type === 'SURE_SPACE') return 'space';
  if (type === 'EOL_SURE_SPACE' || type === 'LINE_BREAK' || type === 'HYPHEN') return 'line';
  return 'none';
}

/** Error code of a per-image error entry, if any. */
export function imageErrorCode(json: unknown): number | null {
  const p = VisionResponse.safeParse(json);
  return p.success ? (p.data.responses[0]?.error?.code ?? null) : null;
}

/**
 * Words with symbol boxes from `fullTextAnnotation`. Symbols and words without a box are
 * dropped (never given a made-up position). Throws OcrUnavailableError on an error entry or
 * an unexpected shape, with no response text in the message.
 */
export function parseVisionResponse(json: unknown): OcrResult {
  const parsed = VisionResponse.safeParse(json);
  if (!parsed.success) throw new OcrUnavailableError('malformed');
  const r = parsed.data.responses[0];
  if (!r) throw new OcrUnavailableError('malformed');
  if (r.error?.code === 3) throw new OcrUnavailableError('bad_image'); // INVALID_ARGUMENT: not a decodable image
  if (r.error?.code) throw new OcrUnavailableError('http', `image error ${r.error.code}`);
  const words: OcrWord[] = [];
  let width: number | null = null;
  let height: number | null = null;
  for (const page of r.fullTextAnnotation?.pages ?? []) {
    width ??= page.width ?? null;
    height ??= page.height ?? null;
    for (const block of page.blocks ?? []) {
      for (const para of block.paragraphs ?? []) {
        for (const w of para.words ?? []) {
          const box = toBox(w.boundingBox);
          if (!box) continue;
          const raw = w.symbols ?? [];
          const symbols = raw.flatMap((s) => {
            const b = toBox(s.boundingBox);
            return b ? [{ text: s.text ?? '', box: b }] : [];
          });
          words.push({
            text: symbols.map((s) => s.text).join(''),
            box,
            symbols,
            breakAfter: breakOf(raw.at(-1)?.property?.detectedBreak?.type),
          });
        }
      }
    }
  }
  return { text: r.fullTextAnnotation?.text ?? '', words, width, height };
}

/** Map a pass-2 result from crop coordinates (scaled by `scale`) back to image coordinates. */
export function mapFromCrop(result: OcrResult, crop: Box, scale: number): OcrResult {
  const m = (b: Box): Box => ({ x0: crop.x0 + b.x0 / scale, y0: crop.y0 + b.y0 / scale, x1: crop.x0 + b.x1 / scale, y1: crop.y0 + b.y1 / scale });
  return {
    text: result.text,
    words: result.words.map((w) => ({ ...w, box: m(w.box), symbols: w.symbols.map((s) => ({ text: s.text, box: m(s.box) })) })),
    width: null,
    height: null,
  };
}

// ---- service-account auth (JWT bearer, RFC 7523) -------------------------------------

const ServiceAccount = z.object({ client_email: z.string(), private_key: z.string(), token_uri: z.string().url().optional() });
export type ServiceAccount = z.infer<typeof ServiceAccount>;

/** Read the service-account file; errors never quote its contents. */
export function loadServiceAccount(path: string): ServiceAccount {
  try {
    return ServiceAccount.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    throw new Error('invalid service-account file');
  }
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** A signed JWT assertion for the token endpoint. */
export function signAssertion(sa: ServiceAccount, nowS: number): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope: VISION_SCOPE, aud: sa.token_uri ?? TOKEN_URL, iat: nowS, exp: nowS + 3600 }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
}

// ---- client --------------------------------------------------------------------------

export interface VisionDeps {
  serviceAccount: ServiceAccount;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface Annotation {
  result: OcrResult;
  /** The raw response body, for dev fixtures only (T08). */
  raw: unknown;
}

export function createVision(deps: VisionDeps) {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let token: { value: string; expiresMs: number } | null = null;
  let tokenInFlight: Promise<string> | null = null;

  const signal = (deadlineMs: number) => AbortSignal.timeout(Math.max(1, Math.min(VISION_TIMEOUT_MS, deadlineMs - now())));

  async function fetchToken(deadlineMs: number): Promise<string> {
    let assertion: string;
    try {
      assertion = signAssertion(deps.serviceAccount, Math.floor(now() / 1000));
    } catch {
      throw new OcrUnavailableError('credentials', 'service-account key invalid');
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (now() >= deadlineMs) throw new DeadlineExceededError();
      let res: Response;
      try {
        res = await doFetch(deps.serviceAccount.token_uri ?? TOKEN_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
          signal: signal(deadlineMs),
        });
      } catch {
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel();
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new OcrUnavailableError('credentials', `token endpoint ${res.status}`);
      }
      const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
      if (!j.access_token) throw new OcrUnavailableError('credentials', 'no access token');
      token = { value: j.access_token, expiresMs: now() + (j.expires_in ?? 3600) * 1000 };
      return token.value;
    }
    throw new OcrUnavailableError('http', 'token endpoint unavailable');
  }

  async function accessToken(deadlineMs: number): Promise<string> {
    if (token && now() < token.expiresMs - 60_000) return token.value;
    tokenInFlight ??= fetchToken(deadlineMs).finally(() => {
      tokenInFlight = null;
    });
    return tokenInFlight;
  }

  /** TEXT_DETECTION on one image. One retry on network errors, 401 (fresh token), 429, 5xx and transient image errors. */
  async function annotateRaw(image: Uint8Array, deadlineMs = Number.POSITIVE_INFINITY): Promise<Annotation> {
    if (image.length > MAX_OCR_IMAGE_BYTES) throw new OcrUnavailableError('too_large');
    const body = JSON.stringify({
      requests: [{ image: { content: Buffer.from(image).toString('base64') }, features: [{ type: 'TEXT_DETECTION' }] }],
    });
    let last = 'network error';
    for (let attempt = 0; attempt < 2; attempt++) {
      if (now() >= deadlineMs) throw new DeadlineExceededError();
      const bearer = await accessToken(deadlineMs); // credential errors are not retried
      let res: Response;
      try {
        res = await doFetch(VISION_URL, {
          method: 'POST',
          headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
          body,
          signal: signal(deadlineMs),
        });
      } catch {
        last = 'network error';
        continue;
      }
      if (res.status === 401) {
        await res.body?.cancel();
        token = null;
        last = 'status 401';
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        await res.body?.cancel();
        last = `status ${res.status}`;
        if (res.status === 429 && now() + 500 < deadlineMs) await sleep(250 + Math.floor(Math.random() * 250));
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new OcrUnavailableError('http', `status ${res.status}`);
      }
      let raw: unknown;
      try {
        raw = await res.json();
      } catch {
        throw new OcrUnavailableError('malformed');
      }
      const code = imageErrorCode(raw);
      if (code !== null && TRANSIENT_IMAGE_CODES.has(code)) {
        last = `image error ${code}`;
        continue;
      }
      return { result: parseVisionResponse(raw), raw };
    }
    throw new OcrUnavailableError('http', last);
  }

  return {
    annotateRaw,
    async annotate(image: Uint8Array, deadlineMs?: number): Promise<OcrResult> {
      return (await annotateRaw(image, deadlineMs)).result;
    },
  };
}

export interface Vision {
  annotate(image: Uint8Array, deadlineMs?: number): Promise<OcrResult>;
}

// ---- header crop -----------------------------------------------------------------------

/** Crops a region of the original image and scales it; returns the integer box actually used. */
export interface Cropper {
  cropAndScale(image: Uint8Array, box: Box, scale: number): Promise<{ bytes: Uint8Array; box: Box }>;
}

/** PNG crops with Node built-ins only (src/png.ts): exact and reproducible. */
export const pngCropper: Cropper = {
  async cropAndScale(image, box, scale) {
    const r = cropScalePng(image, box, scale);
    if (!r || r.bytes.length > MAX_OCR_IMAGE_BYTES) throw new OcrUnavailableError('crop_unavailable');
    return r;
  },
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (b: Uint8Array) => b.length >= 8 && PNG_SIGNATURE.every((v, i) => b[i] === v);

/**
 * JPEG and WebP crops with `sharp` (B2 addition, docs/decisions/2026-12-09.md): extract the
 * header box (floored start, ceiled end, clamped), scale with nearest neighbour, encode as
 * PNG for Vision. Inputs and outputs above 25 MP, and outputs above Vision's size limit, are
 * refused. An image whose orientation tag is not 1 is refused for pass 2 (its stored and
 * displayed coordinates may differ from Vision's); the tag is read only to refuse (Q29).
 */
export const sharpCropper: Cropper = {
  async cropAndScale(image, box, scale) {
    try {
      const input = sharp(image, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
      const meta = await input.metadata();
      if (meta.format !== 'jpeg' && meta.format !== 'webp') throw new Error('format');
      if (meta.orientation !== undefined && meta.orientation !== 1) throw new Error('orientation');
      if (!meta.width || !meta.height) throw new Error('no size');
      const used = {
        x0: Math.max(0, Math.floor(box.x0)),
        y0: Math.max(0, Math.floor(box.y0)),
        x1: Math.min(meta.width, Math.ceil(box.x1)),
        y1: Math.min(meta.height, Math.ceil(box.y1)),
      };
      const w = used.x1 - used.x0;
      const h = used.y1 - used.y0;
      if (w <= 0 || h <= 0 || !Number.isInteger(scale) || scale < 1 || w * scale * h * scale > MAX_PIXELS) throw new Error('crop size');
      const bytes = await input
        .extract({ left: used.x0, top: used.y0, width: w, height: h })
        .resize(w * scale, h * scale, { kernel: 'nearest' })
        .png()
        .toBuffer();
      if (bytes.length > MAX_OCR_IMAGE_BYTES) throw new Error('too large for OCR');
      return { bytes: new Uint8Array(bytes), box: used };
    } catch {
      throw new OcrUnavailableError('crop_unavailable');
    }
  },
};

/** The production cropper: PNG with built-ins, JPEG and WebP with sharp. */
export const imageCropper: Cropper = {
  cropAndScale: (image, box, scale) => (isPng(image) ? pngCropper : sharpCropper).cropAndScale(image, box, scale),
};

/** A cropper that never crops (tests, and the state before any cropper existed). */
export const unavailableCropper: Cropper = {
  async cropAndScale() {
    throw new OcrUnavailableError('crop_unavailable');
  },
};

export type Pass2Status = 'read' | 'no_header' | 'crop_unavailable' | 'ocr_unavailable' | 'timeout';

export interface TwoPass {
  pass1: OcrResult;
  /** Pass 2 in image coordinates, or null with the reason it is missing. */
  pass2: OcrResult | null;
  pass2Status: Pass2Status;
  /** The integer crop box actually used. */
  headerBox: Box | null;
}

/**
 * Pass 1 on the whole image; `chooseHeader` (from the source parser) picks the header box;
 * pass 2 runs on a 2× crop of it. Pass-1 failures throw; a pass-2 failure is reported as a
 * status code, never as free text and never fabricated.
 */
export async function twoPassOcr(
  image: Uint8Array,
  vision: Vision,
  cropper: Cropper,
  chooseHeader: (pass1: OcrResult) => Box | null,
  deadlineMs = Number.POSITIVE_INFINITY,
): Promise<TwoPass> {
  const pass1 = await vision.annotate(image, deadlineMs);
  const wanted = chooseHeader(pass1);
  if (!wanted) return { pass1, pass2: null, pass2Status: 'no_header', headerBox: null };
  let crop: { bytes: Uint8Array; box: Box };
  try {
    crop = await cropper.cropAndScale(image, wanted, HEADER_SCALE);
  } catch {
    return { pass1, pass2: null, pass2Status: 'crop_unavailable', headerBox: wanted };
  }
  try {
    const pass2 = mapFromCrop(await vision.annotate(crop.bytes, deadlineMs), crop.box, HEADER_SCALE);
    return { pass1, pass2, pass2Status: 'read', headerBox: crop.box };
  } catch (e) {
    if (e instanceof DeadlineExceededError) return { pass1, pass2: null, pass2Status: 'timeout', headerBox: crop.box };
    // The crop itself was refused by Vision (too large or not decodable): a property of this image, not an outage.
    if (e instanceof OcrUnavailableError && (e.code === 'too_large' || e.code === 'bad_image')) {
      return { pass1, pass2: null, pass2Status: 'crop_unavailable', headerBox: crop.box };
    }
    return { pass1, pass2: null, pass2Status: 'ocr_unavailable', headerBox: crop.box };
  }
}
