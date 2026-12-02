/* eslint-disable no-sync */

import { execFileSync } from 'child_process'
import * as Fs from 'fs'
import * as Path from 'path'

// A restricted, one-time import of the repository list from the real GitHub
// Desktop profile, which lives next to this app's own profile on the same Mac.
//
// This replaces copying a whole legacy profile. Nothing but the repositories
// database is ever copied: not accounts, tokens, preferences, caches, logs or
// the install GUID. The source is only ever read from, and nothing is ever
// written, renamed or deleted under it. This module has no Electron imports so
// that it can be unit tested with fixture profiles in a temp directory; the
// Electron glue (menu item, dialogs, relaunch) lives in profile-import-glue.ts.
//
// WHAT IS COPIED, AND WHERE EACH PIECE OF DATA LIVES
//
// - Repositories (path, alias, icon, account assignment, default branch...)
//   live in the `Database` Dexie database (RepositoriesDatabase, see
//   lib/stores/repositories-store.ts), which Chromium keeps in
//   `IndexedDB/file__0.indexeddb.leveldb`. That leveldb directory holds every
//   IndexedDB database of the app: the repositories one plus caches
//   (GitHubUserDatabase, IssuesDatabase, PullRequestDatabase) and the
//   StatsDatabase. None of them stores credentials (the `owners` table only
//   has public login/endpoint pairs and the per-repository `login` is just the
//   name of the assigned account), so the directory is copied as it is.
// - Repository groups are the `groupName` column of the same repositories
//   table, so they come across with the database.
// - Pinned repositories (`pinned-repositories`), the group order
//   (`repository-group-order`) and collapsed groups (`collapsed-repository-groups`)
//   live in localStorage, which Chromium keeps in the single `Local Storage`
//   leveldb. That one store also holds the accounts (the `users` key, see
//   lib/stores/accounts-store.ts) and every preference, and there is no
//   leveldb reader or writer available to pull individual keys out of it.
//   There is therefore no clean split, so Local Storage is NOT copied at all:
//   pins and group layout are not imported, while group membership is.
//   (The "copy the database, then clear the accounts key in the destination"
//   fallback does not apply: accounts are not in the repositories store.)
//   The real GitHub Desktop has no pinning or group layout to begin with.
// - Account tokens are in the macOS keychain and are never touched.
//
// REPOSITORY IDS IN THIS APP'S OWN LOCAL STORAGE
// Replacing the repositories database restarts the repository ids, so this
// app's own Local Storage entries that are keyed by the old ids would point at
// unrelated repositories. Every import that replaced or created the database
// therefore leaves a one-launch marker (StateResetMarker) that the renderer
// consumes at startup to clear them (lib/pro-max/repository-keyed-state.ts).

/** The environment variable that points the importer at a profile directory. */
export const ImportSourceEnvVar = 'PROMAX_IMPORT_SOURCE'

/** Written in the destination once the automatic first-run import has run. */
export const ImportDoneMarker = '.promax-import-done'

/**
 * Written in the destination by File > Import Repositories from GitHub
 * Desktop… to ask the next startup for an import, even if it already ran.
 */
export const ImportPendingMarker = '.promax-import-pending'

/**
 * Written in the destination whenever an import replaced or created the
 * repositories database, and removed once the renderer has reset the
 * repository-keyed Local Storage entries that the old database left behind
 * (see lib/pro-max/repository-keyed-state.ts). Database ids restart at 1, so
 * until then those entries would point at unrelated repositories.
 */
export const StateResetMarker = '.promax-import-state-reset'

/** The process name of the real GitHub Desktop (as `ps -axco comm` lists it). */
const SourceAppProcessName = 'GitHub Desktop'

/** The name of the real GitHub Desktop's profile directory in appData. */
const SourceAppDirectoryName = 'GitHub Desktop'

/** The only thing that is ever copied, relative to a profile directory. */
const DatabaseDirectory = Path.join('IndexedDB', 'file__0.indexeddb.leveldb')

const StagingDirectory = '.promax-import-staging'
const BackupDirectoryPrefix = 'import-backup-'

export interface IImportLogger {
  info(message: string): void
  warn(message: string): void
  error(message: string, error?: unknown): void
}

