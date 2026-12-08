import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  findCandidates,
  fragmentMatches,
  isFullAddress,
  isInformative,
  normSymbol,
  parseSearch,
  selectCandidates,
  type SearchPool,
} from '../src/candidates.ts';
import { CheckBudget, createCoinGecko } from '../src/coingecko.ts';
import { fakeFetch, manualClock, memDb } from './helpers.ts';

/** Real `onchain/search/pools?query=Blip` response saved by the T02 probe (Dec 8). */
const blip = JSON.parse(readFileSync(new URL('./fixtures/search-blip.json', import.meta.url), 'utf8')) as {
  data: Array<{ id: string; attributes: { address: string } }>;
  included: unknown[];
};
const { pools } = parseSearch(blip);
const MAIN = '2V1VcRwbu9qpdfApnZ8iMwX8dTjZJK8eRy55jR5Upump';
const POOL = '2SsqUyn6b56CVFYPuntD7Yjz9XMZVVjEq6CFySjof46c';
const ends = (prefix: string, suffix: string) => ({ kind: 'ends' as const, prefix, suffix });

describe('parseSearch', () => {
  it('reads every pool with its base and quote tokens, symbol and DEX', () => {
    expect(pools).toHaveLength(20);
    expect(pools[0]).toMatchObject({ pool: POOL, baseToken: MAIN, baseSymbol: 'Blip', quoteSymbol: 'WBTC', dex: 'pumpswap' });
    expect(pools[0]!.reserveUsd).toBeCloseTo(40933.7016);
  });

  it('records unreadable and non-Solana rows instead of dropping them silently, and counts raw rows', () => {
    const broken = structuredClone(blip);
    broken.data[1] = { ...broken.data[1]!, id: 'eth_abc' };
    (broken.data[2] as unknown as { relationships: null }).relationships = null;
    const r = parseSearch(broken);
    expect(r.rawCount).toBe(20);
    expect(r.pools).toHaveLength(18);
    expect(r.unreadable).toEqual(['eth_abc', blip.data[2]!.id]);
  });
});

