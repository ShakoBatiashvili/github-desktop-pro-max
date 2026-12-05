import assert from 'node:assert'
import { after, afterEach, beforeEach, describe, it } from 'node:test'
import type { Repository } from '../../../src/models/repository'
import {
  assertStoreInvariants,
  createWorkspaceAppStore,
  IWorkspaceHarness,
  restoreWorkspaceHarnessMocks,
} from '../../helpers/app-store-workspace-harness'
import { emptyWorkspace } from '../../../src/lib/workspace/workspace-state'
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

  /** A store for a window in `workspaceSlot` that starts in `restoreMode`. */
  async function createHarness(
    workspaceSlot: number,
    restoreMode: WorkspaceRestoreMode
  ) {
    const harness = await createWorkspaceAppStore({
      workspaceSlot,
      restoreMode,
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

  const selectedId = (h: IWorkspaceHarness) =>
    h.appStore.getState().selectedState?.repository.id

  const tabRepositoryIds = (h: IWorkspaceHarness) =>
    h.appStore.getState().workspace.tabs.map(tab => tab.repositoryId)

  /** A saved workspace of one pane, with a tab per repository; the last is active. */
  function savedWorkspace(repositories: ReadonlyArray<Repository>) {
    let n = 0
    const newId = () => `id${++n}`
    let workspace = emptyWorkspace
    for (const repository of repositories) {
      workspace = openRepository(workspace, repository.id, 'tab', newId)
    }
    return serializeWorkspace(workspace)
  }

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
    localStorage.setItem(workspaceStorageKey(2), savedWorkspace([a, b]))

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
    localStorage.setItem(workspaceStorageKey(1), savedWorkspace([a]))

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
})
