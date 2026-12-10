/**
 * T35: the transform set (PLAN C T35, D5 "each transform table"). Derived copies of test
 * originals, each linked to its original's SHA-256, never part of N:
 *   - resize50: both sides halved (sharp's default Lanczos 3), written as PNG so resizing is
 *     the only change;
 *   - crop:     the top `cropTop` fraction of the height removed, so the header is partly cut
 *     (at most MAX_CROP_TOP; the builder picks a fraction below the smallest surveyed
 *     header, Q35), PNG;
 *   - telegram: the builder's own copies sent to Telegram Saved Messages as a photo and saved
 *     back, named with their original's file-name stem; copied byte for byte, after checks
 *     that each is recompressed and looks more like its own original than any other.
 * No engine runs and no OCR: pure image operations. Everything is checked and built in
 * memory first, then written to a partial folder renamed into place, so a failure leaves
 * nothing behind. Writes `transforms.csv` with the columns the benchmark runner reads.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, parse, resolve, sep } from 'node:path';

/** The backend's pinned sharp (B2), so the root needs no image library of its own. */
interface SharpImage {
  metadata(): Promise<{ width?: number; height?: number; orientation?: number }>;
  resize(o: { width: number; height: number; fit?: 'fill' }): SharpImage;
  extract(o: { left: number; top: number; width: number; height: number }): SharpImage;
  greyscale(): SharpImage;
  raw(): SharpImage;
  png(): SharpImage;
  toBuffer(): Promise<Buffer>;
}
const sharp = createRequire(new URL('../../backend/package.json', import.meta.url))('sharp') as (input: Buffer) => SharpImage;

export type TransformKind = 'resize50' | 'crop' | 'telegram';

export interface TransformRow {
  file: string;
  sha256: string;
  original_sha256: string;
  kind: TransformKind;
}

export interface TransformOptions {
  originalsDir: string;
  outDir: string;
  kinds: TransformKind[];
  /** Fraction of the height cut from the top for `crop`, in (0, MAX_CROP_TOP]. */
  cropTop?: number;
  /** Folder of Telegram copies, each named `<original stem>.<ext>`. */
  telegramDir?: string;
}

/**
 * An upper bound so a crop cannot cut far below where a token-page header sits (a reading,
 * Q35; not a measured value). The builder picks the fraction from the T03 survey screenshots
 * so the cut runs through the header, and records it in the decisions log.
 */
export const MAX_CROP_TOP = 0.15;
/** A Telegram copy must show the same screenshot: aspect ratio within 1%, and a 32×32 grey thumbnail within this mean difference. */
export const MAX_THUMB_DIFF = 12;
/** Its own original must be the closest by this factor: screenshots of one source look alike, so a fixed threshold alone misses swapped names. */
export const NEAREST_MARGIN = 1.5;

const IMAGE = /\.(png|jpe?g|webp)$/i;
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const within = (base: string, p: string) => (resolve(p) + sep).toLowerCase().startsWith(resolve(base).toLowerCase() + sep);

/**
 * Where test material may be: outside the repo (PLAN D2), or for trying the tool, originals
 * and Telegram copies under benchmark/dev/. The output never goes inside the repo: the dev
 * runner scans benchmark/dev/ recursively and would send transforms as dev originals.
 */
export function placementProblems(repo: string, o: Pick<TransformOptions, 'originalsDir' | 'outDir' | 'telegramDir'>): string[] {
  const dev = join(repo, 'benchmark', 'dev');
  const p: string[] = [];
  for (const [name, d] of [['--originals', o.originalsDir], ['--telegram', o.telegramDir]] as const) {
    if (d && within(repo, d) && !within(dev, d)) p.push(`${name} ${d} is inside the repo: test material stays outside it until the run (only benchmark/dev/ is allowed)`);
  }
  if (within(repo, o.outDir)) p.push(`--out ${o.outDir} is inside the repo: write the transform set outside it`);
  const dirs = [o.originalsDir, o.outDir, o.telegramDir].filter((d): d is string => !!d);
  const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
  if (o.telegramDir && (same(o.telegramDir, o.originalsDir) || same(o.telegramDir, o.outDir))) p.push('--telegram must be a separate folder');
  for (const a of dirs) for (const b of dirs) if (a !== b && within(a, b)) p.push(`${b} is inside ${a}: the runner scans folders recursively, so the folders must be separate`);
  return p;
}

