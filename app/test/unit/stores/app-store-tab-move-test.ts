import assert from 'node:assert'
import {
  after,
  afterEach,
  beforeEach,
  describe,
  it,
  TestContext,
} from 'node:test'
import type { AppStore } from '../../../src/lib/stores/app-store'
import type { Repository } from '../../../src/models/repository'
import type { ICloneProgress } from '../../../src/models/progress'
import type {
  IMoveTabRequest,
  MoveTabResult,
  MoveTabTarget,
} from '../../../src/lib/workspace/tab-move'
import {
  assertStoreInvariants,
  createWorkspaceAppStore,
  IWorkspaceHarness,
  restoreWorkspaceHarnessMocks,
} from '../../helpers/app-store-workspace-harness'
import { emptyWorkspace } from '../../../src/lib/workspace/workspace-state'
import { activeRepositoryId } from '../../../src/lib/workspace/workspace-reducers'
import { workspaceStorageKey } from '../../../src/lib/workspace/window-slot'

// Everything that reaches `models/repository` is imported after the harness
// has mocked `main-process-proxy`.
type Modules = Awaited<ReturnType<typeof importModules>>

async function importModules() {
  return {
    ...(await import('../../../src/models/cloning-repository')),
    RepositoriesStore: (
      await import('../../../src/lib/stores/repositories-store')
    ).RepositoriesStore,
    RepositoriesDatabase: (await import('../../../src/lib/databases'))
      .RepositoriesDatabase,
    setupEmptyRepository: (await import('../../helpers/repositories'))
      .setupEmptyRepository,
  }
}

const toWindow3: MoveTabTarget = { kind: 'window', windowId: 3 }

