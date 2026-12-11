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
  SEARCH_PAGE_SIZE,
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

  describe('quote filter, cap of 30, fragment priority (builder decision, Dec 10)', () => {
    it('a quote read by both passes keeps only pools with that quote; others are rejected as quote_mismatch', () => {
      const r = selectCandidates(pools, 'Blip', [], 30, { quote: 'SOL' });
      expect(r.status).toBe('ok');
      expect(r.candidates).toHaveLength(11);
      expect(r.candidates.every((c) => c.quoteSymbol === 'SOL')).toBe(true);
      expect(r.rejected.filter((x) => x.reason === 'quote_mismatch').map((x) => x.quoteSymbol).sort()).toEqual(['USDC', 'USDC', 'USDC', 'WBTC']);
      expect(selectCandidates(pools, 'Blip', [], 30, { quote: ' $sol ' }).candidates).toHaveLength(11); // same normalisation as tickers
      expect(selectCandidates(pools, 'Blip', [], 30, { quote: 'WBTC' }).candidates.map((c) => c.pool)).toEqual([POOL]);
    });

    it('no quote (unread or passes disagree) means no quote filter', () => {
      for (const quote of [null, undefined, '']) expect(selectCandidates(pools, 'Blip', [], 30, { quote }).candidates).toHaveLength(15);
    });

    it("no same-ticker pool with the printed quote is CAN'T DATE no_pools_for_pair", () => {
      const r = selectCandidates(pools, 'Blip', [], 30, { quote: 'BONK' });
      expect(r).toMatchObject({ status: 'cant_date', reason: 'no_pools_for_pair' });
      expect(r.rejected.filter((x) => x.reason === 'quote_mismatch')).toHaveLength(15);
    });

    it('a readable address fragment takes priority: the quote filter is not applied to it', () => {
      const r = selectCandidates(pools, 'Blip', [ends('2Ssq', 'f46c')], 30, { quote: 'SOL' });
      expect(r.status).toBe('ok');
      expect(r.candidates.map((c) => c.pool)).toEqual([POOL]); // a WBTC pool, named by its address
    });

    it('the cap of 30 counts pools after the quote filter: 30 evaluate, 31 do not', () => {
      const many = (n: number, quote: string) =>
        Array.from({ length: n }, (_, i) => ({ ...pools[1]!, pool: `Pool${quote}${i}`, baseToken: `Tok${quote}${i}`, baseSymbol: 'Blip', quoteSymbol: quote }));
      expect(selectCandidates(many(30, 'SOL'), 'Blip', [], 30, { quote: 'SOL' }).status).toBe('ok');
      expect(selectCandidates(many(31, 'SOL'), 'Blip', [], 30, { quote: 'SOL' })).toMatchObject({ status: 'cant_date', reason: 'too_many_tokens' });
      // 31 same-ticker pools, 30 after the quote filter: ok.
      expect(selectCandidates([...many(30, 'SOL'), ...many(1, 'USDC')], 'Blip', [], 30, { quote: 'SOL' }).status).toBe('ok');
    });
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

  it('pages on while pages are full, up to 5: five full pages without an answer are truncated, too_many_tokens', async () => {
    const { ff, cg } = cgWith(() => ({ status: 200, body: blip })); // the same 15 Blip pools on every page
    const r = await findCandidates(cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(85), 30);
    expect(ff.requests.map((x) => x.url.searchParams.get('page'))).toEqual(['1', '2', '3', '4', '5']);
    expect(r.searchTruncated).toBe(true);
    expect(r.reason).toBe('too_many_tokens');
  });

  /** A full page of `n` distinct Blip pools paired with `quote`, plus filler rows of another symbol. */
  function page(tag: string, n: number, quote: string) {
    const row0 = blip.data[1]! as unknown as { id: string; attributes: Record<string, unknown>; relationships: Record<string, { data: { id: string } }> };
    const data = Array.from({ length: SEARCH_PAGE_SIZE }, (_, i) => {
      const base = i < n ? `solana_B${tag}${i}` : `solana_O${tag}${i}`;
      return { ...row0, id: `solana_${tag}${i}`, attributes: { ...row0.attributes, address: `Pool${tag}${i}` }, relationships: { ...row0.relationships, base_token: { data: { id: base } }, quote_token: { data: { id: `solana_Q${quote}` } } } };
    });
    const included = [
      ...data.map((d, i) => ({ id: d.relationships.base_token.data.id, type: 'token', attributes: { address: `Tok${tag}${i}`, symbol: i < n ? 'Blip' : 'OTHER' } })),
      { id: `solana_Q${quote}`, type: 'token', attributes: { address: `Quote${quote}`, symbol: quote } },
      ...(blip.included as Array<{ type?: string }>).filter((x) => x.type === 'dex'),
    ];
    return { data, included };
  }

  it('stops paging once more than 30 pools of the printed quote are counted: too_many_tokens, not truncated', async () => {
    const { ff, cg } = cgWith((_q, p) => ({ status: 200, body: page(`p${p}`, 12, 'SOL') }));
    const r = await findCandidates(cg, { ticker: 'Blip', quote: 'SOL', fragments: [] }, new CheckBudget(85), 30);
    expect(ff.requests).toHaveLength(3); // 12 + 12 + 12 = 36 > 30
    expect(r).toMatchObject({ reason: 'too_many_tokens', searchTruncated: false });
  });

  it('other-symbol and other-quote rows do not end the search: up to 30 pools of the quote are evaluated', async () => {
    const pages: Record<string, unknown> = { '1': page('a', 10, 'SOL'), '2': page('b', 20, 'USDC'), '3': page('c', 10, 'SOL'), '4': { data: page('d', 5, 'SOL').data.slice(0, 5), included: page('d', 5, 'SOL').included } };
    const { ff, cg } = cgWith((_q, p) => ({ status: 200, body: pages[p] }));
    const r = await findCandidates(cg, { ticker: 'Blip', quote: 'SOL', fragments: [] }, new CheckBudget(85), 30);
    expect(ff.requests).toHaveLength(4);
    expect(r.status).toBe('ok');
    expect(r.candidates).toHaveLength(25);
    expect(r.rejected.filter((x) => x.reason === 'quote_mismatch')).toHaveLength(20);
  });

  it('a full page from the address search is merged with the ticker pages; every pool is counted once', async () => {
    const full = { kind: 'full' as const, address: MAIN };
    const { ff, cg } = cgWith((q, p) => ({ status: 200, body: q === MAIN ? blip : p === '1' ? { data: blip.data.slice(0, 7), included: blip.included } : empty }));
    const r = await findCandidates(cg, { ticker: 'Blip', fragments: [full] }, new CheckBudget(85), 30);
    expect(r.queries).toEqual([MAIN, 'blip']);
    expect(ff.requests).toHaveLength(2);
    expect(r.candidates).toHaveLength(9);
    expect(r.candidates.length + r.rejected.length).toBe(20); // duplicates from page 1 counted once
  });

  it('a readable full address is searched first and takes priority over the ticker search', async () => {
    const full = { kind: 'full' as const, address: MAIN };
    const notFull = { data: blip.data.slice(0, SEARCH_PAGE_SIZE - 1), included: blip.included };
    const a = cgWith((q) => ({ status: 200, body: q === MAIN ? notFull : empty }));
    const r = await findCandidates(a.cg, { ticker: 'Blip', quote: 'SOL', fragments: [full] }, new CheckBudget(60), 30);
    expect(r.status).toBe('ok');
    expect(r.queries).toEqual([MAIN]);
    expect(a.ff.requests).toHaveLength(1);
    expect(r.candidates.every((c) => c.token === MAIN)).toBe(true);
    expect(r.candidates.map((c) => c.pool)).toContain(POOL); // a WBTC pool: no quote filter under a fragment

    const c = cgWith(() => ({ status: 200, body: { data: blip.data.slice(0, 5), included: blip.included } }));
    const rc = await findCandidates(c.cg, { ticker: 'Blip', fragments: [{ kind: 'full', address: POOL }] }, new CheckBudget(60), 5);
    expect(rc.queries).toEqual([POOL]);
    expect(rc.candidates.map((x) => x.pool)).toEqual([POOL]);
  });

  it('falls back to the ticker search when the address search finds nothing of the ticker; no full address → ticker only', async () => {
    const full = { kind: 'full' as const, address: MAIN };
    const a = cgWith((q) => ({ status: 200, body: q === MAIN ? empty : blip }));
    const r = await findCandidates(a.cg, { ticker: 'Blip', fragments: [full] }, new CheckBudget(60), 30);
    expect(r.queries).toEqual([MAIN, 'blip']);
    expect(r.status).toBe('ok');
    expect(r.candidates).toHaveLength(9);

    const b = cgWith(() => ({ status: 200, body: empty }));
    await findCandidates(b.cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(60), 5);
    expect(b.ff.requests).toHaveLength(1);
  });

  it('passes the quote to the selection', async () => {
    const { cg } = cgWith((_q, page) => ({ status: 200, body: page === '1' ? { data: blip.data.slice(0, 19), included: blip.included } : empty }));
    const r = await findCandidates(cg, { ticker: 'Blip', quote: 'USDC', fragments: [] }, new CheckBudget(60), 30);
    expect(r.candidates.every((c) => c.quoteSymbol === 'USDC')).toBe(true);
    expect(r.candidates.length).toBeGreaterThan(0);
  });

  it('maps budget, HTTP and parse failures to reason codes, keeping the queries', async () => {
    const ok = cgWith(() => ({ status: 200, body: blip }));
    // Cap 30: page 1 (15 Blip pools) leaves the count open, so page 2 is needed and over budget.
    const r1 = await findCandidates(ok.cg, { ticker: 'Blip', fragments: [] }, new CheckBudget(1), 30);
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
