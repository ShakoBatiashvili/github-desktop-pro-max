/* eslint-disable no-sync */

import { execFileSync } from 'child_process'
import * as Fs from 'fs'
import * as Path from 'path'
import { assertNever } from '../lib/fatal-error'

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
//
// WHEN AN EXISTING LIST MAY BE REPLACED
// Only when the user asks for it (File > Import Repositories from GitHub
// Desktop…, after a confirmation), and then the old list is backed up first.
// The import that runs by itself at the first launch never replaces anything:
// it only runs into a profile that has no repositories database yet, and
// otherwise records that it skipped. A backup is not what makes that safe:
// nobody asked for the replacement, and there is no way back in the UI.
//
// PATHS ARE COMPARED AS PLACES, NOT AS SPELLINGS
// The default macOS volume ignores case, so `.../github desktop` is the real
// GitHub Desktop profile too. Every comparison of two paths (is this the real
// profile, do these two profiles overlap) goes through realPathAllowingMissing,
// which asks the operating system for the canonical spelling, and
// isSameOrInside, which also compares device and inode numbers.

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

/**
 * Written in the destination when an automatic import failed and the user was
 * told, so that a failing import that is retried at later launches does not
 * show the notice again. A requested import always tells the user.
 */
export const ImportFailureNoticeMarker = '.promax-import-failure-notified'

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

  /**
   * Called once the copy is staged, right before an existing database is moved
   * out of the way. If it throws, nothing has been replaced and the import
   * fails with that error.
   */
  readonly beforeReplace?: () => void
}

/**
 * Where to import from: `PROMAX_IMPORT_SOURCE` if it is set, otherwise
 * `<appDataDir>/GitHub Desktop` but only when `allowDefaultLocation` is true.
 * Returns null if the chosen directory does not exist (or is not a directory).
 * A location that cannot be inspected (a permission error, say) throws instead:
 * that is not the same as there being nothing to import.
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
  /**
   * `__RELEASE_CHANNEL__`, the channel the build was made for. A development
   * build (`npm run build:dev`, run by `npm start`) is a packaged bundle
   * without `--user-data-dir` or `TEST_ENV`, so this is what tells it apart.
   */
  readonly releaseChannel: 'production' | 'beta' | 'test' | 'development'

  /** `app.isPackaged`. */
  readonly isPackaged: boolean

  /** `process.env.TEST_ENV` (a build-time constant, so empty in releases). */
  readonly testEnv: string | undefined

  /** Whether the command line has a `--user-data-dir` switch. */
  readonly hasUserDataDirSwitch: boolean
}

/**
 * Whether the real GitHub Desktop profile (`<appData>/GitHub Desktop`) may be
 * used when `PROMAX_IMPORT_SOURCE` is not set. Only a packaged production build
 * that is not a test build and has no `--user-data-dir` of its own may touch
 * it. Development builds (`npm start` included, although they run a packaged
 * bundle), unpackaged, test, e2e and isolated launches never do. This limits
 * only the default location: an explicit `PROMAX_IMPORT_SOURCE` is imported by
 * any launch, `--user-data-dir` included.
 */
export function isDefaultLocationAllowed(mode: ILaunchMode): boolean {
  return (
    mode.releaseChannel === 'production' &&
    mode.isPackaged &&
    !mode.testEnv &&
    !mode.hasUserDataDirSwitch
  )
}

/**
 * Whether `source` is the real GitHub Desktop profile, `<appData>/GitHub
 * Desktop`, however it was reached: through symlinks, or spelled with a
 * different case on a volume that ignores it. If the two cannot be compared,
 * it is assumed to be: the caller then insists on GitHub Desktop being closed.
 */
export function isDefaultImportSource(
  source: string,
  appDataDir: string
): boolean {
  const defaultLocation = Path.join(appDataDir, SourceAppDirectoryName)

  try {
    return isSamePlace(source, defaultLocation)
  } catch {
    return true
  }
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
 * resolved and case is canonicalised, it is not the source or inside it, and
 * the two profiles must not contain each other.
 *
 * If this throws, the destination's database is as it was (or, in the unlikely
 * case that a backup could not be moved back, still in the backup directory).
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

    options.beforeReplace?.()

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

  try {
    Fs.renameSync(target, database)
  } catch (e) {
    // Don't leave the empty backup directories behind. rmdir only ever removes
    // an empty directory, so this cannot take anything else with it.
    try {
      Fs.rmdirSync(Path.dirname(database))
      Fs.rmdirSync(directory)
    } catch {
      // Best effort.
    }
    throw e
  }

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

