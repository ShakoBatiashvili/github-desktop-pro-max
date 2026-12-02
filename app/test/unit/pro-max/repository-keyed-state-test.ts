import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  clearRepositoryIdKeyedState,
  isRepositoryIdKeyedStorageKey,
  resetRepositoryKeyedStateAfterImport,
} from '../../../src/lib/pro-max/repository-keyed-state'
import { workspaceStorageKey } from '../../../src/lib/workspace/window-slot'

/** The part of Storage that the helper may use, backed by a Map. */
class FakeStorage implements Pick<Storage, 'length' | 'key' | 'removeItem'> {
  public readonly items = new Map<string, string>()

  public constructor(keys: ReadonlyArray<string> = []) {
    for (const key of keys) {
      this.items.set(key, 'value')
    }
  }

  public get length() {
    return this.items.size
  }

  public key(index: number) {
    return [...this.items.keys()][index] ?? null
  }

  public removeItem(key: string) {
    this.items.delete(key)
  }
}

// Every localStorage key that embeds or stores a repository id (or a
// repository hash, which includes the id) in app/src. The database ids restart
// at 1 when the repositories database is replaced by an import, so after one
// of these keys has been written by the old database it would point at some
// other repository.
const fixedKeys = [
  'pinned-repositories',
  'last-selected-repository-id',
  'recently-selected-repositories',
  'snoozed-repositories',
  'repositories-committed-in-without-write-access',
  'fork-account-assignments-migrated',
]

const prefixFamilyKeys = [
  'automatic-commit-push-1',
  'automatic-commit-push-42',
  'commit-mode-7',
  'tags-to-push-3',
  'repository/12/ignoreExistingUpstreamRemote',
  'commitGraph-hidden-branch-refs-a1b2c3d4',
  'commitGraph-collapsed-branch-groups-a1b2c3d4',
  // The saved workspace of a window slot stores repository ids as its value.
  'promax.workspace.0',
  'promax.workspace.3',
]

// Accounts, preferences and settings that are not keyed by a repository.
const unrelatedKeys = [
  'users',
  'theme',
  'show-recent-repositories',
  'recent-repositories-count',
  'commit-spellcheck-enabled',
  'commitGraph-view-mode',
  'commitGraph-branch-list-width',
  'collapsed-repository-groups',
  'repository-group-order',
  'stats-guid',
  'has-shown-welcome-flow',
  'last-clone-location',
  'endpoint-version:https://api.github.com',
  'genericGitAuth/username/https://example.com',
  'commit-mode-default',
  'automatic-commit-push-all',
  'tags-to-push-',
  'promax.workspace',
  'promax.workspaces.0',
]

describe('clearRepositoryIdKeyedState', () => {
  it('clears the fixed repository-id keys', () => {
    const storage = new FakeStorage(fixedKeys)

    clearRepositoryIdKeyedState(storage)

    assert.deepStrictEqual([...storage.items.keys()], [])
  })

  it('clears the per-repository key families', () => {
    const storage = new FakeStorage(prefixFamilyKeys)

    clearRepositoryIdKeyedState(storage)

    assert.deepStrictEqual([...storage.items.keys()], [])
  })

  it('leaves accounts, preferences and keys that are not keyed by a repository alone', () => {
    const storage = new FakeStorage([
      ...fixedKeys,
      ...unrelatedKeys,
      ...prefixFamilyKeys,
    ])

    clearRepositoryIdKeyedState(storage)

    assert.deepStrictEqual(
      [...storage.items.keys()].sort(),
      [...unrelatedKeys].sort()
    )
  })

  it('returns the keys it removed, and removes every match even though removal shifts the indexes', () => {
    const storage = new FakeStorage([
      'commit-mode-1',
      'commit-mode-2',
      'commit-mode-3',
      'theme',
      'commit-mode-4',
    ])

    const removed = clearRepositoryIdKeyedState(storage)

    assert.deepStrictEqual(removed.sort(), [
      'commit-mode-1',
      'commit-mode-2',
      'commit-mode-3',
      'commit-mode-4',
    ])
    assert.deepStrictEqual([...storage.items.keys()], ['theme'])
  })

  it('does nothing to an empty storage', () => {
    const storage = new FakeStorage()

    assert.deepStrictEqual(clearRepositoryIdKeyedState(storage), [])
  })

  it('classifies keys with isRepositoryIdKeyedStorageKey', () => {
    for (const key of [...fixedKeys, ...prefixFamilyKeys]) {
      assert.strictEqual(isRepositoryIdKeyedStorageKey(key), true, key)
    }
    for (const key of unrelatedKeys) {
      assert.strictEqual(isRepositoryIdKeyedStorageKey(key), false, key)
    }
  })

  it('treats the storage key of every window slot as repository-id keyed', () => {
    for (let slot = 0; slot < 100; slot++) {
      assert.strictEqual(
        isRepositoryIdKeyedStorageKey(workspaceStorageKey(slot)),
        true,
        workspaceStorageKey(slot)
      )
    }
  })
})

describe('resetRepositoryKeyedStateAfterImport', () => {
  it('clears the keys and then acknowledges when an import is pending', () => {
    const storage = new FakeStorage(['commit-mode-1', 'users'])
    const calls = new Array<string>()

    const cleared = resetRepositoryKeyedStateAfterImport({
      isPending: () => {
        calls.push('isPending')
        return true
      },
      acknowledge: () => {
        calls.push(`acknowledge:${[...storage.items.keys()].join(',')}`)
      },
      storage,
    })

    assert.strictEqual(cleared, true)
    // The acknowledgement is sent only after the keys are gone.
    assert.deepStrictEqual(calls, ['isPending', 'acknowledge:users'])
  })

  it('does nothing, and does not acknowledge, when no import is pending', () => {
    const storage = new FakeStorage(['commit-mode-1', 'users'])
    let acknowledged = false

    const cleared = resetRepositoryKeyedStateAfterImport({
      isPending: () => false,
      acknowledge: () => {
        acknowledged = true
      },
      storage,
    })

    assert.strictEqual(cleared, false)
    assert.strictEqual(acknowledged, false)
    assert.deepStrictEqual(
      [...storage.items.keys()],
      ['commit-mode-1', 'users']
    )
  })

  it('does not acknowledge when clearing fails, so the next launch tries again', () => {
    const storage = new FakeStorage(['commit-mode-1'])
    storage.removeItem = () => {
      throw new Error('storage is unavailable')
    }
    let acknowledged = false

    assert.throws(() =>
      resetRepositoryKeyedStateAfterImport({
        isPending: () => true,
        acknowledge: () => {
          acknowledged = true
        },
        storage,
      })
    )
    assert.strictEqual(acknowledged, false)
  })
})
