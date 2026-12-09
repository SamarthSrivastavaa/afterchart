/**
 * T08: save raw Cloud Vision OCR JSON for DEV captures only, as test fixtures.
 *
 * Usage (repo root, credentials path in the environment, never in the repo):
 *   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\path\outside\repo\vision.json'
 *   npx tsx scripts/ocr-dev.ts benchmark/dev
 *
 * Writes to backend/test/fixtures/ocr/:
 *   <image>.pass1.json            raw response for the whole image
 *   <image>.pass2.json            { header_box, crop_box, scale, raw } for the header crop, when a
 *                                 registered source parser recognises the screenshot
 *   <image>.labels.template.json  hand-label skeleton (only when no labels file exists):
 *                                 fill it in from the screenshot and save it as
 *                                 <image>.labels.json (backend/test/fixture-check.ts)
 * Re-run after a source parser is added, so pass 2 is recorded. Check each file for private
 * text (wallet balances) before committing it.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVision, HEADER_SCALE, imageCropper, loadServiceAccount, OcrUnavailableError } from '../backend/src/ocr.ts';
import { detectSource } from '../backend/src/sources/index.ts';

/**
 * Hand labels (backend/test/fixture-check.ts): source id, ticker and quote as shown; each
 * number as { "printed": "$0.0₄5123", "value": "0.000005123" } (value typed by hand as a
 * plain decimal, in USD or percentage points) or null if not printed; pair and token
 * address fragments as printed (never wallet or transaction fragments).
 */
const LABELS_TEMPLATE = {
  source: null,
  ticker: null,
  quote: null,
  price_usd: null,
  market_cap_usd: null,
  change_m5: null,
  change_h1: null,
  change_h6: null,
  change_h24: null,
  fragments: [],
};

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const arg = process.argv[2] ?? fail('usage: npx tsx scripts/ocr-dev.ts benchmark/dev');
const devDir = fileURLToPath(new URL('../benchmark/dev/', import.meta.url));
if (!existsSync(arg)) fail(`No such folder: ${arg}`);
// Real paths, so a link inside benchmark/dev cannot lead to test material.
const target = realpathSync(resolve(arg));
const rel = relative(realpathSync(devDir), target);
if (rel.startsWith('..') || isAbsolute(rel)) fail('Only benchmark/dev (and its subfolders) before the freeze.');
const credentials = process.env.GOOGLE_APPLICATION_CREDENTIALS || fail('Set GOOGLE_APPLICATION_CREDENTIALS to the service-account file (outside the repo).');

const vision = createVision({ serviceAccount: loadServiceAccount(credentials) });
const outDir = fileURLToPath(new URL('../backend/test/fixtures/ocr/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const files = readdirSync(target).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
if (files.length === 0) fail(`No images in ${target}`);
let failed = 0;
for (const f of files) {
  try {
    const image = new Uint8Array(readFileSync(join(target, f)));
    const { result, raw } = await vision.annotateRaw(image);
    writeFileSync(join(outDir, `${f}.pass1.json`), `${JSON.stringify(raw, null, 2)}\n`);
    // A new pass 1 never pairs with an old pass 2.
    rmSync(join(outDir, `${f}.pass2.json`), { force: true });
    const parser = detectSource(result);
    const header = parser?.headerBox(result) ?? null;
    let pass2 = 'no source parser recognised it';
    if (parser && header) {
      // As in production, a crop or pass-2 failure is recorded as a status, not an image failure.
      // A crop this image cannot have (production's crop_unavailable) is recorded, so the
      // fixture check parses it as production would: with no pass 2. Other failures are
      // transient and leave no file (re-run).
      const unavailable = () => {
        writeFileSync(join(outDir, `${f}.pass2.json`), `${JSON.stringify({ header_box: header, status: 'crop_unavailable' }, null, 2)}\n`);
        pass2 = `${parser.id}, crop unavailable (recorded)`;
      };
      let crop: { bytes: Uint8Array; box: typeof header } | null = null;
      try {
        crop = await imageCropper.cropAndScale(image, header, HEADER_SCALE);
      } catch {
        unavailable();
      }
      if (crop) {
        try {
          const p2 = await vision.annotateRaw(crop.bytes);
          writeFileSync(join(outDir, `${f}.pass2.json`), `${JSON.stringify({ header_box: header, crop_box: crop.box, scale: HEADER_SCALE, raw: p2.raw }, null, 2)}\n`);
          pass2 = `${parser.id}, header crop read`;
        } catch (e) {
          if (e instanceof OcrUnavailableError && (e.code === 'too_large' || e.code === 'bad_image')) unavailable();
          else pass2 = `${parser.id}, pass 2 failed (${e instanceof Error && 'code' in e ? String((e as { code: unknown }).code) : 'error'}): re-run`;
        }
      }
    } else if (parser) pass2 = `${parser.id}, no header found`;
    if (!existsSync(join(outDir, `${f}.labels.json`))) {
      writeFileSync(join(outDir, `${f}.labels.template.json`), `${JSON.stringify(LABELS_TEMPLATE, null, 2)}\n`);
    }
    console.log(`${f}: ${result.words.length} words; pass 2: ${pass2}`);
  } catch (e) {
    failed++;
    console.log(`${f}: ${e instanceof Error ? e.message : 'failed'}`);
  }
}
console.log(`\n${files.length - failed} of ${files.length} images read. Fixtures in backend/test/fixtures/ocr/.`);
process.exitCode = failed ? 1 : 0;
