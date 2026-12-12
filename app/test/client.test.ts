import { describe, expect, it } from 'vitest'
import { createClient, type CheckEvent, type RawResponse, type Transport } from '../src/api/client'
import { dated } from './fixtures'

/** A scripted backend: the upload answer, then one answer per poll. */
function scripted(uploads: RawResponse[], polls: RawResponse[]) {
  const calls: Array<{ kind: 'upload' | 'get'; url: string; headers?: Record<string, string> }> = []
  const transport: Transport = {
    async upload(url, _field, _file, onProgress, _timeout, headers) {
      calls.push({ kind: 'upload', url, headers })
      onProgress(0.5)
      onProgress(1)
      const r = uploads.shift()
      if (!r) throw new Error('unexpected upload')
      return r
    },
    async request(url) {
      calls.push({ kind: 'get', url })
      const r = polls.shift()
      if (!r) throw new Error('unexpected poll')
      return r
    },
  }
  let t = 0
  const client = createClient('https://api.test', transport, {
    pollMs: 700,
    sleep: async (ms) => void (t += ms),
    now: () => t,
  })
  return { client, calls, elapsed: () => t }
}
const json = (status: number, body: unknown): RawResponse => ({ status, body: JSON.stringify(body), retryAfter: null })
const PNG = { uri: 'file://a.png', type: 'image/png' }

describe('client.check: upload, then poll the job for the real stage (builder, Dec 11)', () => {
  it('asks for an asynchronous answer, reports upload then each new stage once, and returns the validated result', async () => {
    const result = dated()
    const { client, calls } = scripted(
      [json(202, { id: 'j_1', status: 'running', stage: 'reading' })],
      [
        json(200, { id: 'j_1', status: 'running', stage: 'reading' }),
        json(200, { id: 'j_1', status: 'running', stage: 'finding_pool' }),
        json(200, {
          id: 'j_1',
          status: 'running',
          stage: 'matching',
          detail: { named: 27, pools: 3, ticker: 'TWO', junk: 'x' },
        }),
        json(200, { id: 'j_1', status: 'done', result }),
      ],
    )
    const events: CheckEvent[] = []
    const r = await client.check(PNG, (e) => events.push(e))
    expect(r.id).toBe(result.id)
    expect(calls[0]).toMatchObject({
      kind: 'upload',
      url: 'https://api.test/v1/checks',
      headers: { Prefer: 'respond-async' },
    })
    expect(calls.slice(1).every((c) => c.kind === 'get' && c.url === 'https://api.test/v1/checks/j_1')).toBe(true)
    expect(events).toEqual([
      { phase: 'upload', fraction: 0.5 },
      { phase: 'upload', fraction: 1 },
      { phase: 'stage', stage: 'reading', detail: {} },
      { phase: 'stage', stage: 'finding_pool', detail: {} },
      { phase: 'stage', stage: 'matching', detail: { named: 27, pools: 3 } },
    ])
  })

  it('a synchronous answer (older server) is used as it is', async () => {
    const { client, calls } = scripted([json(200, dated())], [])
    expect((await client.check(PNG)).state).toBe('DATED')
    expect(calls).toHaveLength(1)
  })

  it("a job's error becomes the same ApiError as a direct answer would, keeping the server code", async () => {
    const { client } = scripted(
      [json(202, { id: 'j_1', status: 'running', stage: 'reading' })],
      [
        json(200, {
          id: 'j_1',
          status: 'error',
          error: 'ocr_unavailable',
          message: 'x',
          http_status: 503,
          server_ms: 4,
        }),
      ],
    )
    await expect(client.check(PNG)).rejects.toMatchObject({
      kind: 'service_unavailable',
      status: 503,
      code: 'ocr_unavailable',
    })
  })

  it('a lost job (410, server restarted) sends the image once more; a second loss is a service error', async () => {
    const once = scripted(
      [
        json(202, { id: 'j_1', status: 'running', stage: 'reading' }),
        json(202, { id: 'j_2', status: 'running', stage: 'reading' }),
      ],
      [json(410, { error: 'check_lost' }), json(200, { id: 'j_2', status: 'done', result: dated() })],
    )
    expect((await once.client.check(PNG)).state).toBe('DATED')
    expect(once.calls.filter((c) => c.kind === 'upload')).toHaveLength(2)

    const twice = scripted(
      [
        json(202, { id: 'j_1', status: 'running', stage: 'reading' }),
        json(202, { id: 'j_2', status: 'running', stage: 'reading' }),
      ],
      [json(410, { error: 'check_lost' }), json(410, { error: 'check_lost' })],
    )
    await expect(twice.client.check(PNG)).rejects.toMatchObject({ kind: 'service_unavailable', code: 'check_lost' })
  })

  it('a poll that fails on the way (offline, 5xx, 429) is retried on the same job; four in a row give up', async () => {
    const run = json(200, { id: 'j_1', status: 'running', stage: 'matching' })
    const { client, calls } = scripted(
      [json(202, { id: 'j_1', status: 'running', stage: 'reading' })],
      [
        json(503, { error: 'busy' }),
        json(429, {}),
        run,
        json(502, {}),
        json(200, { id: 'j_1', status: 'done', result: dated() }),
      ],
    )
    expect((await client.check(PNG)).state).toBe('DATED')
    expect(calls.filter((c) => c.kind === 'upload')).toHaveLength(1)

    const down = scripted(
      [json(202, { id: 'j_1', status: 'running', stage: 'reading' })],
      [json(500, {}), json(500, {}), json(500, {}), json(500, {})],
    )
    await expect(down.client.check(PNG)).rejects.toMatchObject({ kind: 'server_error' })
  })

  it('a re-sent image reports its stages afresh, even the same stage as before', async () => {
    const { client } = scripted(
      [
        json(202, { id: 'j_1', status: 'running', stage: 'matching' }),
        json(202, { id: 'j_2', status: 'running', stage: 'reading' }),
      ],
      [
        json(410, {}),
        json(200, { id: 'j_2', status: 'running', stage: 'matching' }),
        json(200, { id: 'j_2', status: 'done', result: dated() }),
      ],
    )
    const stages: string[] = []
    await client.check(PNG, (e) => e.phase === 'stage' && stages.push(e.stage))
    expect(stages).toEqual(['matching', 'reading', 'matching'])
  })

  it('gives up with a timeout once the server has had 60 s, never polling forever', async () => {
    const running = Array.from({ length: 200 }, () => json(200, { id: 'j_1', status: 'running', stage: 'matching' }))
    const s = scripted([json(202, { id: 'j_1', status: 'running', stage: 'reading' })], running)
    await expect(s.client.check(PNG)).rejects.toMatchObject({ kind: 'timeout' })
    expect(s.elapsed()).toBeGreaterThanOrEqual(60_000)
    expect(s.elapsed()).toBeLessThan(61_000)
  })

  it('a malformed job answer is a bad response, never shown half-read', async () => {
    const { client } = scripted(
      [json(202, { id: 'j_1', status: 'running', stage: 'reading' })],
      [json(200, { id: 'j_1', status: 'done', result: { state: 'DATED' } })],
    )
    await expect(client.check(PNG)).rejects.toMatchObject({ kind: 'bad_response' })
    const noId = scripted([json(202, { status: 'running' })], [])
    await expect(noId.client.check(PNG)).rejects.toMatchObject({ kind: 'bad_response' })
  })
})