const silentLogger: IImportLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
}

export type ImportStatus = 'imported' | 'nothing-to-import' | 'source-missing'

export interface IImportResult {
  readonly status: ImportStatus

  /**
   * The files that were copied, relative to the profile directory. Empty
   * unless the status is `imported`.
   */
  readonly copied: ReadonlyArray<string>

  /**
   * Set when this app already had a repositories database: the directory,
   * inside the destination, that it was moved to instead of being overwritten.
   */
  readonly backupDirectory?: string
}

export interface IImportOptions {
  /** The clock used to name the backup directory. */
  readonly now?: () => Date
}

/**
 * Where to import from: `PROMAX_IMPORT_SOURCE` if it is set, otherwise
 * `<appDataDir>/GitHub Desktop` but only when `allowDefaultLocation` is true.
 * Returns null if the chosen directory does not exist.
 *
 * An explicit `PROMAX_IMPORT_SOURCE` that is not a directory yields null
 * rather than falling back to the default location, so a mistyped fixture
 * path can never make a test or an isolated launch read the real profile.
 */
export function resolveImportSource(
  env: NodeJS.ProcessEnv,
  appDataDir: string,
  allowDefaultLocation: boolean
): string | null {
  const explicit = env[ImportSourceEnvVar]

  if (explicit !== undefined) {
    return explicit.trim() !== '' && isDirectory(explicit)
      ? Path.resolve(explicit)
      : null
  }

  if (!allowDefaultLocation) {
    return null
  }

  const defaultLocation = Path.join(appDataDir, SourceAppDirectoryName)
  return isDirectory(defaultLocation) ? defaultLocation : null
}

export interface ILaunchMode {
  /** `app.isPackaged`. */
  readonly isPackaged: boolean

  /** `process.env.TEST_ENV` (a build-time constant, so empty in releases). */
  readonly testEnv: string | undefined

  /** Whether the command line has a `--user-data-dir` switch. */
  readonly hasUserDataDirSwitch: boolean
}

/**
 * Whether the real GitHub Desktop profile (`<appData>/GitHub Desktop`) may be
 * used when `PROMAX_IMPORT_SOURCE` is not set. Only a packaged launch that is
 * not a test build and has no `--user-data-dir` of its own may touch it, so
 * development, unpackaged, test, e2e and isolated launches never do unless
 * `PROMAX_IMPORT_SOURCE` explicitly points somewhere.
 */
export function isDefaultLocationAllowed(mode: ILaunchMode): boolean {
  return mode.isPackaged && !mode.testEnv && !mode.hasUserDataDirSwitch
}

/**
 * Whether `source` is the real GitHub Desktop profile, `<appData>/GitHub
 * Desktop`, however it was reached (symlinks included).
 */
export function isDefaultImportSource(
  source: string,
  appDataDir: string
): boolean {
  return (
    realPathAllowingMissing(source) ===
    realPathAllowingMissing(Path.join(appDataDir, SourceAppDirectoryName))
  )
}

/**
 * Whether GitHub Desktop has to be closed before importing from `source`.
 * Only the real profile needs that: a fixture source (an explicit
 * `PROMAX_IMPORT_SOURCE` somewhere else) is never written by any app, so
 * isolated launches work while the real GitHub Desktop is open.
 */
function requiresSourceAppClosed(source: string, appDataDir: string): boolean {
  return isDefaultImportSource(source, appDataDir)
}

/**
 * Whether the real GitHub Desktop is among the given process names. The name
 * has to match exactly, so this app, GitHub Desktop's helper processes and
 * look-alikes don't count.
 */
export function isSourceAppRunning(
  runningProcessNames: ReadonlyArray<string>
): boolean {
  return runningProcessNames.some(name => name.trim() === SourceAppProcessName)
}

/**
 * Like isSourceAppRunning, but for a process lister that can fail. If the list
 * can't be read (or comes back empty, which a working `ps` never does) we
 * can't know that GitHub Desktop is closed, so it is treated as running.
 */
export function isSourceAppRunningNow(
  listProcesses: () => ReadonlyArray<string>
): boolean {
  try {
    const names = listProcesses()
    return names.length === 0 || isSourceAppRunning(names)
  } catch {
    return true
  }
}

