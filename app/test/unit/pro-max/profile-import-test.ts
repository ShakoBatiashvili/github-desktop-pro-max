/* eslint-disable no-sync */

import { afterEach, beforeEach, describe, it, TestContext } from 'node:test'
import assert from 'node:assert'
import { createHash } from 'crypto'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'
import {
  acknowledgeStateReset,
  hasPendingStateReset,
  hasRepositoriesDatabase,
  IImportLogger,
  ImportDoneMarker,
  ImportFailureNoticeMarker,
  ImportPendingMarker,
  importRepositories,
  isDefaultImportSource,
  isDefaultLocationAllowed,
  isSameOrInside,
  isSourceAppRunning,
  isSourceAppRunningNow,
  listRunningProcessNames,
  noticeForStartupOutcome,
  parseProcessList,
  resolveImportSource,
  runStartupImport,
  scheduleImportOnNextLaunch,
  StartupImportOutcome,
  StateResetMarker,
} from '../../../src/main-process/profile-import'

// Everything in this file runs against a fixture profile built in a temp
// directory. Nothing here may ever read, list or stat the real GitHub Desktop
// profile: the temp `appDataDir` below stands in for
// `~/Library/Application Support`, and every call passes explicit `env` and
// process lists so neither the developer's shell nor the machine's running
// apps can leak in.

const DatabaseDir = Path.join('IndexedDB', 'file__0.indexeddb.leveldb')
const FixedNow = () => new Date('2026-12-02T10:11:12.345Z')
const BackupDirName = 'import-backup-2026-12-02T10-11-12-345Z'
const SecretToken = 'fixture-credential-excluded-from-import'

let root: string
let appDataDir: string
let source: string
let userData: string

function write(path: string, contents: string) {
  Fs.mkdirSync(Path.dirname(path), { recursive: true })
  Fs.writeFileSync(path, contents)
}

/**
 * A fake GitHub Desktop profile. Besides the repositories database it holds
 * everything that must never be imported: the account list (with a token) in
 * Local Storage, the install GUID, cookies, preferences, caches and logs.
 */
function buildFixtureProfile(dir: string) {
  const db = Path.join(dir, DatabaseDir)
  write(Path.join(db, 'CURRENT'), 'MANIFEST-000001\n')
  write(Path.join(db, 'MANIFEST-000001'), 'fixture manifest')
  write(Path.join(db, '000003.log'), 'fixture write-ahead log: repository rows')
  write(Path.join(db, '000004.ldb'), 'fixture table: repository rows')
  write(Path.join(db, 'LOCK'), '')
  write(Path.join(db, 'LOG'), 'fixture leveldb info log')

  const localStorage = Path.join(dir, 'Local Storage', 'leveldb')
  write(Path.join(localStorage, 'CURRENT'), 'MANIFEST-000001\n')
  write(
    Path.join(localStorage, '000003.log'),
    `users:[{"token":"${SecretToken}"}] pinned-repositories:[1,2]`
  )

  write(Path.join(dir, '.guid'), 'fixture-guid')
  write(Path.join(dir, '.update-id'), 'fixture-update-id')
  write(Path.join(dir, 'Cookies'), `cookie ${SecretToken}`)
  write(Path.join(dir, 'Preferences'), '{"fixture":"preferences"}')
  write(Path.join(dir, 'GPUCache', 'data_0'), 'cache')
  write(Path.join(dir, 'logs', 'desktop.production.log'), 'a log')
}

function listFiles(dir: string, base = dir): string[] {
  if (!Fs.existsSync(dir)) {
    return []
  }
  return Fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => {
      const path = Path.join(dir, entry.name)
      return entry.isDirectory()
        ? listFiles(path, base)
        : [Path.relative(base, path)]
    })
    .sort()
}

function hashTree(dir: string): string {
  const hash = createHash('sha256')
  const visit = (path: string) => {
    const stat = Fs.lstatSync(path)
    hash.update(
      `${Path.relative(dir, path)}|${stat.mode}|${stat.size}|${stat.mtimeMs}\n`
    )
    if (stat.isDirectory()) {
      for (const name of Fs.readdirSync(path).sort()) {
        visit(Path.join(path, name))
      }
    } else if (stat.isFile()) {
      hash.update(Fs.readFileSync(path))
    }
  }
  visit(dir)
  return hash.digest('hex')
}

function setPermissions(dir: string, dirMode: number, fileMode: number) {
  const visit = (path: string) => {
    const stat = Fs.lstatSync(path)
    if (stat.isDirectory()) {
      // Make the directory searchable before descending into it.
      Fs.chmodSync(path, 0o755)
      for (const name of Fs.readdirSync(path)) {
        visit(Path.join(path, name))
      }
      Fs.chmodSync(path, dirMode)
    } else if (stat.isFile()) {
      Fs.chmodSync(path, fileMode)
    }
  }
  visit(dir)
}

const lockDown = (dir: string) => setPermissions(dir, 0o555, 0o444)
const unlock = (dir: string) => setPermissions(dir, 0o755, 0o644)

function startupOptions(over: Partial<Parameters<typeof runStartupImport>[0]>) {
  return {
    userDataDir: userData,
    appDataDir,
    env: { PROMAX_IMPORT_SOURCE: source } as NodeJS.ProcessEnv,
    allowDefaultLocation: false,
    listProcesses: () => ['launchd', 'Finder', 'GitHub Desktop Pro Max'],
    now: FixedNow,
    ...over,
  }
}

/** The backup directories in the destination, empty ones included. */
function backupDirectories(): string[] {
  return Fs.readdirSync(userData).filter(name =>
    name.startsWith('import-backup-')
  )
}

/** A logger that keeps what it was asked to log. */
function recordingLogger() {
  const messages = new Array<string>()
  const logger: IImportLogger = {
    info: () => {},
    warn: message => messages.push(message),
    error: message => messages.push(message),
  }
  return { logger, messages }
}

/**
 * Whether the temp volume ignores case (the default for macOS), which is a
 * property of the volume and not of the code under test. When it does not, a
 * differently-cased path is a different place, so the test is skipped.
 */
function requireCaseInsensitiveVolume(t: TestContext): boolean {
  const probe = Path.join(root, 'CaseProbe')
  Fs.mkdirSync(probe)
  const insensitive = Fs.existsSync(Path.join(root, 'caseprobe'))
  Fs.rmdirSync(probe)

  if (!insensitive) {
    t.skip(
      'the temp volume is case-sensitive, so a differently-cased path is a different place'
    )
  }

  return insensitive
}

beforeEach(() => {
  root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'promax-import-test-'))
  appDataDir = Path.join(root, 'appData')
  source = Path.join(root, 'source-profile')
  userData = Path.join(appDataDir, 'GitHub Desktop Pro Max')
  Fs.mkdirSync(userData, { recursive: true })
  buildFixtureProfile(source)
})

afterEach(() => {
  // A failed immutability test may leave the fixture read-only.
  unlock(root)
  Fs.rmSync(root, { recursive: true, force: true })
})

