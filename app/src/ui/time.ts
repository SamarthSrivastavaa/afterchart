/**
 * Minutes east of UTC on this phone at `atMs` (default now), for the local time beside each
 * UTC window: at the window's own date, so daylight saving then, not today, applies.
 */
export const phoneOffsetMinutes = (atMs: number = Date.now()) =>
  -new Date(Number.isFinite(atMs) ? atMs : Date.now()).getTimezoneOffset()
