import assert from 'node:assert'
import {
  after,
  afterEach,
  beforeEach,
  describe,
  it,
  TestContext,
} from 'node:test'
import { writeFile } from 'fs/promises'
import { join } from 'path'
import type { AppStore } from '../../../src/lib/stores/app-store'
import type {
  Repository,
  RepositoryWithGitHubRepository,
} from '../../../src/models/repository'
import type { Account } from '../../../src/models/account'
import type { ICompareToBranch } from '../../../src/lib/app-state'
import type { Branch } from '../../../src/models/branch'
import type { Tip } from '../../../src/models/tip'
import type { MergeTreeResult } from '../../../src/models/merge'
import type { IGenericProgress } from '../../../src/models/progress'
import type {
  ILiveRefresherDeps,
  IRepositoryBadge,
  LiveRefreshMode,
} from '../../../src/lib/stores/helpers/repository-live-refresher'
import {
  assertStoreInvariants,
  createWorkspaceAppStore,
  IWorkspaceHarness,
  restoreWorkspaceHarnessMocks,
} from '../../helpers/app-store-workspace-harness'
import {
  emptyWorkspace,
  PaneId,
} from '../../../src/lib/workspace/workspace-state'
import { workspaceStorageKey } from '../../../src/lib/workspace/window-slot'

// Everything that reaches `models/repository` or `lib/app-state` is imported
// after the harness has mocked `main-process-proxy`.
type Modules = Awaited<ReturnType<typeof importModules>>

async function importModules() {
  return {
    ...(await import('../../../src/lib/app-state')),
    ...(await import('../../../src/models/repository')),
    ...(await import('../../../src/models/cloning-repository')),
    ...(await import('../../../src/models/account')),
    ...(await import('../../../src/models/tip')),
    ...(await import('../../../src/models/tutorial-step')),
    ...(await import('../../../src/models/computed-action')),
    ...(await import('../../helpers/github-repo-builder')),
  }
}

/** A fetcher made by the store: what it was started with, and its stops. */
interface IFakeFetcher {
  readonly repositoryId: number
  readonly starts: Array<boolean>
  stops: number
}

/** A pull request updater made by the coordinator. */
interface IFakeUpdater {
  readonly repositoryId: number
  readonly login: string
  starts: number
  stops: number
}

