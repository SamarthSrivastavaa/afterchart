import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { jpegOrientation, stripMetadata } from '../../benchmark/runner/strip.ts';
import { decodePng } from '../src/png.ts';

const strip = (b: Uint8Array) => Array.from(stripMetadata(b).bytes);

// ---- PNG -------------------------------------------------------------------------------

function chunk(type: string, data: number[] | Uint8Array): number[] {
  const body = Uint8Array.from([...[...type].map((c) => c.charCodeAt(0)), ...data]);
  const len = data.length;
  const crc = crc32(body);
  return [(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...body, (crc >>> 24) & 255, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255];
}
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const ihdr = chunk('IHDR', [0, 0, 0, 2, 0, 0, 0, 1, 8, 2, 0, 0, 0]); // 2×1 RGB
const idat = chunk('IDAT', deflateSync(Uint8Array.from([0, 10, 20, 30, 40, 50, 60])));
const iend = chunk('IEND', []);

describe('PNG', () => {
  it('keeps only decoding and colour chunks; pixels are unchanged', () => {
    const png = Uint8Array.from([...SIG, ...ihdr, ...chunk('sRGB', [0]), ...chunk('tEXt', [65, 0, 66]), ...chunk('eXIf', [9, 9]), ...chunk('caBX', [1, 2, 3]), ...chunk('prVt', [7]), ...idat, ...iend]);
    const out = stripMetadata(png).bytes;
    expect(Array.from(out)).toEqual([...SIG, ...ihdr, ...chunk('sRGB', [0]), ...idat, ...iend]);
    expect(decodePng(out)!.rows.map((r) => Array.from(r))).toEqual(decodePng(png)!.rows.map((r) => Array.from(r)));
  });

  it('refuses animated PNG and files without IEND', () => {
    expect(() => stripMetadata(Uint8Array.from([...SIG, ...ihdr, ...chunk('acTL', [0, 0, 0, 1, 0, 0, 0, 0]), ...idat, ...iend]))).toThrow(/animated/);
    expect(() => stripMetadata(Uint8Array.from([...SIG, ...ihdr, ...idat]))).toThrow(/IEND/);
  });
});

// ---- JPEG ------------------------------------------------------------------------------

const seg = (m: number, data: number[]) => [0xff, m, ((data.length + 2) >> 8) & 255, (data.length + 2) & 255, ...data];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const app0 = seg(0xe0, ascii('JFIF\0'));
const exifOrientation6 = seg(0xe1, [...ascii('Exif\0\0'), ...ascii('II'), 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
const icc = seg(0xe2, [...ascii('ICC_PROFILE\0'), 1, 1, 9]);
const mpf = seg(0xe2, [...ascii('MPF\0'), 1, 2]);
const app14 = seg(0xee, ascii('Adobe'));
const com = seg(0xfe, ascii('hi'));
const dqt = seg(0xdb, [0, 1, 2]);
const sof = seg(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]);
const sos = seg(0xda, [1, 1, 0, 0, 63, 0]);
const scan = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]; // stuffing and a restart marker inside the scan

describe('JPEG', () => {
  it('drops EXIF, MPF, comments and everything after EOI; keeps JFIF, ICC, Adobe, tables, frame and scan', () => {
    const trailer = [...seg(0xe1, ascii('Exif\0\0hidden')), ...ascii('Image_UTC_Data1700000000')];
    const jpg = Uint8Array.from([0xff, 0xd8, ...app0, ...exifOrientation6, ...icc, ...mpf, ...com, ...app14, ...dqt, ...sof, ...sos, ...scan, 0xff, 0xd9, ...trailer]);
    expect(strip(jpg)).toEqual([0xff, 0xd8, ...app0, ...icc, ...app14, ...dqt, ...sof, ...sos, ...scan, 0xff, 0xd9]);
    expect(stripMetadata(jpg).orientation).toBe(6);
  });

  it('skips fill bytes before markers and walks progressive scans', () => {
    const second = seg(0xc4, [0, 1]); // a DHT between two scans
    const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xff, ...app0, ...sof, ...sos, 1, 2, ...second, ...sos, 3, 4, 0xff, 0xd9]);
    expect(strip(jpg)).toEqual([0xff, 0xd8, ...app0, ...sof, ...sos, 1, 2, ...second, ...sos, 3, 4, 0xff, 0xd9]);
  });

  it('refuses a JPEG without EOI; orientation 1 or absent is null', () => {
    expect(() => stripMetadata(Uint8Array.from([0xff, 0xd8, ...app0, ...sof]))).toThrow(/end of image/);
    expect(jpegOrientation(Uint8Array.from([0xff, 0xd8, ...app0, 0xff, 0xd9]))).toBeNull();
  });
});

// ---- WebP -------------------------------------------------------------------------------

function riff(chunks: number[][], junk: number[] = []): Uint8Array {
  const body = chunks.flat();
  const size = body.length + 4;
  return Uint8Array.from([...ascii('RIFF'), size & 255, (size >> 8) & 255, (size >> 16) & 255, (size >>> 24) & 255, ...ascii('WEBP'), ...body, ...junk]);
}
const wchunk = (type: string, data: number[]) => [...ascii(type), data.length & 255, (data.length >> 8) & 255, 0, 0, ...data, ...(data.length % 2 ? [0] : [])];

describe('WebP', () => {
  it('drops EXIF and XMP, clears their VP8X flags, fixes the RIFF size, ignores bytes after the RIFF', () => {
    const vp8x = wchunk('VP8X', [0x0c | 0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const vp8 = wchunk('VP8 ', [1, 2, 3]);
    const out = stripMetadata(riff([vp8x, wchunk('EXIF', [1, 2]), vp8, wchunk('XMP ', [5])], [9, 9, 9, 9])).bytes;
    const expected = riff([[...vp8x.slice(0, 8), 0x10, ...vp8x.slice(9)], vp8]);
    expect(Array.from(out)).toEqual(Array.from(expected));
  });

  it('refuses anything that is not PNG, JPEG or WebP', () => {
    expect(() => stripMetadata(Uint8Array.from(ascii('GIF89a')))).toThrow();
  });
});
