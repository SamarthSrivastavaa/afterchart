/**
 * Error states (T25, E: "Every error message says what happened and what to do"). These are
 * service failures, not results: a CAN'T DATE is a result and uses reasons.ts instead.
 */
import { ApiError, type ApiErrorKind } from '../api/client'

export interface ErrorView {
  title: string
  /** What happened. */
  what: string
  /** What to do. */
  next: string
  /** Offer "Try again" with the same image. */
  retry: boolean
}

const E = (title: string, what: string, next: string, retry: boolean): ErrorView => ({ title, what, next, retry })

export const ERRORS: Readonly<Record<ApiErrorKind | 'unknown', ErrorView>> = {
  offline: E(
    'No connection',
    'The phone could not reach the Afterchart server.',
    'Check your connection, then try again. The saved samples work offline.',
    true,
  ),
  timeout: E('Took too long', 'The check did not finish in time.', 'Try again in a minute.', true),
  rate_limited: E(
    'Too many checks',
    'Many checks have come from this network in the last few minutes.',
    'Wait a few minutes, then try again.',
    true,
  ),
  too_large: E(
    'Image too large',
    'The image is larger than 8 MB or 10 megapixels.',
    'Share the original screenshot rather than a larger export.',
    false,
  ),
  unsupported_type: E(
    'Image type not supported',
    'Only PNG, JPEG and WebP images can be checked.',
    'Share a screenshot of a chart page (phone screenshots are PNG or JPEG).',
    false,
  ),
  unreadable_image: E(
    "Can't open this image",
    'The image file could not be read.',
    'Take the screenshot again and share it directly.',
    false,
  ),
  paused: E(
    'Paused for now',
    "Checks are paused because the service's market-data allowance is nearly used up.",
    'Try again later. The saved samples still open.',
    true,
  ),
  service_unavailable: E(
    'Service unavailable',
    'The text-reading or market-data service did not answer.',
    'Try again in a minute.',
    true,
  ),
  server_error: E(
    'Something went wrong',
    'The server could not finish this check.',
    'Try again. If it keeps happening, try another screenshot.',
    true,
  ),
  not_found: E(
    'Not found',
    'This result is no longer on the server.',
    'Run the check again from the screenshot.',
    false,
  ),
  conflict: E(
    'Already done',
    'The server already holds a different record for this.',
    'Open the receipt page to see it.',
    false,
  ),
  bad_request: E('Request refused', 'The server refused the request.', 'Update the app, or try again.', false),
  bad_signature: E(
    'Signature not accepted',
    'The wallet signature did not verify for this receipt.',
    'Sign again with the same wallet.',
    true,
  ),
  bad_response: E(
    'Unexpected answer',
    'The server sent an answer this app cannot read.',
    'Update the app, or try again later.',
    true,
  ),
  unknown: E('Something went wrong', 'The check could not be completed.', 'Try again.', true),
}

export function errorView(e: unknown): ErrorView {
  return e instanceof ApiError ? (ERRORS[e.kind] ?? ERRORS.unknown) : ERRORS.unknown
}

/** 429 with Retry-After: the wait, in words. */
export function retryText(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.retryAfterS === null) return null
  const m = Math.ceil(e.retryAfterS / 60)
  return m <= 1 ? 'Try again in about a minute.' : `Try again in about ${m} minutes.`
}
