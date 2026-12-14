/**
 * OCR adapter (B2, B5): tesseract.js on the backend, with the bundled English LSTM model
 * (backend/tessdata, offline). Replaces Cloud Vision (decisions 2026-12-10, Q42).
 * Pass 1 reads the whole image in grayscale; pass 2 reads a 3× crop of the header region
 * chosen by the source parser, then re-reads every value-shaped word (a digit and a number
 * mark) using the numeric whitelist. Both passes must agree on every digit (intervals.ts), so a character the
 * whitelist forced in pass 2 is caught by the unrestricted pass 1.
 *
 * The only module that runs OCR. Images and OCR text are never logged or put in error
 * messages.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import Tesseract from 'tesseract.js';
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

export const HEADER_SCALE = 3;
/**
 * Largest image OCR reads, in pixels (T07 memory: peak RSS 380 MB at 10 MP, 551 MB at 22.7 MP;
 * tesseract's WebAssembly memory is not given back). Fits a 512 MB instance; phone screenshots
 * are about 2.6 MP. Raise only with the deploy plan (DEPLOY.md "Memory").
 */
export const OCR_MAX_PIXELS = 10_000_000;
/** Crops above this size are refused (bounded memory and time per check). */
export const MAX_OCR_IMAGE_BYTES = 7_800_000;
/** Pass-2 re-read of every word with a digit: digits . , % + − $ K M B (the builder's list, plus ASCII `-`). */
export const NUMERIC_WHITELIST = '0123456789.,%+-\u2212$KMB';

/** The bundled model (tesseract.js-data `eng` 4.0.0_best_int, LSTM only); checked at startup and shown by /health. */
export const TESSDATA_DIR = fileURLToPath(new URL('../tessdata', import.meta.url));
export const TESSDATA_SHA256 = '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91';
export const OCR_ENGINE = { engine: 'tesseract.js', version: '7.0.0', model: 'eng 4.0.0_best_int', model_sha256: TESSDATA_SHA256 } as const;

/** Throws unless the bundled model file is present and unchanged. */
export function assertTessdataPinned(dir = TESSDATA_DIR): void {
  let sha: string;
  try {
    sha = createHash('sha256').update(readFileSync(`${dir}/eng.traineddata.gz`)).digest('hex');
  } catch {
    throw new Error('OCR model missing: backend/tessdata/eng.traineddata.gz');
  }
  if (sha !== TESSDATA_SHA256) throw new Error('OCR model changed: backend/tessdata/eng.traineddata.gz');
}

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
  /**
   * Break after the word: `space` or `line` from tesseract (never `none`, so the parser never
   * joins words; a number tesseract splits at a space is two groups, refused by `isolated()`
   * when close, Q42).
   */
  breakAfter: 'none' | 'space' | 'line';
}

export interface OcrResult {
  text: string;
  words: OcrWord[];
  /** Page size in pixels, when known. */
  width: number | null;
  height: number | null;
}

// ---- tesseract output ------------------------------------------------------------------

const TBox = z.object({ x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number() }).nullish();
const TWord = z.object({ text: z.string().optional(), bbox: TBox, symbols: z.array(z.object({ text: z.string().optional(), bbox: TBox })).nullish() });
const TPage = z.object({
  blocks: z
    .array(z.object({ paragraphs: z.array(z.object({ lines: z.array(z.object({ words: z.array(TWord).nullish() })).nullish() })).nullish() }))
    .nullish(),
});
/** The part of a tesseract.js `recognize` result this adapter reads (`output: { blocks: true }`). */
export type TessPage = z.infer<typeof TPage>;

const validBox = (b: z.infer<typeof TBox>): Box | null => (b && b.x1 > b.x0 && b.y1 > b.y0 ? { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 } : null);

/**
 * Words with symbol boxes, in reading order. A word keeps tesseract's text. Its symbols are
 * kept only when every one has a box and text and together they spell the word exactly;
 * otherwise the word has no symbols, so a number in it is unreadable (parser.ts groupWords),
 * never read with a character left out. Words without text or a box are dropped (never given
 * a made-up position). The last word of a line breaks with `line`, the others with `space`.
 * Throws OcrUnavailableError on an unexpected shape, with no content in the message.
 */
