import assert from 'node:assert'
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test'
import { ipcRenderer } from 'electron'
import * as React from 'react'
import * as Path from 'path'

import type { App as AppComponent } from '../../../src/ui/app'
import {
  Foldout,
  FoldoutType,
  IAppState,
  IRepositoryState,
  SelectionType,
} from '../../../src/lib/app-state'
import { PaneId } from '../../../src/lib/workspace/workspace-state'
import { Popup, PopupType } from '../../../src/models/popup'
import { Repository } from '../../../src/models/repository'
import { Branch } from '../../../src/models/branch'
import { ImageDiffType } from '../../../src/models/diff'
import { UnreachableCommitsTab } from '../../../src/ui/history/unreachable-commits-dialog'
import { Pane } from '../../../src/ui/workspace/pane'
import { render } from '../../helpers/ui/render'

// App cannot be mounted in a unit test, but it can be constructed: these tests
// call its popup methods on an unmounted instance with stub stores, so they
// run App's own code.

let App: typeof AppComponent

before(async () => {
  // App reaches xterm, which asks a canvas for a 2D context when it loads;
  // jsdom has none and would print an error.
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = (() =>
    null) as typeof HTMLCanvasElement.prototype.getContext
  try {
    App = (await import('../../../src/ui/app')).App
  } finally {
    HTMLCanvasElement.prototype.getContext = getContext
  }
})

const a = new Repository('/repos/a', 1, null, false)
const b = new Repository('/repos/b', 2, null, false)

/**
 * A repository state that is recognizable by `name`: each field the popups
 * read carries it.
 */
function repositoryState(name: string): IRepositoryState {
  return {
    pullRequestState: { marker: name },
    multiCommitOperationState: { marker: name },
    changesState: {
      workingDirectory: { marker: name },
      conflictState: null,
    },
    commitLookup: new Map([[`${name}-sha`, {}]]),
    commitSelection: { shas: [`${name}-sha`], shasInDiff: [`${name}-sha`] },
    branchesState: { allBranches: [{ name: `${name}-branch` }] },
  } as unknown as IRepositoryState
}

const states = new Map([
  [a, repositoryState('A')],
  [b, repositoryState('B')],
])

function createApp(state: Partial<IAppState>) {
  const dispatcher = {
    loadInitialState: () => new Promise<void>(() => {}),
    closePopupById: mock.fn(async (popupId: number) => {}),
    focusPane: mock.fn(async (paneId: PaneId) => {}),
    closeFoldout: mock.fn(async (foldout: FoldoutType) => {}),
    openInExternalEditor: mock.fn(
      async (repository: Repository | null, fullPath: string) => {}
    ),
    openInBrowser: mock.fn(async (url: string) => {}),
  }
  const appStore = {
    getState: () => state,
    onDidUpdate: () => ({ dispose: () => {} }),
    onDidError: () => ({ dispose: () => {} }),
  }
  const repositoryStateManager = {
    get: (repository: Repository) => {
      const repositoryState = states.get(repository)
      assert.ok(repositoryState !== undefined, 'a known repository')
      return repositoryState
    },
  }
  const props = {
    dispatcher,
    appStore,
    repositoryStateManager,
    issuesStore: {},
    gitHubUserStore: {},
    aheadBehindStore: {},
    notificationsDebugStore: {},
    startTime: 0,
  } as unknown as React.ComponentProps<typeof AppComponent>

  return { app: new App(props), dispatcher }
}

/** The state of App with B focused (the active pane's selection). */
function focusedOnB(): Partial<IAppState> {
  return {
    selectedState: {
      type: SelectionType.Repository,
      repository: b,
      state: states.get(b)!,
    },
    accounts: [],
    emoji: new Map(),
    byokProviders: [],
  } as Partial<IAppState>
}

/** Renders a popup's content the way App renders the popup stack. */
function popupContent(
  app: AppComponent,
  popup: Popup
): React.ReactElement | null {
  return app['popupContent'](popup, true)
}

/** A prop of the rendered popup that carries a repository state's marker. */
const markerOf = (value: unknown) =>
  (value as { marker?: string } | null)?.marker ?? null

