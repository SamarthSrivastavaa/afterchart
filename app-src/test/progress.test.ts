import { describe, expect, it } from 'vitest';
import { ERRORS } from '../src/logic/errors';
import { progressText } from '../src/logic/progress';

describe('progress (E: a progress state is always visible while a check runs)', () => {
  it('upload percentage, then elapsed seconds; nothing once done or failed', () => {
    expect(progressText({ phase: 'uploading', fraction: 0.42 })).toBe('Uploading the screenshot… 42%');
    expect(progressText({ phase: 'checking', elapsedS: 7 })).toBe("Reading the numbers and checking them against CoinGecko's record… 7 s");
    expect(progressText({ phase: 'checking', elapsedS: 31 })).toContain('answers within 30 s');
    expect(progressText({ phase: 'idle' })).toBeNull();
    expect(progressText({ phase: 'error', error: ERRORS.offline, retryText: null, file: { uri: 'x', type: 'image/png' } })).toBeNull();
  });
});