/** One call of the store into the live refresher. */
interface IRefresherCall {
  readonly kind: 'visible' | 'background'
  readonly ids: ReadonlyArray<number>
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

describe('AppStore services for every visible repository', () => {
  let h: IWorkspaceHarness
  let appStore: AppStore
  let m: Modules

  beforeEach(async () => {
    localStorage.clear()
    h = await createWorkspaceAppStore()
    appStore = h.appStore
    let n = 0
    appStore['workspaceIdFactory'] = () => `id${++n}`
    m ??= await importModules()
  })

  afterEach(async () => {
    try {
      await h.settle()
      assertStoreInvariants(appStore)
    } finally {
      h.dispose()
      localStorage.clear()
    }
  })

  after(() => restoreWorkspaceHarnessMocks())

  const workspace = () => appStore.getState().workspace
  const selectedId = () => appStore['selectedRepository']?.id

  function paneIdOf(repositoryId: number): PaneId {
    const s = workspace()
    const tab = s.tabs.find(t => t.repositoryId === repositoryId)
    const pane = s.panes.find(p => p.tabId === tab?.id)
    assert.ok(pane !== undefined, `repository ${repositoryId} is in a pane`)
    return pane.id
  }

  /** Replaces a private method of the store for this test. */
  function stubStoreMethod(t: TestContext, name: string, impl: unknown) {
    const store = appStore as unknown as Record<string, unknown>
    const original = store[name]
    store[name] = impl
    t.after(() => {
      store[name] = original
    })
  }

  /** Counts the store's updates (without emitting them). */
  function countEmits(t: TestContext) {
    let count = 0
    stubStoreMethod(t, 'emitUpdate', () => {
      count++
    })
    return {
      get count() {
        return count
      },
    }
  }

  const account = (login: string): Account =>
    new m.Account(
      login,
      'https://api.github.com',
      'dotcom',
      `${login}-token`,
      [],
      '',
      1,
      ''
    )

  /** An instance of `r` published on GitHub with the login's account. */
  const publishedCopy = (
    r: Repository,
    login: string,
    missing = false
  ): RepositoryWithGitHubRepository =>
    new m.Repository(
      r.path,
      r.id,
      m.gitHubRepoFixture({ owner: 'octo', name: `repo-${r.id}` }),
      missing,
      r.alias,
      null,
      null,
      null,
      null,
      {},
      null,
      false,
      r.gitDir,
      undefined,
      login
    ) as RepositoryWithGitHubRepository

  /**
   * The parts of a select and a refresh that would reach GitHub (or run git
   * work that has nothing to do with these tests) do nothing. Records the
   * repositories `_refreshRepository` is called with.
   */
  function stubNetwork(t: TestContext) {
    const refreshed = new Array<number>()
    stubStoreMethod(t, '_refreshRepository', async (r: Repository) => {
      refreshed.push(r.id)
    })
    stubStoreMethod(
      t,
      'repositoryWithRefreshedGitHubRepository',
      async (r: Repository) => r
    )
    stubStoreMethod(t, 'updateBranchProtectionsFromAPI', async () => {})
    stubStoreMethod(t, '_refreshIssues', async () => {})
    stubStoreMethod(t, 'refreshMentionables', () => {})
    stubStoreMethod(t, 'addUpstreamRemoteIfNeeded', async () => {})
    stubStoreMethod(t, 'startBackgroundPruner', () => {})
    // The select loads the stored pull requests without awaiting them and then
    // runs `git remote`: settle the load at once, inside the test, and skip
    // the rest (it could otherwise outlive the test and its folders).
    t.mock.method(
      appStore['pullRequestCoordinator'],
      'getAllPullRequests',
      async () => []
    )
    stubStoreMethod(t, 'onPullRequestChanged', async () => {})
    return refreshed
  }

  /**
   * Real repositories on disk that the store knows as published GitHub
   * repositories of alice, a signed-in account; the app is focused.
   */
  async function setUp(t: TestContext, ...names: ReadonlyArray<string>) {
    t.mock.method(window, 'requestAnimationFrame', () => 0)
    const refreshed = stubNetwork(t)
    const local = new Array<Repository>()
    for (const name of names) {
      local.push(await h.addRepository(t, name))
    }
    await h.settle()

    const published = local.map(r => publishedCopy(r, 'alice'))
    appStore['repositories'] = published
    appStore['accounts'] = [account('alice')]
    appStore['appIsFocused'] = true
    // Start over: adding the first repository selected it (as a local one).
    appStore['selectedRepository'] = null
    appStore['applyWorkspace'](emptyWorkspace)

    return { repositories: published, refreshed }
  }

  function recordFetchers() {
    const fetchers = new Array<IFakeFetcher>()
    appStore['createBackgroundFetcher'] = (repository: Repository) => {
      const fetcher: IFakeFetcher = {
        repositoryId: repository.id,
        starts: [],
        stops: 0,
      }
      fetchers.push(fetcher)
      return {
        start: (withInitialSkew: boolean) => {
          fetcher.starts.push(withInitialSkew)
        },
        stop: () => {
          fetcher.stops++
        },
      }
    }
    const running = () =>
      fetchers
        .filter(f => f.starts.length > f.stops)
        .map(f => f.repositoryId)
        .sort((a, b) => a - b)
    return { fetchers, running }
  }

  function recordUpdaters() {
    const updaters = new Array<IFakeUpdater>()
    appStore['pullRequestCoordinator']['createUpdater'] = (
      repository: RepositoryWithGitHubRepository,
      account: Account
    ) => {
      const updater: IFakeUpdater = {
        repositoryId: repository.id,
        login: account.login,
        starts: 0,
        stops: 0,
      }
      updaters.push(updater)
      return {
        start: () => {
          updater.starts++
        },
        stop: () => {
          updater.stops++
        },
      }
    }
    const running = () =>
      updaters
        .filter(u => u.starts > u.stops)
        .map(u => u.repositoryId)
        .sort((a, b) => a - b)
    return { updaters, running }
  }

  function fakeRefresher() {
    const calls = new Array<IRefresherCall>()
    let disposed = 0
    const refresher = {
      setVisible: (repositories: ReadonlyArray<{ id: number }>) => {
        calls.push({ kind: 'visible', ids: repositories.map(r => r.id) })
      },
      setBackground: (repositories: ReadonlyArray<{ id: number }>) => {
        calls.push({ kind: 'background', ids: repositories.map(r => r.id) })
      },
      dispose: () => {
        disposed++
      },
    }
    const last = () => calls.slice(-2)
    return {
      refresher,
      calls,
      last,
      get disposed() {
        return disposed
      },
    }
  }

  function recordRefresher() {
    const fake = fakeRefresher()
    appStore['liveRefresher'] = fake.refresher
    return fake
  }

  it('starts one background fetcher per visible GitHub repository', async t => {
    const {
      repositories: [a, b, c],
    } = await setUp(t, 'A', 'B', 'C')
    const { fetchers, running } = recordFetchers()

    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    assert.deepStrictEqual(running(), [a.id, b.id])
    assert.deepStrictEqual(
      fetchers.map(f => f.starts.length),
      [1, 1],
      'each started once'
    )

    // C replaces A in A's pane: A's fetcher stops, C's starts, B's runs on.
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    await appStore._selectRepository(c)
    assert.deepStrictEqual(running(), [b.id, c.id])
    const fetcherOf = (id: number) =>
      fetchers.filter(f => f.repositoryId === id)
    assert.strictEqual(fetcherOf(a.id)[0].stops, 1)
    assert.strictEqual(fetcherOf(b.id).length, 1)
    assert.strictEqual(fetcherOf(b.id)[0].stops, 0)

    // A repository that is not on GitHub gets none.
    const local = new m.Repository(c.path, c.id, null, false, c.alias)
    appStore['repositories'] = [a, b, local]
    appStore['selectedRepository'] = local
    appStore['syncVisibleRepositoryServices']()
    assert.deepStrictEqual(running(), [b.id])
    appStore['repositories'] = [a, b, c]
    appStore['selectedRepository'] = c
  })

  /**
   * Replaces the store of this test with one at startup: its workspace is not
   * restored yet, as `loadInitialState` finds it.
   */
  async function restartAtStartup() {
    await h.settle()
    h.dispose()
    h = await createWorkspaceAppStore({ restored: false })
    appStore = h.appStore
    let n = 0
    appStore['workspaceIdFactory'] = () => `id${++n}`
  }

  /**
   * Runs `loadInitialState` with `repositories` in the repositories store,
   * alice signed in and `saved` as the saved workspace, up to the end of its
   * workspace part: it is stopped right after (the rest loads settings and
   * editors and starts the live refresher).
   */
  async function launch(
    t: TestContext,
    repositories: ReadonlyArray<Repository>,
    saved: string | null
  ) {
    if (saved !== null) {
      localStorage.setItem(workspaceStorageKey(0), saved)
    }
    t.mock.method(h.repositoriesStore, 'getAll', async () => repositories)
    t.mock.method(
      h.repositoriesStore,
      'migrateForkAccountAssignments',
      async () => {}
    )
    t.mock.method(
      h.repositoriesStore,
      'migrateAccountAssignments',
      async () => {}
    )
    t.mock.method(appStore['accountsStore'], 'getAll', async () => [
      account('alice'),
    ])
    const stop = new Error('stop after the workspace part')
    stubStoreMethod(t, 'updateResizableConstraints', () => {
      throw stop
    })
    await assert.rejects(appStore.loadInitialState(), e => e === stop)
  }

  it('the fetchers of the launch pass start skewed and later ones fetch at once', async t => {
    await restartAtStartup()
    const {
      repositories: [a, b, c, d],
    } = await setUp(t, 'A', 'B', 'C', 'D')
    const { fetchers, running } = recordFetchers()

    // A repositories update selects D while the app loads, before the restore.
    await appStore._selectRepository(d)
    // The saved workspace is A | B | C, with C's pane focused.
    const saved = JSON.stringify({
      version: 1,
      tabs: [a, b, c].map(r => ({ id: `t${r.id}`, repositoryId: r.id })),
      panes: [a, b, c].map(r => ({ id: `p${r.id}`, tabId: `t${r.id}` })),
      activePaneId: `p${c.id}`,
      paneWidths: [0.3, 0.3, 0.4],
    })
    await launch(t, [a, b, c, d], saved)

    assert.deepStrictEqual(running(), [a.id, b.id, c.id])
    assert.strictEqual(selectedId(), c.id)
    // Every fetcher started before the launch pass ended waits the skew.
    assert.deepStrictEqual(
      fetchers.map(f => [f.repositoryId, f.starts, f.stops]),
      [
        [d.id, [true], 1],
        [a.id, [true], 0],
        [b.id, [true], 0],
        [c.id, [true], 0],
      ]
    )

    // After it, a repository shown in a pane fetches at once (at three panes
    // D replaces C in the focused pane).
    await appStore._openRepositoryInSplit(d)
    assert.deepStrictEqual(running(), [a.id, b.id, d.id])
    assert.deepStrictEqual(fetchers[fetchers.length - 1], {
      repositoryId: d.id,
      starts: [false],
      stops: 0,
    })
  })

  it('a launch that shows no GitHub repository still ends the launch pass', async t => {
    await restartAtStartup()
    t.mock.method(window, 'requestAnimationFrame', () => 0)
    stubNetwork(t)
    const { fetchers } = recordFetchers()

    await launch(t, [], null)
    assert.strictEqual(fetchers.length, 0)

    const e = publishedCopy(
      new m.Repository('/repositories/e', 4242, null, false, 'E'),
      'alice'
    )
    appStore['repositories'] = [e]
    await appStore._selectRepository(e)

    assert.deepStrictEqual(
      fetchers.map(f => [f.repositoryId, f.starts]),
      [[e.id, [false]]]
    )
  })

  it('closing a pane and then its hidden tab moves its services along', async t => {
    const {
      repositories: [a, b],
    } = await setUp(t, 'A', 'B')
    const fake = recordRefresher()
    const { running: fetching } = recordFetchers()
    const { running: updating } = recordUpdaters()
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    assert.deepStrictEqual(fetching(), [a.id, b.id])
    assert.deepStrictEqual(updating(), [a.id, b.id])

    // B's pane closes while A keeps the focus: no selection happens.
    await appStore._closeWorkspacePane(paneIdOf(b.id))
    assert.strictEqual(selectedId(), a.id)
    assert.deepStrictEqual(fetching(), [a.id])
    assert.deepStrictEqual(updating(), [a.id])
    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [a.id] },
      { kind: 'background', ids: [b.id] },
    ])

    const tabOfB = workspace().tabs.find(tab => tab.repositoryId === b.id)
    assert.ok(tabOfB !== undefined)
    await appStore._closeWorkspaceTab(tabOfB.id)
    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [a.id] },
      { kind: 'background', ids: [] },
    ])
  })

  it('a visible repository that turns missing in place loses its services', async t => {
    const {
      repositories: [a, b],
    } = await setUp(t, 'A', 'B')
    const fake = recordRefresher()
    const { running: fetching } = recordFetchers()
    const { running: updating } = recordUpdaters()
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    assert.deepStrictEqual(fetching(), [a.id, b.id])

    // A repositories update in which B (not focused) is missing: neither the
    // workspace nor the selection changes.
    appStore['repositories'] = [a, publishedCopy(b, 'alice', true)]
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()

    assert.strictEqual(selectedId(), a.id)
    assert.deepStrictEqual(fetching(), [a.id])
    assert.deepStrictEqual(updating(), [a.id])
    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [a.id] },
      { kind: 'background', ids: [] },
    ])

    appStore['repositories'] = [a, b]
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()
    assert.deepStrictEqual(fetching(), [a.id, b.id])
  })

  it('a refresh that never settles is given up after the settle timeout', async t => {
    const {
      repositories: [a],
    } = await setUp(t, 'A')
    await appStore._selectRepository(a)
    const fake = fakeRefresher()
    let deps: ILiveRefresherDeps | undefined
    appStore['liveRefresherFactory'] = (d: ILiveRefresherDeps) => {
      deps = d
      return fake.refresher
    }
    appStore['startLiveRefresher']()
    assert.ok(deps !== undefined)

    stubStoreMethod(t, '_refreshRepository', () => new Promise<void>(() => {}))
    const timers = new Array<{ callback: () => void; ms: number }>()
    t.mock.method(window, 'setTimeout', (callback: () => void, ms: number) => {
      timers.push({ callback, ms })
      return 4242
    })
    const cleared = t.mock.method(window, 'clearTimeout', () => {})

    let outcome: unknown = 'pending'
    const settled = () => outcome
    deps.refreshFull(a.id).then(
      () => (outcome = 'resolved'),
      e => (outcome = e)
    )
    await flush()

    const timeout = timers.find(x => x.ms >= 60_000)
    assert.ok(timeout !== undefined, 'a settle timeout was armed')
    assert.strictEqual(settled(), 'pending')
    timeout.callback()
    await flush()
    assert.ok(settled() instanceof Error, 'rejected after the timeout')
    assert.match(String(settled()), /did not settle/)
    assert.strictEqual(cleared.mock.callCount(), 0)

    // A refresh that settles clears its timeout.
    stubStoreMethod(t, '_refreshRepository', async () => {})
    await deps.refreshFull(a.id)
    assert.strictEqual(cleared.mock.callCount(), 1)
  })

  it('commit identity settings refresh the author of every visible repository', async t => {
    const {
      repositories: [a, b],
    } = await setUp(t, 'A', 'B')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    const authors = new Array<number>()
    stubStoreMethod(t, '_refreshAuthor', async (r: Repository) => {
      authors.push(r.id)
    })
    t.mock.method(
      appStore['accountsStore'],
      'updateCommitIdentitySettings',
      () => {}
    )

    await appStore._updateCommitIdentitySettings('desktop', [])

    assert.deepStrictEqual(
      authors.sort((x, y) => x - y),
      [a.id, b.id]
    )
  })

  it('an account change of a visible repository in another pane refreshes its author', async t => {
    const x = await h.addRepository(t, 'X')
    const y = await h.addRepository(t, 'Y')
    await appStore._selectRepository(x)
    await appStore._openRepositoryInSplit(y)
    await appStore._focusWorkspacePane(paneIdOf(x.id))
    await h.settle()
    const authors = new Array<number>()
    stubStoreMethod(t, '_refreshAuthor', async (r: Repository) => {
      authors.push(r.id)
    })

    await appStore._updateRepositoryAccount(y, null)

    assert.deepStrictEqual(authors, [y.id])
  })

  it('starts pull request updaters only for visible repositories while the app is focused', async t => {
    const {
      repositories: [a, b, c, d],
    } = await setUp(t, 'A', 'B', 'C', 'D')
    const { updaters, running } = recordUpdaters()
    // D has no signed-in account.
    const unassigned = publishedCopy(d, 'bob')
    appStore['repositories'] = [a, b, c, unassigned]

    await appStore._selectRepository(c) // becomes a hidden tab
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await appStore._openRepositoryInSplit(unassigned)
    assert.deepStrictEqual(running(), [a.id, b.id])
    assert.ok(updaters.every(u => u.login === 'alice'))

    await appStore._setAppFocusState(false)
    assert.deepStrictEqual(running(), [])
    assert.ok(updaters.every(u => u.stops === u.starts))

    await appStore._setAppFocusState(true)
    assert.deepStrictEqual(running(), [a.id, b.id])

    // Focusing again changes nothing.
    const count = updaters.length
    await appStore._setAppFocusState(true)
    assert.strictEqual(updaters.length, count)
  })

  it('an account change restarts the pull request updater of every visible repository', async t => {
    const {
      repositories: [a, b],
    } = await setUp(t, 'A', 'B')
    const { updaters, running } = recordUpdaters()
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    stubStoreMethod(t, 'clearBranchProtectionState', () => {})
    assert.strictEqual(updaters.length, 2)

    await appStore['refreshSelectedRepositoryAfterAccountChange']()

    assert.deepStrictEqual(running(), [a.id, b.id])
    assert.strictEqual(updaters.length, 4, 'both were started again')
    assert.ok(updaters.slice(0, 2).every(u => u.stops === 1))
  })

  it('the live refresher gets visible and background repositories, visible first', async t => {
    const {
      repositories: [a, b, c],
    } = await setUp(t, 'A', 'B', 'C')
    const fake = recordRefresher()

    await appStore._selectRepository(c)
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)

    assert.ok(fake.calls.length >= 2)
    for (let i = 0; i < fake.calls.length; i += 2) {
      assert.strictEqual(fake.calls[i].kind, 'visible', `call ${i}`)
      assert.strictEqual(fake.calls[i + 1].kind, 'background', `call ${i + 1}`)
      const visible = new Set(fake.calls[i].ids)
      assert.ok(
        fake.calls[i + 1].ids.every(id => !visible.has(id)),
        'the lists are disjoint'
      )
    }
    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [a.id, b.id] },
      { kind: 'background', ids: [c.id] },
    ])

    // C moves into A's pane: it is visible before A goes to the background.
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    await appStore._activateWorkspaceTab(
      workspace().tabs.find(tab => tab.repositoryId === c.id)!.id
    )
    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [c.id, b.id] },
      { kind: 'background', ids: [a.id] },
    ])

    // Resizing the panes changes nothing it watches.
    const count = fake.calls.length
    await appStore._resizeWorkspacePanes([0.3, 0.7])
    assert.strictEqual(fake.calls.length, count)
  })

  it('missing and cloning repositories are not watched or polled', async t => {
    const {
      repositories: [a, b, c],
    } = await setUp(t, 'A', 'B', 'C')
    const fake = recordRefresher()
    const { running: fetching } = recordFetchers()
    const { running: updating } = recordUpdaters()
    stubStoreMethod(t, 'recoverMissingRepository', async (r: Repository) => r)
    const missingB = publishedCopy(b, 'alice', true)
    const missingC = publishedCopy(c, 'alice', true)
    appStore['repositories'] = [a, missingB, missingC]
    const clone = new m.CloningRepository(
      '/repositories/clone-in-progress',
      'https://github.com/octo/clone.git'
    )
    t.mock.method(h.cloningRepositoriesStore, 'repositories', () => [clone], {
      getter: true,
    })
    t.mock.method(h.cloningRepositoriesStore, 'getRepositoryState', () => ({
      kind: 'clone',
      title: 'Cloning',
      value: 0.5,
    }))

    await appStore._selectRepository(missingC) // a hidden tab, missing
    await appStore._selectRepository(clone) // a hidden tab, cloning
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(missingB)

    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [a.id] },
      { kind: 'background', ids: [] },
    ])
    assert.deepStrictEqual(fetching(), [a.id])
    assert.deepStrictEqual(updating(), [a.id])

    // A repository that turns missing in a pane leaves both.
    const missingA = publishedCopy(a, 'alice', true)
    appStore['repositories'] = [missingA, missingB, missingC]
    appStore['selectedRepository'] = null
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()
    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [] },
      { kind: 'background', ids: [] },
    ])
    assert.deepStrictEqual(fetching(), [])
    assert.deepStrictEqual(updating(), [])
    await h.settle()
    appStore['repositories'] = [a, missingB, missingC]
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()
  })

  it('removing a visible repository leaves the refresher and stops its fetcher', async t => {
    const {
      repositories: [a, b],
    } = await setUp(t, 'A', 'B')
    const fake = recordRefresher()
    const { fetchers, running: fetching } = recordFetchers()
    const { running: updating } = recordUpdaters()
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    assert.deepStrictEqual(fetching(), [a.id, b.id])

    // The repositories update that no longer has B.
    appStore['repositories'] = [a]
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()

    assert.deepStrictEqual(fake.last(), [
      { kind: 'visible', ids: [a.id] },
      { kind: 'background', ids: [] },
    ])
    assert.deepStrictEqual(fetching(), [a.id])
    assert.strictEqual(
      fetchers.find(f => f.repositoryId === b.id)?.stops,
      1,
      "B's fetcher stopped"
    )
    assert.deepStrictEqual(updating(), [a.id])
    assert.strictEqual(selectedId(), a.id)
  })

  it('a badge updates the repository indicator and emits', async t => {
    const emits = countEmits(t)
    const lookup = appStore['localRepositoryStateLookup']
    const entry = {
      aheadBehind: { ahead: 5, behind: 0 },
      changedFilesCount: 7,
      branchName: 'main',
      defaultBranchName: 'main',
      worktrees: [],
    }
    lookup.set(1, entry)
    const badge: IRepositoryBadge = { changedFiles: 2, ahead: 1, behind: 3 }

    appStore['applyRepositoryBadge'](1, badge)

    assert.deepStrictEqual(lookup.get(1), {
      ...entry,
      changedFilesCount: 2,
      aheadBehind: { ahead: 1, behind: 3 },
    })
    assert.strictEqual(lookup.get(1)?.branchName, 'main', 'other fields kept')
    assert.strictEqual(emits.count, 1)

    // The same badge again changes nothing and does not emit.
    const before = lookup.get(1)
    appStore['applyRepositoryBadge'](1, { ...badge })
    assert.strictEqual(lookup.get(1), before)
    assert.strictEqual(emits.count, 1)

    // No tracking branch (null) equals 0 and 0.
    lookup.set(2, { ...entry, aheadBehind: null, changedFilesCount: 0 })
    appStore['applyRepositoryBadge'](2, {
      changedFiles: 0,
      ahead: 0,
      behind: 0,
    })
    assert.strictEqual(lookup.get(2)?.aheadBehind, null)
    assert.strictEqual(emits.count, 1)

    // A repository with no indicator yet is skipped.
    appStore['applyRepositoryBadge'](3, badge)
    assert.strictEqual(lookup.has(3), false)
    assert.strictEqual(emits.count, 1)
  })

  it('indicator refresh skips visible repositories and the selected one', async t => {
    const {
      repositories: [a, b, c, d],
    } = await setUp(t, 'A', 'B', 'C', 'D')
    await appStore._selectRepository(c)
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    const getRepositories = () =>
      appStore['repositoryIndicatorUpdater']
        ['getRepositories']()
        .map((r: Repository) => r.id)

    // C is a hidden tab and D has none: both are refreshed by the updater.
    assert.deepStrictEqual(getRepositories(), [c.id, d.id])

    // With no panes, the selected repository is still excluded.
    const ws = appStore['workspace']
    appStore['workspace'] = emptyWorkspace
    appStore['selectedRepository'] = d
    assert.deepStrictEqual(getRepositories(), [a.id, b.id, c.id])
    appStore['workspace'] = ws
    appStore['selectedRepository'] = b
  })

  it('progress of a visible, not focused repository re-renders', async t => {
    const {
      repositories: [a, b, c],
    } = await setUp(t, 'A', 'B', 'C')
    await appStore._selectRepository(c)
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    assert.strictEqual(selectedId(), a.id)
    const emits = countEmits(t)
    const progress: IGenericProgress = {
      kind: 'generic',
      title: 'Fetching',
      value: 0.5,
    }

    appStore['updatePushPullFetchProgress'](b, progress)
    assert.strictEqual(emits.count, 1)
    appStore['updateCheckoutProgress'](b, null)
    assert.strictEqual(emits.count, 2)
    appStore['updateRevertProgress'](b, null)
    assert.strictEqual(emits.count, 3)

    // A hidden tab is not on screen.
    appStore['updatePushPullFetchProgress'](c, progress)
    appStore['updateCheckoutProgress'](c, null)
    appStore['updateRevertProgress'](c, null)
    assert.strictEqual(emits.count, 3)
    assert.strictEqual(
      appStore['repositoryStateCache'].get(c).pushPullFetchProgress,
      progress,
      'its state is still updated'
    )
  })

  it("getVisibleRepositories lists the panes' repositories in pane order", async t => {
    const {
      repositories: [a, b, c, d],
    } = await setUp(t, 'A', 'B', 'C', 'D')
    await appStore._selectRepository(d)
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    // C opens right of A, so between A and B.
    await appStore._openRepositoryInSplit(c)

    assert.deepStrictEqual(
      appStore.getVisibleRepositories().map(r => r.id),
      [a.id, c.id, b.id]
    )
    assert.strictEqual(selectedId(), c.id)
  })

  it('starting the live refresher syncs the panes that were restored before it existed', async t => {
    const {
      repositories: [a, b],
      refreshed,
    } = await setUp(t, 'A', 'B')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    assert.strictEqual(appStore['liveRefresher'], null)

    const fake = fakeRefresher()
    const made = new Array<ILiveRefresherDeps>()
    appStore['liveRefresherFactory'] = (deps: ILiveRefresherDeps) => {
      made.push(deps)
      return fake.refresher
    }
    appStore['startLiveRefresher']()

    assert.deepStrictEqual(fake.calls, [
      { kind: 'visible', ids: [a.id, b.id] },
      { kind: 'background', ids: [] },
    ])
    assert.strictEqual(appStore['liveRefresher'], fake.refresher)

    // Only once.
    appStore['startLiveRefresher']()
    assert.strictEqual(made.length, 1)

    // The refresh of a known repository is `_refreshRepository`, started
    // from a promise and not inside the refresher's call; an unknown one
    // resolves without one.
    const deps = made[0]
    refreshed.length = 0
    const refresh = deps.refreshFull(b.id)
    assert.deepStrictEqual(refreshed, [], 'not synchronously')
    await refresh
    assert.deepStrictEqual(refreshed, [b.id])
    await deps.refreshFull(424_242)
    assert.deepStrictEqual(refreshed, [b.id])
    await assert.rejects(deps.readBadge(424_242), /unknown or missing/)
  })

  it('a mode change updates workspaceLiveModes and emits only from a promise', async t => {
    const {
      repositories: [a, b],
    } = await setUp(t, 'A', 'B')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    const fake = fakeRefresher()
    let deps: ILiveRefresherDeps | undefined
    appStore['liveRefresherFactory'] = (d: ILiveRefresherDeps) => {
      deps = d
      return fake.refresher
    }
    appStore['startLiveRefresher']()
    assert.ok(deps !== undefined)
    const lookup = appStore['localRepositoryStateLookup']
    lookup.set(a.id, {
      aheadBehind: null,
      changedFilesCount: 0,
      branchName: 'main',
      defaultBranchName: 'main',
      worktrees: [],
    })
    const emits = countEmits(t)
    const before = appStore.getState().workspaceLiveModes
    assert.strictEqual(before.size, 0)
    assert.strictEqual(appStore.getState().workspaceLiveModes, before)

    deps.onModeChange?.(a.id, 'live')
    deps.onModeChange?.(b.id, 'polling')
    deps.onBadge(a.id, { changedFiles: 1, ahead: 0, behind: 0 })
    assert.strictEqual(emits.count, 0, 'nothing runs inside the call')
    assert.strictEqual(lookup.get(a.id)?.changedFilesCount, 0)

    const modes = appStore.getState().workspaceLiveModes
    assert.notStrictEqual(modes, before)
    assert.deepStrictEqual([...modes], [
      [a.id, 'live'],
      [b.id, 'polling'],
    ] as Array<[number, LiveRefreshMode]>)
    assert.strictEqual(appStore.getState().workspaceLiveModes, modes)

    await flush()
    assert.strictEqual(emits.count, 3, 'two mode changes and the badge')
    assert.strictEqual(lookup.get(a.id)?.changedFilesCount, 1)

    deps.onModeChange?.(b.id, null)
    assert.deepStrictEqual(
      [...appStore.getState().workspaceLiveModes.keys()],
      [a.id]
    )
  })

  it('the badge of a repository reads its status', async t => {
    t.mock.method(window, 'requestAnimationFrame', () => 0)
    const a = await h.addRepository(t, 'A')
    await h.settle()

    assert.deepStrictEqual(await appStore['readRepositoryBadge'](a.id), {
      changedFiles: 0,
      ahead: 0,
      behind: 0,
    })

    await writeFile(join(a.path, 'new-file.txt'), 'hello')
    assert.deepStrictEqual(await appStore['readRepositoryBadge'](a.id), {
      changedFiles: 1,
      ahead: 0,
      behind: 0,
    })

    const missing = new m.Repository(a.path, a.id, null, true, a.alias)
    appStore['repositories'] = [missing]
    appStore['selectedRepository'] = missing
    await assert.rejects(
      appStore['readRepositoryBadge'](a.id),
      /unknown or missing/
    )
    appStore['repositories'] = [a]
    appStore['selectedRepository'] = a
  })

  it('a refresh of a repository in another pane leaves the tutorial step alone', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    await h.settle()
    const assessed = new Array<number>()
    const update = appStore['updateCurrentTutorialStep'].bind(appStore)
    stubStoreMethod(t, 'updateCurrentTutorialStep', (r: Repository) => {
      assessed.push(r.id)
      return update(r)
    })
    appStore['currentOnboardingTutorialStep'] = m.TutorialStep.PickEditor
    t.after(() => {
      appStore['currentOnboardingTutorialStep'] = m.TutorialStep.NotApplicable
    })

    await appStore._refreshRepository(b)

    assert.deepStrictEqual(assessed, [])
    assert.strictEqual(
      appStore['currentOnboardingTutorialStep'],
      m.TutorialStep.PickEditor
    )

    // The focused repository still assesses it.
    await appStore._refreshRepository(a)
    assert.deepStrictEqual(assessed, [a.id])
  })

  it('refreshing a repository that was removed meanwhile does not fail', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await h.settle()
    await h.repositoriesStore.removeRepository(b)
    await h.waitForRepositories(rs => !rs.some(r => r.id === b.id))

    // Its stash bookkeeping has no record to read any more.
    await appStore._refreshRepository(b)
    await h.settle()

    // Also while the list still has it (the update has not come yet).
    appStore['repositories'] = [a, b]
    await appStore['updateStashEntryCountMetric'](b, 0, 0)
    appStore['repositories'] = [a]
  })

  it('a merge check of one repository does not hold up the one of another', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await h.settle()

    const branch = (name: string) =>
      ({
        name,
        nameWithoutRemote: name,
        upstreamWithoutRemote: null,
      } as unknown as Branch)
    const validTip = {
      kind: m.TipState.Valid,
      branch: branch('main'),
    } as unknown as Tip
    for (const r of [a, b]) {
      const gitStore = appStore['gitStoreCache'].get(r)
      t.mock.method(gitStore, 'tip', () => validTip, { getter: true })
      t.mock.method(gitStore, 'getCompareCommits', async () => ({
        ahead: 0,
        behind: 1,
        commits: [],
      }))
    }
    stubStoreMethod(t, 'updateOrSelectFirstCommit', async () => {})
    const checks = new Map<number, (result: MergeTreeResult) => void>()
    stubStoreMethod(
      t,
      'setupMergabilityPromise',
      (r: Repository) =>
        new Promise<MergeTreeResult>(resolve => checks.set(r.id, resolve))
    )
    const action: ICompareToBranch = {
      kind: m.HistoryTabMode.Compare,
      branch: branch('feature'),
      comparisonMode: m.ComparisonMode.Behind,
    }
    const mergeStatus = (r: Repository) =>
      appStore['repositoryStateCache'].get(r).compareState.mergeStatus

    const comparingA = appStore['updateCompareToBranch'](a, action)
    await flush()
    assert.deepStrictEqual([...checks.keys()], [a.id])
    const comparingB = appStore['updateCompareToBranch'](b, action)
    await flush()

    // B runs its own check instead of waiting on A's.
    assert.deepStrictEqual([...checks.keys()], [a.id, b.id])
    checks.get(b.id)?.({ kind: m.ComputedAction.Clean })
    await comparingB
    assert.deepStrictEqual(mergeStatus(b), { kind: m.ComputedAction.Clean })
    assert.deepStrictEqual(mergeStatus(a), { kind: m.ComputedAction.Loading })

    checks.get(a.id)?.({ kind: m.ComputedAction.Clean })
    await comparingA
    assert.deepStrictEqual(mergeStatus(a), { kind: m.ComputedAction.Clean })
    assert.strictEqual(appStore['currentMergeTreePromises'].size, 0)
  })
})
