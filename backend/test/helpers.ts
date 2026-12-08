import { openDb, type Db } from '../src/db.ts';

export interface FakeReply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Throw instead of answering (network error or timeout). */
  fail?: boolean;
}

export interface FakeFetch {
  fetch: typeof fetch;
  requests: { url: URL; headers: Record<string, string>; body: string | null }[];
}

/** A fetch that answers from a routing function and records every request. */
export function fakeFetch(route: (url: URL, n: number) => FakeReply): FakeFetch {
  const requests: FakeFetch['requests'] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const sent = init?.body === undefined || init.body === null ? null : init.body instanceof URLSearchParams ? init.body.toString() : typeof init.body === 'string' ? init.body : '[binary]';
    requests.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()), body: sent });
    const reply = route(url, requests.length);
    if (reply.fail) throw new TypeError('fetch failed');
    const body = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {});
    return new Response(body, { status: reply.status, headers: reply.headers });
  }) as typeof fetch;
  return { fetch: f, requests };
}

/** Manual clock: sleep advances time instantly. */
export function manualClock(startMs = Date.UTC(2026, 11, 8, 12, 0, 0)) {
  let t = startMs;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
    sleeps,
  };
}

export function memDb(): Db {
  return openDb(':memory:');
}

export function ohlcvBody(rows: number[][], base = 'TOKEN', quote = 'QUOTE') {
  return {
    data: { id: 'x', type: 'ohlcv_request_response', attributes: { ohlcv_list: rows } },
    meta: { base: { address: base }, quote: { address: quote } },
  };
}
