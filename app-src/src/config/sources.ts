/**
 * Apps whose screenshots the backend can read, by display name, in the order shown.
 * PLACEHOLDER(T09): empty until the T03 survey fixes the supported sources and their parser
 * specs are registered in backend/src/sources/index.ts; this list must name the same sources.
 */
export const SUPPORTED_SOURCES: readonly string[] = [];

/** The line under "unsupported source" (E: "lists the supported apps"). */
export function supportedLine(list: readonly string[] = SUPPORTED_SOURCES): string {
  if (list.length === 0) return 'No chart app is supported in this build yet.';
  const names = list.length === 1 ? list[0]! : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
  return `Supported: token pages in ${names}.`;
}
