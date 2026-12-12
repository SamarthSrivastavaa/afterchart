/**
 * Minutes east of UTC on this phone at `atMs` (default now), for the local time beside each UTC
 * moment: at the moment's own date, so daylight saving then, not today, applies.
 */
export const phoneOffsetMinutes = (atMs: number = Date.now()) =>
  -new Date(Number.isFinite(atMs) ? atMs : Date.now()).getTimezoneOffset()

/**
 * The phone's zone abbreviation at a moment (`IST`, `PST`), from the platform's Intl; null when
 * it only offers a GMT offset, so the caller shows `UTC+5:30` instead.
 */
export function phoneZoneName(atMs: number): string | null {
  try {
    const name = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' })
      .formatToParts(new Date(atMs))
      .find((p) => p.type === 'timeZoneName')?.value
    return name && !/^(GMT|UTC)/.test(name) ? name : null
  } catch {
    return null
  }
}
