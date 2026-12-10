/**
 * Running one check from an image: upload with progress, then the server's work, with the
 * elapsed time shown so no state sits silent (E: progress visible, nothing over 30 s unexplained).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient, type UploadFile } from '../api/client';
import { rnTransport } from '../api/transport';
import { API_BASE_URL } from '../config/api';
import { errorView, retryText } from '../logic/errors';
import type { CheckState } from '../logic/progress';
import { rememberResult } from './results';

export const client = createClient(API_BASE_URL, rnTransport);

export function useCheck() {
  const [state, setState] = useState<CheckState>({ phase: 'idle' });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stopTimer, []);

  const run = useCallback(async (file: UploadFile) => {
    stopTimer();
    setState({ phase: 'uploading', fraction: 0 });
    let started = 0;
    try {
      // The transport reports 1 once the upload has finished (also when no total was known).
      const result = await client.check(file, (fraction) => {
        if (fraction < 1) setState({ phase: 'uploading', fraction });
        else if (!started) {
          started = Date.now();
          setState({ phase: 'checking', elapsedS: 0 });
          timer.current = setInterval(() => setState({ phase: 'checking', elapsedS: Math.round((Date.now() - started) / 1000) }), 1000);
        }
      });
      stopTimer();
      rememberResult(result, file);
      setState({ phase: 'done', result });
      return result;
    } catch (e) {
      stopTimer();
      setState({ phase: 'error', error: errorView(e), retryText: retryText(e), file });
      return null;
    }
  }, []);

  return { state, run };
}
