/* eslint-disable no-sync */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert'
import { createHash } from 'crypto'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'
import {
  ImportDoneMarker,
  ImportPendingMarker,
  importRepositories,
  isSourceAppRunning,
  isSourceAppRunningNow,
  listRunningProcessNames,
  parseProcessList,
  resolveImportSource,
  runStartupImport,
  scheduleImportOnNextLaunch,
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
const SecretToken = 'ghp_FIXTURE_SECRET_TOKEN_0123456789'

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

  it('runs ps with execFile semantics (no shell)', () => {
    const calls = new Array<[string, ReadonlyArray<string>]>()
    const names = listRunningProcessNames((file, args) => {
      calls.push([file, args])
      return 'COMM\nlaunchd\nFinder\n'
    })

    assert.deepStrictEqual(names, ['launchd', 'Finder'])
    assert.deepStrictEqual(calls, [['ps', ['-axco', 'comm']]])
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

  it('refuses to import a profile into itself or into a directory inside it', () => {
    assert.throws(() => importRepositories(source, source, { now: FixedNow }))
    assert.throws(() =>
      importRepositories(source, Path.join(source, 'nested'), {
        now: FixedNow,
      })
    )
    assert.ok(!Fs.existsSync(Path.join(source, 'nested')))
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

  it('defers, without a marker, while GitHub Desktop is running', () => {
    const outcome = runStartupImport(
      startupOptions({ listProcesses: () => ['launchd', 'GitHub Desktop'] })
    )

    assert.strictEqual(outcome, 'deferred')
    assert.deepStrictEqual(listFiles(userData), [])
  })

  it('defers when the process list cannot be read (fails closed)', () => {
    const outcome = runStartupImport(
      startupOptions({
        listProcesses: () => {
          throw new Error('ps blew up')
        },
      })
    )

    assert.strictEqual(outcome, 'deferred')
    assert.deepStrictEqual(listFiles(userData), [])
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

  it('backs up an existing destination database on the automatic first-run import', () => {
    write(Path.join(userData, DatabaseDir, 'CURRENT'), 'my own manifest')

    assert.strictEqual(runStartupImport(startupOptions({})), 'imported')

    assert.strictEqual(
      Fs.readFileSync(
        Path.join(userData, BackupDirName, DatabaseDir, 'CURRENT'),
        'utf8'
      ),
      'my own manifest'
    )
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

    it('keeps the pending marker while GitHub Desktop is running, so the request is not lost', () => {
      write(Path.join(userData, ImportDoneMarker), '')
      write(Path.join(userData, ImportPendingMarker), '')

      const outcome = runStartupImport(
        startupOptions({ listProcesses: () => ['GitHub Desktop'] })
      )

      assert.strictEqual(outcome, 'deferred')
      assert.ok(Fs.existsSync(Path.join(userData, ImportPendingMarker)))
      assert.ok(!Fs.existsSync(Path.join(userData, DatabaseDir)))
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

    it('scheduleImportOnNextLaunch refuses while GitHub Desktop is running, or when that cannot be checked', () => {
      for (const listProcesses of [
        () => ['GitHub Desktop'],
        () => {
          throw new Error('ps blew up')
        },
      ]) {
        const result = scheduleImportOnNextLaunch({
          userDataDir: userData,
          appDataDir,
          env: { PROMAX_IMPORT_SOURCE: source },
          allowDefaultLocation: false,
          listProcesses,
        })

        assert.strictEqual(result, 'source-app-running')
        assert.ok(!Fs.existsSync(Path.join(userData, ImportPendingMarker)))
      }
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
