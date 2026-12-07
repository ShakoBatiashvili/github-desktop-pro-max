import assert from 'node:assert'
import { mock, TestContext } from 'node:test'
import type { AppStore } from '../../src/lib/stores/app-store'
import type { RepositoriesStore } from '../../src/lib/stores/repositories-store'
import type { CloningRepositoriesStore } from '../../src/lib/stores/cloning-repositories-store'
import type { Repository } from '../../src/models/repository'
import { activeRepositoryId } from '../../src/lib/workspace/workspace-reducers'
import { serializeWorkspace } from '../../src/lib/workspace/workspace-persistence'
import {
  workspaceStorageKey,
  WorkspaceRestoreMode,
} from '../../src/lib/workspace/window-slot'

/**
 * A real AppStore for the workspace tests, built like the one in
 * `app-store-indicators-test.ts`.
 *
 * The module mock of `main-process-proxy`, the window timer mocks and the
 * imports that must come after them run once per test process (the first
 * `createWorkspaceAppStore()` call). Every call then builds fresh stores and a
 * fresh AppStore for its window slot. The repositories and stats databases get
 * a unique name per harness: the test databases have fixed names, so harnesses
 * would otherwise share (or delete under each other) the same repositories.
 *
 * By default the store has restored its (empty) workspace, as after
 * `loadInitialState`, so that it saves every change. Pass `restored: false`
 * for a store at startup, before the restore.
 */
export interface IWorkspaceHarness {
  readonly appStore: AppStore
  readonly repositoriesStore: RepositoriesStore
  readonly cloningRepositoriesStore: CloningRepositoriesStore

  /**
   * Creates an empty Git repository (`setupEmptyRepository`), adds it to the
   * repositories store with `name` as its alias and resolves once the AppStore
   * has received it. Returns the instance the AppStore holds.
   */
  addRepository(t: TestContext, name: string): Promise<Repository>

  /**
   * Resolves at the first repositories update after which `predicate` holds for
   * the AppStore's repositories (at once when it already holds).
   */
  waitForRepositories(
    predicate: (repositories: ReadonlyArray<Repository>) => boolean
  ): Promise<void>

  /**
   * Resolves once every repository refresh the AppStore started (they are
   * fire-and-forget in `_selectRepository`) has finished.
   */
  settle(): Promise<void>

  /** Releases this AppStore and its stores (never the shared mocks). */
  dispose(): void
}

/**
 * AppStore methods that `_selectRepository`, the refresh and the repositories
 * update (which selects without awaiting) call without awaiting them.
 */
const FireAndForgetMethods = [
  '_selectRepository',
  '_refreshRepository',
  'updateStashEntryCountMetric',
  'updateBranchProtectionsFromAPI',
  'addUpstreamRemoteIfNeeded',
]

type Modules = Awaited<ReturnType<typeof loadModules>>

let modules: Promise<Modules> | null = null
let harnessCount = 0

async function loadModules() {
  mock.module('../../src/ui/main-process-proxy', {
    namedExports: {
      ...(await import('../../src/ui/main-process-proxy')),
      getAppMenu: () => {},
      updateMenuState: () => {},
      // The refresh of the selected repository updates the menu labels.
      updatePreferredAppMenuItemLabels: () => {},
      // Signing in or out tells the main process about the accounts.
      updateAccounts: () => {},
    },
  })
  // No timer of the store may run (or keep the test process alive).
  mock.method(window, 'setTimeout', () => 0)
  mock.method(window, 'setInterval', () => 0)
  mock.method(window, 'addEventListener', () => {})

  return {
    AppStore: (await import('../../src/lib/stores/app-store')).AppStore,
    AliveStore: (await import('../../src/lib/stores/alive-store')).AliveStore,
    CopilotStore: (await import('../../src/lib/stores/copilot-store'))
      .CopilotStore,
    NotificationsStore: (
      await import('../../src/lib/stores/notifications-store')
    ).NotificationsStore,
    PullRequestCoordinator: (
      await import('../../src/lib/stores/pull-request-coordinator')
    ).PullRequestCoordinator,
    RepositoriesStore: (await import('../../src/lib/stores/repositories-store'))
      .RepositoriesStore,
    RepositoriesDatabase: (await import('../../src/lib/databases'))
      .RepositoriesDatabase,
    RepositoryStateCache: (
      await import('../../src/lib/stores/repository-state-cache')
    ).RepositoryStateCache,
    StatsStore: (await import('../../src/lib/stats')).StatsStore,
    StatsDatabase: (await import('../../src/lib/stats')).StatsDatabase,
    harness: await import('./app-store-test-harness'),
    TestStatsStore: (await import('./test-stats-store')).TestStatsStore,
    TestActivityMonitor: (await import('./test-activity-monitor'))
      .TestActivityMonitor,
    fakePost: (await import('../fake-stats-post')).fakePost,
    setupEmptyRepository: (await import('./repositories')).setupEmptyRepository,
  }
}