describe('App popups follow their repository', () => {
  it('A19: the StartPullRequest popup reads its pull request state from popup.repository, not the focused selection', () => {
    const { app, dispatcher } = createApp(focusedOnB())

    const element = popupContent(app, {
      id: 7,
      type: PopupType.StartPullRequest,
      repository: a,
      prBaseBranches: [],
      currentBranch: {} as Branch,
      defaultBranch: null,
      imageDiffType: ImageDiffType.TwoUp,
      prRecentBaseBranches: [],
      nonLocalCommitSHA: null,
      showSideBySideDiff: false,
      currentBranchHasPullRequest: false,
    })

    assert.ok(element !== null, 'the popup renders')
    assert.strictEqual(markerOf(element.props.pullRequestState), 'A')
    assert.strictEqual(element.props.repository, a)

    // The popup's file links open A's files (A23, the popup half).
    element.props.onOpenInExternalEditor('src/index.ts')
    assert.deepStrictEqual(
      dispatcher.openInExternalEditor.mock.calls.map(call => call.arguments),
      [[a, Path.join(a.path, 'src/index.ts')]]
    )
  })

  it('A16: the MultiCommitOperation popup renders from popup.repository, not the focused selection', () => {
    const { app } = createApp(focusedOnB())

    const element = popupContent(app, {
      id: 8,
      type: PopupType.MultiCommitOperation,
      repository: a,
    })

    assert.ok(element !== null, 'the popup renders')
    assert.strictEqual(element.props.repository, a)
    assert.strictEqual(markerOf(element.props.state), 'A')
    assert.strictEqual(markerOf(element.props.workingDirectory), 'A')
  })

  it('A17: the UnreachableCommits popup renders from popup.repository, not the focused selection', () => {
    const { app } = createApp(focusedOnB())

    const element = popupContent(app, {
      id: 9,
      type: PopupType.UnreachableCommits,
      repository: a,
      selectedTab: UnreachableCommitsTab.Unreachable,
    })

    assert.ok(element !== null, 'the popup renders')
    assert.deepStrictEqual(element.props.selectedShas, ['A-sha'])
    assert.deepStrictEqual(element.props.shasInDiff, ['A-sha'])
    assert.deepStrictEqual([...element.props.commitLookup.keys()], ['A-sha'])
  })

  it('A18: the AddWorktree popup lists the branches of popup.repository, not of the focused selection', () => {
    const { app } = createApp(focusedOnB())

    const element = popupContent(app, {
      id: 10,
      type: PopupType.AddWorktree,
      repository: a,
    })

    assert.ok(element !== null, 'the popup renders')
    assert.deepStrictEqual(
      element.props.allBranches.map((branch: Branch) => branch.name),
      ['A-branch']
    )
  })
})

describe('App.onPopupDismissed', () => {
  it("onPopupDismissed returns focus to the active pane's commit button", () => {
    const { commitButtons, dispatcher, app } = dismissCommitProgress(true)

    assert.deepStrictEqual(
      dispatcher.closePopupById.mock.calls.map(call => call.arguments),
      [[11]]
    )
    assert.strictEqual(
      commitButtons.findIndex(button => button === document.activeElement),
      1,
      "focus is on the second pane's commit button"
    )
    // A lookup that hit the first pane's button would have focused that pane.
    assert.strictEqual(dispatcher.focusPane.mock.callCount(), 0)
    assert.strictEqual(app.state.workspace.activePaneId, 'p2')
  })

  it('onPopupDismissed focuses no other pane when the active pane has no commit button', () => {
    // The second pane shows History (no commit button) when the dialog closes.
    const { commitButtons, dispatcher, app } = dismissCommitProgress(false)

    assert.strictEqual(commitButtons.length, 1, "only the first pane's")
    assert.strictEqual(
      commitButtons.findIndex(button => button === document.activeElement),
      -1,
      "the first pane's commit button is not focused"
    )
    assert.strictEqual(dispatcher.focusPane.mock.callCount(), 0)
    assert.strictEqual(app.state.workspace.activePaneId, 'p2')
  })

  /**
   * Opens a commit progress popup in a window with two panes, the second
   * (B's) active, then dismisses it and closes its dialog. Each pane renders
   * upstream's `#repository-sidebar`, so the id repeats; the second pane has
   * a commit button only when `secondHasCommitButton`.
   */
  function dismissCommitProgress(secondHasCommitButton: boolean) {
    assert.ok(
      document.createElement('dialog') instanceof HTMLDialogElement,
      'jsdom has dialogs'
    )

    const popup: Popup = {
      id: 11,
      type: PopupType.CommitProgress,
      subscribeToCommitOutput: () => ({ unsubscribe: () => {} }),
    }
    // Two panes, B's (the second) active: B is the selection.
    const state = {
      ...focusedOnB(),
      currentPopup: popup,
      workspace: {
        tabs: [
          { id: 't1', repositoryId: a.id },
          { id: 't2', repositoryId: b.id },
        ],
        panes: [
          { id: 'p1', tabId: 't1' },
          { id: 'p2', tabId: 't2' },
        ],
        activePaneId: 'p2',
        paneWidths: [0.5, 0.5],
      },
    } as Partial<IAppState>
    const { app, dispatcher } = createApp(state)
    // What the store does when a pane takes the focus.
    dispatcher.focusPane.mock.mockImplementation(async (paneId: PaneId) => {
      app.state = {
        ...app.state,
        workspace: { ...app.state.workspace, activePaneId: paneId },
      }
    })

    const view = render(
      <div>
        {(['p1', 'p2'] as const).map(paneId => (
          <Pane
            key={paneId}
            paneId={paneId}
            repositoryName={paneId === 'p1' ? 'a' : 'b'}
            isActive={paneId === 'p2'}
            widthPx={480}
            header={null}
            onFocus={app['onPaneFocus']}
          >
            <div id="repository-sidebar">
              {paneId === 'p1' || secondHasCommitButton ? (
                <button className="commit-button">Commit to main</button>
              ) : (
                <button className="history-item">History</button>
              )}
            </div>
          </Pane>
        ))}
        <dialog id="commit-progress-dialog" open={true} />
      </div>
    )
    const commitButtons = [
      ...view.container.querySelectorAll<HTMLButtonElement>(
        'button.commit-button'
      ),
    ]
    const dialog = view.container.querySelector('dialog')
    assert.ok(dialog !== null)

    // The commit finished: the progress popup is dismissed and its dialog
    // closes.
    app['onPopupDismissed'](11)
    dialog.dispatchEvent(new Event('close'))

    return { commitButtons, dispatcher, app }
  }
})

