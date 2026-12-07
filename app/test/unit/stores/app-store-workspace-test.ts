import assert from 'node:assert'
import {
  after,
  afterEach,
  beforeEach,
  describe,
  it,
  TestContext,
} from 'node:test'
import { mkdir, realpath, symlink } from 'fs/promises'
import { join } from 'path'
import type { AppStore } from '../../../src/lib/stores/app-store'
import type { Repository } from '../../../src/models/repository'
import type { CloningRepository } from '../../../src/models/cloning-repository'
import type { ICloneProgress } from '../../../src/models/progress'
import type { WorktreeEntry } from '../../../src/models/worktree'
import type { Account, AccountAPIType } from '../../../src/models/account'
import type { IAPIRepoRuleset } from '../../../src/lib/api'
import type { Tip } from '../../../src/models/tip'
import {
  assertStoreInvariants,
  createWorkspaceAppStore,
  IWorkspaceHarness,
  restoreWorkspaceHarnessMocks,
} from '../../helpers/app-store-workspace-harness'
import { assertInvariants } from '../../helpers/workspace-invariants'
import {
  emptyWorkspace,
  IWorkspaceState,
  MinPaneFraction,
  PaneId,
} from '../../../src/lib/workspace/workspace-state'
import { activeRepositoryId } from '../../../src/lib/workspace/workspace-reducers'
import { workspaceStorageKey } from '../../../src/lib/workspace/window-slot'

// Everything that reaches `models/repository` or `lib/app-state` is imported
// after the harness has mocked `main-process-proxy` (see `load`).
type Modules = Awaited<ReturnType<typeof importModules>>

async function importModules() {
  return {
    ...(await import('../../../src/lib/app-state')),
    ...(await import('../../../src/models/repository')),
    ...(await import('../../../src/models/cloning-repository')),
    ...(await import('../../../src/models/account')),
    ...(await import('../../../src/models/tip')),
    ...(await import('../../../src/models/tutorial-step')),
    newWorkspaceId: (await import('../../../src/lib/stores/app-store'))
      .newWorkspaceId,
    API: (await import('../../../src/lib/api')).API,
    APIRepoRuleType: (await import('../../../src/lib/api')).APIRepoRuleType,
    addWorktree: (await import('../../../src/lib/git/worktree')).addWorktree,
    makeCommit: (await import('../../helpers/repository-scaffolding'))
      .makeCommit,
    createTempDirectory: (await import('../../helpers/temp'))
      .createTempDirectory,
    ...(await import('../../helpers/github-repo-builder')),
    ...(await import('../../helpers/repositories')),
  }
}

