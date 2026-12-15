import { describe, expect, it } from 'vitest';
import { ANDROID_APPS, assetLinks, formatFingerprint } from '../src/assetlinks.ts';
import { createCoinGecko } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { unavailableCropper } from '../src/ocr.ts';
import { createApp } from '../src/server.ts';
import { fakeFetch, manualClock, memDb } from './helpers.ts';

const DEV_HEX = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c';
const DEV_COLON = 'FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C';

describe('formatFingerprint', () => {
  it('turns apksigner hex into the colon-separated upper-case form Digital Asset Links uses', () => {
    expect(formatFingerprint(DEV_HEX)).toBe(DEV_COLON);
  });
  it('accepts the keytool form unchanged', () => {
    expect(formatFingerprint(DEV_COLON.toLowerCase())).toBe(DEV_COLON);
  });
  it('refuses anything that is not a SHA-256 digest', () => {
    expect(() => formatFingerprint(DEV_HEX.slice(2))).toThrow();
    expect(() => formatFingerprint(`${DEV_HEX.slice(1)}g`)).toThrow();
    expect(() => formatFingerprint('')).toThrow();
  });
});

describe('assetLinks', () => {
  it('lists each app as an android_app statement with its package and certificate', () => {
    const s = assetLinks([{ packageName: 'com.example.a', sha256: DEV_HEX }]);
    expect(s).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
        target: { namespace: 'android_app', package_name: 'com.example.a', sha256_cert_fingerprints: [DEV_COLON] },
      },
    ]);
  });
  it('refuses a malformed package name', () => {
    expect(() => assetLinks([{ packageName: 'not a package', sha256: DEV_HEX }])).toThrow();
  });
});

describe('ANDROID_APPS', () => {
  it('vouches for the dev build used to record the demo (MWA identity verification)', () => {
    expect(ANDROID_APPS).toContainEqual({ packageName: 'com.anonymous.app', sha256: DEV_HEX });
  });
  it('vouches for the release build (com.afterchart.app, release certificate)', () => {
    const release = ANDROID_APPS.filter((a) => a.packageName === 'com.afterchart.app');
    expect(release.map((a) => formatFingerprint(a.sha256))).toEqual([
      '96:22:B8:43:03:D2:CF:B4:90:D2:45:51:A2:40:E7:06:DA:6E:9A:CD:22:AE:E1:E0:34:23:0E:8D:BE:E0:52:D5',
    ]);
  });
  it('every entry is valid', () => {
    expect(() => assetLinks(ANDROID_APPS)).not.toThrow();
  });
});

describe('GET /.well-known/assetlinks.json', () => {
  it('serves the statements as JSON with no outside calls', async () => {
    const clock = manualClock();
    const db = memDb();
    const ff = fakeFetch(() => ({ status: 500 }));
    const cg = createCoinGecko({ apiKey: 'k', baseUrl: 'https://cg.test/api/v3', db, fetch: ff.fetch, now: clock.now, sleep: clock.sleep });
    const method = loadMethodConfig();
    const check = { vision: null, cropper: unavailableCropper, parsers: [], method: method.config, methodVersion: 'test', creditFloor: 50_000 };
    const a = createApp({ commit: 'abc', methodTag: 'dev', method, db, dbPath: ':memory:', cg, now: clock.now, check, solana: null });
    const res = await a.request('/.well-known/assetlinks.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await res.json()).toEqual(assetLinks(ANDROID_APPS));
    expect(ff.requests).toHaveLength(0);
  });
});