/** Parses the output of `ps -axco comm` into a list of process names. */
export function parseProcessList(output: string): ReadonlyArray<string> {
  const names = output
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)

  // The first line is the column header.
  return names[0] === 'COMM' ? names.slice(1) : names
}

type ExecFileSync = (file: string, args: ReadonlyArray<string>) => string

const execPs: ExecFileSync = (file, args) =>
  execFileSync(file, [...args], {
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 16 * 1024 * 1024,
  })

/** ps is run by absolute path, so nothing earlier on PATH can stand in for it. */
const PsPath = '/bin/ps'

/**
 * The names of the running processes, from `/bin/ps -axco comm` (run without
 * a shell). Throws if ps fails or lists nothing, which callers must treat as
 * "GitHub Desktop may be running".
 */
export function listRunningProcessNames(
  exec: ExecFileSync = execPs
): ReadonlyArray<string> {
  const names = parseProcessList(exec(PsPath, ['-axco', 'comm']))

  if (names.length === 0) {
    throw new Error('ps did not list any process')
  }

  return names
}

/**
 * Copies the repositories database (and nothing else) from the profile in
 * `source` into the profile in `destination`.
 *
 * The source is only read. The copy is staged inside the destination and then
 * renamed into place, and a repositories database that already exists in the
 * destination is moved to `<destination>/import-backup-<timestamp>/` rather
 * than overwritten, so a failed or unwanted import never loses anything.
 * Nothing is removed or renamed without first checking that, once symlinks are
 * resolved, it is not the source or inside it, and the two profiles must not
 * contain each other.
 *
 * The caller must make sure that no app has the destination database open.
 */
export function importRepositories(
  source: string,
  destination: string,
  options: IImportOptions = {}
): IImportResult {
  if (!isDirectory(source)) {
    return { status: 'source-missing', copied: [] }
  }

  const sourceReal = realPathAllowingMissing(source)

  if (
    isSameOrInside(realPathAllowingMissing(destination), sourceReal) ||
    isSameOrInside(sourceReal, realPathAllowingMissing(destination))
  ) {
    throw new Error('Refusing to import between overlapping profiles')
  }

  const sourceDatabase = Path.join(source, DatabaseDirectory)
  const files = listDatabaseFiles(sourceDatabase)

  if (files === null) {
    return { status: 'nothing-to-import', copied: [] }
  }

  const now = options.now ?? (() => new Date())
  const target = Path.join(destination, DatabaseDirectory)
  const staging = Path.join(destination, StagingDirectory)

  // Symlinks inside the destination could lead back into the source. Check
  // every path that is about to be removed, renamed or created.
  const assertOutsideSource = (path: string) => {
    if (isSameOrInside(realPathAllowingMissing(path), sourceReal)) {
      throw new Error(`Refusing to modify ${path}: it is inside the source`)
    }
  }
  assertOutsideSource(staging)
  assertOutsideSource(target)

  Fs.mkdirSync(destination, { recursive: true })
  Fs.rmSync(staging, { recursive: true, force: true })
  Fs.mkdirSync(staging, { mode: 0o700 })

  let backup: IBackup | null = null

  try {
    for (const name of files) {
      const stagedFile = Path.join(staging, name)
      Fs.copyFileSync(
        Path.join(sourceDatabase, name),
        stagedFile,
        Fs.constants.COPYFILE_EXCL
      )
      // copyFile keeps the source's mode; the app must be able to write it
      // even when the source was read-only.
      Fs.chmodSync(stagedFile, 0o600)
    }

    Fs.mkdirSync(Path.dirname(target), { recursive: true })
    backup = moveDatabaseAside(destination, target, now(), assertOutsideSource)

    try {
      Fs.renameSync(staging, target)
    } catch (e) {
      if (backup !== null) {
        restoreBackup(backup, target)
      }
      throw e
    }
  } finally {
    Fs.rmSync(staging, { recursive: true, force: true })
  }

  const copied = files.map(name => Path.join(DatabaseDirectory, name))

  return backup === null
    ? { status: 'imported', copied }
    : { status: 'imported', copied, backupDirectory: backup.directory }
}

