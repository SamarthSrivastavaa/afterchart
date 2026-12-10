/**
 * Apps whose screenshots the backend can read, by display name, in the order shown.
 * It must name the same sources as `SPECS` in backend/src/sources/index.ts (checked in
 * backend/test/dexscreener.test.ts): DexScreener since Dec 10 (Q44).
 */
export const SUPPORTED_SOURCES: readonly string[] = ['DexScreener'];

/** The line under "unsupported source" (E: "lists the supported apps"). */
export function supportedLine(list: readonly string[] = SUPPORTED_SOURCES): string {
  if (list.length === 0) return 'No chart app is supported in this build yet.';
  const names = list.length === 1 ? list[0]! : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
  return `Supported: token pages in ${names}.`;
}