describe('resolveImportSource', () => {
  it('prefers PROMAX_IMPORT_SOURCE over the default location', () => {
    const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
    buildFixtureProfile(defaultProfile)

    assert.strictEqual(
      resolveImportSource({ PROMAX_IMPORT_SOURCE: source }, appDataDir, true),
      source
    )
  })

  it('uses PROMAX_IMPORT_SOURCE even when the default location is not allowed', () => {
    assert.strictEqual(
      resolveImportSource({ PROMAX_IMPORT_SOURCE: source }, appDataDir, false),
      source
    )
  })

  it('ignores the default location when it is not allowed', () => {
    buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))

    assert.strictEqual(resolveImportSource({}, appDataDir, false), null)
  })

  it('uses <appData>/GitHub Desktop when the default location is allowed', () => {
    const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
    buildFixtureProfile(defaultProfile)

    assert.strictEqual(
      resolveImportSource({}, appDataDir, true),
      defaultProfile
    )
  })

  it('returns null when the default location does not exist or is not a directory', () => {
    assert.strictEqual(resolveImportSource({}, appDataDir, true), null)

    write(Path.join(appDataDir, 'GitHub Desktop'), 'a file, not a directory')
    assert.strictEqual(resolveImportSource({}, appDataDir, true), null)
  })

  it('does not fall back to the default location when PROMAX_IMPORT_SOURCE is set but is not a directory', () => {
    buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))

    assert.strictEqual(
      resolveImportSource(
        { PROMAX_IMPORT_SOURCE: Path.join(root, 'does-not-exist') },
        appDataDir,
        true
      ),
      null
    )
    assert.strictEqual(
      resolveImportSource({ PROMAX_IMPORT_SOURCE: '' }, appDataDir, true),
      null
    )
  })

  it('never reads the default location when the injected appData directory is a temp directory', () => {
    // The default location is derived only from the injected directory.
    const resolved = resolveImportSource({}, appDataDir, true)
    assert.ok(resolved === null || resolved.startsWith(root))
  })

  describe('a location that cannot be inspected', () => {
    function lockedAppData() {
      const locked = Path.join(root, 'locked-appdata')
      Fs.mkdirSync(locked)
      Fs.chmodSync(locked, 0o000)
      return locked
    }

    it('only treats a missing path (ENOENT) or a file in the way (ENOTDIR) as no source', () => {
      write(Path.join(root, 'a-file'), 'x')

      assert.strictEqual(
        resolveImportSource({}, Path.join(root, 'no-appdata'), true),
        null
      )
      assert.strictEqual(
        resolveImportSource({}, Path.join(root, 'a-file'), true),
        null,
        'ENOTDIR'
      )
      assert.strictEqual(
        resolveImportSource(
          { PROMAX_IMPORT_SOURCE: Path.join(root, 'a-file', 'x') },
          appDataDir,
          true
        ),
        null,
        'ENOTDIR for an explicit source'
      )
    })

    it('throws, instead of reporting no source, when the default location cannot be inspected', () => {
      assert.throws(() => resolveImportSource({}, lockedAppData(), true))
    })

    it('throws when an explicit source cannot be inspected', () => {
      assert.throws(() =>
        resolveImportSource(
          { PROMAX_IMPORT_SOURCE: Path.join(lockedAppData(), 'profile') },
          appDataDir,
          false
        )
      )
    })
  })
})

describe('isSourceAppRunning', () => {
  it('is true only when GitHub Desktop is listed', () => {
    assert.strictEqual(
      isSourceAppRunning(['launchd', 'GitHub Desktop', 'Finder']),
      true
    )
    assert.strictEqual(isSourceAppRunning(['launchd', 'Finder']), false)
    assert.strictEqual(isSourceAppRunning([]), false)
  })

  it('does not match look-alike names', () => {
    assert.strictEqual(
      isSourceAppRunning([
        'GitHub Desktop Pro Max',
        'GitHub Desktop Helper',
        'GitHub Desktop Helper (Renderer)',
        'github desktop',
        'COMM',
      ]),
      false
    )
  })

  it('ignores surrounding whitespace in the process list', () => {
    assert.strictEqual(isSourceAppRunning(['  GitHub Desktop  ']), true)
  })
})

describe('isSourceAppRunningNow (fails closed)', () => {
  it('treats GitHub Desktop as running when the process list cannot be read', () => {
    assert.strictEqual(
      isSourceAppRunningNow(() => {
        throw new Error('ps is not available')
      }),
      true
    )
  })

  it('treats GitHub Desktop as running when the process list is empty', () => {
    assert.strictEqual(
      isSourceAppRunningNow(() => []),
      true
    )
  })

  it('reports the real answer when the process list is readable', () => {
    assert.strictEqual(
      isSourceAppRunningNow(() => ['launchd', 'GitHub Desktop']),
      true
    )
    assert.strictEqual(
      isSourceAppRunningNow(() => ['launchd', 'Finder']),
      false
    )
  })
})

describe('listRunningProcessNames', () => {
  it('parses `ps -axco comm` output and drops the header', () => {
    assert.deepStrictEqual(
      parseProcessList(
        'COMM\nlaunchd\nGitHub Desktop\nGitHub Desktop Helper\n'
      ),
      ['launchd', 'GitHub Desktop', 'GitHub Desktop Helper']
    )
  })

  it('runs /bin/ps by absolute path with execFile semantics (no shell, no PATH lookup)', () => {
    const calls = new Array<[string, ReadonlyArray<string>]>()
    const names = listRunningProcessNames((file, args) => {
      calls.push([file, args])
      return 'COMM\nlaunchd\nFinder\n'
    })

    assert.deepStrictEqual(names, ['launchd', 'Finder'])
    assert.deepStrictEqual(calls, [['/bin/ps', ['-axco', 'comm']]])
  })

  it('throws when ps fails or lists nothing, so callers fail closed', () => {
    assert.throws(() =>
      listRunningProcessNames(() => {
        throw new Error('spawn ps ENOENT')
      })
    )
    assert.throws(() => listRunningProcessNames(() => 'COMM\n'))
  })
})

