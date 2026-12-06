/**
 * The only URL schemes GitHub Desktop Pro Max registers and accepts.
 *
 * They are deliberately different from GitHub Desktop's own schemes so that
 * both apps can be installed side by side without either one taking over the
 * other's links. The same schemes are used by development and production
 * builds. Never register, unregister or parse any other scheme.
 *
 * script/build.ts (the `protocols` block handed to electron-packager) cannot
 * import app code, so it mirrors these literals; a unit test keeps the two in
 * sync.
 */

/** Opens repositories: `x-github-desktop-pro-max-client://openRepo/<url>`. */
export const ClientProtocol = 'x-github-desktop-pro-max-client'

/** OAuth callback: `x-github-desktop-pro-max-auth://oauth?code=...&state=...`. */
export const AuthProtocol = 'x-github-desktop-pro-max-auth'

/** Every scheme the app registers as a default protocol client. */
export const AllProtocols: ReadonlyArray<string> = [
  ClientProtocol,
  AuthProtocol,
]

/** Preserve the current handler during an isolated `--user-data-dir` launch. */
export function shouldRegisterProtocols(mode: {
  readonly hasUserDataDirSwitch: boolean
}): boolean {
  return !mode.hasUserDataDirSwitch
}
