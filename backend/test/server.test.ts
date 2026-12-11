import { describe, expect, it } from 'vitest';
import { createCoinGecko } from '../src/coingecko.ts';
import { commitOf, loadEnv, loadMethodConfig, methodVersion } from '../src/config.ts';
import { unavailableCropper } from '../src/ocr.ts';
import { createApp } from '../src/server.ts';
import { fakeFetch, manualClock, memDb, type FakeReply } from './helpers.ts';

const KEY = 'cg-secret-7f3a9c';

function app(route: (url: URL, n: number) => FakeReply) {
  const clock = manualClock();
  const db = memDb();
  const ff = fakeFetch(route);
  const cg = createCoinGecko({ apiKey: KEY, baseUrl: 'https://cg.test/api/v3', db, fetch: ff.fetch, now: clock.now, sleep: clock.sleep });
  const method = loadMethodConfig();
  const check = { vision: null, cropper: unavailableCropper, parsers: [], method: method.config, methodVersion: 'test', creditFloor: 50_000 };
  return { ff, db, clock, method, app: createApp({ commit: 'abc123', methodTag: 'method-v1.0.0', method, db, dbPath: ':memory:', cg, now: clock.now, check, solana: null }) };
}

const keyOk = () => ({
  status: 200,
  body: { plan: 'Analyst', rate_limit_request_per_minute: 500, current_remaining_monthly_calls: 499_000 },
});

describe('GET /health', () => {
  it('returns the commit, method version and config hash with no outside calls', async () => {
    const { ff, method, app: a } = app(() => ({ status: 500 }));
    const res = await a.request('/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, string>;
    expect(body.commit).toBe('abc123');
    expect(body.config_sha256).toBe(method.sha256);
    expect(body.method_version).toBe(methodVersion('method-v1.0.0', method.sha256));
    expect(ff.requests).toHaveLength(0);
  });
});

describe('GET /health/deep', () => {
  it('shows the plan, disk write and remaining credits; /key is cached for 5 min', async () => {
    const { ff, clock, app: a } = app(keyOk);
    const res = await a.request('/health/deep');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { coingecko: { plan: string }; disk_write: boolean; credits_remaining: number; credit_floor: number; credits_ok: boolean };
    expect(body.coingecko.plan).toBe('Analyst');
    expect(body.disk_write).toBe(true);
    expect(body.credits_remaining).toBe(499_000);
    expect(body).toMatchObject({ credit_floor: 50_000, credits_ok: true });
    await a.request('/health/deep');
    expect(ff.requests).toHaveLength(1);
    clock.advance(5 * 60_000);
    await a.request('/health/deep');
    expect(ff.requests).toHaveLength(2);
  });

  it('reports 503 when CoinGecko refuses, with a fixed message and no key', async () => {
    const { app: a } = app(() => ({ status: 401, body: `invalid key ${KEY}` }));
    const res = await a.request('/health/deep');
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain(KEY);
    expect(JSON.parse(text).coingecko.error).toBe('http 401');
  });

  it('reports 503 when the disk cannot be written', async () => {
    const { db, app: a } = app(keyOk);
    db.close();
    const res = await a.request('/health/deep');
    expect(res.status).toBe(503);
    expect(((await res.json()) as { disk_write: boolean }).disk_write).toBe(false);
  });

  it('never contains the key on /health either', async () => {
    const { app: a } = app(keyOk);
    expect(await (await a.request('/health')).text()).not.toContain(KEY);
  });
});

describe('config', () => {
  it('rejects a missing CoinGecko key and names only the variable', () => {
    expect(() => loadEnv({})).toThrow(/COINGECKO_API_KEY/);
    expect(() => loadEnv({ COINGECKO_API_KEY: '' })).toThrow(/COINGECKO_API_KEY/);
  });

  it('treats empty values as unset (a copied .env.example starts)', () => {
    const env = loadEnv({ COINGECKO_API_KEY: 'x', SOLANA_MAINNET_RPC_URL: '', GOOGLE_APPLICATION_CREDENTIALS: '', DB_PATH: '' });
    expect(env.SOLANA_MAINNET_RPC_URL).toBeUndefined();
    expect(env.DB_PATH).toBe('data/afterchart.db');
    expect(env.SAMPLE_CHECK_IDS).toEqual([]);
  });

  it('the test-only data timeout flag is refused with a frozen method tag', () => {
    expect(loadEnv({ COINGECKO_API_KEY: 'x', TEST_DATA_TIMEOUT: '1' }).TEST_DATA_TIMEOUT).toBe(true);
    expect(loadEnv({ COINGECKO_API_KEY: 'x' }).TEST_DATA_TIMEOUT).toBe(false);
    expect(() => loadEnv({ COINGECKO_API_KEY: 'x', TEST_DATA_TIMEOUT: 'yes' })).toThrow(/TEST_DATA_TIMEOUT/);
    expect(() => loadEnv({ COINGECKO_API_KEY: 'x', TEST_DATA_TIMEOUT: '1', METHOD_TAG: 'method-v1.0.0' })).toThrow(/TEST_DATA_TIMEOUT/);
  });

  it('reads the sample check ids as a trimmed, ordered list', () => {
    expect(loadEnv({ COINGECKO_API_KEY: 'x', SAMPLE_CHECK_IDS: ' chk-3, chk-1 ,,chk-2 ' }).SAMPLE_CHECK_IDS).toEqual(['chk-3', 'chk-1', 'chk-2']);
  });

  it('refuses a database outside the persistent disk on Render', () => {
    expect(() => loadEnv({ COINGECKO_API_KEY: 'x', RENDER: 'true' })).toThrow(/DB_PATH/);
    expect(loadEnv({ COINGECKO_API_KEY: 'x', RENDER: 'true', DB_PATH: '/var/data/a.db' }).DB_PATH).toBe('/var/data/a.db');
  });

  it('prefers Render’s commit variable', () => {
    expect(commitOf({ RENDER_GIT_COMMIT: 'r', GIT_COMMIT: 'g' })).toBe('r');
    expect(commitOf({})).toBe('dev');
  });

  it('loads method.json with the B6 defaults and a stable hash', () => {
    const a = loadMethodConfig();
    expect(a.config.epsilon_level).toBe(0.01);
    // T14 (Dec 11): τ6h calibrated on dev to 3.1 pp (S1-01 residual 2.47 pp × 1.25); the others stay at the B6 default.
    expect(a.config.tau_pp).toEqual({ m5: 1.0, h1: 1.5, h6: 3.1, h24: 2.0 });
    expect(a.config.w_max_minutes).toBe(120);
    // Builder decision, Dec 10: 30 candidates get the day check, 5 feasible pools go further;
    // the call cap rises by 25 day calls and 3 search pages (60 → 88).
    expect(a.config.max_candidates).toBe(30);
    expect(a.config.max_feasible_pools).toBe(5);
    expect(a.config.max_calls_per_check).toBe(88);
    expect(a.config.max_feasible_hours_per_pool).toBe(12);
    expect(a.config.merge_gap_minutes).toBe(2);
    expect(loadMethodConfig().sha256).toBe(a.sha256);
  });
});