export function fromTesseract(page: unknown, size: { width: number; height: number } | null): OcrResult {
  const parsed = TPage.safeParse(page);
  if (!parsed.success) throw new OcrUnavailableError('malformed');
  const words: OcrWord[] = [];
  for (const block of parsed.data.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const ln of para.lines ?? []) {
        const lineWords: OcrWord[] = [];
        for (const w of ln.words ?? []) {
          const box = validBox(w.bbox);
          // A word has no whitespace; tesseract sometimes adds a leading space (dev capture S1-23).
          const text = w.text?.trim();
          if (!box || !text) continue;
          const raw = w.symbols ?? [];
          const symbols = raw.flatMap((sy) => {
            const b = validBox(sy.bbox);
            return b && sy.text ? [{ text: sy.text, box: b }] : [];
          });
          const whole = symbols.length === raw.length && symbols.map((sy) => sy.text).join('') === text;
          lineWords.push({ text, box, symbols: whole ? symbols : [], breakAfter: 'space' });
        }
        if (lineWords.length) lineWords[lineWords.length - 1]!.breakAfter = 'line';
        words.push(...lineWords);
      }
    }
  }
  return { text: words.map((w) => w.text).join(' '), words, width: size?.width ?? null, height: size?.height ?? null };
}

/** Map a pass-2 result from crop coordinates (scaled by `scale`) back to image coordinates. */
export function mapFromCrop(result: OcrResult, crop: Box, scale: number): OcrResult {
  const m = (b: Box): Box => ({ x0: crop.x0 + b.x0 / scale, y0: crop.y0 + b.y0 / scale, x1: crop.x0 + b.x1 / scale, y1: crop.y0 + b.y1 / scale });
  return {
    text: result.text,
    words: result.words.map((w) => ({ ...w, box: m(w.box), symbols: w.symbols.map((sy) => ({ text: sy.text, box: m(sy.box) })) })),
    width: null,
    height: null,
  };
}

// ---- engine ----------------------------------------------------------------------------

export interface RecognizeOptions {
  /** Only these characters may be recognised. */
  whitelist?: string;
  /** Treat the image (or rectangle) as a single word. */
  singleWord?: boolean;
  /** Recognise only this region (image coordinates); results stay in image coordinates. */
  rectangle?: Box;
  /** Checked when the queued call starts: true skips it (DeadlineExceededError). */
  expired?: () => boolean;
  /** Milliseconds the call may still take when it starts (the check's deadline); the job limit applies too. */
  remainingMs?: () => number;
}

/** One OCR call on a grayscale PNG. The real one wraps a tesseract.js worker; tests pass a fake. */
export interface Recognizer {
  recognize(png: Uint8Array, o: RecognizeOptions): Promise<unknown>;
}

/** A call still running after this long is abandoned and its worker replaced (a hung or dead worker thread). */
export const OCR_JOB_LIMIT_MS = 45_000;

/**
 * A tesseract.js worker with the bundled model, created on first use and reused. Calls run
 * one at a time (one worker, bounded memory); each call sets its own parameters. A call whose
 * check has expired by the time its turn comes is skipped. Engine errors reject the call
 * (an `errorHandler` is set: without one tesseract.js rethrows them as an uncaught exception
 * that would end the process). A call over OCR_JOB_LIMIT_MS rejects and the worker is
 * terminated, so the next call starts a new one.
 */
export function tesseractRecognizer(
  langPath = TESSDATA_DIR,
  jobLimitMs = OCR_JOB_LIMIT_MS,
): Recognizer & { close(): Promise<void>; workersCreated(): number } {
  let worker: Promise<Tesseract.Worker> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let created = 0;
  const getWorker = () => {
    if (worker) return worker;
    created += 1;
    const p: Promise<Tesseract.Worker> = Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, { langPath, cacheMethod: 'none', gzip: true, errorHandler: () => undefined }).then(
      (w) => {
        // An exception inside the worker thread arrives as 'error' on the Worker; unheard, it would end the process.
        (w as unknown as { worker?: { on?: (e: string, f: () => void) => void } }).worker?.on?.('error', () => {
          if (worker === p) worker = null;
        });
        return w;
      },
      (e: unknown) => {
        if (worker === p) worker = null; // never clear a newer worker
        throw e;
      },
    );
    worker = p;
    return p;
  };
  /** Drop the current worker after a failed or overlong call: the next call starts a new one. */
  const replace = () => {
    const dead = worker;
    worker = null;
    void dead?.then((w) => w.terminate()).catch(() => undefined);
  };
  return {
    recognize(png, o) {
      const run = async () => {
        if (o.expired?.()) throw new DeadlineExceededError();
        const job = (async () => {
          const wp = getWorker();
          // A worker replaced (time limit) while this job waited is terminated: calling into it
          // throws inside tesseract.js where no caller can catch it. Fail here instead.
          const live = () => {
            if (worker !== wp) throw new Error('OCR worker replaced');
          };
          const w = await wp;
          live();
          await w.setParameters({
            tessedit_char_whitelist: o.whitelist ?? '',
            tessedit_pageseg_mode: o.singleWord ? Tesseract.PSM.SINGLE_WORD : Tesseract.PSM.AUTO,
          });
          live();
          const r = o.rectangle;
          const options = r ? { rectangle: { left: r.x0, top: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 } } : {};
          return (await w.recognize(Buffer.from(png), options, { blocks: true, text: false })).data;
        })();
        let timer: NodeJS.Timeout | undefined;
        const ms = Math.max(0, Math.min(jobLimitMs, o.remainingMs?.() ?? jobLimitMs));
        const limit = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            replace();
            reject(new Error('OCR call over the time limit'));
          }, ms);
        });
        try {
          return await Promise.race([job, limit]);
        } catch (e) {
          // Any engine failure (an aborted WebAssembly module included) retires the worker.
          if (!(e instanceof Error && e.message === 'OCR call over the time limit')) replace();
          throw e;
        } finally {
          clearTimeout(timer);
          job.catch(() => undefined);
        }
      };
      const p = queue.then(run, run);
      queue = p.catch(() => undefined);
      return p;
    },
    async close() {
      const w = worker;
      worker = null;
      if (w) await (await w).terminate();
    },
    workersCreated: () => created,
  };
}

