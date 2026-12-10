import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { parseCsv } from '../../benchmark/runner/manifest.ts';
import { makeTransforms, MAX_CROP_TOP, optionProblems, placementProblems } from '../../scripts/transforms/transforms.ts';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Synthetic screenshots only (never test material): white, with a dark top band of h/10 px and a mark. */
const img = (w: number, h: number, mark = 0) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#ffffff' } })
    .composite([
      { input: { create: { width: w, height: Math.round(h / 10), channels: 3, background: '#000000' } }, top: 0, left: 0 },
      { input: { create: { width: Math.round(w / 3), height: Math.round(h / 3), channels: 3, background: '#808080' } }, top: Math.round(h / 2), left: mark ? Math.round(w / 2) : 0 },
    ])
    .png()
    .toBuffer();

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'afterchart-t35-'));
  dirs.push(dir);
  const originals = join(dir, 'originals');
  const telegram = join(dir, 'telegram');
  mkdirSync(originals);
  mkdirSync(telegram);
  writeFileSync(join(originals, 'cap-01.png'), await img(1080, 2400));
  writeFileSync(join(originals, 'cap-02.jpg'), await sharp(await img(1081, 2401, 1)).jpeg({ quality: 95 }).toBuffer());
  writeFileSync(join(telegram, 'cap-01.jpg'), await sharp(await img(1080, 2400)).resize({ width: 720, height: 1600 }).jpeg({ quality: 80 }).toBuffer());
  writeFileSync(join(telegram, 'unrelated.jpg'), await sharp(await img(10, 10)).jpeg().toBuffer());
  return { dir, originals, telegram, out: join(dir, 'out') };
}

