/**
 * Shares arrive as a system path with the host "expo-sharing" (expo-sharing receive-share,
 * docs.expo.dev/versions/latest/sdk/sharing); they open the handle-share route.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    return new URL(path).hostname === 'expo-sharing' ? '/handle-share' : path
  } catch {
    return path // a relative path: an ordinary deep link, kept as it is
  }
}