interface IBackup {
  readonly directory: string
  readonly database: string
}

/**
 * Moves an existing database out of the way. Returns where it went, or null
 * if there was nothing worth keeping.
 */
function moveDatabaseAside(
  destination: string,
  target: string,
  now: Date,
  assertOutsideSource: (path: string) => void
): IBackup | null {
  let stat: Fs.Stats
  try {
    stat = Fs.lstatSync(target)
  } catch (e) {
    if (isMissingPathError(e)) {
      return null
    }
    throw e
  }

  if (stat.isDirectory() && Fs.readdirSync(target).length === 0) {
    Fs.rmdirSync(target)
    return null
  }

  const directory = uniqueBackupDirectory(destination, now)
  assertOutsideSource(directory)
  const database = Path.join(directory, DatabaseDirectory)
  Fs.mkdirSync(Path.dirname(database), { recursive: true })
  Fs.renameSync(target, database)

  return { directory, database }
}

function restoreBackup(backup: IBackup, target: string) {
  try {
    Fs.renameSync(backup.database, target)
    Fs.rmSync(backup.directory, { recursive: true, force: true })
  } catch {
    // Leave the backup where it is rather than risk losing it.
  }
}

function uniqueBackupDirectory(destination: string, now: Date): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const base = Path.join(destination, `${BackupDirectoryPrefix}${stamp}`)

  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`
    // lstat, so that a dangling symlink also counts as a taken name.
    if (!pathExistsNoFollow(candidate)) {
      return candidate
    }
  }

  throw new Error('Could not find a free backup directory name')
}

/**
 * The names of the files to copy out of the source database directory, or null
 * if there is no database there. Only a missing path counts as "no database":
 * any other failure (such as a permission error) throws, so that an unreadable
 * database is reported as a failed import instead of "nothing to import" and
 * the first-run marker is not written. Only plain files are read: LevelDB's
 * `LOCK` is skipped, and anything that is not a regular file (symlinks,
 * directories) is ignored.
 */
function listDatabaseFiles(directory: string): ReadonlyArray<string> | null {
  let stat: Fs.Stats
  try {
    stat = Fs.lstatSync(directory)
  } catch (e) {
    if (isMissingPathError(e)) {
      return null
    }
    throw e
  }

  if (!stat.isDirectory()) {
    return null
  }

  const names = Fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name !== 'LOCK')
    .map(entry => entry.name)
    .sort()

  // A LevelDB directory without CURRENT is not a database.
  return names.includes('CURRENT') ? names : null
}

/** A path that does not exist (ENOENT) or has a non-directory in its way. */
function isMissingPathError(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException | undefined)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

function pathExistsNoFollow(path: string): boolean {
  try {
    Fs.lstatSync(path)
    return true
  } catch (e) {
    if (isMissingPathError(e)) {
      return false
    }
    throw e
  }
}

export interface IStartupImportOptions {
  /** This app's own profile directory (`app.getPath('userData')`). */
  readonly userDataDir: string

  /** The directory holding all app profiles (`app.getPath('appData')`). */
  readonly appDataDir: string

  readonly env: NodeJS.ProcessEnv

  /**
   * Whether the real GitHub Desktop profile in `appDataDir` may be used when
   * `PROMAX_IMPORT_SOURCE` is not set. False for development, unpackaged and
   * test launches.
   */
  readonly allowDefaultLocation: boolean

  /** Lists the running process names. May throw; that counts as "running". */
  readonly listProcesses: () => ReadonlyArray<string>

  readonly now?: () => Date
  readonly logger?: IImportLogger
}

export type StartupImportOutcome =
  /** The first-run import already ran and no import was requested. */
  | 'already-done'
  /** Importing is not enabled for this launch (no source, no default). */
  | 'disabled'
  /** There is no profile to import from. */
  | 'no-source'
  /**
   * GitHub Desktop is (or may be) running, so nothing was imported. Only ever
   * returned for the default location of a packaged launch (see
   * runStartupImport); the caller shows the one-time notice for it.
   */
  | 'deferred'
  /**
   * Like `deferred`, but for a `PROMAX_IMPORT_SOURCE` that points at the real
   * GitHub Desktop profile: nothing is recorded and there is no notice.
   */
  | 'blocked'
  | 'imported'
  | 'nothing-to-import'
  | 'failed'

/**
 * The startup import. Run it once per launch, early, before any window loads
 * and only in the instance that owns the single-instance lock, so no window
 * has the database open.
 *
 * WHEN IT RUNS
 * - Automatically at most once per profile, at the first launch: it runs when
 *   no `.promax-import-done` marker exists, and every outcome except a failure
 *   writes that marker, so it never silently retries. A failure (the source
 *   could not be read or copied) leaves it unwritten and is retried next
 *   launch; the import is staged and backed up, so retrying is safe.
 * - On request, when File > Import Repositories from GitHub Desktop… left a
 *   `.promax-import-pending` marker. That marker is written only by the menu
 *   flow, after the user confirmed and GitHub Desktop was closed, right before
 *   the relaunch. Startup consumes it exactly once, whatever happens (imported,
 *   nothing to import, failed, source gone, or GitHub Desktop running again),
 *   so a request is never retried by a later launch; the user can simply use
 *   the menu item again.
 *
 * GITHUB DESKTOP RUNNING
 * Only the real profile (`<appData>/GitHub Desktop`) needs GitHub Desktop to be
 * closed; a fixture source (an explicit `PROMAX_IMPORT_SOURCE` elsewhere) is
 * imported regardless, so isolated launches work while the real app is open.
 * If the check says GitHub Desktop is running, or it cannot be made, nothing is
 * imported. At a first launch of a packaged app (default location, no env
 * override: the only launches that can defer, since dev, unpackaged, test and
 * `--user-data-dir` launches never resolve the default location) the done
 * marker is written with the result `deferred-source-app-running` and the
 * outcome is `deferred`, which makes the caller show a one-time notice
 * pointing at the menu item.
 *
 * After an import that replaced or created the database it writes the state
 * reset marker, see StateResetMarker.
 */
export function runStartupImport(
  options: IStartupImportOptions
): StartupImportOutcome {
  const { userDataDir, env, allowDefaultLocation } = options
  const logger = options.logger ?? silentLogger
  const now = options.now ?? (() => new Date())
  const donePath = Path.join(userDataDir, ImportDoneMarker)
  const pendingPath = Path.join(userDataDir, ImportPendingMarker)

  const pending = Fs.existsSync(pendingPath)
  if (Fs.existsSync(donePath) && !pending) {
    return 'already-done'
  }

  const hasExplicitSource = env[ImportSourceEnvVar] !== undefined
  if (!hasExplicitSource && !allowDefaultLocation) {
    return 'disabled'
  }

  const source = resolveImportSource(
    env,
    options.appDataDir,
    allowDefaultLocation
  )

  if (source === null) {
    logger.info('No GitHub Desktop profile to import repositories from')
    if (pending) {
      removeFile(pendingPath)
    } else if (!hasExplicitSource) {
      // First run without a GitHub Desktop profile: there is nothing to
      // import, and a profile that shows up later is not a first run. The
      // menu item remains for that.
      writeMarker(donePath, 'no-source', now, logger)
    }
    return 'no-source'
  }

  if (
    requiresSourceAppClosed(source, options.appDataDir) &&
    isSourceAppRunningNow(options.listProcesses)
  ) {
    logger.info(
      'Not importing repositories: GitHub Desktop is running (or could not ' +
        'be checked)'
    )
    removeFile(pendingPath)

    if (!allowDefaultLocation || hasExplicitSource) {
      return 'blocked'
    }

    if (!Fs.existsSync(donePath)) {
      writeMarker(donePath, 'deferred-source-app-running', now, logger)
    }
    return 'deferred'
  }

  try {
    const result = importRepositories(source, userDataDir, { now })

    if (result.status === 'source-missing') {
      removeFile(pendingPath)
      return 'no-source'
    }

    logger.info(
      `Repository import from GitHub Desktop: ${result.status}` +
        (result.backupDirectory !== undefined
          ? ` (previous list backed up to ${result.backupDirectory})`
          : '')
    )
    if (result.status === 'imported') {
      writeMarker(
        Path.join(userDataDir, StateResetMarker),
        result.status,
        now,
        logger
      )
    }
    writeMarker(donePath, result.status, now, logger)
    removeFile(pendingPath)
    return result.status
  } catch (e) {
    logger.error('Failed to import repositories from GitHub Desktop', e)
    removeFile(pendingPath)
    return 'failed'
  }
}

export type ScheduleImportOptions = Pick<
  IStartupImportOptions,
  | 'userDataDir'
  | 'appDataDir'
  | 'env'
  | 'allowDefaultLocation'
  | 'listProcesses'
>

export type ScheduleImportResult =
  | 'scheduled'
  | 'no-source'
  | 'source-app-running'

/**
 * Asks the next startup for an import by writing the pending marker. The
 * caller is expected to relaunch the app right after. Nothing is imported
 * here: the database is only safe to replace before any window has loaded.
 * GitHub Desktop has to be closed only for the real profile, as at startup.
 */
export function scheduleImportOnNextLaunch(
  options: ScheduleImportOptions
): ScheduleImportResult {
  const source = resolveImportSource(
    options.env,
    options.appDataDir,
    options.allowDefaultLocation
  )

  if (source === null) {
    return 'no-source'
  }

  if (
    requiresSourceAppClosed(source, options.appDataDir) &&
    isSourceAppRunningNow(options.listProcesses)
  ) {
    return 'source-app-running'
  }

  Fs.mkdirSync(options.userDataDir, { recursive: true })
  Fs.writeFileSync(
    Path.join(options.userDataDir, ImportPendingMarker),
    new Date().toISOString()
  )
  return 'scheduled'
}

/**
 * Whether the renderer still has to reset the repository-keyed Local Storage
 * entries after an import (see StateResetMarker). Asking does not consume the
 * marker; only acknowledgeStateReset does, so a renderer that dies before it
 * finishes is asked again on the next launch.
 */
export function hasPendingStateReset(userDataDir: string): boolean {
  return Fs.existsSync(Path.join(userDataDir, StateResetMarker))
}

/** The renderer has reset its repository-keyed state: forget the marker. */
export function acknowledgeStateReset(userDataDir: string) {
  removeFile(Path.join(userDataDir, StateResetMarker))
}

function writeMarker(
  path: string,
  result: string,
  now: () => Date,
  logger: IImportLogger
) {
  try {
    Fs.mkdirSync(Path.dirname(path), { recursive: true })
    Fs.writeFileSync(
      path,
      JSON.stringify({ at: now().toISOString(), result }) + '\n'
    )
  } catch (e) {
    logger.warn(`Could not write ${Path.basename(path)}: ${e}`)
  }
}

function removeFile(path: string) {
  try {
    Fs.rmSync(path, { force: true })
  } catch {
    // Best effort: a stale marker only means the next launch tries again.
  }
}

function isDirectory(path: string): boolean {
  try {
    return Fs.statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Resolves symlinks in the longest existing prefix of the path, and follows a
 * dangling symlink to where it points.
 */
function realPathAllowingMissing(path: string, depth = 0): string {
  const resolved = Path.resolve(path)
  try {
    return Fs.realpathSync(resolved)
  } catch {
    const parent = Path.dirname(resolved)
    if (parent === resolved) {
      return resolved
    }

    const candidate = Path.join(
      realPathAllowingMissing(parent, depth),
      Path.basename(resolved)
    )

    try {
      if (depth < 32 && Fs.lstatSync(candidate).isSymbolicLink()) {
        return realPathAllowingMissing(
          Path.resolve(Path.dirname(candidate), Fs.readlinkSync(candidate)),
          depth + 1
        )
      }
    } catch {
      // Not a symlink, or gone: the plain candidate is the answer.
    }

    return candidate
  }
}

/**
 * Whether `path` is `directory` itself or something inside it. Both are
 * expected to be real paths (see realPathAllowingMissing).
 */
function isSameOrInside(path: string, directory: string): boolean {
  const relative = Path.relative(directory, path)
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${Path.sep}`) &&
      !Path.isAbsolute(relative))
  )
}
