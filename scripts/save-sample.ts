/**
 * T25: turn a real check on the deployed backend into one of the app's three samples.
 *
 * Usage (repo root):
 *   npx tsx scripts/save-sample.ts <API base URL> <check id> <screenshot file> <key>
 * e.g. npx tsx scripts/save-sample.ts https://afterchart.onrender.com 3f2a… C:\shots\a.png dated
 *
 * It saves the backend's JSON for that check unchanged as app/assets/samples/<key>.json, copies the
 * screenshot beside it, and adds the require() entry to app/src/samples/index.ts. Nothing is edited or
 * invented; a result that is only a service failure (data_timeout, data_unavailable) is refused.
 * Get the check id by sending the screenshot once: curl.exe -F "image=@shot.png" <API>/v1/checks  (the JSON has "id").
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const SERVICE_FAILURES = new Set(['data_timeout', 'data_unavailable']);

/** null when the result may be saved as a sample, otherwise the reason it may not. */
export function checkSavable(r: unknown): string | null {
  if (!r || typeof r !== 'object') return 'not a result';
  const o = r as Record<string, unknown>;
  if (o.state !== 'DATED' && o.state !== 'SEVERAL' && o.state !== 'CANT_DATE') return `unknown state ${String(o.state)}`;
  if (typeof o.reason === 'string' && SERVICE_FAILURES.has(o.reason)) return `reason ${o.reason} is a service failure, not an answer`;
  if (typeof o.analysis_time !== 'string') return 'no analysis_time';
  return null;
}

export interface SampleEntry {
  key: string;
  ext: string;
  mime: string;
}

/** Add (or replace by key) one require() entry in the SAMPLE_SOURCES list of app/src/samples/index.ts. */
export function addSampleEntry(source: string, e: SampleEntry): string {
  if (!/^[a-z0-9-]+$/.test(e.key)) throw new Error('key must be lowercase letters, digits and dashes');
  const m = /export const SAMPLE_SOURCES: SampleSource\[\] = \[([\s\S]*?)\n?\]\n/.exec(source);
  if (!m) throw new Error('SAMPLE_SOURCES list not found in app/src/samples/index.ts');
  const entries = [...m[1]!.matchAll(/\{\s*key: '([^']+)',[\s\S]*?\},?(?=\s*(?:\{|$))/g)].map((x) => ({ key: x[1]!, text: x[0].replace(/,$/, '') }));
  const text = `{
    key: '${e.key}',
    json: require('../../assets/samples/${e.key}.json'),
    image: require('../../assets/samples/${e.key}.${e.ext}'),
    imageType: '${e.mime}',
  }`;
  const at = entries.findIndex((x) => x.key === e.key);
  if (at >= 0) entries[at] = { key: e.key, text };
  else entries.push({ key: e.key, text });
  const body = entries.map((x) => `  ${x.text.replace(/\n {4}/g, '\n    ').replace(/\n\s*\}$/, '\n  }')}`).join(',\n');
  return source.replace(m[0], `export const SAMPLE_SOURCES: SampleSource[] = [\n${body},\n]\n`);
}

async function main(): Promise<void> {
  const [api, id, shot, key] = process.argv.slice(2);
  if (!api || !id || !shot || !key) throw new Error('usage: npx tsx scripts/save-sample.ts <API base URL> <check id> <screenshot file> <key>');
  const ext = extname(shot).slice(1).toLowerCase();
  const mime = MIME[ext];
  if (!mime) throw new Error('the screenshot must be .png, .jpg or .webp');
  const res = await fetch(`${api.replace(/\/+$/, '')}/v1/checks/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`the backend answered ${res.status} for that check id`);
  const text = await res.text();
  const refusal = checkSavable(JSON.parse(text));
  if (refusal) throw new Error(`not saved: ${refusal}`);
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  const normExt = ext === 'jpeg' ? 'jpg' : ext;
  writeFileSync(resolve(root, 'app/assets/samples', `${key}.json`), text);
  copyFileSync(shot, resolve(root, 'app/assets/samples', `${key}.${normExt}`));
  const indexPath = resolve(root, 'app/src/samples/index.ts');
  writeFileSync(indexPath, addSampleEntry(readFileSync(indexPath, 'utf8'), { key, ext: normExt, mime }));
  console.log(`saved sample "${key}" (${JSON.parse(text).state}). Check that the screenshot shows nothing private.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
