import { lstatSync, realpathSync } from 'fs'
import { tmpdir } from 'os'
import * as Path from 'path'

/**
 * Exported as `1` by script/pro-max/run-isolated.sh, the wrapper for test
 * launches.
 */
export const IsolatedEnvVar = 'PROMAX_ISOLATED'

const UserDataDirSwitch = '--user-data-dir='
const ProfileSwitch = /^--?user-data-dir(?:=|$)/

function isInside(directory: string, root: string): boolean {
  const relative = Path.relative(root, directory)
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${Path.sep}`) &&
    !Path.isAbsolute(relative)
  )
}

/** An isolated profile must resolve beneath the temporary root. */
export function getTemporaryProfileViolation(
  directory: string,
  temporaryRoot = tmpdir()
): string | null {
  const message =
    'The isolated --user-data-dir must be a directory inside the temporary root.'
  if (!Path.isAbsolute(directory) || directory.split(Path.sep).includes('..')) {
    return message
  }

  try {
    // These checks run before Electron can open a profile.
    // eslint-disable-next-line no-sync
    const physicalRoot = realpathSync(temporaryRoot)
    if (
      !isInside(directory, temporaryRoot) &&
      !isInside(directory, physicalRoot)
    ) {
      return message
    }
    const physicalDirectory = Path.join(
      // eslint-disable-next-line no-sync
      realpathSync(Path.dirname(directory)),
      Path.basename(directory)
    )
    if (!isInside(physicalDirectory, physicalRoot)) {
      return message
    }
    // eslint-disable-next-line no-sync
    const leaf = lstatSync(physicalDirectory, { throwIfNoEntry: false })
    return leaf === undefined || leaf.isDirectory() ? null : message
  } catch {
    return message
  }
}

/**
 * The wrapper gives a launch a temporary HOME, but Electron ignores HOME: the
 * app's profile stays in the real `~/Library/Application Support/<product
 * name>` unless the launch passes its own `--user-data-dir`. So under the
 * wrapper (`PROMAX_ISOLATED=1`) a launch without a non-empty
 * `--user-data-dir=<dir>` switch pointing to a temporary profile must not start.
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

  let directory: string | undefined
  for (const arg of argv.slice(1)) {
    if (arg === '--') {
      break
    }
    if (ProfileSwitch.test(arg)) {
      if (directory !== undefined || !arg.startsWith(UserDataDirSwitch)) {
        return 'GitHub Desktop Pro Max: give exactly one --user-data-dir=<dir> switch for PROMAX_ISOLATED=1.'
      }
      directory = arg.slice(UserDataDirSwitch.length)
    }
  }

  if (directory) {
    return getTemporaryProfileViolation(directory, env.TMPDIR)
  }

  return (
    'GitHub Desktop Pro Max: refusing to start: PROMAX_ISOLATED=1 ' +
    '(script/pro-max/run-isolated.sh) but no --user-data-dir=<dir> was ' +
    'given, so the app would use its real profile.'
  )
}