describe('selectCandidates (B6)', () => {
  it('keeps base-symbol matches only and counts same-ticker and quote-side tokens', () => {
    const r = selectCandidates(pools, 'BLIP', [], 100);
    expect(r.status).toBe('ok');
    expect(r.candidates).toHaveLength(15);
    expect(r.rejected.map((x) => x.reason).sort()).toEqual(['symbol_mismatch', 'symbol_mismatch', 'symbol_mismatch', 'symbol_mismatch', 'ticker_is_quote']);
    expect(r.rejected.find((x) => x.reason === 'ticker_is_quote')).toMatchObject({ baseSymbol: 'BCAT', quoteSymbol: 'Blip' });
    expect(r.sameTickerTokens).toBe(7);
    expect(r.quoteSideTokens).toBe(0); // BCAT/Blip's quote is the main Blip token, already counted
  });

  it('normalises printed tickers: $, case, NFKC, format characters', () => {
    for (const t of ['$Blip', ' blip ', 'ＢＬＩＰ', 'Bl​ip']) {
      expect(normSymbol(t)).toBe('blip');
      expect(selectCandidates(pools, t, [ends('2Ssq', 'f46c')], 5).status).toBe('ok');
    }
  });

  it("CAN'T DATE too_many_tokens above 5 pools without a fragment, keeping the survivors as evidence", () => {
    const r = selectCandidates(pools, 'Blip', [], 5);
    expect(r).toMatchObject({ status: 'cant_date', reason: 'too_many_tokens' });
    expect(r.candidates).toHaveLength(15);
  });

  it('the cap boundary: 5 pools evaluate, 6 do not', () => {
    const six = pools.filter((p) => p.baseToken === MAIN).slice(0, 6);
    expect(selectCandidates(six.slice(0, 5), 'Blip', [], 5).status).toBe('ok');
    expect(selectCandidates(six, 'Blip', [], 5)).toMatchObject({ status: 'cant_date', reason: 'too_many_pools' });
  });

  it('a pool-address fragment narrows to that pool; token = base token', () => {
    const r = selectCandidates(pools, 'Blip', [ends('2Ssq', 'f46c')], 5);
    expect(r.status).toBe('ok');
    expect(r.candidates.map((c) => [c.pool, c.token])).toEqual([[POOL, MAIN]]);
  });

  it("a token-address fragment keeps the token's 9 pools: too_many_pools, survivors kept", () => {
    const r = selectCandidates(pools, 'Blip', [ends('2V1V', 'pump')], 5);
    expect(r).toMatchObject({ status: 'cant_date', reason: 'too_many_pools' });
    expect(r.candidates).toHaveLength(9);
    expect(new Set(r.candidates.map((c) => c.token))).toEqual(new Set([MAIN]));
  });

  it('every visible fragment must match: pool + token → ok; one unrelated → address_not_found', () => {
    expect(selectCandidates(pools, 'Blip', [ends('2Ssq', 'f46c'), ends('2V1V', 'pump')], 5).status).toBe('ok');
    const r = selectCandidates(pools, 'Blip', [ends('2Ssq', 'f46c'), ends('9xyz', 'abcd')], 5);
    expect(r).toMatchObject({ status: 'cant_date', reason: 'address_not_found' });
    expect(r.rejected.filter((x) => x.reason === 'fragment_mismatch')).toHaveLength(15);
  });

  it('ignores fragments too short to be evidence', () => {
    const r = selectCandidates(pools, 'Blip', [ends('2S', 'c')], 100);
    expect(r.ignoredFragments).toHaveLength(1);
    expect(r.candidates).toHaveLength(15);
    expect(isInformative(ends('2Ss', 'f46'))).toBe(true);
    expect(isInformative(ends('0OIl', 'xx'))).toBe(false); // not base58
  });

  it("no_pools_for_ticker when no base symbol matches", () => {
    expect(selectCandidates(pools, 'NOPE', [], 5)).toMatchObject({ status: 'cant_date', reason: 'no_pools_for_ticker' });
  });

  it('a truncated search without a fragment is too_many_tokens; with a fragment the filter decides', () => {
    const few = pools.slice(0, 2);
    expect(selectCandidates(few, 'Blip', [], 5, { searchTruncated: true })).toMatchObject({ reason: 'too_many_tokens' });
    expect(selectCandidates(few, 'Blip', [ends('2Ssq', 'f46c')], 5, { searchTruncated: true }).status).toBe('ok');
  });

  it('property: candidates are input pools of the ticker that match every fragment, token = base token', () => {
    fc.assert(
      fc.property(fc.subarray(pools), fc.constantFrom('Blip', 'BLIPS', 'mɔ'), fc.boolean(), (sub, ticker, withFrag) => {
        const frags = withFrag ? [ends('2V1V', 'pump')] : [];
        const r = selectCandidates(sub as SearchPool[], ticker, frags, 100);
        return r.candidates.every(
          (c) => sub.some((p) => p.pool === c.pool) && normSymbol(c.baseSymbol) === normSymbol(ticker) && c.token === c.baseToken && frags.every((f) => fragmentMatches(c.pool, f) || fragmentMatches(c.baseToken, f)),
        ) && r.candidates.length + r.rejected.length === new Set(sub.map((p) => p.pool)).size;
      }),
    );
  });
});

describe('fragments', () => {
  it('match at both ends only, case-sensitively', () => {
    expect(fragmentMatches('7xKXabcdefgAsU', ends('7xKX', 'gAsU'))).toBe(true);
    expect(fragmentMatches('7xKXabcdefgAsV', ends('7xKX', 'gAsU'))).toBe(false);
    expect(fragmentMatches('7xkXabcdefgAsU', ends('7xKX', 'gAsU'))).toBe(false);
    expect(fragmentMatches('7xKgAsU', ends('7xKX', 'XgAsU'))).toBe(false); // overlapping ends
  });

  it('a prefix-only fragment matches by prefix; a full address exactly', () => {
    expect(fragmentMatches(MAIN, ends('2V1VcR', ''))).toBe(true);
    expect(fragmentMatches(MAIN, { kind: 'full', address: MAIN })).toBe(true);
    expect(fragmentMatches(MAIN, { kind: 'full', address: MAIN.slice(0, -1) })).toBe(false);
    expect(isFullAddress(MAIN)).toBe(true);
    expect(isFullAddress('2V1V…pump')).toBe(false);
  });
});