describe('isDefaultLocationAllowed', () => {
  const channels = ['production', 'beta', 'test', 'development'] as const

  it('allows the real GitHub Desktop profile only for a packaged production build, not a test build, without its own --user-data-dir', () => {
    for (const releaseChannel of channels) {
      for (const isPackaged of [true, false]) {
        for (const testEnv of [undefined, '', '1']) {
          for (const hasUserDataDirSwitch of [true, false]) {
            const mode = {
              releaseChannel,
              isPackaged,
              testEnv,
              hasUserDataDirSwitch,
            }
            assert.strictEqual(
              isDefaultLocationAllowed(mode),
              releaseChannel === 'production' &&
                isPackaged &&
                !testEnv &&
                !hasUserDataDirSwitch,
              JSON.stringify(mode)
            )
          }
        }
      }
    }
  })

  it('is true for exactly one combination', () => {
    const allowed = {
      releaseChannel: 'production',
      isPackaged: true,
      testEnv: undefined,
      hasUserDataDirSwitch: false,
    } as const

    assert.strictEqual(isDefaultLocationAllowed(allowed), true)
    assert.strictEqual(
      isDefaultLocationAllowed({ ...allowed, releaseChannel: 'development' }),
      false,
      // `npm start` runs the dist bundle: packaged, no --user-data-dir, no
      // TEST_ENV. Only the channel keeps it off GitHub Desktop's profile.
      'a development build, even packaged (npm start)'
    )
    assert.strictEqual(
      isDefaultLocationAllowed({ ...allowed, isPackaged: false }),
      false,
      'unpackaged launches'
    )
    assert.strictEqual(
      isDefaultLocationAllowed({ ...allowed, testEnv: '1' }),
      false,
      'test builds'
    )
    assert.strictEqual(
      isDefaultLocationAllowed({ ...allowed, hasUserDataDirSwitch: true }),
      false,
      'launches with their own --user-data-dir (e2e, isolated launches)'
    )
  })

  it('is what the startup import and the menu import both use, with the build channel', () => {
    // The two call sites (main.ts at startup, the File menu item) reach the
    // importer only through getImportContext in the glue.
    const glue = Fs.readFileSync(
      Path.join(
        __dirname,
        '..',
        '..',
        '..',
        'src',
        'main-process',
        'profile-import-glue.ts'
      ),
      'utf8'
    )

    assert.match(
      glue,
      /isDefaultLocationAllowed\(\{\s*releaseChannel: __RELEASE_CHANNEL__,\s*isPackaged: app\.isPackaged,\s*testEnv: process\.env\.TEST_ENV,\s*hasUserDataDirSwitch: app\.commandLine\.hasSwitch\('user-data-dir'\),?\s*\}\)/
    )
    assert.match(glue, /allowDefaultLocation: allowDefaultLocation\(\),/)
    assert.match(
      glue,
      /runStartupImport\(\{ \.\.\.getImportContext\(\), logger \}\)/
    )
    assert.match(glue, /const context = getImportContext\(\)/)
    assert.strictEqual(
      glue.match(/isDefaultLocationAllowed\(/g)?.length,
      1,
      'one place computes the launch mode'
    )
  })
})

describe('isDefaultImportSource', () => {
  it('is true only for <appData>/GitHub Desktop', () => {
    const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
    buildFixtureProfile(defaultProfile)

    assert.strictEqual(isDefaultImportSource(defaultProfile, appDataDir), true)
    assert.strictEqual(isDefaultImportSource(source, appDataDir), false)
    assert.strictEqual(isDefaultImportSource(userData, appDataDir), false)
  })

  it('sees through symlinks to the default location', () => {
    const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
    buildFixtureProfile(defaultProfile)
    const link = Path.join(root, 'link-to-default')
    Fs.symlinkSync(defaultProfile, link)

    assert.strictEqual(isDefaultImportSource(link, appDataDir), true)
  })
})

describe('differently-cased paths on a case-insensitive volume', () => {
  const defaultProfile = () => Path.join(appDataDir, 'GitHub Desktop')

  it('isDefaultImportSource sees a differently-cased spelling of the default location', t => {
    if (!requireCaseInsensitiveVolume(t)) {
      return
    }
    buildFixtureProfile(defaultProfile())

    for (const spelling of [
      Path.join(appDataDir, 'github desktop'),
      Path.join(appDataDir, 'GITHUB DESKTOP'),
      Path.join(root, 'APPDATA', 'GitHub Desktop'),
    ]) {
      assert.strictEqual(
        isDefaultImportSource(spelling, appDataDir),
        true,
        spelling
      )
    }
    assert.strictEqual(isDefaultImportSource(source, appDataDir), false)
  })

  it('keeps the running check for a PROMAX_IMPORT_SOURCE that spells the default location differently', t => {
    if (!requireCaseInsensitiveVolume(t)) {
      return
    }
    buildFixtureProfile(defaultProfile())
    let listed = false

    const outcome = runStartupImport(
      startupOptions({
        env: { PROMAX_IMPORT_SOURCE: Path.join(appDataDir, 'github desktop') },
        listProcesses: () => {
          listed = true
          return ['launchd', 'GitHub Desktop']
        },
      })
    )

    assert.strictEqual(listed, true, 'the process list must be consulted')
    assert.strictEqual(outcome, 'blocked')
    assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('imports from that spelling once GitHub Desktop is closed', t => {
    if (!requireCaseInsensitiveVolume(t)) {
      return
    }
    buildFixtureProfile(defaultProfile())

    const outcome = runStartupImport(
      startupOptions({
        env: { PROMAX_IMPORT_SOURCE: Path.join(appDataDir, 'github desktop') },
        listProcesses: () => ['launchd'],
      })
    )

    assert.strictEqual(outcome, 'imported')
  })

  it('scheduleImportOnNextLaunch keeps the running check for that spelling too', t => {
    if (!requireCaseInsensitiveVolume(t)) {
      return
    }
    buildFixtureProfile(defaultProfile())

    const result = scheduleImportOnNextLaunch({
      userDataDir: userData,
      appDataDir,
      env: { PROMAX_IMPORT_SOURCE: Path.join(appDataDir, 'github desktop') },
      allowDefaultLocation: false,
      listProcesses: () => ['GitHub Desktop'],
    })

    assert.strictEqual(result, 'source-app-running')
    assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
  })

  it('isSameOrInside compares places, not spellings', t => {
    if (!requireCaseInsensitiveVolume(t)) {
      return
    }
    const shouted = Path.join(root, 'SOURCE-PROFILE')

    assert.strictEqual(isSameOrInside(shouted, source), true, 'the same place')
    assert.strictEqual(
      isSameOrInside(Path.join(shouted, 'not', 'there', 'yet'), source),
      true,
      'a path that does not exist yet, below a differently-cased directory'
    )
    assert.strictEqual(
      isSameOrInside(Path.join(shouted, 'IndexedDB'), source),
      true
    )
    assert.strictEqual(isSameOrInside(root, source), false, 'its parent')
    assert.strictEqual(
      isSameOrInside(Path.join(root, 'other'), source),
      false,
      'a sibling'
    )
  })

  describe('the overlap guard', () => {
    it('refuses a destination inside the source when only the case differs, and writes nothing into the source', t => {
      if (!requireCaseInsensitiveVolume(t)) {
        return
      }
      const before = hashTree(source)
      const filesBefore = listFiles(source)

      assert.throws(() =>
        importRepositories(
          source,
          Path.join(root, 'SOURCE-PROFILE', 'userdata'),
          { now: FixedNow }
        )
      )

      assert.strictEqual(hashTree(source), before)
      assert.deepStrictEqual(listFiles(source), filesBefore)
      assert.ok(!Fs.existsSync(Path.join(source, 'userdata')))
    })

    it('refuses a source inside the destination when only the case differs', t => {
      if (!requireCaseInsensitiveVolume(t)) {
        return
      }
      const nested = Path.join(userData, 'profiles', 'github-desktop')
      buildFixtureProfile(nested)
      const before = hashTree(nested)

      assert.throws(() =>
        importRepositories(
          nested,
          Path.join(appDataDir, 'GITHUB DESKTOP PRO MAX'),
          {
            now: FixedNow,
          }
        )
      )

      assert.strictEqual(hashTree(nested), before)
      assert.ok(!Fs.existsSync(Path.join(userData, '.promax-import-staging')))
    })

    it('refuses the same directory spelled with a different case', t => {
      if (!requireCaseInsensitiveVolume(t)) {
        return
      }
      const before = hashTree(source)

      assert.throws(() =>
        importRepositories(source, Path.join(root, 'SOURCE-PROFILE'), {
          now: FixedNow,
        })
      )

      assert.strictEqual(hashTree(source), before)
    })

    it('refuses a destination that reaches the source through a differently-cased symlink', t => {
      if (!requireCaseInsensitiveVolume(t)) {
        return
      }
      const inside = Path.join(source, 'nested')
      Fs.mkdirSync(inside)
      const before = hashTree(source)
      Fs.symlinkSync(
        Path.join(root, 'SOURCE-PROFILE', 'nested'),
        Path.join(root, 'destination-link')
      )

      assert.throws(() =>
        importRepositories(source, Path.join(root, 'destination-link'), {
          now: FixedNow,
        })
      )

      assert.strictEqual(hashTree(source), before)
    })
  })
})

describe('hasRepositoriesDatabase', () => {
  const databasePath = () => Path.join(userData, DatabaseDir)

  it('is false when there is no database directory, or only an empty one', () => {
    assert.strictEqual(hasRepositoriesDatabase(userData), false)

    Fs.mkdirSync(databasePath(), { recursive: true })
    assert.strictEqual(hasRepositoriesDatabase(userData), false)
  })

  it('is false when a file is in the way of the IndexedDB directory (ENOTDIR)', () => {
    write(Path.join(userData, 'IndexedDB'), 'a file')

    assert.strictEqual(hasRepositoriesDatabase(userData), false)
  })

  it('is true for a database directory with anything in it, even only the LOCK file Chromium creates', () => {
    write(Path.join(databasePath(), 'LOCK'), '')

    assert.strictEqual(hasRepositoriesDatabase(userData), true)
  })

  it('is true when the database path is not a directory (a file or a symlink)', () => {
    write(databasePath(), 'a file')
    assert.strictEqual(hasRepositoriesDatabase(userData), true)

    Fs.rmSync(databasePath())
    Fs.symlinkSync(Path.join(root, 'nowhere'), databasePath())
    assert.strictEqual(hasRepositoriesDatabase(userData), true)
  })

  it('throws when it cannot tell', () => {
    Fs.mkdirSync(databasePath(), { recursive: true })
    Fs.chmodSync(Path.join(userData, 'IndexedDB'), 0o000)

    assert.throws(() => hasRepositoriesDatabase(userData))
  })
})

describe('importRepositories', () => {
  it('copies only the repositories database', () => {
    const result = importRepositories(source, userData, { now: FixedNow })

    assert.strictEqual(result.status, 'imported')
    assert.deepStrictEqual(listFiles(userData), [
      Path.join(DatabaseDir, '000003.log'),
      Path.join(DatabaseDir, '000004.ldb'),
      Path.join(DatabaseDir, 'CURRENT'),
      Path.join(DatabaseDir, 'LOG'),
      Path.join(DatabaseDir, 'MANIFEST-000001'),
    ])
    assert.deepStrictEqual(
      [...result.copied].sort(),
      listFiles(userData),
      'copied lists exactly what was written'
    )
    for (const copied of result.copied) {
      assert.ok(copied.startsWith(`${DatabaseDir}${Path.sep}`), copied)
    }
    assert.strictEqual(
      Fs.readFileSync(Path.join(userData, DatabaseDir, '000004.ldb'), 'utf8'),
      'fixture table: repository rows'
    )
  })

  it('skips the leveldb LOCK file', () => {
    const result = importRepositories(source, userData, { now: FixedNow })

    assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir, 'LOCK')))
    assert.ok(!result.copied.some(path => path.endsWith('LOCK')))
  })

  it('does not copy .guid, tokens or preferences', () => {
    importRepositories(source, userData, { now: FixedNow })

    const written = listFiles(userData)
    for (const forbidden of [
      '.guid',
      '.update-id',
      'Cookies',
      'Preferences',
      'Local Storage',
      'GPUCache',
      'logs',
    ]) {
      assert.ok(
        !written.some(path => path.split(Path.sep).includes(forbidden)),
        `${forbidden} must not be copied`
      )
    }

    for (const path of written) {
      const contents = Fs.readFileSync(Path.join(userData, path), 'utf8')
      assert.ok(!contents.includes(SecretToken), `${path} leaks a token`)
    }
  })

  it('does not copy Local Storage: pins share it with the accounts (users) key, so there is no clean split', () => {
    importRepositories(source, userData, { now: FixedNow })

    assert.ok(!Fs.existsSync(Path.join(userData, 'Local Storage')))
    for (const path of listFiles(userData)) {
      const contents = Fs.readFileSync(Path.join(userData, path), 'utf8')
      assert.ok(!contents.includes('pinned-repositories'), path)
      assert.ok(!contents.includes('users:'), path)
    }
  })

  it('leaves the destination account and preference files untouched', () => {
    write(Path.join(userData, 'Local Storage', 'leveldb', 'CURRENT'), 'mine')
    write(Path.join(userData, '.guid'), 'my-own-guid')

    importRepositories(source, userData, { now: FixedNow })

    assert.strictEqual(
      Fs.readFileSync(
        Path.join(userData, 'Local Storage', 'leveldb', 'CURRENT'),
        'utf8'
      ),
      'mine'
    )
    assert.strictEqual(
      Fs.readFileSync(Path.join(userData, '.guid'), 'utf8'),
      'my-own-guid'
    )
  })

  it('never modifies the source (hash tree before and after, and the source is chmod 555)', () => {
    const filesBefore = listFiles(source)
    lockDown(source)
    const before = hashTree(source)

    const result = importRepositories(source, userData, { now: FixedNow })

    assert.strictEqual(result.status, 'imported')
    assert.strictEqual(hashTree(source), before)
    assert.strictEqual(Fs.statSync(source).mode & 0o777, 0o555)
    assert.deepStrictEqual(
      listFiles(source),
      filesBefore,
      'no file was created in or removed from the source'
    )
  })

  it('leaves the imported files writable even when the source is read-only', () => {
    lockDown(source)

    importRepositories(source, userData, { now: FixedNow })

    for (const path of listFiles(userData)) {
      const mode = Fs.statSync(Path.join(userData, path)).mode
      assert.ok((mode & 0o600) === 0o600, `${path} must be owner-writable`)
    }
    const dir = Fs.statSync(Path.join(userData, DatabaseDir)).mode
    assert.ok((dir & 0o700) === 0o700)
  })

  it('returns source-missing for a missing directory', () => {
    const result = importRepositories(Path.join(root, 'nope'), userData, {
      now: FixedNow,
    })

    assert.deepStrictEqual(result, { status: 'source-missing', copied: [] })
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('returns source-missing when the source is a file', () => {
    write(Path.join(root, 'a-file'), 'x')

    assert.strictEqual(
      importRepositories(Path.join(root, 'a-file'), userData, {
        now: FixedNow,
      }).status,
      'source-missing'
    )
  })

  it('returns nothing-to-import when the profile has no repositories database', () => {
    Fs.rmSync(Path.join(source, 'IndexedDB'), { recursive: true })

    assert.deepStrictEqual(
      importRepositories(source, userData, { now: FixedNow }),
      { status: 'nothing-to-import', copied: [] }
    )
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('returns nothing-to-import when the database directory holds no database', () => {
    Fs.rmSync(Path.join(source, DatabaseDir), { recursive: true })
    write(Path.join(source, DatabaseDir, 'LOCK'), '')

    assert.strictEqual(
      importRepositories(source, userData, { now: FixedNow }).status,
      'nothing-to-import'
    )
  })

  it('backs up an existing destination database instead of overwriting it', () => {
    const existing = Path.join(userData, DatabaseDir)
    write(Path.join(existing, 'CURRENT'), 'my own manifest')
    write(Path.join(existing, '000009.ldb'), 'my own repositories')

    const result = importRepositories(source, userData, { now: FixedNow })

    assert.strictEqual(result.status, 'imported')
    // The imported database replaced the old one...
    assert.ok(!Fs.existsSync(Path.join(existing, '000009.ldb')))
    assert.strictEqual(
      Fs.readFileSync(Path.join(existing, 'CURRENT'), 'utf8'),
      'MANIFEST-000001\n'
    )
    // ...which was moved, whole, into this app's own userData.
    const backup = Path.join(userData, BackupDirName, DatabaseDir)
    assert.strictEqual(
      Fs.readFileSync(Path.join(backup, 'CURRENT'), 'utf8'),
      'my own manifest'
    )
    assert.strictEqual(
      Fs.readFileSync(Path.join(backup, '000009.ldb'), 'utf8'),
      'my own repositories'
    )
    assert.strictEqual(
      result.backupDirectory,
      Path.join(userData, BackupDirName)
    )
  })

  it('does not create a backup when there is no existing destination database', () => {
    const result = importRepositories(source, userData, { now: FixedNow })

    assert.strictEqual(result.backupDirectory, undefined)
    assert.ok(!Fs.existsSync(Path.join(userData, BackupDirName)))
  })

  it('picks a fresh backup directory when one already exists', () => {
    write(Path.join(userData, BackupDirName, 'earlier'), 'earlier backup')
    write(Path.join(userData, DatabaseDir, 'CURRENT'), 'my own manifest')

    const result = importRepositories(source, userData, { now: FixedNow })

    assert.notStrictEqual(
      result.backupDirectory,
      Path.join(userData, BackupDirName)
    )
    assert.strictEqual(
      Fs.readFileSync(Path.join(userData, BackupDirName, 'earlier'), 'utf8'),
      'earlier backup'
    )
    assert.strictEqual(
      Fs.readFileSync(
        Path.join(result.backupDirectory ?? '', DatabaseDir, 'CURRENT'),
        'utf8'
      ),
      'my own manifest'
    )
  })

  it('leaves an existing destination database untouched when the copy fails', () => {
    const existing = Path.join(userData, DatabaseDir)
    write(Path.join(existing, 'CURRENT'), 'my own manifest')
    Fs.chmodSync(Path.join(source, DatabaseDir, '000004.ldb'), 0o000)

    assert.throws(() => importRepositories(source, userData, { now: FixedNow }))

    assert.strictEqual(
      Fs.readFileSync(Path.join(existing, 'CURRENT'), 'utf8'),
      'my own manifest'
    )
    assert.deepStrictEqual(listFiles(userData), [
      Path.join(DatabaseDir, 'CURRENT'),
    ])
  })

  it('does not treat an unreadable database directory as nothing to import', () => {
    Fs.chmodSync(Path.join(source, DatabaseDir), 0o000)

    assert.throws(() => importRepositories(source, userData, { now: FixedNow }))
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('does not treat an unreadable parent of the database as nothing to import', () => {
    Fs.chmodSync(Path.join(source, 'IndexedDB'), 0o000)

    assert.throws(() => importRepositories(source, userData, { now: FixedNow }))
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('refuses to import a profile into itself or into a directory inside it', () => {
    assert.throws(() => importRepositories(source, source, { now: FixedNow }))
    assert.throws(() =>
      importRepositories(source, Path.join(source, 'nested'), {
        now: FixedNow,
      })
    )
    assert.ok(!Fs.existsSync(Path.join(source, 'nested')))
  })

  describe('overlap guard', () => {
    function assertSourceIntact(profile: string, before: string) {
      assert.strictEqual(hashTree(profile), before)
      assert.ok(Fs.existsSync(Path.join(profile, DatabaseDir, 'CURRENT')))
    }

    it('refuses when the source is inside the destination', () => {
      const nested = Path.join(userData, 'profiles', 'github-desktop')
      buildFixtureProfile(nested)
      const before = hashTree(nested)

      assert.throws(() =>
        importRepositories(nested, userData, { now: FixedNow })
      )

      assertSourceIntact(nested, before)
      assert.ok(!Fs.existsSync(Path.join(userData, '.promax-import-staging')))
    })

    it('refuses when the source is the destination staging directory, which would otherwise be deleted', () => {
      const staging = Path.join(userData, '.promax-import-staging')
      buildFixtureProfile(staging)
      const before = hashTree(staging)

      assert.throws(() =>
        importRepositories(staging, userData, { now: FixedNow })
      )

      assertSourceIntact(staging, before)
    })

    it('refuses when the destination is a symlink into the source', () => {
      const inside = Path.join(source, 'nested')
      Fs.mkdirSync(inside)
      const before = hashTree(source)
      const link = Path.join(root, 'destination-link')
      Fs.symlinkSync(inside, link)

      assert.throws(() => importRepositories(source, link, { now: FixedNow }))

      assertSourceIntact(source, before)
    })

    it('refuses when the destination IndexedDB directory is a symlink into the source database', () => {
      const before = hashTree(source)
      Fs.symlinkSync(
        Path.join(source, 'IndexedDB'),
        Path.join(userData, 'IndexedDB')
      )

      assert.throws(() =>
        importRepositories(source, userData, { now: FixedNow })
      )

      assertSourceIntact(source, before)
      assert.ok(!Fs.existsSync(Path.join(source, '.promax-import-staging')))
    })

    it('refuses when the destination staging directory is a symlink into the source', () => {
      const before = hashTree(source)
      Fs.symlinkSync(
        Path.join(source, 'IndexedDB'),
        Path.join(userData, '.promax-import-staging')
      )

      assert.throws(() =>
        importRepositories(source, userData, { now: FixedNow })
      )

      assertSourceIntact(source, before)
    })

    it('does not follow a dangling symlink in the backup directory name into the source', () => {
      const before = hashTree(source)
      write(Path.join(userData, DatabaseDir, 'CURRENT'), 'my own manifest')
      Fs.symlinkSync(
        Path.join(source, 'not-yet-created'),
        Path.join(userData, BackupDirName)
      )

      const result = importRepositories(source, userData, { now: FixedNow })

      // The name was treated as taken: the backup went to a fresh directory.
      assertSourceIntact(source, before)
      assert.ok(!Fs.existsSync(Path.join(source, 'not-yet-created')))
      assert.strictEqual(
        result.backupDirectory,
        Path.join(userData, `${BackupDirName}-2`)
      )
      assert.ok(
        Fs.existsSync(
          Path.join(userData, `${BackupDirName}-2`, DatabaseDir, 'CURRENT')
        )
      )
    })
  })
})

describe('runStartupImport', () => {
  it('imports once and then does not run twice (marker present)', () => {
    const first = runStartupImport(startupOptions({}))
    assert.strictEqual(first, 'imported')
    assert.ok(Fs.existsSync(Path.join(userData, ImportDoneMarker)))

    // The source changes; a second launch must not look at it again.
    write(Path.join(source, DatabaseDir, '000004.ldb'), 'changed upstream')
    const second = runStartupImport(startupOptions({}))

    assert.strictEqual(second, 'already-done')
    assert.strictEqual(
      Fs.readFileSync(Path.join(userData, DatabaseDir, '000004.ldb'), 'utf8'),
      'fixture table: repository rows'
    )
    assert.ok(!listFiles(userData).some(f => f.startsWith('import-backup-')))
  })

  it('does not even resolve the source when the marker is present', () => {
    write(Path.join(userData, ImportDoneMarker), '')
    const calls = new Array<string>()

    const outcome = runStartupImport(
      startupOptions({
        listProcesses: () => {
          calls.push('listed')
          return []
        },
      })
    )

    assert.strictEqual(outcome, 'already-done')
    assert.deepStrictEqual(calls, [])
  })

  describe('deferral (the source app is running)', () => {
    /** A launch of the packaged app: the default location, no env override. */
    function packagedLaunch(
      over: Partial<Parameters<typeof runStartupImport>[0]> = {}
    ) {
      buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))
      return startupOptions({ env: {}, allowDefaultLocation: true, ...over })
    }

    const readDoneMarker = () =>
      JSON.parse(Fs.readFileSync(Path.join(userData, ImportDoneMarker), 'utf8'))

    it('defers while GitHub Desktop is running, and writes the done marker so it never silently retries', () => {
      const outcome = runStartupImport(
        packagedLaunch({ listProcesses: () => ['launchd', 'GitHub Desktop'] })
      )

      assert.strictEqual(outcome, 'deferred')
      assert.strictEqual(readDoneMarker().result, 'deferred-source-app-running')
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
      assert.ok(!Fs.existsSync(Path.join(userData, StateResetMarker)))

      // Later launches never retry, even with GitHub Desktop closed.
      assert.strictEqual(
        runStartupImport(packagedLaunch({ listProcesses: () => ['launchd'] })),
        'already-done'
      )
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
    })

    it('defers when the process list cannot be read (fails closed), and records it', () => {
      const outcome = runStartupImport(
        packagedLaunch({
          listProcesses: () => {
            throw new Error('ps blew up')
          },
        })
      )

      assert.strictEqual(outcome, 'deferred')
      assert.strictEqual(readDoneMarker().result, 'deferred-source-app-running')
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
    })

    it('does not overwrite an earlier done marker when a requested import is cancelled', () => {
      write(Path.join(userData, ImportDoneMarker), '{"result":"imported"}\n')
      write(Path.join(userData, ImportPendingMarker), '')

      const outcome = runStartupImport(
        packagedLaunch({ listProcesses: () => ['GitHub Desktop'] })
      )

      assert.strictEqual(outcome, 'cancelled')
      assert.strictEqual(readDoneMarker().result, 'imported')
    })

    it('does not ask for the first-launch notice when the done marker cannot be written, so it cannot repeat', () => {
      // A dangling symlink: it does not "exist", but writing through it fails.
      Fs.symlinkSync(
        Path.join(root, 'nowhere', 'marker'),
        Path.join(userData, ImportDoneMarker)
      )
      const { logger, messages } = recordingLogger()

      const outcome = runStartupImport(
        packagedLaunch({
          listProcesses: () => ['GitHub Desktop'],
          logger,
        })
      )

      assert.strictEqual(outcome, 'blocked')
      assert.ok(
        messages.some(m => m.includes(ImportDoneMarker)),
        'the failed write is logged'
      )
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
    })

    it('only ever defers (and so only ever asks for the one-time notice) for the default location of a packaged launch', () => {
      const running = () => ['launchd', 'GitHub Desktop']
      const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
      buildFixtureProfile(defaultProfile)

      // Fixture sources are never deferred, whatever the launch mode.
      for (const allowDefaultLocation of [true, false]) {
        const home = Fs.mkdtempSync(Path.join(root, 'ud-'))
        assert.notStrictEqual(
          runStartupImport(
            startupOptions({
              userDataDir: home,
              allowDefaultLocation,
              listProcesses: running,
            })
          ),
          'deferred'
        )
      }

      // A development, unpackaged or test launch never even resolves the
      // default location, so there is nothing to defer.
      const dev = Fs.mkdtempSync(Path.join(root, 'ud-'))
      assert.strictEqual(
        runStartupImport(
          startupOptions({
            userDataDir: dev,
            env: {},
            allowDefaultLocation: false,
            listProcesses: running,
          })
        ),
        'disabled'
      )
      assert.deepStrictEqual(listFiles(dev), [])

      // Pointing PROMAX_IMPORT_SOURCE at the real default location keeps the
      // running check, but it is not a first run: no marker, no notice.
      const explicit = Fs.mkdtempSync(Path.join(root, 'ud-'))
      assert.strictEqual(
        runStartupImport(
          startupOptions({
            userDataDir: explicit,
            env: { PROMAX_IMPORT_SOURCE: defaultProfile },
            allowDefaultLocation: false,
            listProcesses: running,
          })
        ),
        'blocked'
      )
      assert.deepStrictEqual(listFiles(explicit), [])

      // Only the packaged launch on the default location defers.
      const packaged = Fs.mkdtempSync(Path.join(root, 'ud-'))
      assert.strictEqual(
        runStartupImport(
          startupOptions({
            userDataDir: packaged,
            env: {},
            allowDefaultLocation: true,
            listProcesses: running,
          })
        ),
        'deferred'
      )
    })
  })

  describe('fixture sources do not need GitHub Desktop to be closed', () => {
    it('imports from a fixture source while GitHub Desktop is running, without even listing processes', () => {
      let listed = false

      const outcome = runStartupImport(
        startupOptions({
          listProcesses: () => {
            listed = true
            return ['launchd', 'GitHub Desktop']
          },
        })
      )

      assert.strictEqual(outcome, 'imported')
      assert.strictEqual(listed, false)
    })

    it('imports from a fixture source even when the process list cannot be read', () => {
      const outcome = runStartupImport(
        startupOptions({
          listProcesses: () => {
            throw new Error('ps blew up')
          },
        })
      )

      assert.strictEqual(outcome, 'imported')
    })

    it('keeps the check when PROMAX_IMPORT_SOURCE points at the default location', () => {
      const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
      buildFixtureProfile(defaultProfile)

      const outcome = runStartupImport(
        startupOptions({
          env: { PROMAX_IMPORT_SOURCE: defaultProfile },
          listProcesses: () => ['GitHub Desktop'],
        })
      )

      assert.strictEqual(outcome, 'blocked')
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
    })

    it('keeps the check for the default location', () => {
      buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))

      assert.strictEqual(
        runStartupImport(
          startupOptions({
            env: {},
            allowDefaultLocation: true,
            listProcesses: () => ['GitHub Desktop'],
          })
        ),
        'deferred'
      )
    })
  })

  it('does nothing, and writes no marker, when the default location is not allowed and no source is set', () => {
    buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))

    const outcome = runStartupImport(
      startupOptions({ env: {}, allowDefaultLocation: false })
    )

    assert.strictEqual(outcome, 'disabled')
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('imports from the default location when it is allowed', () => {
    const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
    buildFixtureProfile(defaultProfile)
    const before = hashTree(defaultProfile)

    const outcome = runStartupImport(
      startupOptions({ env: {}, allowDefaultLocation: true })
    )

    assert.strictEqual(outcome, 'imported')
    assert.ok(Fs.existsSync(Path.join(userData, DatabaseDir, 'CURRENT')))
    // Only the temp "appData" was ever read, and it was never written to.
    assert.strictEqual(hashTree(defaultProfile), before)
  })

  it('records that there was nothing to import when the default location does not exist', () => {
    const outcome = runStartupImport(
      startupOptions({ env: {}, allowDefaultLocation: true })
    )

    assert.strictEqual(outcome, 'no-source')
    assert.ok(Fs.existsSync(Path.join(userData, ImportDoneMarker)))
  })

  it('does not record anything when an explicit PROMAX_IMPORT_SOURCE is missing', () => {
    const outcome = runStartupImport(
      startupOptions({
        env: { PROMAX_IMPORT_SOURCE: Path.join(root, 'does-not-exist') },
        allowDefaultLocation: true,
      })
    )

    assert.strictEqual(outcome, 'no-source')
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('marks a profile without a repositories database as done', () => {
    Fs.rmSync(Path.join(source, 'IndexedDB'), { recursive: true })

    assert.strictEqual(
      runStartupImport(startupOptions({})),
      'nothing-to-import'
    )
    assert.ok(Fs.existsSync(Path.join(userData, ImportDoneMarker)))
  })

  describe('the automatic import only fills an empty profile', () => {
    const readDoneMarker = () =>
      JSON.parse(Fs.readFileSync(Path.join(userData, ImportDoneMarker), 'utf8'))

    function writeOwnDatabase() {
      write(Path.join(userData, DatabaseDir, 'CURRENT'), 'my own manifest')
      write(
        Path.join(userData, DatabaseDir, '000009.ldb'),
        'my own repositories'
      )
    }

    function assertOwnDatabaseKept() {
      assert.strictEqual(
        Fs.readFileSync(Path.join(userData, DatabaseDir, 'CURRENT'), 'utf8'),
        'my own manifest'
      )
      assert.strictEqual(
        Fs.readFileSync(Path.join(userData, DatabaseDir, '000009.ldb'), 'utf8'),
        'my own repositories'
      )
      assert.deepStrictEqual(backupDirectories(), [])
    }

    it('does not replace an existing repositories database, records that, and does not look at GitHub Desktop', () => {
      writeOwnDatabase()
      buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))
      let listed = false

      const outcome = runStartupImport(
        startupOptions({
          env: {},
          allowDefaultLocation: true,
          listProcesses: () => {
            listed = true
            return ['GitHub Desktop']
          },
        })
      )

      assert.strictEqual(outcome, 'skipped-destination-has-data')
      assert.strictEqual(
        readDoneMarker().result,
        'skipped-destination-has-data'
      )
      assertOwnDatabaseKept()
      assert.strictEqual(hasPendingStateReset(userData), false)
      assert.strictEqual(listed, false)
    })

    it('does so for a fixture source as well, and then never looks again', () => {
      writeOwnDatabase()

      assert.strictEqual(
        runStartupImport(startupOptions({})),
        'skipped-destination-has-data'
      )
      assert.strictEqual(runStartupImport(startupOptions({})), 'already-done')
      assertOwnDatabaseKept()
    })

    it('treats an empty database directory as no database', () => {
      Fs.mkdirSync(Path.join(userData, DatabaseDir), { recursive: true })

      assert.strictEqual(runStartupImport(startupOptions({})), 'imported')
      assert.ok(!listFiles(userData).some(f => f.startsWith('import-backup-')))
    })

    it('does not let a launch after a failed first launch replace the list that was built in between', () => {
      // First launch: the copy fails, so no done marker is written.
      const unreadable = Path.join(source, DatabaseDir, '000004.ldb')
      Fs.chmodSync(unreadable, 0o000)
      assert.strictEqual(runStartupImport(startupOptions({})), 'failed')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))

      // The app then ran, created its database and the user added repositories.
      Fs.chmodSync(unreadable, 0o644)
      writeOwnDatabase()

      // The source is readable now, but the retry must not replace that list.
      assert.strictEqual(
        runStartupImport(startupOptions({})),
        'skipped-destination-has-data'
      )
      assertOwnDatabaseKept()
    })

    it('retries a failed first launch while the profile is still empty', () => {
      const unreadable = Path.join(source, DatabaseDir, '000004.ldb')
      Fs.chmodSync(unreadable, 0o000)
      assert.strictEqual(runStartupImport(startupOptions({})), 'failed')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))

      Fs.chmodSync(unreadable, 0o644)

      assert.strictEqual(runStartupImport(startupOptions({})), 'imported')
    })

    it('records nothing for a missing explicit source, even when the profile has data', () => {
      writeOwnDatabase()

      const outcome = runStartupImport(
        startupOptions({
          env: { PROMAX_IMPORT_SOURCE: Path.join(root, 'does-not-exist') },
        })
      )

      assert.strictEqual(outcome, 'no-source')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))
    })

    it('fails, and records nothing, when it cannot tell whether the profile has data', () => {
      Fs.mkdirSync(Path.join(userData, 'IndexedDB'))
      Fs.chmodSync(Path.join(userData, 'IndexedDB'), 0o000)

      assert.strictEqual(runStartupImport(startupOptions({})), 'failed')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))
    })
  })

  it('does not write the done marker, but clears the pending marker, when the import fails', () => {
    write(Path.join(userData, ImportPendingMarker), '')
    Fs.chmodSync(Path.join(source, DatabaseDir, '000004.ldb'), 0o000)

    const outcome = runStartupImport(startupOptions({}))

    assert.strictEqual(outcome, 'failed')
    assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))
    assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
  })

  describe('pending marker (File > Import Repositories from GitHub Desktop…)', () => {
    it('imports on the next launch even though the done marker exists, and clears the marker', () => {
      write(Path.join(userData, ImportDoneMarker), '')
      write(Path.join(userData, DatabaseDir, 'CURRENT'), 'my own manifest')
      write(Path.join(userData, ImportPendingMarker), '')

      const outcome = runStartupImport(startupOptions({}))

      assert.strictEqual(outcome, 'imported')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
      assert.ok(Fs.existsSync(Path.join(userData, ImportDoneMarker)))
      assert.strictEqual(
        Fs.readFileSync(Path.join(userData, DatabaseDir, 'CURRENT'), 'utf8'),
        'MANIFEST-000001\n'
      )
      assert.strictEqual(
        Fs.readFileSync(
          Path.join(userData, BackupDirName, DatabaseDir, 'CURRENT'),
          'utf8'
        ),
        'my own manifest'
      )
    })

    it('cancels the request, once, when GitHub Desktop is running again at startup (it is not retried by a later launch, and it is not the first-launch notice)', () => {
      // The rule: the pending marker is written only by the menu flow, after
      // the user confirmed and GitHub Desktop was closed, right before the
      // relaunch. Startup consumes it exactly once, whatever happens.
      buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))
      write(Path.join(userData, ImportDoneMarker), '{"result":"imported"}\n')
      write(Path.join(userData, ImportPendingMarker), '')
      const options = startupOptions({
        env: {},
        allowDefaultLocation: true,
        listProcesses: () => ['GitHub Desktop'],
      })

      const outcome = runStartupImport(options)

      assert.strictEqual(outcome, 'cancelled')
      assert.notStrictEqual(outcome, 'deferred')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))

      // The next launch does nothing, even with GitHub Desktop closed.
      assert.strictEqual(
        runStartupImport({ ...options, listProcesses: () => ['launchd'] }),
        'already-done'
      )
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
    })

    it('cancels the request too when the process list cannot be read (fails closed)', () => {
      buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))
      write(Path.join(userData, ImportDoneMarker), '{"result":"imported"}\n')
      write(Path.join(userData, ImportPendingMarker), '')

      const outcome = runStartupImport(
        startupOptions({
          env: {},
          allowDefaultLocation: true,
          listProcesses: () => {
            throw new Error('ps blew up')
          },
        })
      )

      assert.strictEqual(outcome, 'cancelled')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
    })

    it('cancels the request, with the user told, even when PROMAX_IMPORT_SOURCE names the real profile', () => {
      const defaultProfile = Path.join(appDataDir, 'GitHub Desktop')
      buildFixtureProfile(defaultProfile)
      write(Path.join(userData, ImportDoneMarker), '{"result":"imported"}\n')
      write(Path.join(userData, ImportPendingMarker), '')

      const outcome = runStartupImport(
        startupOptions({
          env: { PROMAX_IMPORT_SOURCE: defaultProfile },
          listProcesses: () => ['GitHub Desktop'],
        })
      )

      assert.strictEqual(outcome, 'cancelled')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
    })

    it('scheduleImportOnNextLaunch writes the pending marker when GitHub Desktop is closed', () => {
      const result = scheduleImportOnNextLaunch({
        userDataDir: userData,
        appDataDir,
        env: { PROMAX_IMPORT_SOURCE: source },
        allowDefaultLocation: false,
        listProcesses: () => ['launchd'],
      })

      assert.strictEqual(result, 'scheduled')
      assert.ok(Fs.existsSync(Path.join(userData, ImportPendingMarker)))
      // Nothing is imported until the next launch.
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
    })

    it('scheduleImportOnNextLaunch refuses the default location while GitHub Desktop is running, or when that cannot be checked', () => {
      buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))

      for (const listProcesses of [
        () => ['GitHub Desktop'],
        () => {
          throw new Error('ps blew up')
        },
      ]) {
        const result = scheduleImportOnNextLaunch({
          userDataDir: userData,
          appDataDir,
          env: {},
          allowDefaultLocation: true,
          listProcesses,
        })

        assert.strictEqual(result, 'source-app-running')
        assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
      }
    })

    it('scheduleImportOnNextLaunch does not need GitHub Desktop to be closed for a fixture source', () => {
      let listed = false

      const result = scheduleImportOnNextLaunch({
        userDataDir: userData,
        appDataDir,
        env: { PROMAX_IMPORT_SOURCE: source },
        allowDefaultLocation: false,
        listProcesses: () => {
          listed = true
          return ['GitHub Desktop']
        },
      })

      assert.strictEqual(result, 'scheduled')
      assert.strictEqual(listed, false)
    })

    it('scheduleImportOnNextLaunch reports a missing profile', () => {
      const result = scheduleImportOnNextLaunch({
        userDataDir: userData,
        appDataDir,
        env: {},
        allowDefaultLocation: false,
        listProcesses: () => ['launchd'],
      })

      assert.strictEqual(result, 'no-source')
      assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
    })
  })
})