const UuidV4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('AppStore workspace', () => {
  let h: IWorkspaceHarness
  let appStore: AppStore
  let m: Modules
  let extraHarnesses: IWorkspaceHarness[] = []

  /** Ids `id1`, `id2`, ... so that tab and pane ids are predictable. */
  const counterFactory = () => {
    let n = 0
    return () => `id${++n}`
  }

  async function createHarness(workspaceSlot = 0, restored = true) {
    const harness = await createWorkspaceAppStore({ workspaceSlot, restored })
    harness.appStore['workspaceIdFactory'] = counterFactory()
    return harness
  }

  /**
   * Replaces the store of this test with one at startup: its workspace is not
   * restored yet (see `restoreWorkspace`).
   */
  async function restartAtStartup() {
    await h.settle()
    h.dispose()
    h = await createHarness(0, false)
    appStore = h.appStore
  }

  beforeEach(async () => {
    localStorage.clear()
    h = await createHarness()
    appStore = h.appStore
    m ??= await importModules()
  })

  afterEach(async () => {
    try {
      for (const harness of [h, ...extraHarnesses]) {
        await harness.settle()
        assertStoreInvariants(harness.appStore)
      }
    } finally {
      for (const harness of [h, ...extraHarnesses]) {
        harness.dispose()
      }
      extraHarnesses = []
      localStorage.clear()
    }
  })

  after(() => restoreWorkspaceHarnessMocks())

  const workspace = () => appStore.getState().workspace
  const selectedId = () => appStore['selectedRepository']?.id

  function tabOf(repositoryId: number, s: IWorkspaceState = workspace()) {
    return s.tabs.find(t => t.repositoryId === repositoryId)
  }

  function paneOf(repositoryId: number, s: IWorkspaceState = workspace()) {
    const tab = tabOf(repositoryId, s)
    return s.panes.find(p => p.tabId === tab?.id)
  }

  function paneIdOf(repositoryId: number): PaneId {
    const pane = paneOf(repositoryId)
    assert.ok(pane !== undefined, `repository ${repositoryId} is in a pane`)
    return pane.id
  }

  /** Adds the repositories, then shows A | B with B focused. */
  async function splitAB(t: TestContext) {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    return { a, b }
  }

  function stubClones(
    t: TestContext,
    harness: IWorkspaceHarness,
    clones: () => ReadonlyArray<CloningRepository>,
    progress: ICloneProgress
  ) {
    t.mock.method(harness.cloningRepositoriesStore, 'repositories', clones, {
      getter: true,
    })
    t.mock.method(
      harness.cloningRepositoriesStore,
      'getRepositoryState',
      () => progress
    )
  }

  const cloneProgress: ICloneProgress = {
    kind: 'clone',
    title: 'Cloning into the test folder',
    value: 0.5,
  }

  /**
   * Makes the cloning store's `clone` list a clone until the test finishes
   * it, so that `_clone` runs as in the app (without cloning anything).
   */
  function stubCloneStore(t: TestContext) {
    let clones: ReadonlyArray<CloningRepository> = []
    const finishers = new Map<number, (success: boolean) => void>()
    stubClones(t, h, () => clones, cloneProgress)
    t.mock.method(
      h.cloningRepositoriesStore,
      'clone',
      (url: string, path: string) => {
        const clone = new m.CloningRepository(path, url)
        clones = [...clones, clone]
        return new Promise<boolean>(resolve =>
          finishers.set(clone.id, success => {
            clones = clones.filter(c => c !== clone)
            resolve(success)
          })
        )
      }
    )
    return {
      finish(clone: CloningRepository, success: boolean) {
        const finish = finishers.get(clone.id)
        assert.ok(finish !== undefined, 'the clone is running')
        finish(success)
      },
    }
  }

  /** Once a clone is settled, nothing about it is left behind. */
  function assertNoCloneBookkeeping() {
    assert.deepStrictEqual([...appStore['finishedClones'].keys()], [])
    assert.deepStrictEqual([...appStore['cloneTabPaths'].keys()], [])
    assert.deepStrictEqual([...appStore['awaitingRepositoriesUpdate']], [])
  }

  /**
   * Holds back the repositories updates of the store until `release`, which
   * delivers the latest one: the AppStore sees an added repository only then.
   */
  function holdRepositoriesUpdates(t: TestContext) {
    const store = h.repositoriesStore as unknown as {
      emitUpdate(repositories: ReadonlyArray<Repository>): void
    }
    const emit = store.emitUpdate.bind(store)
    let held: ReadonlyArray<Repository> | null = null
    const mocked = t.mock.method(
      store,
      'emitUpdate',
      (repositories: ReadonlyArray<Repository>) => {
        held = repositories
      }
    )
    return {
      release() {
        mocked.mock.restore()
        if (held !== null) {
          emit(held)
        }
      },
    }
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

  it('creates a store per window slot with an empty workspace', async () => {
    const other = await createHarness(2)
    extraHarnesses.push(other)

    assert.strictEqual(appStore.getState().workspace, emptyWorkspace)
    assert.strictEqual(other.appStore.getState().workspace, emptyWorkspace)
    assert.strictEqual(other.appStore['workspaceSlot'], 2)
  })

  it('makes the ids of new tabs and panes as UUIDs', async () => {
    const fresh = await createWorkspaceAppStore()
    extraHarnesses.push(fresh)
    assert.strictEqual(fresh.appStore['workspaceIdFactory'], m.newWorkspaceId)

    const first = m.newWorkspaceId()
    const second = m.newWorkspaceId()
    assert.match(first, UuidV4)
    assert.match(second, UuidV4)
    assert.notStrictEqual(first, second)

    // Without `randomUUID` (no secure context) the ids come from random bytes.
    const bytesOnly = { getRandomValues: crypto.getRandomValues.bind(crypto) }
    const third = m.newWorkspaceId(bytesOnly)
    const fourth = m.newWorkspaceId(bytesOnly)
    assert.match(third, UuidV4)
    assert.match(fourth, UuidV4)
    assert.notStrictEqual(third, fourth)
  })

  it('selectedRepository follows the focused pane', async t => {
    const { a, b } = await splitAB(t)

    await appStore._focusWorkspacePane(paneIdOf(a.id))

    assert.strictEqual(selectedId(), a.id)
    assert.strictEqual(appStore.getState().selectedState?.repository.id, a.id)

    await appStore._focusWorkspacePane(paneIdOf(b.id))

    assert.strictEqual(selectedId(), b.id)
    assert.strictEqual(appStore.getState().selectedState?.repository.id, b.id)
    assertInvariants(workspace())
  })

  it('selecting repositories one after another adds tabs in one pane', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    const c = await h.addRepository(t, 'C')

    await appStore._selectRepository(a)
    await appStore._selectRepository(b)
    await appStore._selectRepository(c)

    const s = workspace()
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.repositoryId),
      [a.id, b.id, c.id]
    )
    assert.strictEqual(s.panes.length, 1)
    assert.strictEqual(activeRepositoryId(s), c.id)
    assertInvariants(s)
  })

  it('opening a repository already open focuses it and does not add a tab', async t => {
    const { a } = await splitAB(t)

    await appStore._selectRepository(a)

    const s = workspace()
    assert.strictEqual(s.tabs.length, 2)
    assert.strictEqual(s.panes.length, 2)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
  })

  it('split at three panes shows the repository in the active pane', async t => {
    const { a, b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    const d = await h.addRepository(t, 'D')
    await appStore._openRepositoryInSplit(c)

    await appStore._openRepositoryInSplit(d)

    const s = workspace()
    assert.strictEqual(s.panes.length, 3)
    assert.strictEqual(s.tabs.length, 4)
    assert.strictEqual(activeRepositoryId(s), d.id)
    assert.strictEqual(selectedId(), d.id)
    assert.ok(paneOf(a.id) !== undefined && paneOf(b.id) !== undefined)
    assert.strictEqual(paneOf(c.id), undefined, 'C is now a hidden tab')
    assertInvariants(s)
  })

  it('the active pane selection equals selectedState', async t => {
    await splitAB(t)

    const state = appStore.getState()
    const active = state.workspace.activePaneId
    assert.ok(active !== null)
    assert.notStrictEqual(state.selectedState, null)
    assert.deepStrictEqual(
      state.workspacePaneSelections.get(active),
      state.selectedState
    )
    assert.strictEqual(state.workspacePaneSelections.size, 2)
  })

  it('activating a tab shows it in the active pane and selects it', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    const c = await h.addRepository(t, 'C')
    await appStore._selectRepository(b)
    await appStore._selectRepository(c)

    await appStore._activateWorkspaceTab(tabOf(a.id)!.id)

    const s = workspace()
    assert.strictEqual(s.panes.length, 1)
    assert.strictEqual(s.tabs.length, 3)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
  })

  it('splitting a tab shows it in a new pane right of the active one', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(b)
    const paneOfB = paneIdOf(b.id)

    await appStore._splitWorkspaceTab(tabOf(a.id)!.id)

    const s = workspace()
    assert.deepStrictEqual(
      s.panes.map(pane => pane.id),
      [paneOfB, paneIdOf(a.id)]
    )
    assert.strictEqual(s.activePaneId, paneIdOf(a.id))
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
  })

  it('splitting with placement end adds the pane after the last one', async t => {
    // Panes A and C, A active; B has a tab in no pane.
    const { a, b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    await appStore._selectRepository(c)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    assert.strictEqual(paneOf(b.id), undefined)

    await appStore._splitWorkspaceTab(tabOf(b.id)!.id, { placement: 'end' })

    // Not right of the active pane A, which would give A, B, C.
    const s = workspace()
    assert.deepStrictEqual(
      s.panes.map(pane => pane.tabId),
      [tabOf(a.id)!.id, tabOf(c.id)!.id, tabOf(b.id)!.id]
    )
    assert.strictEqual(s.activePaneId, paneIdOf(b.id))
    assert.strictEqual(selectedId(), b.id)
    assertInvariants(s)
  })

  it('closing a pane keeps its tab and selects the pane focused next', async t => {
    const { a, b } = await splitAB(t)

    await appStore._closeWorkspacePane(paneIdOf(b.id))

    const s = workspace()
    assert.strictEqual(s.panes.length, 1)
    assert.strictEqual(tabOf(b.id)?.repositoryId, b.id, 'B keeps its tab')
    assert.strictEqual(paneOf(b.id), undefined)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
  })

  it('reordering a tab moves it in the strip', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    const c = await h.addRepository(t, 'C')
    await appStore._selectRepository(b)
    await appStore._selectRepository(c)

    await appStore._reorderWorkspaceTab(tabOf(c.id)!.id, 0)

    assert.deepStrictEqual(
      workspace().tabs.map(tab => tab.repositoryId),
      [c.id, a.id, b.id]
    )
    assert.strictEqual(selectedId(), c.id)
  })

  it('resizing the panes sets their widths', async t => {
    const { b } = await splitAB(t)

    await appStore._resizeWorkspacePanes([0.3, 0.7])

    const widths = workspace().paneWidths
    assert.strictEqual(widths.length, 2)
    assert.ok(Math.abs(widths[0] - 0.3) < 1e-9, `${widths[0]} is 0.3`)
    assert.ok(Math.abs(widths[1] - 0.7) < 1e-9, `${widths[1]} is 0.7`)
    assert.strictEqual(selectedId(), b.id)
  })

  it('removing a repository removes its tab and pane', async t => {
    const { a, b } = await splitAB(t)
    // B's refresh must not race its removal (it would look B up by id).
    await h.settle()

    await h.repositoriesStore.removeRepository(b)
    await h.waitForRepositories(rs => !rs.some(r => r.id === b.id))

    const s = workspace()
    assert.strictEqual(tabOf(b.id, s), undefined)
    assert.strictEqual(s.panes.length, 1)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
  })

  it('selecting a repository that was removed opens no tab for it', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await h.settle()
    await h.repositoriesStore.removeRepository(b)
    await h.waitForRepositories(rs => !rs.some(r => r.id === b.id))

    // A stale instance, such as a list row or a notification still holds.
    const selected = await appStore._selectRepository(b)

    assert.strictEqual(selected, null)
    assert.strictEqual(tabOf(b.id), undefined)
    assert.deepStrictEqual(
      workspace().tabs.map(tab => tab.repositoryId),
      [a.id]
    )
    // The selection stays on the repository the active pane shows.
    assert.strictEqual(selectedId(), a.id)
    assertStoreInvariants(appStore)
  })

  it('opening a removed repository in a split opens no pane and keeps the selection', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await h.settle()
    await h.repositoriesStore.removeRepository(b)
    await h.waitForRepositories(rs => !rs.some(r => r.id === b.id))

    await appStore._openRepositoryInSplit(b)

    assert.strictEqual(workspace().panes.length, 1)
    assert.strictEqual(tabOf(b.id), undefined)
    assert.strictEqual(selectedId(), a.id)
    assertStoreInvariants(appStore)
  })

  it('a declined stale selection keeps the snooze and the tutorial step', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await h.settle()
    await h.repositoriesStore.removeRepository(b)
    await h.waitForRepositories(rs => !rs.some(r => r.id === b.id))
    appStore['snoozedRepositories'] = new Map([[b.id, Date.now() + 60_000]])
    appStore['currentOnboardingTutorialStep'] = m.TutorialStep.PickEditor
    t.after(() => {
      appStore['snoozedRepositories'] = new Map()
      appStore['currentOnboardingTutorialStep'] = m.TutorialStep.NotApplicable
    })

    await appStore._selectRepository(b)

    assert.strictEqual(selectedId(), a.id)
    assert.strictEqual(appStore['snoozedRepositories'].has(b.id), true)
    assert.strictEqual(
      appStore['currentOnboardingTutorialStep'],
      m.TutorialStep.PickEditor
    )
  })

  it('a repository selected right after it was added gets a tab and keeps it', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const folder = await m.setupEmptyRepository(t)
    const path = await realpath(folder.path)
    const updates = holdRepositoriesUpdates(t)

    // As the add dialogs do: add, then select at once.
    const [added] = await appStore._addRepositories([path])
    assert.ok(added !== undefined)
    assert.strictEqual(
      appStore['repositories'].some(r => r.id === added.id),
      false,
      'the store has not reported the repository yet'
    )
    const selecting = appStore._selectRepository(added)

    assert.strictEqual(activeRepositoryId(workspace()), added.id)
    // A reconcile before the update (another clone failing, say) keeps it.
    appStore['reconcileWorkspace']()
    assert.strictEqual(activeRepositoryId(workspace()), added.id)
    // The active pane shows the selected instance, in the list or not.
    assert.deepStrictEqual(appStore.getVisibleRepositories(), [added])

    await selecting
    // Also before the update: the active pane's entry is the selection.
    assertStoreInvariants(appStore)
    updates.release()
    await h.waitForRepositories(rs => rs.some(r => r.id === added.id))

    const s = workspace()
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.repositoryId),
      [a.id, added.id]
    )
    assert.strictEqual(activeRepositoryId(s), added.id)
    assert.strictEqual(selectedId(), added.id)
    assertNoCloneBookkeeping()
  })

  it('a missing repository folder shows the missing selection in its pane', async t => {
    const { a, b } = await splitAB(t)
    // B's pane is not focused, so nothing selects B and recovers it.
    await appStore._focusWorkspacePane(paneIdOf(a.id))

    await appStore._updateRepositoryMissing(b, true)
    await h.waitForRepositories(rs => rs.some(r => r.id === b.id && r.missing))

    const selections = appStore.getState().workspacePaneSelections
    assert.strictEqual(
      selections.get(paneIdOf(b.id))?.type,
      m.SelectionType.MissingRepository
    )
    assert.strictEqual(
      selections.get(paneIdOf(a.id))?.type,
      m.SelectionType.Repository
    )
  })

  it('a cloning repository gets a tab and its pane shows clone progress', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const clone = new m.CloningRepository(
      '/repositories/clone-in-progress',
      'https://github.com/octo/clone.git'
    )
    stubClones(t, h, () => [clone], cloneProgress)

    await appStore._selectRepository(clone)

    const tab = tabOf(clone.id)
    assert.ok(tab !== undefined)
    const pane = paneOf(clone.id)
    assert.ok(pane !== undefined)
    const selection = appStore.getState().workspacePaneSelections.get(pane.id)
    assert.strictEqual(selection?.type, m.SelectionType.CloningRepository)
    assert.strictEqual(
      selection?.type === m.SelectionType.CloningRepository
        ? selection.progress
        : null,
      cloneProgress
    )
    assertInvariants(workspace())
  })

  /** A | clone (started with `_clone`), into a folder that is on disk. */
  async function splitWithClone(t: TestContext) {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const folder = await m.setupEmptyRepository(t)
    const path = await realpath(folder.path)
    const clones = stubCloneStore(t)
    const { promise, repository: clone } = appStore._clone(
      'https://github.com/octo/clone.git',
      path
    )
    await appStore._openRepositoryInSplit(clone)
    const tab = tabOf(clone.id)
    const pane = paneOf(clone.id)
    assert.ok(tab !== undefined && pane !== undefined)
    const finish = async (success: boolean) => {
      clones.finish(clone, success)
      assert.strictEqual(await promise, success)
    }
    return { a, folder, path, clone, tab, pane, finish }
  }

  it('a finished clone is replaced in place by the added repository', async t => {
    const { folder, path, tab, pane, finish } = await splitWithClone(t)

    await finish(true)
    const added = await h.repositoriesStore.addRepository(
      path,
      folder.resolvedGitDir
    )
    await h.waitForRepositories(rs => rs.some(r => r.id === added.id))

    const s = workspace()
    assert.deepStrictEqual(tabOf(added.id, s), {
      ...tab,
      repositoryId: added.id,
    })
    assert.strictEqual(paneOf(added.id, s)?.id, pane.id)
    assert.strictEqual(s.tabs.length, 2)
    assert.strictEqual(selectedId(), added.id)
    assertInvariants(s)
    assertNoCloneBookkeeping()
  })

  it('a finished clone keeps its tab through an unrelated repositories update', async t => {
    const { a, folder, path, clone, tab, pane, finish } = await splitWithClone(
      t
    )
    await h.settle()

    await finish(true)
    // The clone is gone from the cloning store and its repository is not
    // added yet: an update for another repository must leave its tab alone.
    await appStore._changeRepositoryAlias(a, 'A2')
    await h.waitForRepositories(rs =>
      rs.some(r => r.id === a.id && r.alias === 'A2')
    )
    assert.strictEqual(tabOf(clone.id)?.id, tab.id)

    const added = await h.repositoriesStore.addRepository(
      path,
      folder.resolvedGitDir
    )
    await h.waitForRepositories(rs => rs.some(r => r.id === added.id))

    const s = workspace()
    assert.strictEqual(tabOf(added.id, s)?.id, tab.id)
    assert.strictEqual(paneOf(added.id, s)?.id, pane.id)
    assert.strictEqual(s.tabs.length, 2)
    assertNoCloneBookkeeping()
  })

  it('reuses repositories already saved through a symlink', async t => {
    const folder = await m.setupEmptyRepository(t)
    const subdirectory = join(folder.path, 'src')
    await mkdir(subdirectory)
    const parent = await m.createTempDirectory(t)
    const legacyPath = join(parent, 'legacy')
    await symlink(folder.path, legacyPath, 'junction')
    const legacy = await h.repositoriesStore.addRepository(
      legacyPath,
      undefined
    )
    await h.waitForRepositories(repos =>
      repos.some(repo => repo.id === legacy.id)
    )

    const nestedLink = join(parent, 'nested')
    await symlink(subdirectory, nestedLink, 'junction')
    const [added] = await appStore._addRepositories([nestedLink])
    assert.strictEqual(added?.id, legacy.id)
    assert.deepStrictEqual(
      (await h.repositoriesStore.getAll()).map(repo => repo.id),
      [legacy.id]
    )
  })

  it('the clone flow hands the clone tab to the added repository in place', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const folder = await m.setupEmptyRepository(t)
    const path = await realpath(folder.path)
    const clones = stubCloneStore(t)

    // As `Dispatcher.clone` does: clone, select the clone, add, select.
    const { promise, repository: clone } = appStore._clone(
      'https://github.com/octo/clone.git',
      path
    )
    await appStore._selectRepository(clone)
    const tab = tabOf(clone.id)
    assert.ok(tab !== undefined)
    assert.strictEqual(activeRepositoryId(workspace()), clone.id)
    clones.finish(clone, true)
    assert.strictEqual(await promise, true)

    const updates = holdRepositoriesUpdates(t)
    const [added] = await appStore._addRepositories([path])
    assert.ok(added !== undefined)
    assert.deepStrictEqual(tabOf(clone.id), tab, 'the clone tab still waits')
    const selecting = appStore._selectRepository(added)

    // Handed over by the select, before the store reported the repository.
    assert.deepStrictEqual(tabOf(added.id), { ...tab, repositoryId: added.id })
    appStore['reconcileWorkspace']()
    assert.strictEqual(tabOf(added.id)?.id, tab.id)

    await selecting
    updates.release()
    await h.waitForRepositories(rs => rs.some(r => r.id === added.id))

    const s = workspace()
    assert.strictEqual(tabOf(added.id, s)?.id, tab.id)
    assert.strictEqual(s.tabs.length, 2)
    assert.strictEqual(selectedId(), added.id)
    assertNoCloneBookkeeping()
  })

  it('an add that adds nothing at a finished clone path closes the clone tab', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const path = join(await m.createTempDirectory(t), 'not-a-repository')
    const clones = stubCloneStore(t)
    const { promise, repository: clone } = appStore._clone(
      'https://github.com/octo/clone.git',
      path
    )
    await appStore._selectRepository(clone)
    clones.finish(clone, true)
    assert.strictEqual(await promise, true)
    assert.ok(tabOf(clone.id) !== undefined, 'the finished clone waits')

    const added = await appStore._addRepositories([path])

    assert.deepStrictEqual(added, [])
    const s = workspace()
    assert.strictEqual(tabOf(clone.id, s), undefined)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
    assertNoCloneBookkeeping()
  })

  it('a failed clone closes its tab and selects the active pane', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const clones = stubCloneStore(t)
    const { promise, repository: clone } = appStore._clone(
      'https://github.com/octo/clone.git',
      '/repositories/clone-that-fails'
    )
    await appStore._selectRepository(clone)
    assert.ok(tabOf(clone.id) !== undefined)

    clones.finish(clone, false)
    assert.strictEqual(await promise, false)

    const s = workspace()
    assert.strictEqual(tabOf(clone.id, s), undefined)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
    assertNoCloneBookkeeping()
  })

  it('focusing the pane of a finished clone selects the clone, then the added repository takes it over', async t => {
    const { a, path, clone, tab, pane, finish } = await splitWithClone(t)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    await h.settle()
    await finish(true)

    // The clone is no longer cloning, but its pane can still be focused.
    await appStore._focusWorkspacePane(pane.id)
    assert.strictEqual(selectedId(), clone.id)
    assert.strictEqual(activeRepositoryId(workspace()), clone.id)

    const [added] = await appStore._addRepositories([path])
    await appStore._selectRepository(added)
    await h.waitForRepositories(rs => rs.some(r => r.id === added.id))

    const s = workspace()
    assert.strictEqual(selectedId(), added.id)
    assert.strictEqual(activeRepositoryId(s), added.id)
    assert.strictEqual(tabOf(added.id, s)?.id, tab.id)
    const state = appStore.getState()
    assert.ok(s.activePaneId !== null)
    assert.deepStrictEqual(
      state.workspacePaneSelections.get(s.activePaneId),
      state.selectedState
    )
    assertNoCloneBookkeeping()
  })

  it('a clone whose added repository is removed before the update loses its tab', async t => {
    const { a, path, finish } = await splitWithClone(t)
    await finish(true)
    const updates = holdRepositoriesUpdates(t)
    const [added] = await appStore._addRepositories([path])
    assert.ok(added !== undefined)

    await h.repositoriesStore.removeRepository(added)
    updates.release()
    await h.waitForRepositories(rs => !rs.some(r => r.id === added.id))
    await h.settle()

    // No dead tab is left for the clone or the removed repository.
    const s = workspace()
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.repositoryId),
      [a.id]
    )
    assert.strictEqual(selectedId(), a.id)
    assertNoCloneBookkeeping()
  })

  it('an add that throws still ends the wait of a finished clone at its path', async t => {
    const { a, path, clone, finish } = await splitWithClone(t)
    await finish(true)
    const failure = new Error('the add failed')
    stubStoreMethod(t, 'addRepositoriesCore', async () => {
      throw failure
    })

    await assert.rejects(appStore._addRepositories([path]), e => e === failure)

    const s = workspace()
    assert.strictEqual(tabOf(clone.id, s), undefined)
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.repositoryId),
      [a.id]
    )
    assert.strictEqual(selectedId(), a.id)
    assertNoCloneBookkeeping()
  })

  it('adding a repository that is already in the list leaves nothing waiting', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    await h.settle()

    const added = await appStore._addRepositories([a.path])

    assert.deepStrictEqual(
      added.map(r => r.id),
      [a.id]
    )
    assert.deepStrictEqual([...appStore['awaitingRepositoriesUpdate']], [])
  })

  it('an add whose update came first leaves nothing waiting', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const folder = await m.setupEmptyRepository(t)
    // The repositories update of the add arrives while the add still runs.
    const addCore = appStore['addRepositoriesCore'].bind(appStore)
    stubStoreMethod(t, 'addRepositoriesCore', async (paths: string[]) => {
      const result = await addCore(paths)
      await h.waitForRepositories(rs => rs.some(r => r.id === result[0]?.id))
      return result
    })

    const [added] = await appStore._addRepositories([
      await realpath(folder.path),
    ])
    await appStore._selectRepository(added)

    assert.deepStrictEqual([...appStore['awaitingRepositoriesUpdate']], [])
    assert.strictEqual(tabOf(added.id)?.repositoryId, added.id)
    assertNoCloneBookkeeping()
  })

  it('an account change that reloads the repositories settles the ones it reloaded', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const folder = await m.setupEmptyRepository(t)
    const updates = holdRepositoriesUpdates(t)
    const [added] = await appStore._addRepositories([
      await realpath(folder.path),
    ])
    await appStore._selectRepository(added)
    assert.deepStrictEqual(
      [...appStore['awaitingRepositoriesUpdate']],
      [added.id]
    )
    // An add that is not in the reloaded list (one still running) keeps
    // waiting for its own update.
    const stillAdding = 987_654
    appStore['awaitingRepositoriesUpdate'].add(stillAdding)

    await appStore._updateRepositoryAccount(a, null)

    assert.deepStrictEqual(
      [...appStore['awaitingRepositoriesUpdate']],
      [stillAdding]
    )
    assert.strictEqual(tabOf(added.id)?.repositoryId, added.id)
    assert.strictEqual(selectedId(), added.id)

    updates.release()
    await h.waitForRepositories(rs => rs.some(r => r.id === added.id))
    assertNoCloneBookkeeping()
  })

  /** A | X with A focused and X marked missing (to clone it again). */
  async function splitWithMissing(t: TestContext) {
    const a = await h.addRepository(t, 'A')
    const x = await h.addRepository(t, 'X')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(x)
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    await h.settle()
    const missing = await appStore._updateRepositoryMissing(x, true)
    await h.waitForRepositories(rs => rs.some(r => r.id === x.id && r.missing))
    const tabOfX = tabOf(x.id)
    assert.ok(tabOfX !== undefined)
    return { a, x, missing, tabOfX, paneOfX: paneIdOf(x.id) }
  }

  it('cloning again takes over the missing repository tab and gives it back on failure', async t => {
    const { x, missing, tabOfX, paneOfX } = await splitWithMissing(t)
    const clones = stubCloneStore(t)

    const again = appStore._cloneAgain(
      'https://github.com/octo/x.git',
      missing.path
    )

    // The select of the clone has run.
    const clone = appStore['selectedRepository']
    assert.ok(clone instanceof m.CloningRepository)
    assert.strictEqual(tabOf(x.id), undefined, 'X has no tab while cloning')
    assert.deepStrictEqual(tabOf(clone.id), {
      ...tabOfX,
      repositoryId: clone.id,
    })

    clones.finish(clone, false)
    await again

    const s = workspace()
    assert.deepStrictEqual(tabOf(x.id, s), tabOfX)
    assert.strictEqual(s.activePaneId, paneOfX)
    assert.strictEqual(selectedId(), x.id)
    assertInvariants(s)
    assertNoCloneBookkeeping()
  })

  it('cloning again gives the tab back in place when it succeeds', async t => {
    const { x, missing, tabOfX, paneOfX } = await splitWithMissing(t)
    const clones = stubCloneStore(t)

    const again = appStore._cloneAgain(
      'https://github.com/octo/x.git',
      missing.path
    )
    const clone = appStore['selectedRepository']
    assert.ok(clone instanceof m.CloningRepository)
    clones.finish(clone, true)
    await again
    await h.waitForRepositories(rs => rs.some(r => r.id === x.id && !r.missing))

    const s = workspace()
    assert.deepStrictEqual(tabOf(x.id, s), tabOfX)
    assert.strictEqual(s.tabs.length, 2)
    assert.strictEqual(s.activePaneId, paneOfX)
    assert.strictEqual(selectedId(), x.id)
    assertInvariants(s)
    assertNoCloneBookkeeping()
  })

  it('cloning again a repository removed meanwhile closes the clone tab when it ends', async t => {
    const { a, x, missing } = await splitWithMissing(t)
    const clones = stubCloneStore(t)
    const again = appStore._cloneAgain(
      'https://github.com/octo/x.git',
      missing.path
    )
    const clone = appStore['selectedRepository']
    assert.ok(clone instanceof m.CloningRepository)
    await h.settle()
    await h.repositoriesStore.removeRepository(x)
    await h.waitForRepositories(rs => !rs.some(r => r.id === x.id))
    assert.ok(tabOf(clone.id) !== undefined, 'the clone keeps its tab')

    clones.finish(clone, true)
    await again

    // Nothing is at the path to take the tab over: it does not wait forever.
    const s = workspace()
    assert.strictEqual(tabOf(clone.id, s), undefined)
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.repositoryId),
      [a.id]
    )
    assert.strictEqual(selectedId(), a.id)
    assertNoCloneBookkeeping()
  })

  it('removing a cloning repository removes its tab', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const clone = new m.CloningRepository(
      '/repositories/clone-to-remove',
      'https://github.com/octo/clone.git'
    )
    let clones: ReadonlyArray<CloningRepository> = [clone]
    stubClones(t, h, () => clones, cloneProgress)
    t.mock.method(h.cloningRepositoriesStore, 'remove', () => (clones = []))
    await appStore._selectRepository(clone)
    assert.ok(tabOf(clone.id) !== undefined)

    await appStore._removeCloningRepository(clone)

    const s = workspace()
    assert.strictEqual(tabOf(clone.id, s), undefined)
    assert.strictEqual(s.tabs.length, 1)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
    assertNoCloneBookkeeping()
  })

  it('the workspace is saved under promax.workspace.<slot> on every change', async t => {
    const savedTabs = (slot: number) =>
      JSON.parse(localStorage.getItem(workspaceStorageKey(slot)) ?? 'null')
        ?.tabs
    const tabsOf = (s: IWorkspaceState) =>
      s.tabs.map(({ id, repositoryId }) => ({ id, repositoryId }))

    await splitAB(t)
    assert.strictEqual(workspaceStorageKey(0), 'promax.workspace.0')
    assert.deepStrictEqual(savedTabs(0), tabsOf(workspace()))
    assert.strictEqual(workspace().tabs.length, 2)

    const other = await createHarness(2)
    extraHarnesses.push(other)
    const c = await other.addRepository(t, 'C')
    await other.appStore._selectRepository(c)

    const otherWorkspace = other.appStore.getState().workspace
    assert.strictEqual(otherWorkspace.tabs.length, 1)
    assert.deepStrictEqual(savedTabs(2), tabsOf(otherWorkspace))
    assert.deepStrictEqual(savedTabs(0), tabsOf(workspace()))
  })

  /** Clears the selection and the workspace, as at startup. */
  function startFresh() {
    appStore['selectedRepository'] = null
    appStore['workspace'] = emptyWorkspace
  }

  /** Saves A | B with B's pane active, as a previous session left it. */
  function seedSavedWorkspace(a: Repository, b: Repository) {
    const saved = JSON.stringify({
      version: 1,
      tabs: [
        { id: 'ta', repositoryId: a.id },
        { id: 'tb', repositoryId: b.id },
      ],
      panes: [
        { id: 'pa', tabId: 'ta' },
        { id: 'pb', tabId: 'tb' },
      ],
      activePaneId: 'pb',
      paneWidths: [0.5, 0.5],
    })
    localStorage.setItem(workspaceStorageKey(0), saved)
    return saved
  }

  it('exposes the workspace restore baseline to the renderer', async t => {
    await restartAtStartup()
    assert.strictEqual(appStore.getState().isWorkspaceRestored, false)
    await h.addRepository(t, 'A')
    appStore['restoreWorkspace'](appStore['repositories'])
    assert.strictEqual(appStore.getState().isWorkspaceRestored, true)
  })

  it('the workspace restores at startup and drops invalid entries', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    const c = await h.addRepository(t, 'C')
    const d = await h.addRepository(t, 'D')
    await h.settle()
    startFresh()
    localStorage.setItem(
      workspaceStorageKey(0),
      JSON.stringify({
        version: 1,
        tabs: [
          { id: 'ta', repositoryId: a.id },
          { id: 'tx', repositoryId: 999 },
          { id: 'ta2', repositoryId: a.id },
          { id: 'tb', repositoryId: b.id },
          { id: 'tc', repositoryId: c.id },
          { id: 'td', repositoryId: d.id },
        ],
        panes: [
          { id: 'px', tabId: 'tx' },
          { id: 'pa', tabId: 'ta' },
          { id: 'pb', tabId: 'tb' },
          { id: 'pc', tabId: 'tc' },
          { id: 'pd', tabId: 'td' },
        ],
        activePaneId: 'pb',
        paneWidths: [0.2, 0.2, 0.2, 0.2, 0.2],
      })
    )

    appStore['restoreWorkspace'](appStore['repositories'])
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()

    const s = workspace()
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.id),
      ['ta', 'tb', 'tc', 'td']
    )
    assert.deepStrictEqual(
      s.panes.map(pane => pane.id),
      ['pa', 'pb', 'pc']
    )
    assertInvariants(s)
    assert.strictEqual(activeRepositoryId(s), b.id)
    assert.strictEqual(selectedId(), b.id)
  })

  it('restore keeps every pane at or above the minimum fraction', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    const c = await h.addRepository(t, 'C')
    await h.settle()
    startFresh()
    localStorage.setItem(
      workspaceStorageKey(0),
      JSON.stringify({
        version: 1,
        tabs: [
          { id: 'ta', repositoryId: a.id },
          { id: 'tb', repositoryId: b.id },
          { id: 'tc', repositoryId: c.id },
        ],
        panes: [
          { id: 'pa', tabId: 'ta' },
          { id: 'pb', tabId: 'tb' },
          { id: 'pc', tabId: 'tc' },
        ],
        activePaneId: 'pa',
        paneWidths: [0.98, 0.01, 0.01],
      })
    )

    appStore['restoreWorkspace'](appStore['repositories'])

    const s = workspace()
    assert.strictEqual(s.panes.length, 3)
    for (const width of s.paneWidths) {
      assert.ok(width >= MinPaneFraction, `${width} >= ${MinPaneFraction}`)
    }
    assertInvariants(s)
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()
  })

  it('a selection made while the app loads does not overwrite the saved workspace', async t => {
    await restartAtStartup()
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    const c = await h.addRepository(t, 'C')
    await h.settle()
    startFresh()
    const saved = seedSavedWorkspace(a, b)

    // A repositories update (or an open request) selects C before the
    // workspace is restored.
    await appStore._selectRepository(c)
    assert.strictEqual(localStorage.getItem(workspaceStorageKey(0)), saved)

    appStore['restoreWorkspace'](appStore['repositories'])
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()

    const s = workspace()
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.id),
      ['ta', 'tb']
    )
    assert.strictEqual(activeRepositoryId(s), b.id)
    assert.strictEqual(selectedId(), b.id, 'the selection follows the pane')
  })

  it('with nothing saved, the tab a selection opened while the app loads stays', async t => {
    await restartAtStartup()
    const a = await h.addRepository(t, 'A')
    await h.settle()
    startFresh()

    await appStore._selectRepository(a)
    assert.strictEqual(localStorage.getItem(workspaceStorageKey(0)), null)

    appStore['restoreWorkspace'](appStore['repositories'])
    appStore['updateRepositorySelectionAfterRepositoriesChanged']()

    assert.deepStrictEqual(
      workspace().tabs.map(tab => tab.repositoryId),
      [a.id]
    )
    assert.strictEqual(selectedId(), a.id)
    assert.notStrictEqual(localStorage.getItem(workspaceStorageKey(0)), null)
  })

  it('loadInitialState restores the saved workspace, then repairs the selection', async t => {
    await restartAtStartup()
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.settle()
    startFresh()
    seedSavedWorkspace(a, b)

    // The account migration queues a repositories update. Let it arrive (and
    // select a repository) before loadInitialState reads the repositories.
    const store = h.repositoriesStore
    const migrate = store.migrateAccountAssignments.bind(store)
    let selectedBeforeRestore: number | undefined
    t.mock.method(
      store,
      'migrateAccountAssignments',
      async (...args: Parameters<typeof migrate>) => {
        const delivered = new Promise<void>(resolve => {
          const subscription = store.onDidUpdate(() => {
            subscription.dispose()
            resolve()
          })
        })
        await migrate(...args)
        await delivered
        selectedBeforeRestore = appStore['selectedRepository']?.id
      }
    )
    // Stop right after the workspace part: the rest needs the main process.
    const stop = new Error('stop after the workspace part')
    stubStoreMethod(t, 'updateResizableConstraints', () => {
      throw stop
    })

    await assert.rejects(appStore.loadInitialState(), e => e === stop)

    assert.strictEqual(selectedBeforeRestore, a.id, 'the update selected A')
    const s = workspace()
    assert.deepStrictEqual(
      s.tabs.map(tab => tab.id),
      ['ta', 'tb']
    )
    assert.strictEqual(activeRepositoryId(s), b.id)
    assert.strictEqual(selectedId(), b.id)
  })

  it('a window slot other than 0 starts empty and clears its saved workspace', async t => {
    const other = await createHarness(2)
    extraHarnesses.push(other)
    const a = await other.addRepository(t, 'A')
    await other.settle()
    other.appStore['selectedRepository'] = null
    other.appStore['workspace'] = emptyWorkspace
    const key = workspaceStorageKey(2)
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        tabs: [{ id: 'ta', repositoryId: a.id }],
        panes: [{ id: 'pa', tabId: 'ta' }],
        activePaneId: 'pa',
        paneWidths: [1],
      })
    )

    other.appStore['restoreWorkspace'](other.appStore['repositories'])

    assert.strictEqual(localStorage.getItem(key), null)
    assert.strictEqual(other.appStore.getState().workspace, emptyWorkspace)
  })

  it('snoozing a repository closes its tab', async t => {
    const { a, b } = await splitAB(t)

    await appStore._snoozeRepository(b, Date.now() + 60 * 60 * 1000)

    const s = workspace()
    assert.strictEqual(tabOf(b.id, s), undefined)
    assert.strictEqual(s.panes.length, 1)
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
  })

  it('snoozing the only open repository selects the first unsnoozed one', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(b)
    await appStore._closeWorkspaceTab(tabOf(a.id)!.id)
    assert.deepStrictEqual(
      workspace().tabs.map(tab => tab.repositoryId),
      [b.id]
    )

    await appStore._snoozeRepository(b, Date.now() + 60 * 60 * 1000)

    assert.strictEqual(selectedId(), a.id)
    assert.deepStrictEqual(
      workspace().tabs.map(tab => tab.repositoryId),
      [a.id]
    )
  })

  it('closing the only tab changes nothing', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const before = workspace()
    assert.strictEqual(before.tabs.length, 1)

    await appStore._closeWorkspaceTab(before.tabs[0].id)

    assert.strictEqual(workspace(), before)
    assert.strictEqual(selectedId(), a.id)
  })

  it('closing the tab of the focused pane selects what the pane shows next', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await appStore._selectRepository(b)

    await appStore._closeWorkspaceTab(tabOf(b.id)!.id)

    assert.strictEqual(activeRepositoryId(workspace()), a.id)
    assert.strictEqual(selectedId(), a.id)
  })

  it('getVisibleRepositories lists the repositories shown in a pane', async t => {
    assert.deepStrictEqual(appStore.getVisibleRepositories(), [])

    const { a, b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    await appStore._selectRepository(c)

    assert.deepStrictEqual(
      appStore.getVisibleRepositories().map(r => r.id),
      [a.id, c.id]
    )
    assert.strictEqual(tabOf(b.id)?.repositoryId, b.id)

    // The active pane gives the selected instance itself.
    const selected = appStore['selectedRepository']
    const copy = new m.Repository(c.path, c.id, null, false, c.alias)
    appStore['selectedRepository'] = copy
    assert.strictEqual(appStore.getVisibleRepositories()[1], copy)
    appStore['selectedRepository'] = selected
  })

  const account = (
    login: string,
    endpoint = 'https://api.github.com',
    apiType: AccountAPIType = 'dotcom'
  ): Account =>
    new m.Account(login, endpoint, apiType, `${login}-token`, [], '', 1, '')

  /** An instance of `r` published with the login's account at the endpoint. */
  const publishedCopy = (
    r: Repository,
    login: string,
    endpoint?: string
  ): Repository =>
    new m.Repository(
      r.path,
      r.id,
      m.gitHubRepoFixture({ owner: 'octo', name: `repo-${r.id}`, endpoint }),
      false,
      null,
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
    )

  /**
   * Makes the branch protection refresh of `published` reach the API stub,
   * which waits in `fetchRepoRuleset` until `resolveRuleset`.
   */
  function stubBranchProtectionApi(t: TestContext, published: Repository) {
    stubStoreMethod(t, 'isCurrentAssociation', () => true)
    const gitStore = appStore['gitStoreCache'].get(published)
    const validTip = {
      kind: m.TipState.Valid,
      branch: { nameWithoutRemote: 'main', upstreamWithoutRemote: null },
    } as unknown as Tip
    t.mock.method(gitStore, 'tip', () => validTip, { getter: true })
    t.mock.method(gitStore, 'currentRemote', () => null, { getter: true })

    let rulesetRequested = () => {}
    const requested = new Promise<void>(r => (rulesetRequested = r))
    let resolveRuleset = (_: IAPIRepoRuleset) => {}
    const ruleset = new Promise<IAPIRepoRuleset>(r => (resolveRuleset = r))
    t.mock.method(
      m.API,
      'fromAccount',
      () =>
        ({
          fetchPushControl: async () => ({
            required_status_checks: [],
            required_approving_review_count: 1,
            allow_actor: true,
          }),
          fetchAllRepoRulesets: async () => [{ id: 7 }],
          fetchRepoRuleset: () => {
            rulesetRequested()
            return ruleset
          },
          fetchRepoRulesForBranch: async () => [
            { ruleset_id: 7, type: m.APIRepoRuleType.PullRequest },
          ],
          // A signed-in account also subscribes to Alive notifications.
          getAliveWebSocketURL: async () => null,
          getAliveDesktopChannel: async () => null,
        } as unknown as InstanceType<typeof m.API>)
    )
    return {
      requested,
      resolveRuleset: () =>
        resolveRuleset({ id: 7, current_user_can_bypass: 'never' }),
    }
  }

  it('a focus change keeps the branch protection refresh of another pane', async t => {
    const { a, b } = await splitAB(t)
    await h.settle()

    const alice = account('alice')
    const accounts = appStore['accounts']
    appStore['accounts'] = [alice]
    t.after(() => (appStore['accounts'] = accounts))
    const published = publishedCopy(b, 'alice')
    const api = stubBranchProtectionApi(t, published)

    const refreshing = appStore['refreshBranchProtectionState'](published)
    await api.requested
    // Focus pane A (a repository with no GitHub repository) while B's
    // refresh waits for its ruleset.
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    assert.strictEqual(selectedId(), a.id)
    api.resolveRuleset()
    await refreshing

    const { changesState } = appStore['repositoryStateCache'].get(published)
    assert.strictEqual(changesState.currentBranchProtected, true)
    // Parsed against the ruleset it fetched, not against an emptied cache.
    assert.strictEqual(
      changesState.currentRepoRulesInfo.pullRequestRequired,
      true
    )

    // The UI gets the rulesets of the selected repository's account: none for
    // A, B's once B (as published) is selected.
    assert.strictEqual(appStore.getState().cachedRepoRulesets.size, 0)
    const selected = appStore['selectedRepository']
    appStore['selectedRepository'] = published
    assert.deepStrictEqual(
      [...appStore.getState().cachedRepoRulesets.keys()],
      [7]
    )
    appStore['selectedRepository'] = selected
  })

  it('signing out discards a branch protection refresh still running', async t => {
    const { a, b } = await splitAB(t)
    // The selected repository (A) has no account.
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    await h.settle()
    const alice = account('alice')
    const published = publishedCopy(b, 'alice')
    const api = stubBranchProtectionApi(t, published)
    const accountsStore = appStore['accountsStore']
    await accountsStore.addAccount(alice)
    assert.deepStrictEqual(
      appStore['accounts'].map(x => x.login),
      ['alice']
    )

    const refreshing = appStore['refreshBranchProtectionState'](published)
    await api.requested
    await accountsStore.removeAccount(alice)
    assert.deepStrictEqual(appStore['accounts'], [])
    api.resolveRuleset()
    await refreshing

    // The result belongs to an account that is gone: it is dropped, and the
    // signed-out account's rulesets are not brought back.
    const { changesState } = appStore['repositoryStateCache'].get(published)
    assert.strictEqual(changesState.currentBranchProtected, false)
    assert.strictEqual(
      changesState.currentRepoRulesInfo.pullRequestRequired,
      false
    )
    assert.strictEqual(
      appStore['cachedRepoRulesets'].has(m.getAccountKey(alice)),
      false
    )
  })

  it('only signing out drops the cached rulesets of an account', () => {
    const alice = account('alice')
    appStore['accounts'] = [alice]
    appStore['cachedRepoRulesets'].set(m.getAccountKey(alice), new Map())
    const before = appStore['cachedRepoRulesets'].get(m.getAccountKey(alice))

    // An update that keeps the account (a token refresh) keeps its rulesets.
    appStore['dropRepoRulesetsOfSignedOutAccounts']()
    assert.strictEqual(
      appStore['cachedRepoRulesets'].get(m.getAccountKey(alice)),
      before
    )

    appStore['accounts'] = []
    appStore['dropRepoRulesetsOfSignedOutAccounts']()
    assert.strictEqual(appStore['cachedRepoRulesets'].size, 0)
  })

  it('keeps the rulesets of the same login on two endpoints apart', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    const onDotCom = account('alice')
    const onEnterprise = account(
      'alice',
      'https://ghe.example.com/api/v3',
      'enterprise'
    )
    const accounts = appStore['accounts']
    appStore['accounts'] = [onDotCom, onEnterprise]
    t.after(() => (appStore['accounts'] = accounts))
    const dotComRepository = publishedCopy(a, 'alice')
    const enterpriseRepository = publishedCopy(
      b,
      'alice',
      'https://ghe.example.com/api/v3'
    )
    const selected = appStore['selectedRepository']
    const rulesetIds = (repository: Repository) => {
      appStore['selectedRepository'] = repository
      return [...appStore.getState().cachedRepoRulesets.keys()]
    }
    const ruleset = (id: number): IAPIRepoRuleset => ({
      id,
      current_user_can_bypass: 'never',
    })

    appStore['selectedRepository'] = dotComRepository
    appStore._updateCachedRepoRulesets([ruleset(1)])
    assert.deepStrictEqual(rulesetIds(enterpriseRepository), [])
    appStore._updateCachedRepoRulesets([ruleset(2)])

    assert.deepStrictEqual(rulesetIds(dotComRepository), [1])
    assert.deepStrictEqual(rulesetIds(enterpriseRepository), [2])

    // Signing out the enterprise alice keeps the GitHub.com alice's rulesets.
    appStore['accounts'] = [onDotCom]
    appStore['dropRepoRulesetsOfSignedOutAccounts']()
    assert.deepStrictEqual(rulesetIds(dotComRepository), [1])
    assert.deepStrictEqual(rulesetIds(enterpriseRepository), [])

    appStore['selectedRepository'] = selected
  })

  /** A Repository instance of `r` marked missing (as a stale selection holds it). */
  const missingCopy = (r: Repository) =>
    new m.Repository(r.path, r.id, null, true, r.alias)

  it('selecting a missing repository recovered into another one moves its tab there', async t => {
    const { a, b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    const tabOfB = tabOf(b.id)!
    const paneOfB = paneIdOf(b.id)
    stubStoreMethod(t, 'recoverMissingRepository', async () => c)

    await appStore._selectRepository(missingCopy(b))

    const s = workspace()
    assert.strictEqual(tabOf(b.id, s), undefined)
    assert.deepStrictEqual(tabOf(c.id, s), { ...tabOfB, repositoryId: c.id })
    assert.strictEqual(paneOf(c.id, s)?.id, paneOfB)
    assert.strictEqual(s.activePaneId, paneOfB)
    assert.strictEqual(selectedId(), c.id)
    assertInvariants(s)
  })

  it('recovering an unfocused missing repository into another one keeps the focus', async t => {
    const { a, b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    const tabOfB = tabOf(b.id)!
    stubStoreMethod(t, 'recoverMissingRepository', async () => c)

    await appStore._refreshOrRecoverRepository(missingCopy(b))

    const s = workspace()
    assert.strictEqual(tabOf(b.id, s), undefined)
    assert.deepStrictEqual(tabOf(c.id, s), { ...tabOfB, repositoryId: c.id })
    assert.strictEqual(activeRepositoryId(s), a.id)
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
  })

  it('recovering the focused missing repository into another one selects it', async t => {
    const { b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    const tabOfB = tabOf(b.id)!
    stubStoreMethod(t, 'recoverMissingRepository', async () => c)

    await appStore._refreshOrRecoverRepository(missingCopy(b))

    const s = workspace()
    assert.deepStrictEqual(tabOf(c.id, s), { ...tabOfB, repositoryId: c.id })
    assert.strictEqual(activeRepositoryId(s), c.id)
    assert.strictEqual(selectedId(), c.id)
  })

  it('a refresh that recovers a vanished worktree into another repository moves its tab', async t => {
    const { a, b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    const tabOfB = tabOf(b.id)!
    stubStoreMethod(t, 'recoverMissingWorktree', async () => c)
    // B's folder is gone: an instance whose path does not exist.
    const vanished = new m.Repository(
      `${b.path}-vanished`,
      b.id,
      null,
      false,
      b.alias
    )

    await appStore['refreshRepositoryCore'](vanished)

    const s = workspace()
    assert.strictEqual(tabOf(b.id, s), undefined)
    assert.deepStrictEqual(tabOf(c.id, s), { ...tabOfB, repositoryId: c.id })
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
  })

  const worktreeAt = (path: string): WorktreeEntry => ({
    path,
    head: '',
    branch: null,
    isDetached: true,
    type: 'linked',
    isLocked: false,
    isPrunable: false,
  })

  it('switching the worktree of a pane replaces its tab in place', async t => {
    const { b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    const tabOfB = tabOf(b.id)!
    const paneOfB = paneIdOf(b.id)
    t.mock.method(h.repositoriesStore, 'switchWorktree', async () => ({
      repository: c,
      existingRepository: true,
    }))

    await appStore._switchWorktree(b, worktreeAt(c.path))

    const s = workspace()
    assert.strictEqual(tabOf(b.id, s), undefined)
    assert.deepStrictEqual(tabOf(c.id, s), { ...tabOfB, repositoryId: c.id })
    assert.strictEqual(paneOf(c.id, s)?.id, paneOfB)
    assert.strictEqual(selectedId(), c.id)
    assertInvariants(s)
  })

  it('switching to a worktree that already has a tab focuses that tab', async t => {
    const { a, b } = await splitAB(t)
    const paneOfA = paneIdOf(a.id)
    const paneOfB = paneIdOf(b.id)
    t.mock.method(h.repositoriesStore, 'switchWorktree', async () => ({
      repository: a,
      existingRepository: true,
    }))

    await appStore._switchWorktree(b, worktreeAt(a.path))

    const s = workspace()
    assert.strictEqual(s.tabs.length, 2)
    assert.strictEqual(s.activePaneId, paneOfA)
    assert.strictEqual(paneOf(b.id, s)?.id, paneOfB)
    assert.strictEqual(selectedId(), a.id)
    assertInvariants(s)
  })

  it('moving the worktree of a pane onto a repository in the list replaces its tab', async t => {
    const a = await h.addRepository(t, 'A')
    const main = await m.setupEmptyRepository(t)
    await m.makeCommit(main, {
      entries: [{ path: 'README.md', contents: 'Hello' }],
    })
    const worktreePath = join(await m.createTempDirectory(t), 'wt')
    await m.addWorktree(main, worktreePath, { createBranch: 'wt' })
    const newPath = `${worktreePath}-moved`
    const worktree = await h.repositoriesStore.addRepository(
      worktreePath,
      main.resolvedGitDir
    )
    // A repository already listed at the new path: the move switches to it.
    const existing = await h.repositoriesStore.addRepository(
      newPath,
      main.resolvedGitDir
    )
    await h.waitForRepositories(
      rs =>
        rs.some(r => r.id === worktree.id) && rs.some(r => r.id === existing.id)
    )
    const b = appStore['repositories'].find(r => r.id === worktree.id)!
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(b)
    await h.settle()
    const tabOfB = tabOf(b.id)!
    const paneOfB = paneIdOf(b.id)

    await appStore._moveWorktree(b, worktreePath, newPath)

    const s = workspace()
    assert.strictEqual(tabOf(b.id, s), undefined)
    assert.deepStrictEqual(tabOf(existing.id, s), {
      ...tabOfB,
      repositoryId: existing.id,
    })
    assert.strictEqual(paneOf(existing.id, s)?.id, paneOfB)
    assert.strictEqual(selectedId(), existing.id)
    assertInvariants(s)
  })

  /**
   * Adds a `#repository-sidebar` holding a selected tab button to the
   * document, inside a pane root for `paneId` (as `Pane` renders it with two
   * or more panes) or, for `null`, without one (one pane). Returns the button.
   */
  function addRepositorySidebar(t: TestContext, paneId: PaneId | null) {
    const sidebar = document.createElement('div')
    sidebar.id = 'repository-sidebar'
    const button = document.createElement('button')
    button.className = 'tab-bar-item selected'
    sidebar.appendChild(button)

    let root: HTMLElement = sidebar
    if (paneId !== null) {
      root = document.createElement('div')
      root.className = 'workspace-pane'
      root.setAttribute('data-pane-id', paneId)
      root.appendChild(sidebar)
    }
    document.body.appendChild(root)
    t.after(() => root.remove())
    return button
  }

  /** The index of the focused button, -1 when focus is elsewhere. */
  const focusedIndex = (buttons: ReadonlyArray<HTMLElement>) =>
    buttons.findIndex(button => button === document.activeElement)

  it("X09: undo commit focuses the selected tab button of the undone repository's pane, not the first pane's", async t => {
    const { a, b } = await splitAB(t)
    const c = await h.addRepository(t, 'C')
    const buttons = [
      addRepositorySidebar(t, paneIdOf(a.id)),
      addRepositorySidebar(t, paneIdOf(b.id)),
    ]

    // The focus path of `_undoCommit`, for the second pane's repository.
    await appStore._changeRepositorySection(
      b,
      m.RepositorySectionTab.Changes,
      true
    )
    assert.strictEqual(focusedIndex(buttons), 1)

    await appStore._changeRepositorySection(
      a,
      m.RepositorySectionTab.Changes,
      true
    )
    assert.strictEqual(focusedIndex(buttons), 0)

    // A repository shown in no pane focuses nothing: another pane's button
    // would make that pane the active one.
    buttons[0].blur()
    await appStore._changeRepositorySection(
      c,
      m.RepositorySectionTab.Changes,
      true
    )
    assert.strictEqual(focusedIndex(buttons), -1)
  })

  it('with one pane, undo commit focuses the selected tab button of the document', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const button = addRepositorySidebar(t, null)

    await appStore._changeRepositorySection(
      a,
      m.RepositorySectionTab.Changes,
      true
    )

    assert.strictEqual(focusedIndex([button]), 0)
  })
})