describe('findCandidates', () => {
  const empty = { data: [], included: [] };
  function cgWith(route: (q: string, page: string) => { status: number; body?: unknown }) {
    const clock = manualClock();
    const ff = fakeFetch((u) => route(u.searchParams.get('query')!, u.searchParams.get('page')!));
    return { ff, cg: createCoinGecko({ apiKey: 'k', baseUrl: 'https://cg.test/api/v3', db: memDb(), fetch: ff.fetch, now: clock.now, sleep: clock.sleep }) };
  }

  it('fetches page 2 when page 1 has 20 raw rows, even if some are unreadable, and merges it', async () => {
    const broken = structuredClone(blip);
    (broken.data[0] as unknown as { relationships: null }).relationships = null; // the true pool's row on page 1 is unreadable
    const page2 = { data: [blip.data[0]], included: blip.included };
    const { ff, cg } = cgWith((_q, page) => ({ status: 200, body: page === '1' ? broken : page2 }));
    const r = await findCandidates(cg, { ticker: '$Blip', fragments: [ends('2Ssq', 'f46c')] }, new CheckBudget(60), 5);
    expect(ff.requests.map((x) => x.url.searchParams.get('page'))).toEqual(['1', '2']);
    expect(ff.requests[0]!.url.searchParams.get('query')).toBe('blip');
    expect(ff.requests[0]!.url.searchParams.get('network')).toBe('solana');
    expect(r.status).toBe('ok');
    expect(r.candidates.map((c) => c.pool)).toEqual([POOL]);
    expect(r.unreadable).toHaveLength(1);
    expect(r.searchTruncated).toBe(false);
  });

  it('marks a search with two full pages as truncated', async () => {
    const { cg } = cgWith(() => ({ status: 200, body: blip }));
    const r = await findCandidates(cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(60), 100);
    expect(r.searchTruncated).toBe(true);
    expect(r.reason).toBe('too_many_tokens');
  });

  it('falls back to a search by the full address after no_pools_for_ticker or address_not_found only', async () => {
    const full = { kind: 'full' as const, address: MAIN };
    const a = cgWith((q) => ({ status: 200, body: q === MAIN ? blip : empty }));
    const r = await findCandidates(a.cg, { ticker: 'Blip', fragments: [full] }, new CheckBudget(60), 20);
    expect(r.status).toBe('ok');
    expect(r.queries).toEqual(['blip', MAIN]);
    expect(r.candidates.every((c) => c.token === MAIN)).toBe(true);

    const b = cgWith(() => ({ status: 200, body: empty }));
    await findCandidates(b.cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(60), 5); // no full address
    expect(b.ff.requests).toHaveLength(1);

    const c = cgWith(() => ({ status: 200, body: { data: blip.data.slice(0, 5), included: blip.included } }));
    await findCandidates(c.cg, { ticker: 'Blip', fragments: [{ kind: 'full', address: POOL }] }, new CheckBudget(60), 5);
    expect(c.ff.requests).toHaveLength(1); // ticker search already found it
  });

  it('maps budget, HTTP and parse failures to reason codes, keeping the queries', async () => {
    const ok = cgWith(() => ({ status: 200, body: blip }));
    const r1 = await findCandidates(ok.cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(1), 5);
    expect(r1).toMatchObject({ status: 'cant_date', reason: 'search_budget_exceeded', queries: ['blip'] });
    const down = cgWith(() => ({ status: 500 }));
    expect((await findCandidates(down.cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(60), 5)).reason).toBe('data_unavailable');
    const junk = cgWith(() => ({ status: 200, body: '<html>' }));
    expect((await findCandidates(junk.cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(60), 5)).reason).toBe('data_unavailable');
  });

  it("CAN'T DATE no_ticker without calling CoinGecko", async () => {
    const { ff, cg } = cgWith(() => ({ status: 200, body: blip }));
    for (const t of [null, ' ', '$']) expect((await findCandidates(cg, { ticker: t, fragments: [] }, new CheckBudget(60), 5)).reason).toBe('no_ticker');
    expect(ff.requests).toHaveLength(0);
  });
});