export interface Ocr {
  /** `pass: 2` marks the header crop: its number-shaped words must survive the numeric-whitelist veto. */
  annotate(image: Uint8Array, deadlineMs?: number, opts?: { pass?: 1 | 2 }): Promise<OcrResult>;
}

/** The name callers use (`check.vision`, `twoPassOcr`), kept from the Cloud Vision adapter so they are unchanged. */
export type Vision = Ocr;

/**
 * Number-shaped: only whitelist characters, with a digit and a number mark (`$1.2M`, `-4.26%`).
 * Labels (`5m`, `24h`) and address fragments (`7xKq...3fPa`) have other letters and are left alone.
 */
export const VALUE_SHAPED = /^(?=.*[0-9])(?=.*[$%+.,\-\u2212\u2013\u2010\u2011\ufe63\uff0d])[0-9$%+.,KMB\-\u2212\u2013\u2010\u2011\ufe63\uff0d]+$/;

/** The same word without symbols: a number in it is unreadable (parser.ts groupWords), its place on the page kept. */
const vetoed = (w: OcrWord): OcrWord => ({ ...w, symbols: [] });

const overlapArea = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const area = (b: Box) => (b.x1 - b.x0) * (b.y1 - b.y0);

/** Most single-word re-reads per pass 2; number-shaped words beyond it are vetoed (bounded time). */
export const MAX_REREADS = 16;

/** The one whitelisted word over `w` (overlapping half the smaller box), or null when none or several. */
function confirms(w: OcrWord, whitelisted: readonly OcrWord[]): boolean {
  const over = whitelisted.filter((v) => overlapArea(v.box, w.box) >= 0.5 * Math.min(area(v.box), area(w.box)));
  return over.length === 1 && over[0]!.text === w.text;
}

