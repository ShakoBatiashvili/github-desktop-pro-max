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
import type { CloningRepository } from '../../../src/models/cloning-repository'
import type { ICloneProgress } from '../../../src/models/progress'
import type { WorktreeEntry } from '../../../src/models/worktree'
import type { IAPIRepoRuleset } from '../../../src/lib/api'
import type { Tip } from '../../../src/models/tip'
import {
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
    API: (await import('../../../src/lib/api')).API,
    APIRepoRuleType: (await import('../../../src/lib/api')).APIRepoRuleType,
    ...(await import('../../helpers/github-repo-builder')),
    ...(await import('../../helpers/repositories')),
  }
}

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

  async function createHarness(workspaceSlot = 0) {
    const harness = await createWorkspaceAppStore({ workspaceSlot })
    harness.appStore['workspaceIdFactory'] = counterFactory()
    return harness
  }

  beforeEach(async () => {
    localStorage.clear()
    h = await createHarness()
    appStore = h.appStore
    m ??= await importModules()
  })

  afterEach(async () => {
    for (const harness of [h, ...extraHarnesses]) {
      await harness.settle()
      harness.dispose()
    }
    extraHarnesses = []
    localStorage.clear()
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

  /** A | clone, with the clone's folder already on disk. */
  async function splitWithClone(t: TestContext) {
    const a = await h.addRepository(t, 'A')
    await appStore._selectRepository(a)
    const folder = await m.setupEmptyRepository(t)
    const clone = new m.CloningRepository(
      folder.path,
      'https://github.com/octo/clone.git'
    )
    let clones: ReadonlyArray<CloningRepository> = [clone]
    stubClones(t, h, () => clones, cloneProgress)
    await appStore._openRepositoryInSplit(clone)
    const tab = tabOf(clone.id)
    const pane = paneOf(clone.id)
    assert.ok(tab !== undefined && pane !== undefined)
    return { a, folder, clone, tab, pane, finish: () => (clones = []) }
  }

  it('a finished clone is replaced in place by the added repository', async t => {
    const { folder, tab, pane, finish } = await splitWithClone(t)

    finish()
    const added = await h.repositoriesStore.addRepository(
      folder.path,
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
  })

  it('a finished clone selected before the store sees it keeps its tab', async t => {
    const { folder, tab, pane, finish } = await splitWithClone(t)

    finish()
    const added = await h.repositoriesStore.addRepository(
      folder.path,
      folder.resolvedGitDir
    )
    // As `Dispatcher.clone` does, before the repositories update arrives.
    await appStore._selectRepository(added)

    assert.deepStrictEqual(tabOf(added.id), { ...tab, repositoryId: added.id })
    assert.strictEqual(paneOf(added.id)?.id, pane.id)

    await h.waitForRepositories(rs => rs.some(r => r.id === added.id))

    const s = workspace()
    assert.strictEqual(s.tabs.length, 2)
    assert.strictEqual(tabOf(added.id, s)?.id, tab.id)
    assert.strictEqual(selectedId(), added.id)
    assertInvariants(s)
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
    assert.strictEqual(appStore['cloneTabPaths'].has(clone.id), false)
    assertInvariants(s)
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
  })

  it('a focus change keeps the branch protection refresh of another pane', async t => {
    const { a, b } = await splitAB(t)
    await h.settle()

    const alice = new m.Account(
      'alice',
      'https://api.github.com',
      'dotcom',
      'alice-token',
      [],
      '',
      1,
      ''
    )
    const accounts = appStore['accounts']
    appStore['accounts'] = [alice]
    t.after(() => (appStore['accounts'] = accounts))
    // B as published on GitHub.com with alice's account.
    const published = new m.Repository(
      b.path,
      b.id,
      m.gitHubRepoFixture({ owner: 'octo', name: 'b' }),
      false,
      null,
      null,
      null,
      null,
      null,
      {},
      null,
      false,
      b.gitDir,
      undefined,
      'alice'
    )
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
        } as unknown as InstanceType<typeof m.API>)
    )

    const refreshing = appStore['refreshBranchProtectionState'](published)
    await requested
    // Focus pane A (a repository with no GitHub repository) while B's
    // refresh waits for its ruleset.
    await appStore._focusWorkspacePane(paneIdOf(a.id))
    assert.strictEqual(selectedId(), a.id)
    resolveRuleset({ id: 7, current_user_can_bypass: 'never' })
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
    appStore['selectedRepository'] = published
    assert.deepStrictEqual(
      [...appStore.getState().cachedRepoRulesets.keys()],
      [7]
    )
  })

  it('only signing out drops the cached rulesets of an account', () => {
    const alice = new m.Account(
      'alice',
      'https://api.github.com',
      'dotcom',
      'alice-token',
      [],
      '',
      1,
      ''
    )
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
})
