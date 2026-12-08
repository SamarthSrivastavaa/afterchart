/**
 * PNG header crop for OCR pass 2 (B5) with Node built-ins only: decode (inflate + unfilter),
 * crop, scale by an integer factor with nearest neighbour (exact, reproducible), re-encode.
 * 8-bit, non-interlaced PNGs of every colour type; anything else is refused (null), and the
 * caller treats pass 2 as unavailable. Android screenshots are 8-bit RGB(A) PNGs.
 */
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/**
 * Refuse images over 25 megapixels before inflating (decompression-bomb guard): at 4 bytes a
 * pixel that bounds one decode near 100 MB on a 512 MB instance. Phone screenshots are ≤ 5 MP.
 */
export const MAX_PIXELS = 25_000_000;

export interface IntBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Png {
  width: number;
  height: number;
  colorType: number;
  bpp: number;
  /** PLTE and tRNS chunks, copied unchanged. */
  extra: Uint8Array[];
  /** Unfiltered pixel rows. */
  rows: Uint8Array[];
}

const u32 = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;

function decode(b: Uint8Array): Png | null {
  if (b.length < 8 || SIG.some((v, i) => b[i] !== v)) return null;
  let i = 8;
  let ihdr: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  const extra: Uint8Array[] = [];
  while (i + 12 <= b.length) {
    const len = u32(b, i);
    const type = String.fromCharCode(...b.slice(i + 4, i + 8));
    if (i + 12 + len > b.length) return null;
    const data = b.slice(i + 8, i + 8 + len);
    if (type === 'IHDR') ihdr = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'PLTE' || type === 'tRNS') extra.push(b.slice(i, i + 12 + len));
    i += 12 + len;
    if (type === 'IEND') break;
  }
  if (!ihdr || ihdr.length !== 13) return null;
  const width = u32(ihdr, 0);
  const height = u32(ihdr, 4);
  const [depth, colorType, , , interlace] = [ihdr[8]!, ihdr[9]!, ihdr[10]!, ihdr[11]!, ihdr[12]!];
  const channels = CHANNELS[colorType];
  if (depth !== 8 || interlace !== 0 || !channels || width === 0 || height === 0 || width * height > MAX_PIXELS) return null;
  const bpp = channels;
  const stride = width * bpp;
  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height });
  } catch {
    return null;
  }
  if (raw.length !== (stride + 1) * height) return null;
  const rows: Uint8Array[] = [];
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp]! : 0;
      const up = prev[x]!;
      const c = x >= bpp ? prev[x - bpp]! : 0;
      let v = line[x]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += up;
      else if (filter === 3) v += (a + up) >> 1;
      else if (filter === 4) {
        const p = a + up - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      } else if (filter !== 0) return null;
      out[x] = v & 0xff;
    }
    rows.push(out);
    prev = out;
  }
  return { width, height, colorType, bpp, extra, rows };
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encode(width: number, height: number, colorType: number, extra: Uint8Array[], rows: Uint8Array[]): Uint8Array {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, colorType, 0, 0, 0], 8);
  const stride = rows[0]!.length;
  const raw = new Uint8Array((stride + 1) * height);
  rows.forEach((r, y) => raw.set(r, y * (stride + 1) + 1)); // filter byte 0 (None)
  const parts = [Uint8Array.from(SIG), chunk('IHDR', ihdr), ...extra, chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Pixel rows of a PNG (for tests and checks). */
export function decodePng(b: Uint8Array): { width: number; height: number; bpp: number; rows: Uint8Array[] } | null {
  const p = decode(b);
  return p && { width: p.width, height: p.height, bpp: p.bpp, rows: p.rows };
}

/** Crop to `box` (floored start, ceiled end, clamped to the image) and scale by `scale`. */
export function cropScalePng(b: Uint8Array, box: { x0: number; y0: number; x1: number; y1: number }, scale: number): { bytes: Uint8Array; box: IntBox } | null {
  const p = decode(b);
  if (!p || !Number.isInteger(scale) || scale < 1) return null;
  const used: IntBox = {
    x0: Math.max(0, Math.floor(box.x0)),
    y0: Math.max(0, Math.floor(box.y0)),
    x1: Math.min(p.width, Math.ceil(box.x1)),
    y1: Math.min(p.height, Math.ceil(box.y1)),
  };
  const w = used.x1 - used.x0;
  const h = used.y1 - used.y0;
  if (w <= 0 || h <= 0 || w * scale * h * scale > MAX_PIXELS) return null;
  const rows: Uint8Array[] = [];
  for (let y = used.y0; y < used.y1; y++) {
    const src = p.rows[y]!;
    const line = new Uint8Array(w * scale * p.bpp);
    for (let x = 0; x < w; x++) {
      const px = src.subarray((used.x0 + x) * p.bpp, (used.x0 + x + 1) * p.bpp);
      for (let s = 0; s < scale; s++) line.set(px, (x * scale + s) * p.bpp);
    }
    for (let s = 0; s < scale; s++) rows.push(line);
  }
  return { bytes: encode(w * scale, h * scale, p.colorType, p.extra, rows), box: used };
}