describe('App follows the active pane', () => {
  /** App's state with B focused in the second of two panes. */
  function twoPanes(
    activePaneId: PaneId,
    currentFoldout: Foldout | null
  ): IAppState {
    return {
      ...focusedOnB(),
      currentFoldout,
      repositories: [a, b],
      workspace: {
        tabs: [
          { id: 't1', repositoryId: a.id },
          { id: 't2', repositoryId: b.id },
        ],
        panes: [
          { id: 'p1', tabId: 't1' },
          { id: 'p2', tabId: 't2' },
        ],
        activePaneId,
        paneWidths: [0.5, 0.5],
      },
    } as IAppState
  }

  // Every update reports the window's tabs to the main process. The electron
  // mock has no `ipcRenderer.send`: record the calls here.
  const send = mock.fn((channel: string, ...args: unknown[]) => {})
  let previousSend: typeof ipcRenderer.send

  beforeEach(() => {
    previousSend = ipcRenderer.send
    send.mock.resetCalls()
    ipcRenderer.send = send
  })

  afterEach(() => {
    ipcRenderer.send = previousSend
  })

  /** Runs App.componentDidUpdate for a change from `previous` to `current`. */
  function update(previous: IAppState, current: IAppState) {
    const { app, dispatcher } = createApp(current)
    app.componentDidUpdate(
      {} as React.ComponentProps<typeof AppComponent>,
      previous
    )
    return dispatcher.closeFoldout.mock.calls.map(call => call.arguments)
  }

  it('closes the open header foldout when the active pane changes', () => {
    const branch: Foldout = { type: FoldoutType.Branch }

    assert.deepStrictEqual(
      update(twoPanes('p1', branch), twoPanes('p2', branch)),
      [[FoldoutType.Branch]]
    )
  })

  it('keeps the foldout when the active pane is unchanged', () => {
    const branch: Foldout = { type: FoldoutType.Branch }

    assert.deepStrictEqual(
      update(twoPanes('p2', branch), twoPanes('p2', branch)),
      []
    )
  })

  it('keeps the repository foldout when the active pane changes', () => {
    const repositoryList: Foldout = { type: FoldoutType.Repository }

    assert.deepStrictEqual(
      update(twoPanes('p1', repositoryList), twoPanes('p2', repositoryList)),
      []
    )
  })

  it("the window title is the active pane's repository, through windowTitleFor", () => {
    const aliased = new Repository('/repos/b', 2, null, false, 'Backend')
    const state = {
      ...twoPanes('p2', null),
      selectedState: {
        type: SelectionType.Repository,
        repository: aliased,
        state: states.get(b)!,
      },
    } as IAppState
    const { app } = createApp(state)

    assert.strictEqual(
      app['getWindowTitle'](),
      'Backend - GitHub Desktop Pro Max'
    )
    assert.strictEqual(
      app['getWindowTitle']({ ...state, selectedState: null }),
      'GitHub Desktop Pro Max'
    )
  })

  it('reports its tabs to the main process, and only when they change', () => {
    const state = twoPanes('p2', null)
    const { app } = createApp(state)
    const props = {} as React.ComponentProps<typeof AppComponent>
    const summaries = () =>
      send.mock.calls
        .filter(call => call.arguments[0] === 'set-window-workspace-summary')
        .map(call => call.arguments[1])

    // The first update sends; the same state again does not.
    app.componentDidUpdate(props, state)
    app.componentDidUpdate(props, state)
    assert.deepStrictEqual(summaries(), [
      {
        activeRepositoryName: 'b',
        tabRepositoryPaths: ['/repos/a', '/repos/b'],
      },
    ])

    // The focused repository got an alias: the name changed, so it sends.
    const aliased = new Repository('/repos/b', 2, null, false, 'Backend')
    app.state = {
      ...state,
      repositories: [a, aliased],
      selectedState: {
        type: SelectionType.Repository,
        repository: aliased,
        state: states.get(b)!,
      },
    } as IAppState
    app.componentDidUpdate(props, state)
    assert.deepStrictEqual(summaries().slice(1), [
      {
        activeRepositoryName: 'Backend',
        tabRepositoryPaths: ['/repos/a', '/repos/b'],
      },
    ])
  })
})
