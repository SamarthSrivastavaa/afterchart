/**
 * T08: save raw Cloud Vision OCR JSON for DEV captures only, as test fixtures.
 *
 * Usage (repo root, credentials path in the environment, never in the repo):
 *   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\path\outside\repo\vision.json'
 *   npx tsx scripts/ocr-dev.ts benchmark/dev
 *
 * Writes backend/test/fixtures/ocr/<image name>.pass1.json (pass 2 needs a source parser to
 * choose the header, so it is captured once T09 exists). Check each file for private text
 * (wallet balances) before committing it.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVision, loadServiceAccount } from '../backend/src/ocr.ts';

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

const arg = process.argv[2] ?? fail('usage: npx tsx scripts/ocr-dev.ts benchmark/dev');
const devDir = fileURLToPath(new URL('../benchmark/dev/', import.meta.url));
const target = resolve(arg);
const rel = relative(devDir, target);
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
    const { result, raw } = await vision.annotateRaw(new Uint8Array(readFileSync(join(target, f))));
    writeFileSync(join(outDir, `${f}.pass1.json`), `${JSON.stringify(raw, null, 2)}\n`);
    console.log(`${f}: ${result.words.length} words`);
  } catch (e) {
    failed++;
    console.log(`${f}: ${e instanceof Error ? e.message : 'failed'}`);
  }
}
console.log(`\n${files.length - failed} of ${files.length} images read. Fixtures in backend/test/fixtures/ocr/.`);
process.exitCode = failed ? 1 : 0;
