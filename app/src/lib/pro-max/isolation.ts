/**
 * Exported as `1` by script/pro-max/run-isolated.sh, the wrapper for test
 * launches.
 */
export const IsolatedEnvVar = 'PROMAX_ISOLATED'

const UserDataDirSwitch = '--user-data-dir='

/**
 * The wrapper gives a launch a temporary HOME, but Electron ignores HOME: the
 * app's profile stays in the real `~/Library/Application Support/<product
 * name>` unless the launch passes its own `--user-data-dir`. So under the
 * wrapper (`PROMAX_ISOLATED=1`) a launch without a non-empty
 * `--user-data-dir=<dir>` switch must not start.
 *
 * Returns a one-line message saying why the launch is refused, or null when it
 * may go on. `argv` is `process.argv`: the program first, then Chromium
 * switches and arguments, which end at `--`. Chromium only takes a switch value
 * after `=`, so `--user-data-dir <dir>` does not count.
 */
export function getIsolationViolation(
  env: NodeJS.ProcessEnv,
  argv: ReadonlyArray<string>
): string | null {
  if (env[IsolatedEnvVar] !== '1') {
    return null
  }

  for (const arg of argv.slice(1)) {
    if (arg === '--') {
      break
    }
    if (
      arg.startsWith(UserDataDirSwitch) &&
      arg.length > UserDataDirSwitch.length
    ) {
      return null
    }
  }

  return (
    'GitHub Desktop Pro Max: refusing to start: PROMAX_ISOLATED=1 ' +
    '(script/pro-max/run-isolated.sh) but no --user-data-dir=<dir> was ' +
    'given, so the app would use its real profile.'
  )
}