describe('AppStore tab move', () => {
  let h: IWorkspaceHarness
  let appStore: AppStore
  let m: Modules

  /** What the store asked the main process, in order. */
  let moves: Array<IMoveTabRequest>
  /** What the fake main process answers the next move with. */
  let answer: () => Promise<MoveTabResult>
  /** How often the store asked to close its window. */
  let closeCount: number
  /** Stores of other windows that a test opened (see `createOtherWindow`). */
  let otherWindows: IWorkspaceHarness[] = []

  beforeEach(async () => {
    localStorage.clear()
    h = await createWorkspaceAppStore()
    appStore = h.appStore
    m ??= await importModules()

    moves = []
    answer = async () => 'failed'
    closeCount = 0
    appStore['moveTabToWindowProxy'] = request => {
      moves.push(request)
      return answer()
    }
    appStore['closeWindowProxy'] = () => {
      closeCount++
    }
  })

  afterEach(async () => {
    try {
      for (const harness of [h, ...otherWindows]) {
        await harness.settle()
        assertStoreInvariants(harness.appStore)
      }
    } finally {
      for (const harness of [h, ...otherWindows]) {
        harness.dispose()
      }
      otherWindows = []
      localStorage.clear()
    }
  })

  after(() => restoreWorkspaceHarnessMocks())

  /**
   * The store of a window opened for a repository (slot 1, `restoreMode:
   * 'empty'`), as the main process opens one for a moved tab. Its moves fail
   * and its window does not close unless a test wires them.
   */
  async function createOtherWindow(): Promise<IWorkspaceHarness> {
    const other = await createWorkspaceAppStore({
      workspaceSlot: 1,
      restoreMode: 'empty',
    })
    other.appStore['moveTabToWindowProxy'] = async () => 'failed'
    other.appStore['closeWindowProxy'] = () => {}
    otherWindows.push(other)
    return other
  }

  const workspace = () => appStore.getState().workspace
  const selectedId = () => appStore['selectedRepository']?.id
  const tabRepositoryIds = (store: AppStore = appStore) =>
    store.getState().workspace.tabs.map(t => t.repositoryId)

  function tabIdOf(repositoryId: number, store: AppStore = appStore): string {
    const tab = store
      .getState()
      .workspace.tabs.find(t => t.repositoryId === repositoryId)
    assert.ok(tab !== undefined, `repository ${repositoryId} has a tab`)
    return tab.id
  }

  /**
   * Counts the store's reads of the repositories database for its own list
   * (`reloadRepositories(await getAll())`). Counting `getAll` itself would
   * also count the updates that the repositories store emits in the
   * background.
   */
  function countReloads(t: TestContext): () => number {
    const reload = t.mock.method(
      appStore as unknown as {
        reloadRepositories(...args: Array<unknown>): void
      },
      'reloadRepositories'
    )
    return () => reload.mock.callCount()
  }

  /** Adds A and B and opens both in tabs of one pane, B active. */
  async function tabsAB(t: TestContext) {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    await appStore._selectRepository(b)
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])
    return { a, b }
  }

  it('adopting opens a tab in the active pane', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)

    const result = await appStore._adoptWorkspaceTab(b.id, b.path)

    assert.strictEqual(result, 'opened')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])
    assert.strictEqual(workspace().panes.length, 1)
    assert.strictEqual(activeRepositoryId(workspace()), b.id)
    assert.strictEqual(selectedId(), b.id)
  })

  it('a new window adopts the tab into its first pane and selects it', async t => {
    // The usual target: a window opened for the move, which starts empty.
    const other = await createOtherWindow()
    const b = await other.addRepository(t, 'B')
    const store = other.appStore
    assert.strictEqual(store.getState().workspace, emptyWorkspace)

    const result = await store._adoptWorkspaceTab(b.id, b.path)

    assert.strictEqual(result, 'opened')
    const adopted = store.getState().workspace
    assert.deepStrictEqual(tabRepositoryIds(store), [b.id])
    assert.strictEqual(adopted.panes.length, 1)
    assert.strictEqual(activeRepositoryId(adopted), b.id)
    assert.strictEqual(store['selectedRepository']?.id, b.id)
    assert.strictEqual(store.getState().selectedState?.repository.id, b.id)
  })

  it('adopting a repository that already has a tab focuses it', async t => {
    const { a, b } = await tabsAB(t)
    await appStore._activateWorkspaceTab(tabIdOf(a.id))
    assert.strictEqual(selectedId(), a.id)

    const result = await appStore._adoptWorkspaceTab(b.id, b.path)

    assert.strictEqual(result, 'focused')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])
    assert.strictEqual(activeRepositoryId(workspace()), b.id)
    assert.strictEqual(selectedId(), b.id)
  })

  it('adopting accepts the path in another spelling of the same folder', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)

    const result = await appStore._adoptWorkspaceTab(b.id, `${b.path}/`)

    assert.strictEqual(result, 'opened')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])
  })

  it('adopting reads the database once for an id it does not know', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)

    // Another window adds a repository to the shared database; this store has
    // not heard of it.
    t.after(() => h.settle())
    const folder = await m.setupEmptyRepository(t)
    const otherDatabase = new m.RepositoriesDatabase(
      h.repositoriesStore['db'].name
    )
    t.after(() => otherDatabase.close())
    const otherWindow = new m.RepositoriesStore(otherDatabase)
    const added = await otherWindow.addRepository(
      folder.path,
      folder.resolvedGitDir
    )
    assert.ok(!appStore['repositories'].some(r => r.id === added.id))

    const reloads = countReloads(t)
    const result = await appStore._adoptWorkspaceTab(added.id, added.path)

    assert.strictEqual(result, 'opened')
    assert.strictEqual(reloads(), 1)
    assert.ok(
      appStore.getState().repositories.some(r => r.id === added.id),
      'the adopted repository is in the list'
    )
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, added.id])
    assert.strictEqual(selectedId(), added.id)
  })

  it('adopting a known id does not read the database', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)

    const reloads = countReloads(t)
    assert.strictEqual(
      await appStore._adoptWorkspaceTab(b.id, b.path),
      'opened'
    )

    assert.strictEqual(reloads(), 0)
  })

  it('adopting with another path or an unknown id fails', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)

    assert.strictEqual(
      await appStore._adoptWorkspaceTab(b.id, '/elsewhere'),
      'failed'
    )
    assert.strictEqual(await appStore._adoptWorkspaceTab(999, '/r/x'), 'failed')

    assert.deepStrictEqual(tabRepositoryIds(), [a.id])
    assert.strictEqual(selectedId(), a.id)
  })

  it('a move the target accepted releases the source tab', async t => {
    const { a, b } = await tabsAB(t)
    answer = async () => 'opened'

    const result = await appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3)

    assert.strictEqual(result, 'opened')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id])
    assert.deepStrictEqual(moves, [
      { repositoryId: b.id, path: b.path, target: toWindow3 },
    ])
    assert.strictEqual(selectedId(), a.id)
    assert.strictEqual(closeCount, 0)
  })

  it('a focused answer also releases the source tab', async t => {
    const { a, b } = await tabsAB(t)
    answer = async () => 'focused'

    const result = await appStore._moveWorkspaceTab(tabIdOf(b.id), {
      kind: 'new-window',
      at: { x: 5, y: 6 },
    })

    assert.strictEqual(result, 'focused')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id])
    assert.deepStrictEqual(moves[0].target, {
      kind: 'new-window',
      at: { x: 5, y: 6 },
    })
    assert.strictEqual(closeCount, 0)
  })

  it('a failed, gone or timed-out move keeps the tab', async t => {
    const { a, b } = await tabsAB(t)

    for (const failure of ['failed', 'target-gone', 'timed-out'] as const) {
      answer = async () => failure
      const result = await appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3)

      assert.strictEqual(result, failure)
      assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id], failure)
      assert.strictEqual(selectedId(), b.id, failure)
    }
    assert.strictEqual(moves.length, 3)
    assert.strictEqual(closeCount, 0)
  })

  it('a move the main process could not take keeps the tab', async t => {
    const { a, b } = await tabsAB(t)
    answer = async () => {
      throw new Error('No handler for move-tab-to-window')
    }

    const result = await appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3)

    assert.strictEqual(result, 'failed')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])
    // The tab can move again.
    answer = async () => 'opened'
    assert.strictEqual(
      await appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3),
      'opened'
    )
    assert.deepStrictEqual(tabRepositoryIds(), [a.id])
  })

  it('moving the only tab to another window closes this window', async t => {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    answer = async () => 'opened'

    const result = await appStore._moveWorkspaceTab(tabIdOf(a.id), toWindow3)

    assert.strictEqual(result, 'opened')
    assert.strictEqual(workspace(), emptyWorkspace)
    assert.strictEqual(appStore.getState().selectedState, null)
    assert.strictEqual(closeCount, 1)
  })

  it('keeps a window that adopts a tab during cleanup of its last move', async t => {
    const a = await h.addRepository(t, 'A')
    const b = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    answer = async () => 'opened'
    let startCleanup!: () => void
    let finishCleanup!: () => void
    const started = new Promise<void>(resolve => (startCleanup = resolve))
    const blocked = new Promise<void>(resolve => (finishCleanup = resolve))
    const select = appStore._selectRepository.bind(appStore)
    t.mock.method(
      appStore,
      '_selectRepository',
      async (...args: Parameters<typeof select>) => {
        await select(...args)
        if (args[0] === null) {
          startCleanup()
          await blocked
        }
      }
    )

    const move = appStore._moveWorkspaceTab(tabIdOf(a.id), toWindow3)
    await started
    try {
      assert.equal(await appStore._adoptWorkspaceTab(b.id, b.path), 'opened')
    } finally {
      finishCleanup()
    }

    assert.equal(await move, 'opened')
    assert.deepEqual(tabRepositoryIds(), [b.id])
    assert.equal(closeCount, 0)
  })

  it('a second move of the same tab while one runs fails', async t => {
    const { a, b } = await tabsAB(t)
    let finishFirst!: (result: MoveTabResult) => void
    answer = () => new Promise(resolve => (finishFirst = resolve))

    const first = appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3)
    const second = appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3)
    // Checked before awaiting: a second ask would wait for its answer forever.
    assert.strictEqual(moves.length, 1)

    assert.strictEqual(await second, 'failed')

    finishFirst('timed-out')
    assert.strictEqual(await first, 'timed-out')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])
    assert.deepStrictEqual([...appStore['movingTabIds']], [])
  })

  /**
   * Moves both tabs of A | B (B active) at once and answers both in the same
   * tick, `firstAnswered` first: 'focused' for A, 'opened' for B. Releasing B
   * first runs a full select of A, and A's release empties the window
   * meanwhile.
   */
  async function moveBothAnsweredAtOnce(
    t: TestContext,
    firstAnswered: 'A' | 'B'
  ) {
    const { a, b } = await tabsAB(t)
    const finishers = new Array<(result: MoveTabResult) => void>()
    answer = () => new Promise(resolve => finishers.push(resolve))

    const moveA = appStore._moveWorkspaceTab(tabIdOf(a.id), toWindow3)
    const moveB = appStore._moveWorkspaceTab(tabIdOf(b.id), {
      kind: 'new-window',
      at: null,
    })
    assert.strictEqual(moves.length, 2)

    const answerA = () => finishers[0]('focused')
    const answerB = () => finishers[1]('opened')
    if (firstAnswered === 'A') {
      answerA()
      answerB()
    } else {
      answerB()
      answerA()
    }

    assert.deepStrictEqual(await Promise.all([moveA, moveB]), [
      'focused',
      'opened',
    ])
    assert.strictEqual(workspace(), emptyWorkspace)
    assert.strictEqual(appStore.getState().selectedState, null)
    assert.strictEqual(closeCount, 1)
  }

  it('two tabs moving at once both leave, and the window closes once', t =>
    moveBothAnsweredAtOnce(t, 'B'))

  it('two tabs moving at once close the window once in the other answer order', t =>
    moveBothAnsweredAtOnce(t, 'A'))

  it('a window emptied by a move does not fall back to selecting a repository', async t => {
    const a = await h.addRepository(t, 'A')
    await h.addRepository(t, 'B')
    await appStore._selectRepository(a)
    answer = async () => 'opened'

    const result = await appStore._moveWorkspaceTab(tabIdOf(a.id), toWindow3)
    assert.strictEqual(result, 'opened')
    assert.strictEqual(workspace(), emptyWorkspace)

    // A repositories update lands before the window has closed.
    appStore['reloadRepositories'](await h.repositoriesStore.getAll())
    await h.settle()

    assert.strictEqual(workspace(), emptyWorkspace)
    assert.strictEqual(appStore.getState().selectedState, null)
    assert.strictEqual(
      localStorage.getItem(workspaceStorageKey(appStore['workspaceSlot'])),
      null
    )
    assert.strictEqual(closeCount, 1)
  })

  it('adopting a repository whose tab here is itself moving away fails', async t => {
    const { a, b } = await tabsAB(t)
    let finish!: (result: MoveTabResult) => void
    answer = () => new Promise(resolve => (finish = resolve))
    const move = appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3)

    // The other window moves B here at the same time (a swap).
    assert.strictEqual(
      await appStore._adoptWorkspaceTab(b.id, b.path),
      'failed'
    )
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])

    // This window's move fails too: B stays here.
    finish('failed')
    assert.strictEqual(await move, 'failed')
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, b.id])
    assert.strictEqual(selectedId(), b.id)
    assert.strictEqual(closeCount, 0)
  })

  it('two windows swapping the same repository both keep it', async t => {
    const other = await createOtherWindow()
    const a = await h.addRepository(t, 'A')
    const r = await h.addRepository(t, 'R')
    const c = await other.addRepository(t, 'C')
    // R in the other window too, under the same id and path.
    const added = await other.repositoriesStore.addRepository(r.path, r.gitDir)
    await other.waitForRepositories(rs => rs.some(x => x.id === added.id))
    assert.strictEqual(added.id, r.id, 'R has the same id in both windows')
    const otherR = other.appStore['repositories'].find(x => x.id === r.id)!

    await appStore._selectRepository(a)
    await appStore._selectRepository(r)
    await other.appStore._selectRepository(c)
    await other.appStore._selectRepository(otherR)

    // Each window's move goes to the other window, as the main process would
    // send it; the test decides when the requests arrive and when the
    // answers come back.
    const inFlight = new Array<{
      readonly request: IMoveTabRequest
      readonly to: AppStore
      readonly answer: (result: MoveTabResult) => void
    }>()
    const wire = (from: AppStore, to: AppStore) => {
      from['moveTabToWindowProxy'] = request =>
        new Promise<MoveTabResult>(answer =>
          inFlight.push({ request, to, answer })
        )
    }
    wire(appStore, other.appStore)
    wire(other.appStore, appStore)

    const here = appStore._moveWorkspaceTab(tabIdOf(r.id), toWindow3)
    const there = other.appStore._moveWorkspaceTab(
      tabIdOf(r.id, other.appStore),
      { kind: 'window', windowId: 1 }
    )
    assert.strictEqual(inFlight.length, 2)

    // Both requests arrive while both moves still run; only then do the
    // answers come back.
    const answers = new Array<MoveTabResult>()
    for (const { request, to } of inFlight) {
      answers.push(
        await to._adoptWorkspaceTab(request.repositoryId, request.path)
      )
    }
    assert.deepStrictEqual(answers, ['failed', 'failed'])
    inFlight.forEach(({ answer }, i) => answer(answers[i]))

    assert.deepStrictEqual(await Promise.all([here, there]), [
      'failed',
      'failed',
    ])
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, r.id])
    assert.deepStrictEqual(tabRepositoryIds(other.appStore), [c.id, r.id])
    assert.strictEqual(closeCount, 0)
  })

  it('a tab closed while its move runs is not released again', async t => {
    const { a, b } = await tabsAB(t)
    let finish!: (result: MoveTabResult) => void
    answer = () => new Promise(resolve => (finish = resolve))

    const move = appStore._moveWorkspaceTab(tabIdOf(b.id), toWindow3)
    await appStore._closeWorkspaceTab(tabIdOf(b.id))
    assert.deepStrictEqual(tabRepositoryIds(), [a.id])

    finish('opened')
    assert.strictEqual(await move, 'opened')
    // The window still has A: it stays open.
    assert.deepStrictEqual(tabRepositoryIds(), [a.id])
    assert.strictEqual(selectedId(), a.id)
    assert.strictEqual(closeCount, 0)
  })

  it('an unknown tab cannot move', async t => {
    await tabsAB(t)

    const result = await appStore._moveWorkspaceTab('no-such-tab', toWindow3)

    assert.strictEqual(result, 'failed')
    assert.strictEqual(moves.length, 0)
  })

  it('cloning and missing repositories cannot move', async t => {
    const a = await h.addRepository(t, 'A')
    const x = await h.addRepository(t, 'X')
    await appStore._selectRepository(a)
    await appStore._openRepositoryInSplit(x)
    await appStore._focusWorkspacePane(
      workspace().panes.find(p => p.tabId === tabIdOf(a.id))!.id
    )
    await h.settle()

    // X is missing; A stays focused, so nothing selects X and recovers it.
    await appStore._updateRepositoryMissing(x, true)
    await h.waitForRepositories(rs => rs.some(r => r.id === x.id && r.missing))

    // A clone in progress, in a tab of its own.
    const clone = new m.CloningRepository(
      '/repositories/clone-in-progress',
      'https://github.com/octo/clone.git'
    )
    const progress: ICloneProgress = {
      kind: 'clone',
      title: 'Cloning into the test folder',
      value: 0.5,
    }
    t.mock.method(h.cloningRepositoriesStore, 'repositories', () => [clone], {
      getter: true,
    })
    t.mock.method(
      h.cloningRepositoriesStore,
      'getRepositoryState',
      () => progress
    )
    // It opens in A's pane, the active one; A's tab stays in the strip.
    await appStore._selectRepository(clone)
    answer = async () => 'opened'

    assert.strictEqual(
      await appStore._moveWorkspaceTab(tabIdOf(clone.id), toWindow3),
      'failed'
    )
    assert.strictEqual(
      await appStore._moveWorkspaceTab(tabIdOf(x.id), toWindow3),
      'failed'
    )

    assert.strictEqual(moves.length, 0)
    assert.deepStrictEqual(tabRepositoryIds(), [a.id, x.id, clone.id])
    // A movable tab next to them still moves.
    assert.strictEqual(
      await appStore._moveWorkspaceTab(tabIdOf(a.id), toWindow3),
      'opened'
    )
    assert.deepStrictEqual(tabRepositoryIds(), [x.id, clone.id])
  })

  it('the window count is in the state and ignores invalid values', () => {
    // One window until the main process says otherwise.
    assert.strictEqual(appStore.getState().windowCount, 1)

    appStore._setWindowCount(2)
    assert.strictEqual(appStore.getState().windowCount, 2)

    // The count comes over IPC: whatever is not a whole number of windows is dropped.
    appStore._setWindowCount(0)
    assert.strictEqual(appStore.getState().windowCount, 2)
    appStore._setWindowCount(1.5)
    assert.strictEqual(appStore.getState().windowCount, 2)

    const untrusted: ReadonlyArray<unknown> = [
      -1,
      NaN,
      Infinity,
      '3',
      null,
      undefined,
      {},
    ]
    for (const value of untrusted) {
      appStore._setWindowCount(value as number)
      assert.strictEqual(appStore.getState().windowCount, 2, String(value))
    }

    appStore._setWindowCount(1)
    assert.strictEqual(appStore.getState().windowCount, 1)
  })

  it('the window count emits an update only when it changes', () => {
    let updates = 0
    const subscription = appStore.onDidUpdate(() => {
      updates++
    })

    try {
      // Nothing awaits in between, and a store that is not focused emits at
      // once, so each call's update is counted before the next one runs.
      appStore._setWindowCount(1)
      assert.strictEqual(updates, 0, 'the same count')

      appStore._setWindowCount(3)
      assert.strictEqual(updates, 1)

      appStore._setWindowCount(3)
      appStore._setWindowCount(0)
      appStore._setWindowCount(2.5)
      assert.strictEqual(
        updates,
        1,
        'the same count, and counts that are refused'
      )

      appStore._setWindowCount(2)
      assert.strictEqual(updates, 2)
    } finally {
      subscription.dispose()
    }
  })

  it('adopting never goes by the path alone', async t => {
    // The id decides, and the path must be that repository's: B's id with
    // A's path is refused (the source then keeps its tab).
    const a = await h.addRepository(t, 'A')
    const b: Repository = await h.addRepository(t, 'B')
    await appStore._selectRepository(a)

    assert.strictEqual(
      await appStore._adoptWorkspaceTab(b.id, a.path),
      'failed'
    )
    assert.deepStrictEqual(tabRepositoryIds(), [a.id])
  })
})
