/**
 * T09 acceptance on recorded dev captures: "every parsed value equals the hand label or is
 * null. Zero wrong values allowed; nulls allowed."
 *
 * Fixtures (dev captures only, from `npx tsx scripts/ocr-dev.ts benchmark/dev`), in
 * test/fixtures/ocr/:
 *   <image>.pass1.json   the pass-1 OcrResult (tesseract.js) for the whole image
 *   <image>.pass2.json   { header_box, crop_box, scale, result }: the header crop's OcrResult, or
 *                        { header_box, status: 'crop_unavailable' } when this image cannot have the crop
 *   <image>.labels.json  hand labels typed from the screenshot (LabelsSchema in fixture-check.ts:
 *                        each number as { printed, value } with the value as a plain decimal)
 * A capture without a labels file is not checked. Until T03/T08 produce real fixtures this
 * file has nothing to check and says so (skipped).
 */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SPECS } from '../src/sources/index.ts';
import { checkCase, loadFixtures, readCount } from './fixture-check.ts';

const cases = loadFixtures(fileURLToPath(new URL('./fixtures/ocr', import.meta.url)));

describe('recorded dev fixtures: zero wrong values (T09)', () => {
  if (cases.length === 0) it.skip('no labelled recorded fixtures yet (needs T03 survey, T08 OCR and hand labels)', () => {});

  for (const c of cases) {
    it(`${c.name} (${readCount(c, SPECS)} numbers read)`, () => {
      const { problems, warnings } = checkCase(c, SPECS);
      for (const w of warnings) console.warn(`${c.name}: ${w}`);
      expect(problems).toEqual([]);
    });
  }
});
