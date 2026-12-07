/* eslint-disable no-sync */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'
import {
  importRepositories,
  resolveImportSource,
  ImportSourceEnvVar,
} from '../../../src/main-process/profile-import'

// The fake profile that the isolated launches and the e2e tests hand to the
// importer through PROMAX_IMPORT_SOURCE (script/pro-max/fixtures). It must hold
// what the importer copies and decoys of what it must leave alone, and every
// byte of it is made up.

const fixtureProfile = Path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'script',
  'pro-max',
  'fixtures',
  'github-desktop-profile'
)

const databaseFiles = [
  Path.join('IndexedDB', 'file__0.indexeddb.leveldb', '000001.log'),
  Path.join('IndexedDB', 'file__0.indexeddb.leveldb', 'CURRENT'),
]

const decoys = [
  '.guid',
  'Cookies',
  Path.join('Local Storage', 'leveldb', 'CURRENT'),
]

function listFiles(directory: string, base = directory): string[] {
  return Fs.readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => {
      const path = Path.join(directory, entry.name)
      return entry.isDirectory()
        ? listFiles(path, base)
        : [Path.relative(base, path)]
    })
    .sort()
}

describe('the import fixture profile', () => {
  let root: string
  let importSource: string
  let userData: string

  beforeEach(() => {
    root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'promax-import-fixture-'))
    // Next to each other, like the e2e fixtures and run-isolated.sh do it.
    importSource = Path.join(root, 'github-desktop-profile')
    userData = Path.join(root, 'user-data')
    Fs.cpSync(fixtureProfile, importSource, { recursive: true })
    Fs.mkdirSync(userData)
  })

  afterEach(() => {
    Fs.rmSync(root, { recursive: true, force: true })
  })

  it('holds the repositories database and the decoys, and nothing else', () => {
    assert.deepStrictEqual(
      listFiles(fixtureProfile),
      [...databaseFiles, ...decoys].sort()
    )
  })

  it('is what PROMAX_IMPORT_SOURCE resolves to when it names the copy', () => {
    assert.strictEqual(
      resolveImportSource({ [ImportSourceEnvVar]: importSource }, root, false),
      importSource
    )
  })

  it('imports the repositories database and none of the decoys', () => {
    const before = listFiles(importSource)

    const result = importRepositories(importSource, userData)

    assert.strictEqual(result.status, 'imported')
    assert.deepStrictEqual([...result.copied].sort(), databaseFiles)
    assert.deepStrictEqual(listFiles(userData), databaseFiles)

    for (const decoy of decoys) {
      assert.ok(!Fs.existsSync(Path.join(userData, decoy)), decoy)
    }
    // The source was only read.
    assert.deepStrictEqual(listFiles(importSource), before)
  })

  it('refuses a user data directory inside the import source, and the other way round', () => {
    const inside = Path.join(importSource, 'user-data')
    Fs.mkdirSync(inside)
    assert.throws(
      () => importRepositories(importSource, inside),
      /overlapping profiles/
    )
    // The import source inside the user data directory.
    assert.throws(
      () => importRepositories(importSource, root),
      /overlapping profiles/
    )
  })
})