describe('state reset marker (repository-id keyed Local Storage after an import)', () => {
  const markerPath = () => Path.join(userData, StateResetMarker)

  it('is written when an import replaced or created the repositories database', () => {
    assert.strictEqual(runStartupImport(startupOptions({})), 'imported')

    assert.ok(Fs.existsSync(markerPath()))
    assert.strictEqual(hasPendingStateReset(userData), true)
  })

  it('is written when the import replaced an existing database (menu flow)', () => {
    write(Path.join(userData, ImportDoneMarker), '')
    write(Path.join(userData, ImportPendingMarker), '')
    write(Path.join(userData, DatabaseDir, 'CURRENT'), 'my own manifest')

    assert.strictEqual(runStartupImport(startupOptions({})), 'imported')

    assert.strictEqual(hasPendingStateReset(userData), true)
  })

  it('is not written when nothing was imported', () => {
    Fs.rmSync(Path.join(source, 'IndexedDB'), { recursive: true })
    assert.strictEqual(
      runStartupImport(startupOptions({})),
      'nothing-to-import'
    )
    assert.strictEqual(hasPendingStateReset(userData), false)
  })

  it('is not written when the import is deferred, blocked, disabled or fails', () => {
    buildFixtureProfile(Path.join(appDataDir, 'GitHub Desktop'))
    runStartupImport(
      startupOptions({
        env: {},
        allowDefaultLocation: true,
        listProcesses: () => ['GitHub Desktop'],
      })
    )
    assert.strictEqual(hasPendingStateReset(userData), false)

    const other = Fs.mkdtempSync(Path.join(root, 'ud-'))
    runStartupImport(
      startupOptions({
        userDataDir: other,
        env: {},
        allowDefaultLocation: false,
      })
    )
    assert.strictEqual(hasPendingStateReset(other), false)

    const failing = Fs.mkdtempSync(Path.join(root, 'ud-'))
    Fs.chmodSync(Path.join(source, DatabaseDir, '000004.ldb'), 0o000)
    assert.strictEqual(
      runStartupImport(startupOptions({ userDataDir: failing })),
      'failed'
    )
    assert.strictEqual(hasPendingStateReset(failing), false)
  })

  it('stays until it is acknowledged, then is gone', () => {
    runStartupImport(startupOptions({}))

    // Asking does not consume it: a renderer that dies before acknowledging
    // gets asked again on the next launch.
    assert.strictEqual(hasPendingStateReset(userData), true)
    assert.strictEqual(hasPendingStateReset(userData), true)

    acknowledgeStateReset(userData)

    assert.strictEqual(hasPendingStateReset(userData), false)
    assert.ok(!Fs.existsSync(markerPath()))
  })

  it('can be acknowledged when there is nothing to acknowledge', () => {
    assert.doesNotThrow(() => acknowledgeStateReset(userData))
    assert.strictEqual(hasPendingStateReset(userData), false)
  })

  it("does not survive into the next launch's import decision (a second import writes it again)", () => {
    runStartupImport(startupOptions({}))
    acknowledgeStateReset(userData)
    write(Path.join(userData, ImportPendingMarker), '')

    assert.strictEqual(runStartupImport(startupOptions({})), 'imported')

    assert.strictEqual(hasPendingStateReset(userData), true)
  })
})

