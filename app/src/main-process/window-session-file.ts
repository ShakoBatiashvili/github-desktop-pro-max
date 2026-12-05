/* eslint-disable no-sync */

// The window session on disk (see window-session.ts): one small JSON file in
// the app's user data folder. The caller passes that folder
// (`app.getPath('userData')`), so this file needs no electron and tests can use
// a temporary folder.
//
// Errors are logged by their code only: the messages of file system errors
// hold the folder's path, which names the user's home folder.

import * as Fs from 'fs'
import * as Path from 'path'
import {
  emptyWindowSession,
  IWindowSession,
  parseWindowSession,
  serializeWindowSession,
} from '../lib/workspace/window-session'

export const WindowSessionFileName = '.promax-window-session.json'

function errorCode(e: unknown): string {
  const code =
    typeof e === 'object' && e !== null
      ? (e as { readonly code?: unknown }).code
      : undefined
  return typeof code === 'string' ? code : 'unknown'
}

/** Missing, unreadable or invalid -> emptyWindowSession. Never throws. */
export function readWindowSession(userDataDir: string): IWindowSession {
  let json: string
  try {
    json = Fs.readFileSync(
      Path.join(userDataDir, WindowSessionFileName),
      'utf8'
    )
  } catch (e) {
    // A missing file is the first launch, not an error.
    if (errorCode(e) !== 'ENOENT') {
      log.error(`Could not read the window session (${errorCode(e)})`)
    }
    return emptyWindowSession
  }

  return parseWindowSession(json)
}

/**
 * Writes `<name>.tmp` with writeFileSync, then renameSync over the file, so
 * that a crash mid-write never leaves a half-written session. Logs (log.error)
 * and swallows errors.
 */
export function writeWindowSession(
  userDataDir: string,
  s: IWindowSession
): void {
  const file = Path.join(userDataDir, WindowSessionFileName)
  const temporaryFile = `${file}.tmp`

  try {
    Fs.writeFileSync(temporaryFile, serializeWindowSession(s))
    Fs.renameSync(temporaryFile, file)
  } catch (e) {
    log.error(`Could not save the window session (${errorCode(e)})`)
  }
}
