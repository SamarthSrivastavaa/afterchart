/**
 * T35: make the transform set from the test originals (builder only; no engine runs).
 *
 *   npx tsx scripts/transforms/run.ts --originals <private dir> --out <new private dir>
 *     [--resize50] [--crop-top <fraction, at most 0.15>] [--telegram <dir of Telegram copies>]
 *
 * The test originals and the transforms live outside the repo until the run (PLAN D2); only
 * benchmark/dev/ originals are allowed inside it, for trying the tool, and the output always
 * goes outside it. Telegram copies: send each original to Telegram Saved Messages as a photo
 * (not as a file), save it back, and rename it to the original's file-name stem (any
 * extension). The output folder must not exist yet; transforms.csv links each copy to its
 * original's SHA-256, and the frozen run reads the folder with --transforms.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTransforms, placementProblems, type TransformKind } from './transforms.ts';

const args = process.argv.slice(2);
const fail = (m: string): never => {
  console.error(m);
  process.exit(1);
};
/** The value after a flag; a missing value or another flag in its place is an error. */
const flag = (n: string): string | undefined => {
  const i = args.indexOf(n);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (v === undefined || v.startsWith('--')) fail(`${n} needs a value`);
  return v;
};

// Every argument must be a known flag or a flag's value: a typo must not silently drop a kind.
const VALUED = new Set(['--originals', '--out', '--telegram', '--crop-top']);
for (let i = 0; i < args.length; i++) {
  if (VALUED.has(args[i]!)) i++;
  else if (args[i] !== '--resize50') fail(`Unknown argument ${args[i]}`);
}

const repo = fileURLToPath(new URL('../../', import.meta.url));
const originalsDir = resolve(flag('--originals') ?? fail('--originals <dir> is required'));
const outDir = resolve(flag('--out') ?? fail('--out <dir> is required'));
const telegramArg = flag('--telegram');
const telegramDir = telegramArg ? resolve(telegramArg) : undefined;
const cropArg = flag('--crop-top');
const cropTop = cropArg !== undefined ? Number(cropArg) : undefined;
if (cropArg !== undefined && !Number.isFinite(cropTop)) fail(`--crop-top ${cropArg} is not a number`);

const placement = placementProblems(repo, { originalsDir, outDir, telegramDir });
if (placement.length) fail(placement.join('\n'));

const kinds: TransformKind[] = [];
if (args.includes('--resize50')) kinds.push('resize50');
if (cropTop !== undefined) kinds.push('crop');
if (telegramDir) kinds.push('telegram');

try {
  const r = await makeTransforms({ originalsDir, outDir, kinds, cropTop, telegramDir });
  const count = (k: TransformKind) => r.rows.filter((x) => x.kind === k).length;
  console.log(`Wrote ${r.rows.length} transforms to ${outDir}: ${kinds.map((k) => `${k} ${count(k)}`).join(', ')}`);
  if (r.missingTelegram.length) console.log(`No Telegram copy for: ${r.missingTelegram.join(', ')}`);
  if (r.unmatchedTelegram.length) console.log(`Telegram copies with no original of that name (not used): ${r.unmatchedTelegram.join(', ')}`);
  console.log('Record the crop fraction and the transforms.csv SHA-256 in the decisions log; publish the folder with the test images (T42).');
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
}