describe('state reset marker ordering (it is written before the database is replaced)', () => {
  const markerPath = () => Path.join(userData, StateResetMarker)
  const databasePath = () => Path.join(userData, DatabaseDir)

  /** A dangling symlink: it does not "exist", but writing through it fails. */
  const makeUnwritable = (path: string) =>
    Fs.symlinkSync(Path.join(root, 'nowhere', Path.basename(path)), path)

  function requestImportOverOwnDatabase() {
    write(Path.join(userData, ImportDoneMarker), '')
    write(Path.join(userData, ImportPendingMarker), '')
    write(Path.join(databasePath(), 'CURRENT'), 'my own manifest')
  }

  function assertOwnDatabaseKept() {
    assert.strictEqual(
      Fs.readFileSync(Path.join(databasePath(), 'CURRENT'), 'utf8'),
      'my own manifest'
    )
    // Directories count too: a failed move must not leave an empty one behind.
    assert.deepStrictEqual(backupDirectories(), [])
  }

  it('fails the import, replacing nothing, when the marker cannot be written (first launch)', () => {
    makeUnwritable(markerPath())
    const { logger, messages } = recordingLogger()

    const outcome = runStartupImport(startupOptions({ logger }))

    assert.strictEqual(outcome, 'failed')
    assert.ok(!Fs.existsSync(databasePath()))
    assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))
    assert.ok(!Fs.existsSync(Path.join(userData, '.promax-import-staging')))
    assert.ok(messages.length > 0, 'the failure is logged')
  })

  it('fails the import, leaving the existing list alone, when the marker cannot be written (requested import)', () => {
    requestImportOverOwnDatabase()
    makeUnwritable(markerPath())

    const outcome = runStartupImport(startupOptions({}))

    assert.strictEqual(outcome, 'failed')
    assertOwnDatabaseKept()
    assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
  })

  it('removes the marker again when the import then fails before replacing anything', () => {
    requestImportOverOwnDatabase()
    // Moving the existing database aside is the first step that touches it,
    // and it fails because its parent directory cannot be written to.
    Fs.chmodSync(Path.join(userData, 'IndexedDB'), 0o555)

    const outcome = runStartupImport(startupOptions({}))

    Fs.chmodSync(Path.join(userData, 'IndexedDB'), 0o755)
    assert.strictEqual(outcome, 'failed')
    assert.strictEqual(hasPendingStateReset(userData), false)
    assertOwnDatabaseKept()
  })

  it('does not write the marker at all when the copy fails before the replacement starts', () => {
    Fs.chmodSync(Path.join(source, DatabaseDir, '000004.ldb'), 0o000)

    assert.strictEqual(runStartupImport(startupOptions({})), 'failed')

    assert.strictEqual(hasPendingStateReset(userData), false)
  })

  it('keeps a marker left by an earlier import that was never acknowledged, whatever the later attempt does', () => {
    write(markerPath(), '{"result":"imported"}\n')
    write(Path.join(userData, ImportPendingMarker), '')
    Fs.rmSync(Path.join(source, 'IndexedDB'), { recursive: true })

    assert.strictEqual(
      runStartupImport(startupOptions({})),
      'nothing-to-import'
    )
    assert.strictEqual(hasPendingStateReset(userData), true)

    write(Path.join(userData, ImportPendingMarker), '')
    buildFixtureProfile(source)
    Fs.chmodSync(Path.join(source, DatabaseDir, '000004.ldb'), 0o000)

    assert.strictEqual(runStartupImport(startupOptions({})), 'failed')
    assert.strictEqual(hasPendingStateReset(userData), true)
  })
})