function listImages(dir: string, what: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir).sort()) {
    if (statSync(join(dir, f)).isDirectory()) {
      if ((readdirSync(join(dir, f), { recursive: true }) as string[]).some((x) => IMAGE.test(x))) throw new Error(`${what}: images in subfolder ${f}; keep them all at the top level`);
      continue;
    }
    if (!IMAGE.test(f)) continue;
    if (/[,"\r\n]/.test(f)) throw new Error(`${what}: file name ${JSON.stringify(f)} contains a comma, quote or line break; rename it`);
    out.push(f);
  }
  return out;
}

export function transformsCsv(rows: TransformRow[]): string {
  return ['file,sha256,original_sha256,kind', ...rows.map((r) => `${r.file},${r.sha256},${r.original_sha256},${r.kind}`)].join('\n') + '\n';
}

/** Problems with the options that stop the run before anything is read or written. */
export function optionProblems(o: TransformOptions): string[] {
  const p: string[] = [];
  if (!existsSync(o.originalsDir)) p.push(`No originals folder ${o.originalsDir}`);
  if (o.kinds.length === 0) p.push('Choose at least one kind: --resize50, --crop-top <fraction>, --telegram <dir>');
  if (o.kinds.includes('crop') && !(typeof o.cropTop === 'number' && o.cropTop > 0 && o.cropTop <= MAX_CROP_TOP)) p.push(`--crop-top must be a fraction above 0 and at most ${MAX_CROP_TOP} (the header is cut, not removed)`);
  if (o.kinds.includes('telegram') && !(o.telegramDir && existsSync(o.telegramDir))) p.push('--telegram must name an existing folder');
  if (existsSync(o.outDir)) p.push(`${o.outDir} exists: a transform set is made once, into a new folder, and never overwritten`);
  return p;
}

async function thumb(b: Buffer): Promise<Buffer> {
  return sharp(b).resize({ width: 32, height: 32, fit: 'fill' }).greyscale().raw().toBuffer();
}

export async function makeTransforms(o: TransformOptions): Promise<{ rows: TransformRow[]; missingTelegram: string[]; unmatchedTelegram: string[] }> {
  const problems = optionProblems(o);
  if (problems.length) throw new Error(problems.join('\n'));
  const originals = listImages(o.originalsDir, 'originals');
  if (originals.length === 0) throw new Error(`No PNG, JPEG or WebP images in ${o.originalsDir}`);

  interface Original { file: string; stem: string; bytes: Buffer; sha: string; w: number; h: number }
  const byStem = new Map<string, Original>();
  for (const file of originals) {
    const stem = parse(file).name;
    if (byStem.has(stem)) throw new Error(`Two originals share the file-name stem ${stem}; Telegram copies could not be linked unambiguously`);
    const bytes = readFileSync(join(o.originalsDir, file));
    const meta = await sharp(bytes).metadata();
    if ((meta.orientation ?? 1) !== 1) throw new Error(`${file}: EXIF orientation ${meta.orientation}; originals must be stored upright`);
    if (!meta.width || !meta.height) throw new Error(`${file}: no image size`);
    byStem.set(stem, { file, stem, bytes, sha: sha(bytes), w: meta.width, h: meta.height });
  }
  const originalShas = new Set([...byStem.values()].map((x) => x.sha));
  const thumbs = new Map<string, Buffer>();
  const diffOf = (a: Buffer, b: Buffer) => {
    if (a.length !== b.length) throw new Error('thumbnails of different sizes');
    return a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0) / a.length;
  };

  // Build every output in memory first.
  const out: Array<{ row: TransformRow; bytes: Uint8Array }> = [];
  const add = (file: string, bytes: Uint8Array, orig: Original, kind: TransformKind) => {
    const s = sha(bytes);
    if (originalShas.has(s)) throw new Error(`${file}: identical to an original, so it is no transform${kind === 'telegram' ? ' (send it to Telegram as a photo, not as a file)' : ''}`);
    out.push({ row: { file, sha256: s, original_sha256: orig.sha, kind }, bytes });
  };
  for (const x of byStem.values()) {
    if (o.kinds.includes('resize50')) {
      add(`${x.stem}.resize50.png`, await sharp(x.bytes).resize({ width: Math.max(1, Math.round(x.w / 2)), height: Math.max(1, Math.round(x.h / 2)) }).png().toBuffer(), x, 'resize50');
    }
    if (o.kinds.includes('crop')) {
      const top = Math.round(x.h * o.cropTop!);
      add(`${x.stem}.crop.png`, await sharp(x.bytes).extract({ left: 0, top, width: x.w, height: x.h - top }).png().toBuffer(), x, 'crop');
    }
  }

  const missingTelegram: string[] = [];
  const unmatchedTelegram: string[] = [];
  if (o.kinds.includes('telegram')) {
    const copies = new Map<string, string>();
    for (const c of listImages(o.telegramDir!, 'telegram')) {
      const stem = parse(c).name;
      if (!byStem.has(stem)) unmatchedTelegram.push(c);
      else if (copies.has(stem)) throw new Error(`Two Telegram copies for ${stem}`);
      else copies.set(stem, c);
    }
    for (const x of byStem.values()) {
      const c = copies.get(x.stem);
      if (!c) {
        missingTelegram.push(x.file);
        continue;
      }
      const bytes = readFileSync(join(o.telegramDir!, c));
      const meta = await sharp(bytes).metadata();
      if ((meta.orientation ?? 1) !== 1) throw new Error(`telegram ${c}: EXIF orientation ${meta.orientation}`);
      const ratio = (meta.width ?? 0) / (meta.height || 1) / (x.w / x.h);
      if (!(ratio > 0.99 && ratio < 1.01)) throw new Error(`telegram ${c}: aspect ratio differs from ${x.file}; is it the right screenshot (and uncropped)?`);
      if (thumbs.size === 0) for (const y of byStem.values()) thumbs.set(y.stem, await thumb(y.bytes));
      const t = await thumb(bytes);
      const diff = diffOf(thumbs.get(x.stem)!, t);
      if (!(diff <= MAX_THUMB_DIFF)) throw new Error(`telegram ${c}: does not look like ${x.file} (mean difference ${Number.isFinite(diff) ? diff.toFixed(1) : '?'}/255); check the name`);
      for (const [stem, other] of thumbs) {
        if (stem === x.stem) continue;
        const d = diffOf(other, t);
        if (!(d >= diff * NEAREST_MARGIN)) throw new Error(`telegram ${c}: looks as much like ${byStem.get(stem)!.file} as like ${x.file}; check the name`);
      }
      add(`${x.stem}.telegram${extname(c).toLowerCase()}`, bytes, x, 'telegram');
    }
  }

  // Write to a partial folder, then rename: a failure leaves no half-made set.
  const partial = `${resolve(o.outDir)}.partial-${process.pid}`;
  rmSync(partial, { recursive: true, force: true });
  try {
    mkdirSync(partial, { recursive: true });
    for (const { row, bytes } of out) writeFileSync(join(partial, row.file), bytes, { flag: 'wx' });
    writeFileSync(join(partial, 'transforms.csv'), transformsCsv(out.map((x) => x.row)), { flag: 'wx' });
    renameSync(partial, o.outDir);
  } catch (e) {
    rmSync(partial, { recursive: true, force: true });
    throw e;
  }
  return { rows: out.map((x) => x.row), missingTelegram, unmatchedTelegram };
}