/** Restores the mocks of the harness; call it in the test file's `after()`. */
export function restoreWorkspaceHarnessMocks() {
  mock.restoreAll()
  modules = null
}

/**
 * Asserts what must hold between two operations of a workspace AppStore:
 *
 * - with panes, the selected repository is the one the active pane shows, and
 *   the active pane's entry of `workspacePaneSelections` equals
 *   `selectedState`;
 * - no tab is for a repository the store does not know (see
 *   `isKnownWorkspaceRepository`);
 * - once restored, the saved workspace is the one in memory (no key for an
 *   empty one).
 */
export function assertStoreInvariants(appStore: AppStore) {
  const state = appStore.getState()
  const { workspace } = state

  if (workspace.panes.length > 0) {
    assert.strictEqual(
      appStore['selectedRepository']?.id,
      activeRepositoryId(workspace),
      'the selected repository is the one the active pane shows'
    )
    assert.ok(workspace.activePaneId !== null)
    assert.deepStrictEqual(
      state.workspacePaneSelections.get(workspace.activePaneId),
      state.selectedState,
      "the active pane's selection is selectedState"
    )
  }

  const known = new Set<number>([
    ...appStore['repositories'].map(r => r.id),
    ...appStore['cloningRepositoriesStore'].repositories.map(r => r.id),
    ...appStore['finishedClones'].keys(),
    ...appStore['awaitingRepositoriesUpdate'],
  ])
  assert.deepStrictEqual(
    workspace.tabs.filter(t => !known.has(t.repositoryId)),
    [],
    'no tab is for an unknown repository'
  )

  if (appStore['workspaceRestored']) {
    assert.strictEqual(
      localStorage.getItem(workspaceStorageKey(appStore['workspaceSlot'])),
      workspace.tabs.length === 0 ? null : serializeWorkspace(workspace),
      'the saved workspace is the one in memory'
    )
  }
}

