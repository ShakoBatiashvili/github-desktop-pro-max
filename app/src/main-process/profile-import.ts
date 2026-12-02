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

/** The environment variable that points the importer at a profile directory. */
export const ImportSourceEnvVar = 'PROMAX_IMPORT_SOURCE'

/** Written in the destination once the automatic first-run import has run. */
export const ImportDoneMarker = '.promax-import-done'

/**
 * Written in the destination by File > Import Repositories from GitHub
 * Desktop… to ask the next startup for an import, even if it already ran.
 */
export const ImportPendingMarker = '.promax-import-pending'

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

/**
 * The names of the running processes, from `ps -axco comm` (run without a
 * shell). Throws if ps fails or lists nothing, which callers must treat as
 * "GitHub Desktop may be running".
 */
export function listRunningProcessNames(
  exec: ExecFileSync = execPs
): ReadonlyArray<string> {
  const names = parseProcessList(exec('ps', ['-axco', 'comm']))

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

  if (isSameOrInside(destination, source)) {
    throw new Error('Refusing to import a profile into itself')
  }

  const sourceDatabase = Path.join(source, DatabaseDirectory)
  const files = listDatabaseFiles(sourceDatabase)

  if (files === null) {
    return { status: 'nothing-to-import', copied: [] }
  }

  const now = options.now ?? (() => new Date())
  const target = Path.join(destination, DatabaseDirectory)
  const staging = Path.join(destination, StagingDirectory)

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
    backup = moveDatabaseAside(destination, target, now())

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
  now: Date
): IBackup | null {
  let stat: Fs.Stats
  try {
    stat = Fs.lstatSync(target)
  } catch {
    return null
  }

  if (stat.isDirectory() && Fs.readdirSync(target).length === 0) {
    Fs.rmdirSync(target)
    return null
  }

  const directory = uniqueBackupDirectory(destination, now)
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
    if (!Fs.existsSync(candidate)) {
      return candidate
    }
  }

  throw new Error('Could not find a free backup directory name')
}

/**
 * The names of the files to copy out of the source database directory, or null
 * if it isn't a database. Only plain files are read: LevelDB's `LOCK` is
 * skipped, and anything that is not a regular file (symlinks, directories) is
 * ignored.
 */
function listDatabaseFiles(directory: string): ReadonlyArray<string> | null {
  try {
    if (!Fs.lstatSync(directory).isDirectory()) {
      return null
    }

    const names = Fs.readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name !== 'LOCK')
      .map(entry => entry.name)
      .sort()

    // A LevelDB directory without CURRENT is not a database.
    return names.includes('CURRENT') ? names : null
  } catch {
    return null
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
  /** GitHub Desktop is (or may be) running, so nothing was done. */
  | 'deferred'
  | 'imported'
  | 'nothing-to-import'
  | 'failed'

/**
 * The startup import. Run it once per launch, early, before any window loads
 * and only in the instance that owns the single-instance lock, so no window
 * has the database open.
 *
 * It runs when no `.promax-import-done` marker exists in the destination, or
 * when the menu item left a `.promax-import-pending` marker; it never runs
 * while GitHub Desktop is running (or when that can't be checked), and then it
 * leaves everything as it was so the next launch tries again.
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

  if (isSourceAppRunningNow(options.listProcesses)) {
    logger.info(
      'Not importing repositories: GitHub Desktop is running (or could not ' +
        'be checked). Quit it and use File > Import Repositories from ' +
        'GitHub Desktop…'
    )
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

  if (isSourceAppRunningNow(options.listProcesses)) {
    return 'source-app-running'
  }

  Fs.mkdirSync(options.userDataDir, { recursive: true })
  Fs.writeFileSync(
    Path.join(options.userDataDir, ImportPendingMarker),
    new Date().toISOString()
  )
  return 'scheduled'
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

/** Resolves symlinks in the longest existing prefix of the path. */
function realPathAllowingMissing(path: string): string {
  const resolved = Path.resolve(path)
  try {
    return Fs.realpathSync(resolved)
  } catch {
    const parent = Path.dirname(resolved)
    return parent === resolved
      ? resolved
      : Path.join(realPathAllowingMissing(parent), Path.basename(resolved))
  }
}

/** Whether `path` is `directory` itself or something inside it. */
function isSameOrInside(path: string, directory: string): boolean {
  const relative = Path.relative(
    realPathAllowingMissing(directory),
    realPathAllowingMissing(path)
  )
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${Path.sep}`) &&
      !Path.isAbsolute(relative))
  )
}
