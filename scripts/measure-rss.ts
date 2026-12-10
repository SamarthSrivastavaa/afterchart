/**
 * Peak RSS of whole checks (T07 deploy sizing, DEPLOY.md "Memory"). Usage (repo root):
 *   npx tsx scripts/measure-rss.ts benchmark/dev/survey [rounds]
 * Dev images only. No network: CoinGecko is the synthetic test market.
 */
// Peak RSS of real checks: real tesseract OCR on the survey screenshots, then matching + AFTER on the synthetic market.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const B = new URL('../backend/', import.meta.url).href;
const mb = (b: number) => (b / 1048576).toFixed(0);
let peak = 0;
const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 10);
const snap = (label: string) => { const m = process.memoryUsage(); peak = Math.max(peak, m.rss); console.log(`${label}: rss ${mb(m.rss)} MB, heap ${mb(m.heapUsed)} MB, external ${mb(m.external)} MB, sampled peak ${mb(peak)} MB, maxRSS ${mb(process.resourceUsage().maxRSS * 1024)} MB`); };
const { createTesseractOcr, tesseractRecognizer, imageCropper } = await import(B + 'src/ocr.ts');
const { createApp } = await import(B + 'src/server.ts');
const { createCoinGecko } = await import(B + 'src/coingecko.ts');
const { loadMethodConfig } = await import(B + 'src/config.ts');
const { parsePrinted } = await import(B + 'src/intervals.ts');
const { ABSENT_NUMBER, ABSENT_TEXT } = await import(B + 'src/sources/types.ts');
const { GMGN } = await import(B + 'src/sources/gmgn.ts');
const { makeParser } = await import(B + 'src/sources/parser.ts');
const { fakeFetch, manualClock, memDb } = await import(B + 'test/helpers.ts');
const { cgRoute, market, SPIKE } = await import(B + 'test/market.ts');
snap('after imports');
const gm = makeParser(GMGN);
const f = (raw: string, kind: 'level' | 'change') => { const p = parsePrinted(raw, { kind })!; return { raw, value: p.value, interval: p.interval, decimals: p.decimals, notation: p.notation, box: null, pass_agreement: 'agree', status: 'read' }; };
// Real OCR and the GMGN header box; the extraction is fixed to the synthetic market's spike so matching and AFTER run in full.
const parser = { id: 'rss', anchors: [], detect: () => true, headerBox: (p: any) => gm.headerBox(p) ?? { x0: 0, y0: 0, x1: p.width ?? 1000, y1: 400 },
  parse: () => ({ source: { id: 'rss', anchors_found: [] }, ticker: { raw: 'TEST', value: 'TEST', box: null, status: 'read' }, quote_symbol: ABSENT_TEXT, address_fragments: [],
    price_usd: f('$2.000', 'level'), market_cap_usd: ABSENT_NUMBER, change_m5: f('+100.0%', 'change'), change_h1: f('+100.0%', 'change'), change_h6: ABSENT_NUMBER, change_h24: ABSENT_NUMBER }) };
const ocr = createTesseractOcr({ recognizer: tesseractRecognizer(), now: () => Date.UTC(2026, 11, 8) });
const dir = process.argv[2];
if (!dir || !/benchmark[\\/]dev/.test(resolve(dir))) throw new Error('usage: npx tsx scripts/measure-rss.ts benchmark/dev/<folder> [rounds] (dev images only)');
const files = readdirSync(dir).filter((n) => /\.(png|jpe?g|webp)$/i.test(n));
const method = loadMethodConfig();
const rounds = Number(process.argv[3] ?? 3);
for (let round = 0; round < rounds; round++) {
  for (const name of files) {
    const clock = manualClock(Date.UTC(2026, 11, 8));
    const db = memDb();
    const ff = fakeFetch(cgRoute(market([SPIKE])));
    const cg = createCoinGecko({ apiKey: 'k', baseUrl: 'https://cg.test/api/v3', db, fetch: ff.fetch, now: clock.now, sleep: clock.sleep });
    const app = createApp({ commit: 'c', methodTag: 'm', method, db, dbPath: ':memory:', cg, now: clock.now, solana: null,
      check: { vision: ocr, cropper: imageCropper, parsers: [parser], method: { ...method.config, epsilon_level: 0.001 }, creditFloor: 0, newId: () => 'x' } });
    const fd = new FormData();
    fd.append('image', new File([readFileSync(join(dir, name))], 'a.png', { type: 'image/png' }));
    const t0 = Date.now();
    const res = await app.request('/v1/checks', { method: 'POST', body: fd });
    const body = (await res.json()) as any;
    console.log(`round ${round} ${name}: ${res.status} ${body.state ?? body.error} ${body.reason ?? ''} ${Date.now() - t0} ms`);
  }
  snap(`after round ${round}`);
}
clearInterval(timer);
snap('end');
process.exit(0);
