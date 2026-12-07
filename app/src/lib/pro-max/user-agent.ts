/**
 * The product token in every user agent GitHub Desktop Pro Max sends, so that
 * each request names this app and never GitHub Desktop (see also getUserAgent
 * in lib/http.ts, which uses the same token for the app's own API requests).
 */
export const ProductToken = 'GitHubDesktopProMax'

/**
 * Electron's default user agent puts the app name (spaces removed) and version
 * right before `Chrome/`: `GitHubDesktopProMax-dev/<version>` in a development
 * build, and nothing at all when the app runs unpackaged (its name is then
 * `Electron`). Returns the user agent with exactly `GitHubDesktopProMax/<version>`
 * in that place, replacing whatever app token was there.
 */
export function withProductToken(userAgent: string, version: string): string {
  const token = `${ProductToken}/${version}`
  const chrome = userAgent.indexOf(' Chrome/')

  if (chrome === -1) {
    return `${userAgent} ${token}`
  }

  const before = userAgent
    .slice(0, chrome)
    .replace(/(\(KHTML, like Gecko\)) [^ ()]+\/[^ ()]+$/, '$1')

  return `${before} ${token}${userAgent.slice(chrome)}`
}