describe('stage detail from the server is checked before use', () => {
  it('keeps well-formed regions, image size and pool counts; drops anything else, the ticker included', async () => {
    const { readDetail } = await import('../src/api/client')
    expect(readDetail(null)).toEqual({})
    expect(
      readDetail({
        image: { width: 1080, height: 2340 },
        regions: [{ field: 'price_usd', box: { x0: 1, y0: 2, x1: 3, y1: 4 } }, { field: 'bad', box: { x0: 'a' } }, 7],
        ticker: 'TWO',
        named: 27,
        pools: 3,
        text: 'secret',
      }),
    ).toEqual({
      image: { width: 1080, height: 2340 },
      regions: [{ field: 'price_usd', box: { x0: 1, y0: 2, x1: 3, y1: 4 } }],
      named: 27,
      pools: 3,
    })
    expect(readDetail({ pools: -1, named: 1.5, image: { width: 0, height: 5 } })).toEqual({})
  })
})

describe('server status (Settings)', () => {
  it('reads /health: up, with the method version it runs; anything else is not up', async () => {
    const up = scripted(
      [],
      [json(200, { status: 'ok', method_version: 'method-v1.0.0+config.abc', commit: 'abc1234' })],
    )
    expect(await up.client.health()).toEqual({ up: true, methodVersion: 'method-v1.0.0+config.abc', commit: 'abc1234' })
    expect(up.calls[0]).toEqual({ kind: 'get', url: 'https://api.test/health' })
    const odd = scripted([], [json(200, { status: 'degraded' })])
    expect(await odd.client.health()).toEqual({ up: false, methodVersion: null, commit: null })
  })
})
