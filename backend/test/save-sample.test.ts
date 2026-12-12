import { describe, expect, it } from 'vitest';
import { addSampleEntry, checkSavable } from '../../scripts/save-sample.ts';

const EMPTY = `import { loadSamples, type SampleSource } from '../logic/samples'

export const SAMPLE_SOURCES: SampleSource[] = []

export const SAMPLES = loadSamples(SAMPLE_SOURCES)
`;

describe('addSampleEntry', () => {
  it('fills an empty list with literal require() calls, as Metro needs', () => {
    const out = addSampleEntry(EMPTY, { key: 'dated', ext: 'png', mime: 'image/png' });
    expect(out).toContain("json: require('../../assets/samples/dated.json')");
    expect(out).toContain("image: require('../../assets/samples/dated.png')");
    expect(out).toContain("imageType: 'image/png'");
    expect(out).not.toContain('SAMPLE_SOURCES: SampleSource[] = []');
    expect(out).toContain('export const SAMPLES = loadSamples(SAMPLE_SOURCES)');
  });

  it('appends after existing entries, in order, and replaces an entry with the same key', () => {
    const one = addSampleEntry(EMPTY, { key: 'a', ext: 'png', mime: 'image/png' });
    const two = addSampleEntry(one, { key: 'b', ext: 'jpg', mime: 'image/jpeg' });
    expect(two.indexOf("samples/a.json")).toBeLessThan(two.indexOf("samples/b.json"));
    const again = addSampleEntry(two, { key: 'a', ext: 'webp', mime: 'image/webp' });
    expect(again.match(/samples\/a\.json/g)).toHaveLength(1);
    expect(again).toContain("samples/a.webp");
    expect(again).not.toContain("samples/a.png");
    expect(again).toContain("samples/b.jpg");
  });

  it('refuses a file whose list it cannot find, and keys that are not plain names', () => {
    expect(() => addSampleEntry('export const X = 1', { key: 'a', ext: 'png', mime: 'image/png' })).toThrow(/SAMPLE_SOURCES/);
    expect(() => addSampleEntry(EMPTY, { key: '../evil', ext: 'png', mime: 'image/png' })).toThrow(/key/);
  });
});

describe('checkSavable', () => {
  const ok = { id: 'x', state: 'DATED', reason: null, analysis_time: '2026-12-13T10:00:00.000Z' };
  it('accepts a real answer, including CAN\'T DATE for a real reason', () => {
    expect(checkSavable(ok)).toBeNull();
    expect(checkSavable({ ...ok, state: 'CANT_DATE', reason: 'no_match' })).toBeNull();
  });
  it('refuses a result that is only a failure of the service, and anything unreadable', () => {
    expect(checkSavable({ ...ok, state: 'CANT_DATE', reason: 'data_timeout' })).toMatch(/data_timeout/);
    expect(checkSavable({ ...ok, state: 'CANT_DATE', reason: 'data_unavailable' })).toMatch(/data_unavailable/);
    expect(checkSavable({ ...ok, state: 'MAYBE' })).toMatch(/state/);
    expect(checkSavable(null)).toMatch(/not a result/);
  });
});
