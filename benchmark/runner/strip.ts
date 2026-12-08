/**
 * Lossless metadata removal (PLAN D2, T41): decoded pixels are untouched; everything not
 * needed to decode them is dropped. Allowlists, not denylists, so an unknown container can
 * never carry metadata through.
 *
 * - JPEG: walk every segment and entropy-coded scan up to the primary EOI; keep frame,
 *   table, scan and restart data, APP0 (JFIF), APP2 only when it is an ICC profile, APP14
 *   (Adobe colour transform); drop every other APPn, COM, and anything after EOI (trailers,
 *   MPF secondary images, motion-photo data).
 * - PNG: keep only chunks that affect decoding or colour; refuse animated PNG and files
 *   without IEND.
 * - WebP: keep only image, alpha, ICC and animation chunks, within the RIFF size; clear the
 *   EXIF and XMP flags.
 */

export interface Stripped {
  bytes: Uint8Array;
  /** EXIF orientation found in the original (dropped with EXIF), when not 1; null otherwise. */
  orientation: number | null;
}

export function stripMetadata(b: Uint8Array): Stripped {
  if (b[0] === 0xff && b[1] === 0xd8) return { bytes: stripJpeg(b), orientation: jpegOrientation(b) };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { bytes: stripPng(b), orientation: null };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { bytes: stripWebp(b), orientation: null };
  throw new Error('not a PNG, JPEG or WebP image');
}

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ---- JPEG -------------------------------------------------------------------------------

function keepJpegSegment(marker: number, b: Uint8Array, dataStart: number, dataEnd: number): boolean {
  if (marker === 0xfe) return false; // COM
  if (marker === 0xe0 || marker === 0xee) return true; // JFIF, Adobe
  if (marker === 0xe2) return ascii(b, dataStart, Math.min(dataEnd, dataStart + 12)) === 'ICC_PROFILE\0';
  if (marker >= 0xe1 && marker <= 0xef) return false; // EXIF, XMP, MPF, IPTC, maker data
  return true; // frames, tables, DRI, SOS, DNL, …
}

function stripJpeg(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new Error('JPEG: expected a marker');
    while (b[i + 1] === 0xff) i++; // fill bytes
    const marker = b[i + 1];
    if (marker === undefined) break;
    if (marker === 0xd9) {
      parts.push(Uint8Array.of(0xff, 0xd9));
      return concat(parts); // everything after the primary EOI is dropped
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > b.length) break;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    const end = i + 2 + len;
    if (len < 2 || end > b.length) throw new Error('JPEG: bad segment length');
    if (keepJpegSegment(marker, b, i + 4, end)) parts.push(b.subarray(i, end));
    i = end;
    if (marker === 0xda) {
      // Entropy-coded data: runs until a marker other than stuffing (FF00), restarts or fill.
      let j = i;
      while (j < b.length) {
        if (b[j] !== 0xff) {
          j++;
          continue;
        }
        const next = b[j + 1];
        if (next === 0x00 || (next !== undefined && next >= 0xd0 && next <= 0xd7)) j += 2;
        else if (next === 0xff) j++;
        else break;
      }
      parts.push(b.subarray(i, j));
      i = j;
    }
  }
  throw new Error('JPEG: no end of image');
}

/** EXIF orientation (tag 0x0112 in IFD0), or null when absent or 1. */
export function jpegOrientation(b: Uint8Array): number | null {
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1]!;
    if (marker === 0xda || marker === 0xd9) return null;
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (marker === 0xe1 && ascii(b, i + 4, i + 10) === 'Exif\0\0') {
      const t = i + 10;
      const le = ascii(b, t, t + 2) === 'II';
      const u16 = (o: number) => (le ? b[o]! | (b[o + 1]! << 8) : (b[o]! << 8) | b[o + 1]!);
      const u32 = (o: number) => (le ? (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0 : ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0);
      const ifd = t + u32(t + 4);
      if (ifd + 2 > b.length) return null;
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 12 > b.length) return null;
        if (u16(e) === 0x0112) {
          const v = u16(e + 8);
          return v === 1 ? null : v;
        }
      }
      return null;
    }
    i += 2 + len;
  }
  return null;
}

// ---- PNG ---------------------------------------------------------------------------------

/** Chunks that decode the image or define its colours; anything else is dropped. */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'cICP', 'mDCv', 'cLLi', 'pHYs']);

function stripPng(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
    const type = ascii(b, i + 4, i + 8);
    const end = i + 12 + len;
    if (end > b.length) throw new Error('PNG: truncated chunk');
    if (type === 'acTL') throw new Error('PNG: animated PNG is not supported');
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end));
    i = end;
    if (type === 'IEND') return concat(parts);
  }
  throw new Error('PNG: no IEND');
}

// ---- WebP --------------------------------------------------------------------------------

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ICCP', 'ANIM', 'ANMF']);

function stripWebp(b: Uint8Array): Uint8Array {
  const riffEnd = 8 + ((b[4]! | (b[5]! << 8) | (b[6]! << 16) | (b[7]! << 24)) >>> 0);
  if (riffEnd > b.length) throw new Error('WebP: truncated');
  const parts: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= riffEnd) {
    const type = ascii(b, i, i + 4);
    const len = (b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24)) >>> 0;
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > riffEnd) throw new Error('WebP: truncated chunk');
    if (WEBP_KEEP.has(type)) {
      let chunk = b.slice(i, Math.min(end, riffEnd));
      if (type === 'VP8X') chunk[8] = chunk[8]! & ~0x0c; // EXIF and XMP flags off
      parts.push(chunk);
    }
    i = end;
  }
  const body = concat(parts);
  const header = new Uint8Array(12);
  header.set(b.subarray(0, 4), 0);
  const size = body.length + 4;
  header.set([size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, (size >>> 24) & 0xff], 4);
  header.set(b.subarray(8, 12), 8);
  return concat([header, body]);
}
