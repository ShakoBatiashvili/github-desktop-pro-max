import assert from 'node:assert'
import { after, afterEach, beforeEach, describe, it } from 'node:test'
import {
  assertStoreInvariants,
  createWorkspaceAppStore,
  IWorkspaceHarness,
  restoreWorkspaceHarnessMocks,
} from '../../helpers/app-store-workspace-harness'
import {
  emptyWorkspace,
  MinPaneFraction,
} from '../../../src/lib/workspace/workspace-state'
import { openRepository } from '../../../src/lib/workspace/workspace-reducers'
import { serializeWorkspace } from '../../../src/lib/workspace/workspace-persistence'
import {
  workspaceStorageKey,
  WorkspaceRestoreMode,
} from '../../../src/lib/workspace/window-slot'

/** The key upstream keeps the last selected repository's id under. */
const LastSelectedRepositoryIDKey = 'last-selected-repository-id'

describe('AppStore window launch', () => {
  let harnesses: IWorkspaceHarness[] = []

  /**
   * A store for a window in `workspaceSlot` that starts in `restoreMode`. With
   * `restored: false` it is at startup: its workspace is not restored yet.
   */
  async function createHarness(
    workspaceSlot: number,
    restoreMode: WorkspaceRestoreMode,
    restored = true
  ) {
    const harness = await createWorkspaceAppStore({
      workspaceSlot,
      restoreMode,
      restored,
    })
    harnesses.push(harness)
    return harness
  }

  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(async () => {
    try {
      for (const harness of harnesses) {
        await harness.settle()
        assertStoreInvariants(harness.appStore)
      }
    } finally {
      for (const harness of harnesses) {
        harness.dispose()
      }
      harnesses = []
      localStorage.clear()
    }
  })

  after(() => restoreWorkspaceHarnessMocks())

  /**
   * Replays the workspace part of `loadInitialState`: nothing selected and an
   * empty workspace, as at startup, then the restore and the selection repair.
   */
  async function simulateLaunch(h: IWorkspaceHarness) {
    await h.appStore._selectRepository(null)
    h.appStore['workspace'] = emptyWorkspace
    h.appStore['restoreWorkspace'](await h.repositoriesStore.getAll())
    h.appStore['updateRepositorySelectionAfterRepositoriesChanged']()
    // The repair selects without awaiting.
    await h.settle()
  }

  /**
   * The rest of `loadInitialState`'s workspace part for a store built with
   * `restored: false`, without the reset of `simulateLaunch`: whatever the
   * repositories updates before it did stays.
   */
  async function restoreAtStartup(h: IWorkspaceHarness) {
    h.appStore['restoreWorkspace'](await h.repositoriesStore.getAll())
    h.appStore['updateRepositorySelectionAfterRepositoriesChanged']()
    await h.settle()
  }

  const selectedId = (h: IWorkspaceHarness) =>
    h.appStore.getState().selectedState?.repository.id

  const tabRepositoryIds = (h: IWorkspaceHarness) =>
    h.appStore.getState().workspace.tabs.map(tab => tab.repositoryId)

  /** A workspace of one pane, with a tab per repository id; the last is active. */
  function workspaceOf(repositoryIds: ReadonlyArray<number>) {
    let n = 0
    const newId = () => `id${++n}`
    let workspace = emptyWorkspace
    for (const id of repositoryIds) {
      workspace = openRepository(workspace, id, 'tab', newId)
    }
    return workspace
  }

  /** `workspaceOf` as it is saved. */
  const savedWorkspace = (repositoryIds: ReadonlyArray<number>) =>
    serializeWorkspace(workspaceOf(repositoryIds))

  it('the launch window falls back to the last selected repository when nothing is saved', async t => {
    const h = await createHarness(0, 'launch')
    await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.settle()
    localStorage.removeItem('promax.workspace.0')
    localStorage.setItem(LastSelectedRepositoryIDKey, String(b.id))

    await simulateLaunch(h)

    assert.strictEqual(selectedId(h), b.id)
    assert.deepStrictEqual(tabRepositoryIds(h), [b.id])
  })

  it('a restored window restores its own slot', async t => {
    const h = await createHarness(2, 'restore')
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.settle()
    localStorage.setItem(workspaceStorageKey(2), savedWorkspace([a.id, b.id]))

    await simulateLaunch(h)

    assert.deepStrictEqual(tabRepositoryIds(h), [a.id, b.id])
    assert.strictEqual(selectedId(h), b.id)
  })

  it('a restored window with nothing saved stays empty', async t => {
    const h = await createHarness(2, 'restore')
    const a = await h.addRepository(t, 'A')
    await h.settle()
    localStorage.setItem(LastSelectedRepositoryIDKey, String(a.id))

    await simulateLaunch(h)

    assert.strictEqual(h.appStore.getState().selectedState, null)
    assert.strictEqual(h.appStore.getState().workspace, emptyWorkspace)
  })

  it('a window opened for a repository removes its saved workspace and stays empty', async t => {
    const h = await createHarness(1, 'empty')
    const a = await h.addRepository(t, 'A')
    await h.settle()
    localStorage.setItem(LastSelectedRepositoryIDKey, String(a.id))
    localStorage.setItem(workspaceStorageKey(1), savedWorkspace([a.id]))

    await simulateLaunch(h)

    assert.strictEqual(localStorage.getItem('promax.workspace.1'), null)
    assert.strictEqual(h.appStore.getState().selectedState, null)
  })

  it('adding repositories does not select one in a window opened for a repository', async t => {
    const h = await createHarness(1, 'empty')

    await h.addRepository(t, 'A')
    await h.addRepository(t, 'B')
    await h.settle()

    assert.strictEqual(h.appStore.getState().selectedState, null)
  })

  it('a window opened for a repository shows only what is opened in it', async t => {
    const h = await createHarness(1, 'empty')
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.settle()
    localStorage.setItem(LastSelectedRepositoryIDKey, String(a.id))

    await h.appStore._selectRepository(b, false)

    assert.deepStrictEqual(tabRepositoryIds(h), [b.id])
  })

  it('after its first repository a window falls back like upstream', async t => {
    const h = await createHarness(1, 'empty')
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.appStore._selectRepository(b)
    // B's refresh must not race its removal (it would look B up by id).
    await h.settle()

    await h.repositoriesStore.removeRepository(b)
    await h.waitForRepositories(rs => !rs.some(r => r.id === b.id))
    await h.settle()

    // The last selected repository (B) is gone: the first one is selected.
    assert.strictEqual(selectedId(h), a.id)
    assert.deepStrictEqual(tabRepositoryIds(h), [a.id])
  })

  it('isLaunchWindow is true only in the launch window', async () => {
    const launch = await createHarness(0, 'launch')
    const restore = await createHarness(1, 'restore')
    const empty = await createHarness(2, 'empty')

    assert.strictEqual(launch.appStore.getState().isLaunchWindow, true)
    assert.strictEqual(restore.appStore.getState().isLaunchWindow, false)
    assert.strictEqual(empty.appStore.getState().isLaunchWindow, false)
  })

  it('a window opened for a repository selects nothing before its restore and saves nothing after it', async t => {
    const h = await createHarness(1, 'empty', false)

    // The repositories updates of the adds come before the restore, as the
    // one of the account migration always does in `loadInitialState`.
    const a = await h.addRepository(t, 'A')
    localStorage.setItem(LastSelectedRepositoryIDKey, String(a.id))
    await h.addRepository(t, 'B')
    await h.settle()

    assert.strictEqual(h.appStore['selectedRepository'], null)
    assert.strictEqual(h.appStore.getState().workspace, emptyWorkspace)

    await restoreAtStartup(h)

    assert.strictEqual(h.appStore.getState().selectedState, null)
    assert.strictEqual(localStorage.getItem('promax.workspace.1'), null)
  })

  it('a restored window selects nothing before its restore, then shows exactly its saved workspace', async t => {
    const h = await createHarness(1, 'restore', false)
    const a = await h.addRepository(t, 'A')
    const saved = savedWorkspace([a.id])
    localStorage.setItem(workspaceStorageKey(1), saved)
    localStorage.setItem(LastSelectedRepositoryIDKey, String(a.id))
    await h.addRepository(t, 'B')
    await h.settle()

    assert.strictEqual(h.appStore['selectedRepository'], null)
    assert.strictEqual(h.appStore.getState().workspace, emptyWorkspace)

    await restoreAtStartup(h)

    assert.strictEqual(selectedId(h), a.id)
    assert.deepStrictEqual(h.appStore.getState().workspace, workspaceOf([a.id]))
    assert.strictEqual(localStorage.getItem('promax.workspace.1'), saved)
  })

  it('a restored window whose saved repositories are gone or snoozed stays empty', async t => {
    const h = await createHarness(2, 'restore')
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.settle()
    await h.appStore._snoozeRepository(a, Date.now() + 60 * 60 * 1000)
    localStorage.setItem(LastSelectedRepositoryIDKey, String(b.id))
    // No repository has the id 999 (it was removed since); A is snoozed.
    localStorage.setItem(workspaceStorageKey(2), savedWorkspace([999, a.id]))

    await simulateLaunch(h)

    assert.strictEqual(h.appStore.getState().selectedState, null)
    assert.strictEqual(h.appStore.getState().workspace, emptyWorkspace)
    assert.strictEqual(localStorage.getItem('promax.workspace.2'), null)
  })

  it('a launch window in another slot restores its own slot', async t => {
    const h = await createHarness(1, 'launch')
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.settle()
    const savedInSlot0 = savedWorkspace([a.id])
    localStorage.setItem(workspaceStorageKey(0), savedInSlot0)
    localStorage.setItem(workspaceStorageKey(1), savedWorkspace([a.id, b.id]))

    await simulateLaunch(h)

    assert.deepStrictEqual(tabRepositoryIds(h), [a.id, b.id])
    assert.strictEqual(selectedId(h), b.id)
    assert.strictEqual(localStorage.getItem('promax.workspace.0'), savedInSlot0)
  })

  it('a restored window brings every pane to at least the minimum width', async t => {
    const h = await createHarness(2, 'restore')
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await h.settle()
    localStorage.setItem(
      workspaceStorageKey(2),
      JSON.stringify({
        version: 1,
        tabs: [
          { id: 'ta', repositoryId: a.id },
          { id: 'tb', repositoryId: b.id },
        ],
        panes: [
          { id: 'pa', tabId: 'ta' },
          { id: 'pb', tabId: 'tb' },
        ],
        activePaneId: 'pa',
        paneWidths: [0.98, 0.02],
      })
    )

    await simulateLaunch(h)

    const { panes, paneWidths } = h.appStore.getState().workspace
    assert.strictEqual(panes.length, 2)
    for (const width of paneWidths) {
      assert.ok(width >= MinPaneFraction, `${width} >= ${MinPaneFraction}`)
    }
    assert.strictEqual(selectedId(h), a.id)
  })
})
