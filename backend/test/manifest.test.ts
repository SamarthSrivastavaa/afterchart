import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MANIFEST_COLUMNS, parseCsv, parseIsoUtc, parseManifest, tStarSeconds } from '../../benchmark/runner/manifest.ts';

const header = MANIFEST_COLUMNS.join(',');

describe('manifest', () => {
  it('the committed template has exactly the D2 columns', () => {
    const t = readFileSync(new URL('../../benchmark/manifest_template.csv', import.meta.url), 'utf8');
    expect(parseCsv(t)[0]).toEqual([...MANIFEST_COLUMNS]);
  });

  it('parses quoted fields with commas, quotes and CRLF', () => {
    expect(parseCsv('a,"b,c","d ""e"""\r\n1,2,3\n')).toEqual([
      ['a', 'b,c', 'd "e"'],
      ['1', '2', '3'],
    ]);
    expect(() => parseCsv('"open')).toThrow(/unterminated/);
  });

  it('reads rows and refuses a wrong header or field count', () => {
    const row = '2026-12-08-S1-01,Screenshot_x.png,abc,2026-12-08T16:45:30Z,src,solana,POOL,TOKEN,2026-12-08-S1,0.4,dev,fresh,"trending, #1"';
    const [r] = parseManifest(`${header}\n${row}\n`);
    expect(r).toMatchObject({ capture_id: '2026-12-08-S1-01', pool_address: 'POOL', notes: 'trending, #1' });
    expect(tStarSeconds(r!)).toBe(Date.UTC(2026, 11, 8, 16, 45, 30) / 1000);
    expect(() => parseManifest('a,b\n')).toThrow(/header/);
    expect(() => parseManifest(`${header}\n1,2\n`)).toThrow(/fields/);
  });

  it('t_star_utc must be ISO 8601 UTC to the second', () => {
    const [r] = parseManifest(`${header}\nid,f,h,2026-12-08 16:45,s,solana,P,T,S,0,dev,fresh,\n`);
    expect(() => tStarSeconds(r!)).toThrow(/t_star_utc/);
  });
});

describe('parseIsoUtc', () => {
  it('accepts only real UTC instants to the second', () => {
    expect(parseIsoUtc('2026-12-08T16:45:30Z')).toBe(Date.UTC(2026, 11, 8, 16, 45, 30) / 1000);
    for (const bad of ['2026-12-08T16:45:30', '2026-02-30T00:00:00Z', '2026-12-08T25:00:00Z', '2026-12-08T16:45:30.5Z', '2026-12-08 16:45:30Z', '']) {
      expect(parseIsoUtc(bad)).toBeNull();
    }
  });

  it('whitespace-only lines are blank', () => {
    expect(parseCsv('a,b\n   \n1,2\n')).toEqual([['a', 'b'], ['1', '2']]);
  });
});
