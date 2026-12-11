import { describe, expect, it } from 'vitest'
import { ERRORS } from '../src/logic/errors'
import { progressText, STEPS, stepStatuses } from '../src/logic/progress'

describe('progress: steps driven by the upload and the server stage (builder, Dec 11)', () => {
  it('names the real steps in pipeline order', () => {
    expect(STEPS.map((s) => s.label)).toEqual([
      'Uploading',
      'Reading',
      'Finding the pool',
      'Matching history',
      'Measuring after',
    ])
  })

  it('marks earlier steps done, the current one active, later ones pending', () => {
    expect(stepStatuses({ phase: 'uploading', fraction: 0.4 })).toEqual({
      upload: 'active',
      reading: 'pending',
      finding_pool: 'pending',
      matching: 'pending',
      measuring_after: 'pending',
    })
    expect(stepStatuses({ phase: 'checking', stage: 'matching' })).toEqual({
      upload: 'done',
      reading: 'done',
      finding_pool: 'done',
      matching: 'active',
      measuring_after: 'pending',
    })
    // Upload finished, no stage reported yet: the server is reading.
    expect(stepStatuses({ phase: 'checking', stage: null }).reading).toBe('active')
    expect(Object.values(stepStatuses({ phase: 'idle' }))).toEqual([
      'pending',
      'pending',
      'pending',
      'pending',
      'pending',
    ])
  })

  it('once done, steps the check reached are done and the rest skipped, never shown as done', () => {
    expect(stepStatuses({ phase: 'done', result: {} as never, reached: 'matching' })).toEqual({
      upload: 'done',
      reading: 'done',
      finding_pool: 'done',
      matching: 'done',
      measuring_after: 'skipped',
    })
    expect(
      Object.values(stepStatuses({ phase: 'done', result: {} as never, reached: 'measuring_after' })).every(
        (x) => x === 'done',
      ),
    ).toBe(true)
  })

  it('one line for screen readers: the active step, never a raw code; nothing once done or failed', () => {
    expect(progressText({ phase: 'uploading', fraction: 0.42 })).toBe('Uploading the screenshot, 42%')
    expect(progressText({ phase: 'checking', stage: 'finding_pool' })).toBe(
      'Finding the pool. Looking up pools with this ticker on CoinGecko.',
    )
    expect(progressText({ phase: 'idle' })).toBeNull()
    expect(
      progressText({ phase: 'error', error: ERRORS.offline, retryText: null, file: { uri: 'x', type: 'image/png' } }),
    ).toBeNull()
  })
})