export async function createWorkspaceAppStore(options?: {
  readonly workspaceSlot?: number
  /**
   * How the window starts its workspace. When absent the AppStore's default
   * applies: 'launch' for slot 0, 'empty' for any other slot.
   */
  readonly restoreMode?: WorkspaceRestoreMode
  /** Whether the store has restored its workspace (default true). */
  readonly restored?: boolean
}): Promise<IWorkspaceHarness> {
  modules ??= loadModules()
  const m = await modules
  const n = ++harnessCount

  const accountsStore = m.harness.createTestAccountsStore()
  const repositoriesStore = new m.RepositoriesStore(
    new m.RepositoriesDatabase(`WorkspaceHarnessRepositories${n}`)
  )
  const pullRequestStore =
    m.harness.createTestPullRequestStore(repositoriesStore)
  const cloningRepositoriesStore =
    m.harness.createTestCloningRepositoriesStore()
  const statsDb = new m.StatsDatabase(`WorkspaceHarnessStats${n}`)
  const statsStore = new m.StatsStore(
    statsDb,
    new m.TestActivityMonitor(),
    m.fakePost
  )
  const pullRequestCoordinator = new m.PullRequestCoordinator(
    pullRequestStore,
    repositoriesStore
  )
  const notificationsStore = new m.NotificationsStore(
    accountsStore,
    new m.AliveStore(accountsStore),
    pullRequestCoordinator,
    statsStore,
    repositoriesStore
  )
  const appStore = new m.AppStore(
    m.harness.createTestGitHubUserStore(),
    cloningRepositoriesStore,
    m.harness.createTestIssuesStore(),
    statsStore,
    m.harness.createTestSignInStore(accountsStore),
    accountsStore,
    repositoriesStore,
    pullRequestCoordinator,
    new m.RepositoryStateCache(new m.TestStatsStore()),
    m.harness.createTestApiRepositoriesStore(accountsStore),
    notificationsStore,
    new m.CopilotStore(accountsStore),
    options?.workspaceSlot ?? 0,
    // Undefined (not given) leaves the AppStore's default for the slot.
    options?.restoreMode
  )
  if (options?.restored ?? true) {
    appStore['restoreWorkspace'](appStore['repositories'])
  }
  // Background fetchers would fetch (over the network) outside of `settle`:
  // they do nothing here unless a test installs its own factory.
  appStore['createBackgroundFetcher'] = () => ({
    start: () => {},
    stop: () => {},
  })

  // `_selectRepository` and the refresh start work that nobody awaits. Track
  // it so that a test can wait for it before its folders and databases go;
  // its errors are reported by `settle`.
  const pending = new Set<Promise<unknown>>()
  const errors = new Array<unknown>()
  const store = appStore as unknown as Record<
    string,
    (...args: ReadonlyArray<unknown>) => Promise<unknown>
  >
  for (const name of FireAndForgetMethods) {
    const method = store[name].bind(appStore)
    store[name] = (...args) => {
      const promise = method(...args)
      pending.add(promise)
      promise
        .then(undefined, e => errors.push(e))
        .finally(() => pending.delete(promise))
      return promise
    }
  }

  const settle = async () => {
    while (pending.size > 0) {
      await Promise.allSettled([...pending])
    }
    if (errors.length > 0) {
      throw new AggregateError(errors.splice(0), 'Background work failed')
    }
  }

  const waitForRepositories = (
    predicate: (repositories: ReadonlyArray<Repository>) => boolean
  ) =>
    new Promise<void>(resolve => {
      if (predicate(appStore['repositories'])) {
        resolve()
        return
      }
      // The AppStore subscribed first, so it has handled an update by the
      // time this handler sees it.
      const subscription = repositoriesStore.onDidUpdate(() => {
        if (predicate(appStore['repositories'])) {
          subscription.dispose()
          resolve()
        }
      })
    })

  return {
    appStore,
    repositoriesStore,
    cloningRepositoriesStore,
    waitForRepositories,
    settle,
    async addRepository(t: TestContext, name: string) {
      // Registered before the folder's own cleanup, so it runs first.
      t.after(settle)
      const created = await m.setupEmptyRepository(t)
      const added = await repositoriesStore.addRepository(
        created.path,
        created.resolvedGitDir
      )
      await repositoriesStore.updateRepositoryAlias(added, name)
      const isSeen = (repositories: ReadonlyArray<Repository>) =>
        repositories.some(r => r.id === added.id && r.alias === name)
      await waitForRepositories(isSeen)
      return appStore['repositories'].find(r => r.id === added.id)!
    },
    dispose() {
      for (const { fetcher } of appStore['backgroundFetchers'].values()) {
        fetcher.stop()
      }
      appStore['backgroundFetchers'].clear()
      pullRequestCoordinator.syncPullRequestUpdaters([])
      appStore['liveRefresher']?.dispose()
      appStore['liveRefresher'] = null
      appStore['stopBackgroundPruner']()
      statsDb.close()
    },
  }
}
