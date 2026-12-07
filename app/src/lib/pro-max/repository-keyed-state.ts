// Local Storage entries that are keyed by, or store, a repository id.
//
// Repository ids come from the auto-increment key of the repositories
// database, so they restart at 1 whenever that database is replaced. After a
// repository import (see main-process/profile-import.ts) any such entry written
// for the old database would silently point at whichever imported repository
// now has that id: a stale `automatic-commit-push-<id>` of `true` would turn on
// push-after-commit for a repository the user never opted in for. The first
// launch after an import therefore clears all of them.
//
// This is the complete set found by searching app/src for every Local Storage
// key that embeds or stores a repository id (or a repository hash, which
// includes the id). Add to it when a new per-repository key is introduced.

import { WorkspaceStorageKeyPrefix } from '../workspace/window-slot'

/** Keys that hold repository ids (or state tied to the database contents). */
const FixedKeys: ReadonlySet<string> = new Set([
  // Ids of the pinned repositories (stores/repository-pinning.ts).
  'pinned-repositories',
  // Id of the repository selected when the app last ran (app-store.ts).
  'last-selected-repository-id',
  // Ids of the recently selected repositories (app-store.ts).
  'recently-selected-repositories',
  // Repository id -> end of the snooze (stores/repository-snoozing.ts).
  'snoozed-repositories',
  // Ids of repositories committed in without write access (stats-store.ts).
  'repositories-committed-in-without-write-access',
  // Records that the account assignments of the repositories in the database
  // were migrated (helpers/migrate-fork-account-assignments.ts). It describes
  // the contents of the old database, so the imported one must be migrated
  // again; for a database without legacy assignments that is a no-op.
  'fork-account-assignments-migrated',
])

/** Per-repository key families: `<prefix><repository id>`. */
const IdKeyPatterns: ReadonlyArray<RegExp> = [
  // helpers/commit-push-storage.ts: whether to push after committing.
  /^automatic-commit-push--?\d+$/,
  // helpers/commit-mode-storage.ts: manual or Copilot commit mode.
  /^commit-mode--?\d+$/,
  // helpers/tags-to-push-storage.ts: tags created locally, to be pushed.
  /^tags-to-push--?\d+$/,
  // app-store.ts: do not add the upstream remote of a fork.
  /^repository\/-?\d+\/ignoreExistingUpstreamRemote$/,
]

/** Per-repository key families: `<prefix>-<repository hash>`; the hash includes the id. */
const HashKeyPrefixes: ReadonlyArray<string> = [
  // stores/commit-graph-state.ts
  'commitGraph-hidden-branch-refs-',
  'commitGraph-collapsed-branch-groups-',
]

/** Keys whose value stores repository ids: `<prefix><anything>`. */
const ValueKeyPrefixes: ReadonlyArray<string> = [
  // workspace/window-slot.ts: the tabs and panes of each window slot.
  WorkspaceStorageKeyPrefix,
]

/** Whether a Local Storage key embeds or stores a repository id. */
export function isRepositoryIdKeyedStorageKey(key: string): boolean {
  return (
    FixedKeys.has(key) ||
    IdKeyPatterns.some(pattern => pattern.test(key)) ||
    HashKeyPrefixes.some(prefix => key.startsWith(prefix)) ||
    ValueKeyPrefixes.some(prefix => key.startsWith(prefix))
  )
}

/**
 * Removes every repository-id-keyed entry from the storage and returns the
 * keys it removed. Accounts, preferences and everything else are left alone.
 */
export function clearRepositoryIdKeyedState(
  storage: Pick<Storage, 'length' | 'key' | 'removeItem'>
): string[] {
  // Collect first: removing an item shifts the indexes of the ones after it.
  const keys = new Array<string>()
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key !== null && isRepositoryIdKeyedStorageKey(key)) {
      keys.push(key)
    }
  }

  for (const key of keys) {
    storage.removeItem(key)
  }

  return keys
}

export interface IRepositoryKeyedStateReset {
  /** Asks the main process whether an import left state to reset. */
  readonly isPending: () => boolean

  /** Tells the main process that the state was reset. */
  readonly acknowledge: () => void

  readonly storage: Pick<Storage, 'length' | 'key' | 'removeItem'>
}

/**
 * Run once at renderer startup, before any store reads Local Storage: if the
 * main process says an import replaced the repositories database, clears the
 * repository-keyed state and only then acknowledges, so that a failure to
 * clear is retried on the next launch. Returns whether it cleared anything.
 */
export function resetRepositoryKeyedStateAfterImport({
  isPending,
  acknowledge,
  storage,
}: IRepositoryKeyedStateReset): boolean {
  if (!isPending()) {
    return false
  }

  clearRepositoryIdKeyedState(storage)
  acknowledge()
  return true
}
