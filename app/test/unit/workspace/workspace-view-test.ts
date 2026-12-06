import { describe, it } from 'node:test'
import assert from 'node:assert'
import * as Path from 'path'

import {
  bindPaneRepositoryActions,
  buildTabViews,
  isMultiPane,
  paneRepositoryViewProps,
  shouldShowTabStrip,
  workspaceBranchHint,
  workspaceTabText,
} from '../../../src/ui/workspace/workspace-view'
import {
  IWorkspaceState,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import {
  ILocalRepositoryState,
  Repository,
} from '../../../src/models/repository'
import { CloningRepository } from '../../../src/models/cloning-repository'
import { GitHubRepository } from '../../../src/models/github-repository'
import { Owner } from '../../../src/models/owner'
import { LiveRefreshMode } from '../../../src/lib/stores/helpers/repository-live-refresher'
import { TutorialStep } from '../../../src/models/tutorial-step'

const desktop = new Repository('/repos/desktop', 1, null, false)
const api = new Repository('/repos/api', 2, null, false)
const docs = new Repository('/repos/docs', 3, null, false)

function localState(
  changedFilesCount: number,
  ahead: number,
  behind: number
): ILocalRepositoryState {
  return {
    aheadBehind: { ahead, behind },
    changedFilesCount,
    branchName: 'main',
    defaultBranchName: 'main',
    worktrees: [],
  }
}

/** Three tabs; desktop is in pane 1, docs in the active pane 2, api is hidden. */
const threeTabs: IWorkspaceState = {
  tabs: [
    { id: 't1', repositoryId: 1 },
    { id: 't2', repositoryId: 2 },
    { id: 't3', repositoryId: 3 },
  ],
  panes: [
    { id: 'p1', tabId: 't1' },
    { id: 'p2', tabId: 't3' },
  ],
  activePaneId: 'p2',
  paneWidths: [0.5, 0.5],
}

const noLookup = new Map<number, ILocalRepositoryState>()
const noModes = new Map<number, LiveRefreshMode>()

describe('workspace-view', () => {
  it('uses the nearest distinguishing folders for matching tab titles', () => {
    const all = [
      new Repository('/repos/a/x/api', 1, null, false),
      new Repository('/repos/a/y/api', 2, null, false),
      new Repository('/repos/b/x/api', 3, null, false),
    ]
    const hints = (repositories: ReadonlyArray<Repository>) =>
      buildTabViews(threeTabs, repositories, noLookup, noModes).map(
        view => view.disambiguation
      )

    assert.deepStrictEqual(hints(all), ['a/x', 'y', 'b/x'])
    assert.deepStrictEqual(hints(all.slice(0, 2)), ['x', 'y'])
  })

  it('shows a fallback branch hint only for a non-default branch', () => {
    const [view] = buildTabViews(threeTabs, [desktop], noLookup, noModes)
    for (const branchName of [null, 'main', 'master']) {
      assert.strictEqual(workspaceBranchHint({ ...view, branchName }), null)
    }
    assert.strictEqual(
      workspaceBranchHint({ ...view, branchName: 'feature' }),
      'feature'
    )
    assert.strictEqual(
      workspaceBranchHint({
        ...view,
        branchName: 'feature',
        defaultBranchName: 'feature',
      }),
      null
    )
  })

  it('keeps exact counts and distinguishes drawn, hidden, and background panes', () => {
    const [view] = buildTabViews(
      threeTabs,
      [desktop],
      new Map([[1, localState(100, 2, 0)]]),
      new Map([[1, 'polling']])
    )
    assert.deepStrictEqual(workspaceTabText(view, 2), {
      label: 'desktop, 100 changed files, 2 ahead, shown in pane 1',
      detail: 'On main · 2 ahead · 100 changed files',
      presence: 'Shown in pane 1 · Checking every 10 seconds',
    })
    assert.deepStrictEqual(
      workspaceTabText({ ...view, isOffscreen: true }, 2),
      {
        label: 'desktop, 100 changed files, 2 ahead, in pane 1, hidden',
        detail: 'On main · 2 ahead · 100 changed files',
        presence: 'In pane 1, hidden because the window is too narrow',
      }
    )
    assert.strictEqual(
      workspaceTabText({ ...view, isActive: true }, 1).presence,
      null
    )
    assert.strictEqual(
      workspaceTabText({ ...view, paneIndex: null }, 2).presence,
      'In the background, checked about every minute'
    )
    assert.strictEqual(
      workspaceTabText({ ...view, isMissing: true }, 2).detail,
      "Can't find this repository on disk"
    )
    assert.strictEqual(
      workspaceTabText({ ...view, isCloning: true }, 2).detail,
      'Cloning'
    )
  })

  it('buildTabViews maps tabs in strip order with titles and flags', () => {
    const modes = new Map<number, LiveRefreshMode>([
      [1, 'live'],
      [2, 'background'],
      [3, 'polling'],
    ])
    const views = buildTabViews(
      threeTabs,
      [docs, api, desktop],
      noLookup,
      modes
    )

    assert.deepStrictEqual(
      views.map(v => [v.tabId, v.repositoryId, v.title]),
      [
        ['t1', 1, 'desktop'],
        ['t2', 2, 'api'],
        ['t3', 3, 'docs'],
      ]
    )
    assert.deepStrictEqual(
      views.map(v => [v.isActive, v.isVisible]),
      [
        [false, true],
        [false, false],
        [true, true],
      ]
    )
    assert.deepStrictEqual(
      views.map(v => v.liveMode),
      ['live', 'background', 'polling']
    )
    assert.deepStrictEqual(
      views.map(v => [v.isCloning, v.isMissing]),
      [
        [false, false],
        [false, false],
        [false, false],
      ]
    )
  })

  it('buildTabViews uses the alias when set', () => {
    const aliased = new Repository('/repos/api', 2, null, false, 'Backend')
    const views = buildTabViews(
      threeTabs,
      [desktop, aliased, docs],
      noLookup,
      noModes
    )

    assert.strictEqual(views[1].title, 'Backend')
    assert.strictEqual(views[0].title, 'desktop')
  })

  it('buildTabViews reads changed files and ahead/behind from the lookup, 0 when absent', () => {
    const lookup = new Map<number, ILocalRepositoryState>([
      [1, localState(3, 2, 1)],
      [
        2,
        {
          ...localState(0, 0, 0),
          aheadBehind: null,
        },
      ],
    ])
    const views = buildTabViews(
      threeTabs,
      [desktop, api, docs],
      lookup,
      noModes
    )

    assert.deepStrictEqual(
      views.map(v => [v.changedFiles, v.ahead, v.behind]),
      [
        [3, 2, 1],
        [0, 0, 0],
        [0, 0, 0],
      ]
    )
    assert.strictEqual(views[2].liveMode, null)
  })

  it('buildTabViews marks cloning and missing repositories', () => {
    const cloning = new CloningRepository(
      '/repos/new',
      'https://github.com/octo/new.git'
    )
    const missing = new Repository('/repos/old', 3, null, true)
    const workspace: IWorkspaceState = {
      ...threeTabs,
      tabs: [
        { id: 't1', repositoryId: 1 },
        { id: 't2', repositoryId: cloning.id },
        { id: 't3', repositoryId: 3 },
      ],
    }
    const views = buildTabViews(
      workspace,
      [desktop, cloning, missing],
      noLookup,
      noModes
    )

    assert.deepStrictEqual(
      views.map(v => [v.title, v.isCloning, v.isMissing]),
      [
        ['desktop', false, false],
        ['new', true, false],
        ['old', false, true],
      ]
    )
  })

  it('buildTabViews skips tabs of unknown repositories', () => {
    const views = buildTabViews(threeTabs, [desktop, docs], noLookup, noModes)

    assert.deepStrictEqual(
      views.map(v => v.tabId),
      ['t1', 't3']
    )
  })

  it('the tab strip shows from two tabs', () => {
    const oneTab: IWorkspaceState = {
      tabs: [{ id: 't1', repositoryId: 1 }],
      panes: [{ id: 'p1', tabId: 't1' }],
      activePaneId: 'p1',
      paneWidths: [1],
    }
    const twoTabsOnePane: IWorkspaceState = {
      ...oneTab,
      tabs: [...oneTab.tabs, { id: 't2', repositoryId: 2 }],
    }

    // A window of its own: the rule is the tab count alone.
    assert.strictEqual(shouldShowTabStrip(emptyWorkspace, 1), false)
    assert.strictEqual(shouldShowTabStrip(oneTab, 1), false)
    assert.strictEqual(shouldShowTabStrip(twoTabsOnePane, 1), true)
    assert.strictEqual(shouldShowTabStrip(threeTabs, 1), true)
  })

  it('the strip shows one tab while another window is open', () => {
    const oneTab: IWorkspaceState = {
      tabs: [{ id: 't1', repositoryId: 1 }],
      panes: [{ id: 'p1', tabId: 't1' }],
      activePaneId: 'p1',
      paneWidths: [1],
    }
    const twoTabsOnePane: IWorkspaceState = {
      ...oneTab,
      tabs: [...oneTab.tabs, { id: 't2', repositoryId: 2 }],
    }

    assert.strictEqual(shouldShowTabStrip(oneTab, 2), true)
    assert.strictEqual(shouldShowTabStrip(oneTab, 3), true)
    assert.strictEqual(shouldShowTabStrip(oneTab, 1), false)
    // No tab, nothing to show (a window with no tabs shows its empty view).
    assert.strictEqual(shouldShowTabStrip(emptyWorkspace, 2), false)
    assert.strictEqual(shouldShowTabStrip(twoTabsOnePane, 1), true)
    assert.strictEqual(shouldShowTabStrip(twoTabsOnePane, 2), true)
    assert.strictEqual(shouldShowTabStrip(threeTabs, 2), true)
  })

  it('isMultiPane is true from two panes', () => {
    const onePane: IWorkspaceState = {
      ...threeTabs,
      panes: [{ id: 'p1', tabId: 't1' }],
      activePaneId: 'p1',
      paneWidths: [1],
    }

    assert.strictEqual(isMultiPane(emptyWorkspace), false)
    assert.strictEqual(isMultiPane(onePane), false)
    assert.strictEqual(isMultiPane(threeTabs), true)
  })

  describe('paneRepositoryViewProps', () => {
    const tutorial = new Repository(
      '/repos/tutorial',
      9,
      null,
      false,
      null,
      null,
      null,
      null,
      null,
      {},
      null,
      true
    )
    const sidebarWidth = { value: 250, min: 220, max: 1200 }
    const globals = {
      focusCommitMessage: true,
      currentTutorialStep: TutorialStep.MakeCommit,
      sidebarWidth,
    }

    it('focusCommitMessage reaches only the active pane', () => {
      assert.strictEqual(
        paneRepositoryViewProps(api, true, 800, globals).focusCommitMessage,
        true
      )
      assert.strictEqual(
        paneRepositoryViewProps(api, false, 800, globals).focusCommitMessage,
        false
      )
      assert.strictEqual(
        paneRepositoryViewProps(api, true, 800, {
          ...globals,
          focusCommitMessage: false,
        }).focusCommitMessage,
        false
      )
    })

    it('the tutorial step reaches only the active pane of the tutorial repository', () => {
      assert.strictEqual(
        paneRepositoryViewProps(tutorial, true, 800, globals)
          .currentTutorialStep,
        TutorialStep.MakeCommit
      )
      assert.strictEqual(
        paneRepositoryViewProps(tutorial, false, 800, globals)
          .currentTutorialStep,
        TutorialStep.NotApplicable
      )
      assert.strictEqual(
        paneRepositoryViewProps(api, true, 800, globals).currentTutorialStep,
        TutorialStep.NotApplicable
      )
      assert.strictEqual(
        paneRepositoryViewProps(api, false, 800, globals).currentTutorialStep,
        TutorialStep.NotApplicable
      )
    })

    it('the sidebar maximum is half the pane, never below the minimum, and the window value without a pane', () => {
      assert.strictEqual(
        paneRepositoryViewProps(api, true, null, globals).sidebarWidth,
        sidebarWidth
      )
      assert.deepStrictEqual(
        paneRepositoryViewProps(api, true, 801, globals).sidebarWidth,
        { value: 250, min: 220, max: 400 }
      )
      assert.deepStrictEqual(
        paneRepositoryViewProps(api, false, 400, globals).sidebarWidth,
        { value: 250, min: 220, max: 220 }
      )
    })
  })

  describe('bindPaneRepositoryActions', () => {
    function recorder() {
      const editor = new Array<[Repository | null, string]>()
      const browser = new Array<string>()
      return {
        editor,
        browser,
        dispatcher: {
          openInExternalEditor: (r: Repository | null, fullPath: string) => {
            editor.push([r, fullPath])
          },
          openInBrowser: (url: string) => {
            browser.push(url)
          },
        },
      }
    }

    const gitHubApi = new Repository(
      '/repos/api',
      2,
      new GitHubRepository(
        'api',
        'github',
        new Owner('octo', 'https://api.github.com', 1),
        2,
        null,
        'https://github.com/octo/api'
      ),
      false
    )

    it("opens a file in the pane's own repository, not another pane's", () => {
      const { editor, dispatcher } = recorder()
      const first = bindPaneRepositoryActions(desktop, dispatcher)
      const second = bindPaneRepositoryActions(gitHubApi, dispatcher)

      second.onOpenInExternalEditor('src/index.ts')
      first.onOpenInExternalEditor('README.md')

      assert.deepStrictEqual(editor, [
        [gitHubApi, Path.join('/repos/api', 'src/index.ts')],
        [desktop, Path.join('/repos/desktop', 'README.md')],
      ])
    })

    it('opens a cloning repository file without a repository', () => {
      const { editor, dispatcher } = recorder()
      const cloning = new CloningRepository(
        '/repos/new',
        'https://github.com/octo/new.git'
      )

      bindPaneRepositoryActions(cloning, dispatcher).onOpenInExternalEditor(
        'a.txt'
      )

      assert.deepStrictEqual(editor, [[null, Path.join('/repos/new', 'a.txt')]])
    })

    it("links a commit on the pane's own GitHub repository and ignores repositories without one", () => {
      const { browser, dispatcher } = recorder()

      bindPaneRepositoryActions(gitHubApi, dispatcher).onViewCommitOnGitHub(
        'abc123'
      )
      bindPaneRepositoryActions(desktop, dispatcher).onViewCommitOnGitHub(
        'abc123'
      )

      assert.deepStrictEqual(browser, [
        'https://github.com/octo/api/commit/abc123',
      ])
    })
  })
})