describe('T35 transform set', () => {
  it('resize50, crop and Telegram copies, each linked to its original by SHA-256, in the CSV the runner reads', async () => {
    const f = await fixture();
    const r = await makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['resize50', 'crop', 'telegram'], cropTop: 0.05, telegramDir: f.telegram });
    const o1 = sha(readFileSync(join(f.originals, 'cap-01.png')));
    const o2 = sha(readFileSync(join(f.originals, 'cap-02.jpg')));
    expect(r.rows.map((x) => [x.file, x.kind, x.original_sha256])).toEqual([
      ['cap-01.resize50.png', 'resize50', o1],
      ['cap-01.crop.png', 'crop', o1],
      ['cap-02.resize50.png', 'resize50', o2],
      ['cap-02.crop.png', 'crop', o2],
      ['cap-01.telegram.jpg', 'telegram', o1],
    ]);
    expect(r.missingTelegram).toEqual(['cap-02.jpg']);
    expect(r.unmatchedTelegram).toEqual(['unrelated.jpg']);

    expect(await sharp(join(f.out, 'cap-01.resize50.png')).metadata()).toMatchObject({ width: 540, height: 1200 });
    expect(await sharp(join(f.out, 'cap-02.resize50.png')).metadata()).toMatchObject({ width: 541, height: 1201 }); // odd sizes round
    // 5% of 2400 px cut from the top: 120 px of the 240 px header band remain, then white.
    const { data, info } = await sharp(join(f.out, 'cap-01.crop.png')).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([1080, 2280]);
    const px = (y: number) => data[(y * info.width + 5) * info.channels]!;
    expect([px(0), px(119), px(120)]).toEqual([0, 0, 255]);
    expect(readFileSync(join(f.out, 'cap-01.telegram.jpg'))).toEqual(readFileSync(join(f.telegram, 'cap-01.jpg')));

    const [header, ...lines] = parseCsv(readFileSync(join(f.out, 'transforms.csv'), 'utf8'));
    expect(header).toEqual(['file', 'sha256', 'original_sha256', 'kind']);
    for (const l of lines) expect(sha(readFileSync(join(f.out, l[0]!)))).toBe(l[1]);
    expect(lines).toHaveLength(5);
    expect(readdirSync(f.dir).sort()).toEqual(['originals', 'out', 'telegram']); // no partial folder left
  });

  it('is deterministic: the same inputs give the same transforms.csv', async () => {
    const f = await fixture();
    await makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['resize50', 'crop'], cropTop: 0.1 });
    await makeTransforms({ originalsDir: f.originals, outDir: join(f.dir, 'out2'), kinds: ['resize50', 'crop'], cropTop: 0.1 });
    expect(readFileSync(join(f.dir, 'out2', 'transforms.csv'), 'utf8')).toBe(readFileSync(join(f.out, 'transforms.csv'), 'utf8'));
  });

  it('refuses a Telegram copy identical to its original, or of another screenshot, and then writes nothing', async () => {
    const f = await fixture();
    writeFileSync(join(f.telegram, 'cap-02.jpg'), readFileSync(join(f.originals, 'cap-02.jpg'))); // "sent as a file"
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['resize50', 'telegram'], telegramDir: f.telegram })).rejects.toThrow(/identical to an original.*as a photo/);
    expect(existsSync(f.out)).toBe(false);
    expect(readdirSync(f.dir).sort()).toEqual(['originals', 'telegram']);

    writeFileSync(join(f.telegram, 'cap-02.jpg'), await sharp(await img(1081, 2401, 0)).jpeg({ quality: 80 }).toBuffer()); // cap-01's look under cap-02's name
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['telegram'], telegramDir: f.telegram })).rejects.toThrow(/does not look like cap-02/);
    writeFileSync(join(f.telegram, 'cap-02.jpg'), await sharp(await img(1081, 2000, 1)).jpeg().toBuffer());
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['telegram'], telegramDir: f.telegram })).rejects.toThrow(/aspect ratio/);
    writeFileSync(join(f.telegram, 'cap-02.png'), await img(10, 10));
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['telegram'], telegramDir: f.telegram })).rejects.toThrow(/Two Telegram copies/);
    expect(existsSync(f.out)).toBe(false);
  });

  it('refuses a Telegram copy whose name points at another, similar screenshot (swapped names)', async () => {
    const f = await fixture();
    rmSync(join(f.telegram, 'cap-01.jpg'));
    // Two screenshots of the same page type that differ only in a thin line in the chart area.
    const line = (y: number) =>
      sharp(join(f.originals, 'cap-01.png'))
        .composite([{ input: { create: { width: 1080, height: 120, channels: 3, background: '#000000' } }, top: y, left: 0 }])
        .png()
        .toBuffer();
    const a = await line(900);
    const b = await line(1800);
    writeFileSync(join(f.originals, 'cap-03.png'), a);
    writeFileSync(join(f.originals, 'cap-04.png'), b);
    const tg = (x: Buffer) => sharp(x).resize({ width: 720, height: 1600 }).jpeg({ quality: 80 }).toBuffer();
    writeFileSync(join(f.telegram, 'cap-03.jpg'), await tg(b)); // swapped
    writeFileSync(join(f.telegram, 'cap-04.jpg'), await tg(a));
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['telegram'], telegramDir: f.telegram })).rejects.toThrow(/looks as much like|does not look like/);
    writeFileSync(join(f.telegram, 'cap-03.jpg'), await tg(a)); // the right way round
    writeFileSync(join(f.telegram, 'cap-04.jpg'), await tg(b));
    const r = await makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['telegram'], telegramDir: f.telegram });
    expect(r.rows.map((x) => x.file)).toEqual(['cap-03.telegram.jpg', 'cap-04.telegram.jpg']);
  });

  it('refuses names that would break the CSV, shared stems, nested images and rotated originals', async () => {
    const f = await fixture();
    writeFileSync(join(f.originals, 'a,b.png'), await img(20, 40));
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['resize50'] })).rejects.toThrow(/comma/);
    rmSync(join(f.originals, 'a,b.png'));
    writeFileSync(join(f.originals, 'cap-01.webp'), await sharp(await img(20, 40)).webp().toBuffer());
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['resize50'] })).rejects.toThrow(/share the file-name stem/);
    rmSync(join(f.originals, 'cap-01.webp'));
    mkdirSync(join(f.originals, 'more'));
    writeFileSync(join(f.originals, 'more', 'x.png'), await img(20, 40));
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['resize50'] })).rejects.toThrow(/subfolder more/);
    rmSync(join(f.originals, 'more'), { recursive: true });
    writeFileSync(join(f.originals, 'rot.jpg'), await sharp(await img(40, 20)).jpeg().withMetadata({ orientation: 6 }).toBuffer());
    await expect(makeTransforms({ originalsDir: f.originals, outDir: f.out, kinds: ['resize50'] })).rejects.toThrow(/orientation 6/);
    expect(existsSync(f.out)).toBe(false);
  });

  it('option and placement checks: an existing output, a crop that could remove the header, no kind; folders outside the repo and apart', async () => {
    const f = await fixture();
    expect(optionProblems({ originalsDir: f.originals, outDir: f.out, kinds: [] })).toHaveLength(1);
    expect(optionProblems({ originalsDir: f.originals, outDir: f.out, kinds: ['crop'], cropTop: MAX_CROP_TOP + 0.01 })[0]).toMatch(/crop-top/);
    expect(optionProblems({ originalsDir: f.originals, outDir: f.out, kinds: ['crop'], cropTop: MAX_CROP_TOP })).toEqual([]);
    expect(optionProblems({ originalsDir: f.originals, outDir: f.out, kinds: ['telegram'], telegramDir: join(f.dir, 'nope') })[0]).toMatch(/telegram/);
    expect(optionProblems({ originalsDir: f.originals, outDir: f.telegram, kinds: ['resize50'] })[0]).toMatch(/exists/);

    const repo = join(f.dir, 'repo');
    const dev = join(repo, 'benchmark', 'dev');
    const outside = join(f.dir, 'private');
    expect(placementProblems(repo, { originalsDir: join(outside, 'orig'), outDir: join(outside, 'out') })).toEqual([]);
    expect(placementProblems(repo, { originalsDir: dev, outDir: join(outside, 'out') })).toEqual([]);
    expect(placementProblems(repo, { originalsDir: join(repo, 'docs'), outDir: join(outside, 'out') })[0]).toMatch(/--originals .* inside the repo/);
    expect(placementProblems(repo, { originalsDir: dev, outDir: join(dev, 'tx') }).join(' ')).toMatch(/--out .* inside the repo/);
    expect(placementProblems(repo, { originalsDir: join(outside, 'orig'), outDir: join(outside, 'orig', 'tx') })[0]).toMatch(/is inside .*separate/);
    expect(placementProblems(repo, { originalsDir: join(outside, 'orig'), outDir: join(outside, 'out'), telegramDir: join(outside, 'orig', 'tg') })[0]).toMatch(/separate/);
    expect(placementProblems(repo, { originalsDir: join(outside, 'orig'), outDir: join(outside, 'out'), telegramDir: join(outside, 'orig') })[0]).toMatch(/--telegram must be a separate folder/);
  });
});