describe('done marker write failures', () => {
  /** A dangling symlink: it does not "exist", but writing through it fails. */
  const makeUnwritable = (path: string) =>
    Fs.symlinkSync(Path.join(root, 'nowhere', Path.basename(path)), path)

  it('logs the failed write and still reports the import', () => {
    makeUnwritable(Path.join(userData, ImportDoneMarker))
    const { logger, messages } = recordingLogger()

    const outcome = runStartupImport(startupOptions({ logger }))

    assert.strictEqual(outcome, 'imported')
    assert.ok(messages.some(m => m.includes(ImportDoneMarker)))
  })

  it('does not replace the imported list at the next launch even though nothing was recorded', () => {
    makeUnwritable(Path.join(userData, ImportDoneMarker))
    runStartupImport(startupOptions({}))
    // The user adds a repository to the imported list.
    write(Path.join(userData, DatabaseDir, 'added-later.ldb'), 'new repository')

    const outcome = runStartupImport(startupOptions({}))

    assert.strictEqual(outcome, 'skipped-destination-has-data')
    assert.strictEqual(
      Fs.readFileSync(
        Path.join(userData, DatabaseDir, 'added-later.ldb'),
        'utf8'
      ),
      'new repository'
    )
    assert.ok(!listFiles(userData).some(f => f.startsWith('import-backup-')))
  })
})

