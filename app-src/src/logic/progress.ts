/** The states of one running check and what the progress line says in each. */
import type { UploadFile } from '../api/client';
import type { CheckResult } from '../api/types';
import type { ErrorView } from './errors';

export type CheckState =
  | { phase: 'idle' }
  | { phase: 'uploading'; fraction: number }
  | { phase: 'checking'; elapsedS: number }
  | { phase: 'done'; result: CheckResult }
  | { phase: 'error'; error: ErrorView; retryText: string | null; file: UploadFile };

/** Never silent: the upload percentage, then the seconds since the server started. */
export function progressText(s: CheckState): string | null {
  if (s.phase === 'uploading') return `Uploading the screenshot… ${Math.round(s.fraction * 100)}%`;
  if (s.phase === 'checking') {
    return s.elapsedS <= 30
      ? `Reading the numbers and checking them against CoinGecko's record… ${s.elapsedS} s`
      : `Still waiting for the server, which answers within 30 s of receiving the image… ${s.elapsedS} s`;
  }
  return null;
}