/**
 * Whether the app in `userDataDir` already has a repositories database: its
 * directory exists and holds anything at all (even only the files Chromium
 * creates when it opens an empty one), or something that is not a directory
 * is where the directory should be. A missing or empty directory is no
 * database. Throws if that cannot be told.
 */
export function hasRepositoriesDatabase(userDataDir: string): boolean {
  const target = Path.join(userDataDir, DatabaseDirectory)

  let stat: Fs.Stats
  try {
    stat = Fs.lstatSync(target)
  } catch (e) {
    if (isMissingPathError(e)) {
      return false
    }
    throw e
  }

  return !stat.isDirectory() || Fs.readdirSync(target).length > 0
}

/** Whether there is a database now when there was none, or the reverse. */
function databaseChanged(userDataDir: string, hadDatabase: boolean): boolean {
  try {
    return hasRepositoriesDatabase(userDataDir) !== hadDatabase
  } catch {
    return true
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
   * `PROMAX_IMPORT_SOURCE` is not set. False for development builds and for
   * unpackaged, test and `--user-data-dir` launches (`isDefaultLocationAllowed`).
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
   * First launch, and GitHub Desktop is (or may be) running, so nothing was
   * imported. Only ever returned for the default location of a packaged
   * production launch (see runStartupImport), and only once the done marker is on disk, so the
   * one-time notice that goes with it cannot repeat.
   */
  | 'deferred'
  /**
   * The user asked for an import (File > Import Repositories from GitHub
   * Desktop…) but GitHub Desktop is (or may be) running again at the relaunch,
   * so nothing was imported and the request is gone. Told to the user with a
   * message of its own, not the first-launch one.
   */
  | 'cancelled'
  /**
   * Like `deferred`, but for a launch that is not a first launch of the
   * packaged production app (a `PROMAX_IMPORT_SOURCE` that points at the real GitHub
   * Desktop profile), or when the done marker could not be written: nothing is
   * recorded and there is no notice.
   */
  | 'blocked'
  /**
   * First launch, but this app already has a repositories database. Nothing was
   * replaced: only an import the user asked for does that.
   */
  | 'skipped-destination-has-data'
  | 'imported'
  | 'nothing-to-import'
  | 'failed'
  /**
   * An automatic import failed (and will be retried while the profile is
   * empty), but the user was already told about an earlier failure, or that
   * cannot be recorded: no notice, so it cannot repeat at every launch.
   */
  | 'failed-already-told'

export type StartupNotice = 'deferred' | 'cancelled' | 'failed'

/**
 * The notice, if any, that the user has to see for the outcome of the startup
 * import. Every other outcome is silent.
 */
export function noticeForStartupOutcome(
  outcome: StartupImportOutcome
): StartupNotice | null {
  switch (outcome) {
    case 'deferred':
    case 'cancelled':
    case 'failed':
      return outcome
    case 'already-done':
    case 'disabled':
    case 'no-source':
    case 'blocked':
    case 'skipped-destination-has-data':
    case 'imported':
    case 'nothing-to-import':
    case 'failed-already-told':
      return null
    default:
      return assertNever(outcome, `Unknown startup import outcome: ${outcome}`)
  }
}

/**
 * The startup import. Run it once per launch, early, before any window loads
 * and only in the instance that owns the single-instance lock, so no window
 * has the database open.
 *
 * WHEN IT RUNS
 * - Automatically at most once per profile, at the first launch: it runs when
 *   no `.promax-import-done` marker exists, and every outcome except a failure
 *   writes that marker, so it never silently retries.
 * - Into an empty profile only. The automatic import never replaces anything:
 *   if this app already has a repositories database (one that holds anything at
 *   all) it records `skipped-destination-has-data` and leaves it alone, because
 *   nobody asked for the replacement and there is no way back in the UI. That is
 *   also what makes it safe that a failure leaves the done marker unwritten and
 *   the next launch tries again: if the app has run in between (and so has its
 *   own list, perhaps one the user has built since) the retry is skipped, and
 *   only an import that finds the profile still empty can happen. The backup
 *   is not what makes the retry safe.
 * - On request, when File > Import Repositories from GitHub Desktop… left a
 *   `.promax-import-pending` marker. That marker is written only by the menu
 *   flow, after the user confirmed and GitHub Desktop was closed, right before
 *   the relaunch. This is the only way an existing list is replaced, and the
 *   old list is backed up first. Startup consumes the marker exactly once,
 *   whatever happens (imported, nothing to import, failed, source gone, or
 *   GitHub Desktop running again), so a request is never retried by a later
 *   launch; the user can simply use the menu item again.
 *
 * GITHUB DESKTOP RUNNING
 * Only the real profile (`<appData>/GitHub Desktop`, however it is spelled)
 * needs GitHub Desktop to be closed; a fixture source (an explicit
 * `PROMAX_IMPORT_SOURCE` elsewhere) is imported regardless, so isolated
 * launches work while the real app is open. If the check says GitHub Desktop
 * is running, or it cannot be made, nothing is imported.
 * - At a first launch of a packaged production app (default location, no env
 *   override: the only launches that can defer, since development builds and
 *   unpackaged, test and `--user-data-dir` launches never resolve the default
 *   location) the done marker is written with the result `deferred-source-app-running` and the
 *   outcome is `deferred`, which makes the caller show the one-time notice
 *   pointing at the menu item. If that marker cannot be written the outcome is
 *   `blocked` instead, so the notice can never repeat.
 * - For a requested import the outcome is `cancelled`.
 *
 * ERRORS
 * Anything that goes wrong, including not being able to inspect the source
 * location at all, gives `failed` and never writes the done marker. A failed
 * requested import is always announced; a failed automatic one only the first
 * time (see ImportFailureNoticeMarker), after which it is
 * `failed-already-told`, and still retried while the profile is empty.
 *
 * After an import that replaced or created the database the state reset
 * marker, see StateResetMarker, is on disk. It is written before the database
 * is touched, and an import that then fails removes it again.
 */
export function runStartupImport(
  options: IStartupImportOptions
): StartupImportOutcome {
  const { userDataDir, env, allowDefaultLocation } = options
  const logger = options.logger ?? silentLogger
  const now = options.now ?? (() => new Date())
  const donePath = Path.join(userDataDir, ImportDoneMarker)
  const pendingPath = Path.join(userDataDir, ImportPendingMarker)
  const resetPath = Path.join(userDataDir, StateResetMarker)

  const pending = Fs.existsSync(pendingPath)
  if (Fs.existsSync(donePath) && !pending) {
    return 'already-done'
  }

  const hasExplicitSource = env[ImportSourceEnvVar] !== undefined
  if (!hasExplicitSource && !allowDefaultLocation) {
    return 'disabled'
  }

  // For the cleanup if the import fails after it wrote the state reset marker.
  let hadDatabase = false
  let wroteResetMarker = false

  try {
    const source = resolveImportSource(
      env,
      options.appDataDir,
      allowDefaultLocation
    )

    if (source === null) {
      logger.info('No GitHub Desktop profile to import repositories from')
      if (pending) {
        removeFile(pendingPath, logger)
      } else if (!hasExplicitSource) {
        // First run without a GitHub Desktop profile: there is nothing to
        // import, and a profile that shows up later is not a first run. The
        // menu item remains for that.
        writeMarker(donePath, 'no-source', now, logger)
      }
      return 'no-source'
    }

    hadDatabase = hasRepositoriesDatabase(userDataDir)

    if (!pending && hadDatabase) {
      logger.info(
        'Not importing repositories: this app already has a repository list'
      )
      writeMarker(donePath, 'skipped-destination-has-data', now, logger)
      return 'skipped-destination-has-data'
    }

    if (
      requiresSourceAppClosed(source, options.appDataDir) &&
      isSourceAppRunningNow(options.listProcesses)
    ) {
      logger.info(
        'Not importing repositories: GitHub Desktop is running (or could ' +
          'not be checked)'
      )

      if (pending) {
        removeFile(pendingPath, logger)
        return 'cancelled'
      }

      if (!allowDefaultLocation || hasExplicitSource) {
        return 'blocked'
      }

      return writeMarker(donePath, 'deferred-source-app-running', now, logger)
        ? 'deferred'
        : 'blocked'
    }

    // A marker from an earlier import that the renderer never acknowledged is
    // still good, and is not ours to remove if this attempt fails.
    const hadResetMarker = Fs.existsSync(resetPath)

    const result = importRepositories(source, userDataDir, {
      now,
      beforeReplace: () => {
        if (!hadResetMarker) {
          wroteResetMarker = true
          writeMarkerOrThrow(resetPath, 'importing', now)
        }
      },
    })

    if (result.status === 'source-missing') {
      removeFile(pendingPath, logger)
      return 'no-source'
    }

    logger.info(
      `Repository import from GitHub Desktop: ${result.status}` +
        (result.backupDirectory !== undefined
          ? ` (previous list backed up to ${result.backupDirectory})`
          : '')
    )
    writeMarker(donePath, result.status, now, logger)
    removeFile(pendingPath, logger)
    return result.status
  } catch (e) {
    logger.error('Failed to import repositories from GitHub Desktop', e)
    removeFile(pendingPath, logger)

    // The marker was written before the database was touched. If the import
    // failed without changing whether there is a database, nothing was
    // replaced, so the marker would only reset settings that are still valid.
    // If that cannot be told, keep it: resetting too much loses a few
    // settings, resetting too little applies them to the wrong repositories.
    if (wroteResetMarker && !databaseChanged(userDataDir, hadDatabase)) {
      removeFile(resetPath, logger)
    }

    if (pending) {
      return 'failed'
    }

    // An automatic import that fails is retried at the next launch for as long
    // as the profile is empty, so the user is only told the first time.
    const noticePath = Path.join(userDataDir, ImportFailureNoticeMarker)
    return !Fs.existsSync(noticePath) &&
      writeMarker(noticePath, 'failed', now, logger)
      ? 'failed'
      : 'failed-already-told'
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

/**
 * Writes a marker file, or throws. The content is only ever read by people.
 */
function writeMarkerOrThrow(path: string, result: string, now: () => Date) {
  Fs.mkdirSync(Path.dirname(path), { recursive: true })
  Fs.writeFileSync(
    path,
    JSON.stringify({ at: now().toISOString(), result }) + '\n'
  )
}

/** Writes a marker file. Failing to is logged; returns whether it worked. */
function writeMarker(
  path: string,
  result: string,
  now: () => Date,
  logger: IImportLogger
): boolean {
  try {
    writeMarkerOrThrow(path, result, now)
    return true
  } catch (e) {
    logger.error(`Could not write ${Path.basename(path)}`, e)
    return false
  }
}

function removeFile(path: string, logger?: IImportLogger) {
  try {
    Fs.rmSync(path, { force: true })
  } catch (e) {
    // Best effort: a stale marker only means the next launch tries again.
    logger?.warn(`Could not remove ${Path.basename(path)}: ${e}`)
  }
}

/**
 * Whether `path` is an existing directory. Only a path that is not there, or
 * has a non-directory in its way, is "no": any other failure (a permission
 * error, say) throws, because it does not mean that there is nothing to import.
 */
function isDirectory(path: string): boolean {
  try {
    return Fs.statSync(path).isDirectory()
  } catch (e) {
    if (isMissingPathError(e)) {
      return false
    }
    throw e
  }
}

/**
 * Resolves symlinks in the longest existing prefix of the path, and follows a
 * dangling symlink to where it points. The operating system picks the
 * spelling (`realpath.native`), so on a volume that ignores case a path that
 * differs only in case comes out as the one on disk; the JavaScript
 * implementation keeps whatever case it was given.
 */
function realPathAllowingMissing(path: string, depth = 0): string {
  const resolved = Path.resolve(path)
  try {
    return Fs.realpathSync.native(resolved)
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
 * `device:inode` of what the path points at, or null if there is nothing there
 * (or the file system has no usable inode numbers). Throws if it cannot tell.
 */
function identityOf(path: string): string | null {
  try {
    const stat = Fs.statSync(path, { bigint: true })
    return stat.ino === BigInt(0) ? null : `${stat.dev}:${stat.ino}`
  } catch (e) {
    if (isMissingPathError(e)) {
      return null
    }
    throw e
  }
}

/** Whether two paths are the same place, however they are spelled. */
function isSamePlace(a: string, b: string): boolean {
  if (realPathAllowingMissing(a) === realPathAllowingMissing(b)) {
    return true
  }

  const identity = identityOf(a)
  return identity !== null && identity === identityOf(b)
}

/**
 * Whether `path` is `directory` itself or something inside it, as places and
 * not as spellings: besides comparing canonical names (see
 * realPathAllowingMissing), it compares device and inode numbers, so a case
 * variant, or any other spelling of the same directory that a name comparison
 * misses, cannot slip through. `path` does not have to exist; the existing
 * directories above it are compared. Throws if that cannot be told.
 */
export function isSameOrInside(path: string, directory: string): boolean {
  const relative = Path.relative(directory, path)
  if (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${Path.sep}`) &&
      !Path.isAbsolute(relative))
  ) {
    return true
  }

  const directoryIdentity = identityOf(directory)
  if (directoryIdentity === null) {
    return false
  }

  for (let current = Path.resolve(path); ; ) {
    if (identityOf(current) === directoryIdentity) {
      return true
    }

    const parent = Path.dirname(current)
    if (parent === current) {
      return false
    }
    current = parent
  }
}