describe('a source location that cannot be inspected', () => {
  function lockedAppData() {
    const locked = Path.join(root, 'locked-appdata')
    Fs.mkdirSync(locked)
    Fs.chmodSync(locked, 0o000)
    return locked
  }

  // The destination is outside the locked directory, so that "no done marker"
  // is about the failure and not about not being able to write there.
  const elsewhere = () => {
    const dir = Path.join(root, 'elsewhere')
    Fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  it('fails without a done marker, instead of recording that there is nothing to import', () => {
    const home = elsewhere()

    const outcome = runStartupImport(
      startupOptions({
        userDataDir: home,
        appDataDir: lockedAppData(),
        env: {},
        allowDefaultLocation: true,
      })
    )

    assert.strictEqual(outcome, 'failed')
    assert.deepStrictEqual(listFiles(home), [ImportFailureNoticeMarker])
  })

  it('fails, and consumes the pending marker, for a requested import', () => {
    const home = elsewhere()
    write(Path.join(home, ImportDoneMarker), '{"result":"imported"}\n')
    write(Path.join(home, ImportPendingMarker), '')

    const outcome = runStartupImport(
      startupOptions({
        userDataDir: home,
        appDataDir: lockedAppData(),
        env: {},
        allowDefaultLocation: true,
      })
    )

    assert.strictEqual(outcome, 'failed')
    assert.ok(!Fs.existsSync(Path.join(home, ImportPendingMarker)))
  })

  it('fails for an explicit source that cannot be inspected', () => {
    const home = elsewhere()

    const outcome = runStartupImport(
      startupOptions({
        userDataDir: home,
        env: { PROMAX_IMPORT_SOURCE: Path.join(lockedAppData(), 'profile') },
      })
    )

    assert.strictEqual(outcome, 'failed')
    assert.deepStrictEqual(listFiles(home), [ImportFailureNoticeMarker])
  })

  it('scheduleImportOnNextLaunch throws instead of reporting no source', () => {
    assert.throws(() =>
      scheduleImportOnNextLaunch({
        userDataDir: userData,
        appDataDir: lockedAppData(),
        env: {},
        allowDefaultLocation: true,
        listProcesses: () => ['launchd'],
      })
    )
    assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
  })
})

describe('noticeForStartupOutcome', () => {
  it('asks for a notice only when the user has to be told something', () => {
    assert.strictEqual(noticeForStartupOutcome('deferred'), 'deferred')
    assert.strictEqual(noticeForStartupOutcome('cancelled'), 'cancelled')
    assert.strictEqual(noticeForStartupOutcome('failed'), 'failed')
  })

  it('has no notice for any other outcome', () => {
    const quiet: ReadonlyArray<StartupImportOutcome> = [
      'already-done',
      'disabled',
      'no-source',
      'blocked',
      'imported',
      'nothing-to-import',
      'skipped-destination-has-data',
      'failed-already-told',
    ]

    for (const outcome of quiet) {
      assert.strictEqual(noticeForStartupOutcome(outcome), null, outcome)
    }
  })
})

describe('the failure notice of an automatic import is shown once per profile', () => {
  const unreadableSource = () =>
    Fs.chmodSync(Path.join(source, DatabaseDir, '000004.ldb'), 0o000)

  it('is asked for on the first automatic failure only, and the import is still retried', () => {
    unreadableSource()

    assert.strictEqual(runStartupImport(startupOptions({})), 'failed')
    assert.ok(Fs.existsSync(Path.join(userData, ImportFailureNoticeMarker)))
    assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))

    // Another automatic failure: still retried (no done marker), not announced.
    assert.strictEqual(
      runStartupImport(startupOptions({})),
      'failed-already-told'
    )
    assert.ok(!Fs.existsSync(Path.join(userData, ImportDoneMarker)))
  })

  it('does not keep a retry that works quiet', () => {
    unreadableSource()
    runStartupImport(startupOptions({}))
    Fs.chmodSync(Path.join(source, DatabaseDir, '000004.ldb'), 0o644)

    assert.strictEqual(runStartupImport(startupOptions({})), 'imported')
  })

  it('always tells the user about a failed requested import, because they started it', () => {
    unreadableSource()

    for (let attempt = 0; attempt < 2; attempt++) {
      write(Path.join(userData, ImportDoneMarker), '')
      write(Path.join(userData, ImportPendingMarker), '')

      assert.strictEqual(runStartupImport(startupOptions({})), 'failed')
    }
  })

  it('tells the user about a failed request even after an automatic failure was announced', () => {
    unreadableSource()
    runStartupImport(startupOptions({}))
    write(Path.join(userData, ImportPendingMarker), '')

    assert.strictEqual(runStartupImport(startupOptions({})), 'failed')
  })

  it('stays quiet when it cannot record that the notice was shown, so it cannot repeat', () => {
    unreadableSource()
    Fs.symlinkSync(
      Path.join(root, 'nowhere', ImportFailureNoticeMarker),
      Path.join(userData, ImportFailureNoticeMarker)
    )
    const { logger, messages } = recordingLogger()

    const outcome = runStartupImport(startupOptions({ logger }))

    assert.strictEqual(outcome, 'failed-already-told')
    assert.ok(messages.some(m => m.includes(ImportFailureNoticeMarker)))
  })
})