export function createTesseractOcr(deps: { recognizer: Recognizer; now?: () => number }): Ocr {
  const now = deps.now ?? Date.now;
  const call = async (png: Uint8Array, o: RecognizeOptions, deadlineMs: number, size: { width: number; height: number } | null) => {
    if (now() >= deadlineMs) throw new DeadlineExceededError();
    let page: unknown;
    try {
      page = await deps.recognizer.recognize(png, { ...o, expired: () => now() >= deadlineMs, remainingMs: () => deadlineMs - now() });
    } catch (e) {
      if (e instanceof DeadlineExceededError) throw e;
      throw new OcrUnavailableError('engine');
    }
    if (now() >= deadlineMs) throw new DeadlineExceededError();
    return fromTesseract(page, size);
  };

  return {
    async annotate(image, deadlineMs = Number.POSITIVE_INFINITY, opts = {}) {
      if (now() >= deadlineMs) throw new DeadlineExceededError();
      let gray: Uint8Array;
      let size: { width: number; height: number };
      try {
        const meta = await sharp(image, { limitInputPixels: false }).metadata();
        if ((meta.width ?? 0) * (meta.height ?? 0) > OCR_MAX_PIXELS) throw new OcrUnavailableError('too_large');
        // A pixel that is not fully opaque shows differently on different backgrounds, so what it
        // "prints" is not defined: the image is refused (phone screenshots are opaque).
        if (meta.hasAlpha) {
          const { channels } = await sharp(image, { limitInputPixels: OCR_MAX_PIXELS, failOn: 'error' }).stats();
          if (channels.at(-1)!.min < 255) throw new OcrUnavailableError('bad_image');
        }
        const { data, info } = await sharp(image, { limitInputPixels: OCR_MAX_PIXELS, failOn: 'error' }).removeAlpha().grayscale().toColourspace('b-w').png().toBuffer({ resolveWithObject: true });
        gray = new Uint8Array(data);
        size = { width: info.width, height: info.height };
      } catch (e) {
        if (e instanceof OcrUnavailableError) throw e;
        throw new OcrUnavailableError('bad_image');
      }
      const result = await call(gray, {}, deadlineMs, size);
      if (opts.pass !== 2 || !result.words.some((w) => VALUE_SHAPED.test(w.text))) return result;
      // Pass 2's numeric-whitelist veto (Q42): the whitelist never supplies a reading, it can
      // only take one away. A number-shaped word is kept when the whitelisted reading of the
      // whole crop, or else of the word's own box as a single word, has exactly one word there
      // with the same text; otherwise it is vetoed. A forced digit (a subscript or a letter read
      // as a digit) then disagrees with the unrestricted reading instead of agreeing with a
      // pass-1 misreading.
      const page = (await call(gray, { whitelist: NUMERIC_WHITELIST }, deadlineMs, size)).words;
      let rereads = 0;
      const words: OcrWord[] = [];
      for (const w of result.words) {
        if (!VALUE_SHAPED.test(w.text) || confirms(w, page)) {
          words.push(w);
          continue;
        }
        if (rereads >= MAX_REREADS) {
          words.push(vetoed(w));
          continue;
        }
        rereads += 1;
        const pad = 0.3 * (w.box.y1 - w.box.y0);
        const rectangle = {
          x0: Math.max(0, Math.floor(w.box.x0 - pad)),
          y0: Math.max(0, Math.floor(w.box.y0 - pad)),
          x1: Math.min(size.width, Math.ceil(w.box.x1 + pad)),
          y1: Math.min(size.height, Math.ceil(w.box.y1 + pad)),
        };
        const again = (await call(gray, { whitelist: NUMERIC_WHITELIST, singleWord: true, rectangle }, deadlineMs, null)).words;
        words.push(again.length === 1 && again[0]!.text === w.text ? w : vetoed(w));
      }
      return { ...result, words };
    },
  };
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
 * PNG for OCR. Inputs and outputs above 25 MP, and outputs above MAX_OCR_IMAGE_BYTES, are
 * refused. An image whose orientation tag is not 1 is refused for pass 2 (its stored and
 * displayed coordinates may differ from the pass-1 coordinates); the tag is read only to
 * refuse (Q29).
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

/**
 * The pass-2 scale for a header box: HEADER_SCALE, or 2 when the scaled crop would be more than
 * OCR_MAX_PIXELS (a box that includes the pair line above the banner: 1080 × 1037 px, 10.08 MP at
 * 3×, Dec 14 capture 153558); null when 2× is too large too. Sized as the croppers round the
 * box (floored start, ceiled end), so the result never exceeds what OCR reads. Deterministic
 * from the recorded header box.
 */
export function headerScale(box: Box): number | null {
  const px = (Math.ceil(box.x1) - Math.floor(box.x0)) * (Math.ceil(box.y1) - Math.floor(box.y0));
  for (const s of [HEADER_SCALE, 2]) if (px * s * s <= OCR_MAX_PIXELS) return s;
  return null;
}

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
 * pass 2 runs on a 3× crop of it, 2× when 3× is too large (`headerScale`; numeric re-read, Q42). Pass-1 failures throw; a pass-2 failure is reported as a
 * status code, never as free text and never fabricated.
 */
export async function twoPassOcr(
  image: Uint8Array,
  ocr: Ocr,
  cropper: Cropper,
  chooseHeader: (pass1: OcrResult) => Box | null,
  deadlineMs = Number.POSITIVE_INFINITY,
): Promise<TwoPass> {
  const pass1 = await ocr.annotate(image, deadlineMs, { pass: 1 });
  const wanted = chooseHeader(pass1);
  if (!wanted) return { pass1, pass2: null, pass2Status: 'no_header', headerBox: null };
  let crop: { bytes: Uint8Array; box: Box };
  const scale = headerScale(wanted);
  try {
    if (scale === null) throw new OcrUnavailableError('crop_unavailable');
    crop = await cropper.cropAndScale(image, wanted, scale);
  } catch {
    return { pass1, pass2: null, pass2Status: 'crop_unavailable', headerBox: wanted };
  }
  try {
    const pass2 = mapFromCrop(await ocr.annotate(crop.bytes, deadlineMs, { pass: 2 }), crop.box, scale);
    return { pass1, pass2, pass2Status: 'read', headerBox: crop.box };
  } catch (e) {
    if (e instanceof DeadlineExceededError) return { pass1, pass2: null, pass2Status: 'timeout', headerBox: crop.box };
    // The crop itself was refused (too large or not decodable): a property of this image, not an outage.
    if (e instanceof OcrUnavailableError && (e.code === 'too_large' || e.code === 'bad_image')) {
      return { pass1, pass2: null, pass2Status: 'crop_unavailable', headerBox: crop.box };
    }
    return { pass1, pass2: null, pass2Status: 'ocr_unavailable', headerBox: crop.box };
  }
}
