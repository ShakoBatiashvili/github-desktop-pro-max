import assert from 'node:assert'
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test'
import { ipcRenderer } from 'electron'
import * as React from 'react'

import type { App as AppComponent } from '../../../src/ui/app'
import { IAppState, SelectionType } from '../../../src/lib/app-state'
import {
  IMoveTabTargetWindow,
  MoveTabResult,
  MoveTabTarget,
  TabDropTarget,
  moveTabFailureMessage,
} from '../../../src/lib/workspace/tab-move'
import { TabId } from '../../../src/lib/workspace/workspace-state'
import { CloningRepository } from '../../../src/models/cloning-repository'
import { Repository } from '../../../src/models/repository'
import { Workspace } from '../../../src/ui/workspace/workspace'

// App cannot be mounted in a unit test, but it can be constructed: these tests
// call the methods behind a tab's menu and close button on an unmounted
// instance, with a stub dispatcher and the main process answered through
// `ipcRenderer`, so they run App's own code.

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

/** A window of `tabCount` tabs (a, then b) in one pane, among `windowCount` windows. */
function windowState(tabCount: 1 | 2, windowCount: number): IAppState {
  const tabs = [
    { id: 't1', repositoryId: a.id },
    { id: 't2', repositoryId: b.id },
  ].slice(0, tabCount)

  return {
    repositories: [a, b],
    localRepositoryStateLookup: new Map(),
    workspaceLiveModes: new Map(),
    workspace: {
      tabs,
      panes: [{ id: 'p1', tabId: 't1' }],
      activePaneId: 'p1',
      paneWidths: [1],
    },
    windowCount,
    selectedState: null,
    currentOnboardingTutorialStep: null,
  } as unknown as IAppState
}

function createApp(
  state: IAppState,
  moveTabToWindow: (
    tabId: TabId,
    target: MoveTabTarget
  ) => Promise<MoveTabResult> = async () => 'opened',
  postError: (error: Error) => Promise<void> = async () => {}
) {
  const dispatcher = {
    loadInitialState: () => new Promise<void>(() => {}),
    moveTabToWindow: mock.fn(moveTabToWindow),
    postError: mock.fn(postError),
    closeTab: mock.fn(async (tabId: TabId) => {}),
    reorderTab: mock.fn(async (tabId: TabId, toIndex: number) => {}),
  }
  const appStore = {
    getState: () => state,
    onDidUpdate: () => ({ dispose: () => {} }),
    onDidError: () => ({ dispose: () => {} }),
  }
  const props = {
    dispatcher,
    appStore,
    repositoryStateManager: {},
    issuesStore: {},
    gitHubUserStore: {},
    aheadBehindStore: {},
    notificationsDebugStore: {},
    startTime: 0,
  } as unknown as React.ComponentProps<typeof AppComponent>

  return { app: new App(props), dispatcher }
}

/** The tab menu and the move, as App calls them. */
const rightClick = (app: AppComponent, tabId: TabId): Promise<void> =>
  app['onTabContextMenu'](tabId)
const move = (app: AppComponent, tabId: TabId, target: MoveTabTarget) =>
  app['moveTab'](tabId, target)

/** A menu item as the main process receives it (without its action). */
interface IShownItem {
  readonly label?: string
  readonly type?: string
  readonly enabled?: boolean
  readonly submenu?: ReadonlyArray<IShownItem>
}

const labelsOf = (items: ReadonlyArray<IShownItem>) =>
  items.map(item => (item.type === 'separator' ? '---' : item.label))

const itemLabeled = (items: ReadonlyArray<IShownItem>, label: string) => {
  const item = items.find(i => i.label === label)
  assert.ok(item !== undefined, `the menu has ${label}`)
  return item
}

/** What the main process has: windows 1 and 2 besides this one, out of slot order. */
const otherWindows: ReadonlyArray<IMoveTabTargetWindow> = [
  { windowId: 7, slot: 1, activeRepositoryName: 'repo-a', tabCount: 3 },
  { windowId: 4, slot: 0, activeRepositoryName: 'repo-b', tabCount: 1 },
]

describe('App tab menu and close button', () => {
  type Handler = (...args: any[]) => unknown

  let handlers: Map<string, Handler>
  let sends: Array<ReadonlyArray<unknown>>
  let previousInvoke: typeof ipcRenderer.invoke
  let previousSend: typeof ipcRenderer.send

  beforeEach(() => {
    previousInvoke = ipcRenderer.invoke
    previousSend = ipcRenderer.send
    handlers = new Map()
    sends = []

    // The main process: only what a test has set up answers.
    ipcRenderer.invoke = (async (channel: string, ...args: unknown[]) => {
      const handler = handlers.get(channel)
      assert.ok(handler !== undefined, `no answer set up for ${channel}`)
      return handler(...args)
    }) as typeof ipcRenderer.invoke
    ipcRenderer.send = ((channel: string, ...args: unknown[]) => {
      sends.push([channel, ...args])
    }) as typeof ipcRenderer.send
  })

  afterEach(() => {
    ipcRenderer.invoke = previousInvoke
    ipcRenderer.send = previousSend
  })

  /**
   * The main process lists `windows` as the targets and answers the menu with
   * `indices` (null: dismissed). Returns the menus it was asked to show.
   */
  function setUpMenu(
    windows: ReadonlyArray<IMoveTabTargetWindow>,
    indices: ReadonlyArray<number> | null
  ) {
    const shown = new Array<ReadonlyArray<IShownItem>>()
    handlers.set('get-move-tab-targets', async () => windows)
    handlers.set('show-contextual-menu', async items => {
      shown.push(items)
      return indices
    })
    return shown
  }

  describe('the tab menu', () => {
    it('lists the other windows, and Move to Window moves the tab to the one chosen', async () => {
      // Open in New Window, Move to New Window, Move to Window, then its
      // second item: the windows are listed by slot, so that is window id 7.
      const shown = setUpMenu(otherWindows, [2, 1])
      const { app, dispatcher } = createApp(windowState(2, 3))

      await rightClick(app, 't1')

      assert.strictEqual(shown.length, 1)
      assert.deepStrictEqual(labelsOf(shown[0]), [
        'Open in New Window',
        'Move to New Window',
        'Move to Window',
        '---',
        'Move Tab Left',
        'Move Tab Right',
        '---',
        'Close Tab',
      ])
      const submenu = itemLabeled(shown[0], 'Move to Window').submenu
      assert.deepStrictEqual(
        submenu?.map(item => item.label),
        ['Window 1: repo-b', 'Window 2: repo-a and 2 more']
      )
      assert.deepStrictEqual(
        dispatcher.moveTabToWindow.mock.calls.map(call => call.arguments),
        [['t1', { kind: 'window', windowId: 7 }]]
      )
    })

    it('Move to New Window moves the tab to a new window', async () => {
      const shown = setUpMenu(otherWindows, [1])
      const { app, dispatcher } = createApp(windowState(2, 2))

      await rightClick(app, 't2')

      assert.strictEqual(
        itemLabeled(shown[0], 'Move to New Window').enabled,
        true
      )
      assert.deepStrictEqual(
        dispatcher.moveTabToWindow.mock.calls.map(call => call.arguments),
        [['t2', { kind: 'new-window', at: null }]]
      )
    })

    it('moves nothing when the menu is dismissed', async () => {
      setUpMenu(otherWindows, null)
      const { app, dispatcher } = createApp(windowState(2, 2))

      await rightClick(app, 't1')

      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
    })

    it('the only tab can move to another window but not to a new one', async () => {
      const shown = setUpMenu(otherWindows, null)
      const { app } = createApp(windowState(1, 2))

      await rightClick(app, 't1')

      assert.strictEqual(
        itemLabeled(shown[0], 'Move to New Window').enabled,
        false
      )
      assert.strictEqual(itemLabeled(shown[0], 'Move to Window').enabled, true)
      assert.strictEqual(itemLabeled(shown[0], 'Close Tab').enabled, false)
    })

    it('still opens, without a window to move to, when the main process cannot list the windows', async t => {
      const logged = t.mock.method(log, 'error')
      const shown = setUpMenu(otherWindows, null)
      handlers.set('get-move-tab-targets', async () => {
        throw new Error('no answer')
      })
      const { app } = createApp(windowState(2, 2))

      // An unhandled rejection here would fail the run: nothing awaits the
      // strip's callback.
      await rightClick(app, 't1')

      assert.strictEqual(shown.length, 1)
      const moveToWindow = itemLabeled(shown[0], 'Move to Window')
      assert.strictEqual(moveToWindow.enabled, false)
      assert.strictEqual(moveToWindow.submenu, undefined)
      assert.strictEqual(
        itemLabeled(shown[0], 'Move to New Window').enabled,
        true
      )
      assert.strictEqual(logged.mock.callCount(), 1)
    })

    it('does not open a second menu while the first is being prepared, and opens one again afterwards', async () => {
      const shown = setUpMenu([], null)
      // Every listing waits until the test answers all of them, so that a
      // second menu would show as a second listing and a second menu.
      const listings = new Array<() => void>()
      handlers.set(
        'get-move-tab-targets',
        () =>
          new Promise<ReadonlyArray<never>>(resolve =>
            listings.push(() => resolve([]))
          )
      )
      const { app } = createApp(windowState(2, 2))

      const first = rightClick(app, 't1')
      const second = rightClick(app, 't2')
      listings.forEach(answer => answer())
      await Promise.all([first, second])
      assert.strictEqual(listings.length, 1)
      assert.strictEqual(shown.length, 1)

      handlers.set('get-move-tab-targets', async () => [])
      await rightClick(app, 't2')
      assert.strictEqual(shown.length, 2)
    })

    it('a menu that fails to show is logged, and the next one opens', async t => {
      const logged = t.mock.method(log, 'error')
      const shown = setUpMenu([], null)
      handlers.set('show-contextual-menu', async () => {
        throw new Error('no menu')
      })
      const { app } = createApp(windowState(2, 2))

      await rightClick(app, 't1')
      assert.strictEqual(logged.mock.callCount(), 1)

      handlers.set('show-contextual-menu', async items => {
        shown.push(items)
        return null
      })
      await rightClick(app, 't1')
      assert.strictEqual(shown.length, 1)
    })

    it('shows nothing for a tab that closed while the windows were listed', async t => {
      const logged = t.mock.method(log, 'error')
      const shown = setUpMenu([], null)
      const { app } = createApp(windowState(2, 2))
      // The window has one tab when the main process answers.
      handlers.set('get-move-tab-targets', async () => {
        app.state = windowState(1, 2)
        return []
      })

      await rightClick(app, 't2')

      assert.strictEqual(shown.length, 0)
      // Not a failure: there is simply nothing to show a menu for.
      assert.strictEqual(logged.mock.callCount(), 0)
    })
  })

  describe('moving a tab', () => {
    const target: MoveTabTarget = { kind: 'window', windowId: 7 }

    it('shows why a move failed, and nothing when it worked', async () => {
      for (const result of ['target-gone', 'timed-out', 'failed'] as const) {
        const { app, dispatcher } = createApp(
          windowState(2, 2),
          async () => result
        )

        await move(app, 't1', target)

        const message = moveTabFailureMessage(result)
        assert.ok(message !== null)
        assert.deepStrictEqual(
          dispatcher.postError.mock.calls.map(
            call => call.arguments[0].message
          ),
          [message],
          result
        )
      }

      for (const result of ['opened', 'focused'] as const) {
        const { app, dispatcher } = createApp(
          windowState(2, 2),
          async () => result
        )

        await move(app, 't1', target)

        assert.strictEqual(dispatcher.postError.mock.callCount(), 0, result)
      }
    })

    it('a move that throws is logged and shown as failed, and nothing throws out', async t => {
      const logged = t.mock.method(log, 'error')
      const failed = moveTabFailureMessage('failed')

      for (const moveTabToWindow of [
        async () => {
          throw new Error('rejected')
        },
        () => {
          throw new Error('thrown')
        },
      ]) {
        const { app, dispatcher } = createApp(
          windowState(2, 2),
          moveTabToWindow as () => Promise<MoveTabResult>
        )

        await move(app, 't1', target)

        assert.deepStrictEqual(
          dispatcher.postError.mock.calls.map(
            call => call.arguments[0].message
          ),
          [failed]
        )
      }
      assert.strictEqual(logged.mock.callCount(), 2)
    })

    it('an error that cannot be shown is logged, and nothing throws out', async t => {
      const logged = t.mock.method(log, 'error')
      const { app } = createApp(
        windowState(2, 2),
        async () => 'failed',
        async () => {
          throw new Error('no dialog')
        }
      )

      await move(app, 't1', target)

      assert.strictEqual(logged.mock.callCount(), 1)
    })

    it('does not move a tab again while its move has not been answered', async () => {
      // Every move waits until the test answers all of them.
      const answers = new Array<() => void>()
      const { app, dispatcher } = createApp(
        windowState(2, 2),
        () =>
          new Promise<MoveTabResult>(resolve =>
            answers.push(() => resolve('opened'))
          )
      )

      const first = move(app, 't1', target)
      const second = move(app, 't1', target)
      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 1)

      answers.forEach(answer => answer())
      await Promise.all([first, second])

      // Answered: the tab may be moved again.
      const third = move(app, 't1', target)
      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 2)
      answers.forEach(answer => answer())
      await third
    })
  })

  describe('a tab dragged out of the strip', () => {
    const dragOut = (app: AppComponent, tabId: TabId): Promise<void> =>
      app['onTabDraggedOut'](tabId)

    /** The main process finds that the drag ended at `drop`. */
    function endsAt(drop: TabDropTarget) {
      const asked = mock.fn(async () => drop)
      handlers.set('resolve-tab-drop', asked)
      return asked
    }

    const moves = (dispatcher: ReturnType<typeof createApp>['dispatcher']) =>
      dispatcher.moveTabToWindow.mock.calls.map(call => call.arguments)

    it('moves to a new window at the drop point when released over empty space', async () => {
      const asked = endsAt({ kind: 'outside', x: 640.5, y: 480 })
      const { app, dispatcher } = createApp(windowState(2, 2))

      await dragOut(app, 't2')

      assert.strictEqual(asked.mock.callCount(), 1)
      assert.deepStrictEqual(moves(dispatcher), [
        ['t2', { kind: 'new-window', at: { x: 640.5, y: 480 } }],
      ])
      assert.strictEqual(dispatcher.postError.mock.callCount(), 0)
    })

    it('does not move the only tab when released over empty space', async () => {
      const asked = endsAt({ kind: 'outside', x: 640, y: 480 })
      const { app, dispatcher } = createApp(windowState(1, 2))

      await dragOut(app, 't1')

      assert.strictEqual(asked.mock.callCount(), 1)
      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
      assert.strictEqual(dispatcher.postError.mock.callCount(), 0)
    })

    it('moves to the window it was released over, also when it is the only tab', async () => {
      endsAt({ kind: 'window', windowId: 7 })

      for (const tabCount of [1, 2] as const) {
        const { app, dispatcher } = createApp(windowState(tabCount, 2))

        await dragOut(app, 't1')

        assert.deepStrictEqual(
          moves(dispatcher),
          [['t1', { kind: 'window', windowId: 7 }]],
          `${tabCount} tab(s)`
        )
      }
    })

    it('does nothing when it was released inside its own window', async () => {
      const asked = endsAt({ kind: 'source' })

      for (const tabCount of [1, 2] as const) {
        const { app, dispatcher } = createApp(windowState(tabCount, 2))

        await dragOut(app, 't1')

        assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
        assert.strictEqual(dispatcher.postError.mock.callCount(), 0)
      }
      assert.strictEqual(asked.mock.callCount(), 2)
    })

    it('reads the tabs after the drop is resolved', async () => {
      const { app, dispatcher } = createApp(windowState(2, 2))
      // The other tab closed while the main process answered: t2 is the only
      // one left, and it must not leave for a new window.
      handlers.set('resolve-tab-drop', async () => {
        app.state = windowState(1, 2)
        return { kind: 'outside', x: 10, y: 20 }
      })

      await dragOut(app, 't1')

      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
    })

    it('moves nothing, and shows no error, for a tab that closed meanwhile', async () => {
      const { app, dispatcher } = createApp(windowState(2, 2))
      handlers.set('resolve-tab-drop', async () => {
        app.state = windowState(1, 2)
        return { kind: 'window', windowId: 7 }
      })

      await dragOut(app, 't2')

      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
      assert.strictEqual(dispatcher.postError.mock.callCount(), 0)
    })

    it('ignores a drag out when its repository becomes missing', async () => {
      const state = windowState(2, 2)
      const { app, dispatcher } = createApp(state)
      handlers.set('resolve-tab-drop', async () => {
        app.state = {
          ...state,
          repositories: [a, new Repository(b.path, b.id, null, true)],
        }
        return { kind: 'window', windowId: 7 }
      })

      await dragOut(app, 't2')

      assert.equal(dispatcher.moveTabToWindow.mock.callCount(), 0)
      assert.equal(dispatcher.postError.mock.callCount(), 0)
    })

    it('logs a drop that cannot be resolved, without a dialog and without throwing', async t => {
      const logged = t.mock.method(log, 'error')
      handlers.set('resolve-tab-drop', async () => {
        throw new Error('no answer')
      })
      const { app, dispatcher } = createApp(windowState(2, 2))

      await dragOut(app, 't1')

      assert.strictEqual(logged.mock.callCount(), 1)
      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
      assert.strictEqual(dispatcher.postError.mock.callCount(), 0)
    })

    it('shows why a move failed, as the menu does', async () => {
      endsAt({ kind: 'window', windowId: 7 })
      const { app, dispatcher } = createApp(
        windowState(2, 2),
        async () => 'target-gone'
      )

      await dragOut(app, 't1')

      assert.deepStrictEqual(
        dispatcher.postError.mock.calls.map(call => call.arguments[0].message),
        [moveTabFailureMessage('target-gone')]
      )
    })
  })

  describe('the Window menu item Move Tab to New Window', () => {
    /** A window of `tabCount` tabs that shows `repository` (tab t1 is active). */
    const showing = (
      tabCount: 1 | 2,
      selectedState: unknown = {
        type: SelectionType.Repository,
        repository: a,
        state: {},
      }
    ): IAppState =>
      ({
        ...windowState(tabCount, 2),
        selectedState,
      } as unknown as IAppState)

    const chooseItem = (app: AppComponent) =>
      app['onMenuEvent']('move-tab-to-new-window')

    it('moves the active tab to a new window', () => {
      const { app, dispatcher } = createApp(showing(2))

      chooseItem(app)

      assert.deepStrictEqual(
        dispatcher.moveTabToWindow.mock.calls.map(call => call.arguments),
        [['t1', { kind: 'new-window', at: null }]]
      )
    })

    it('does nothing in a window with one tab, whatever the menu says', () => {
      // The menu event can reach a window whose own state would have disabled
      // the item (the click had no focused window): its only tab must not leave.
      const { app, dispatcher } = createApp(showing(1))

      chooseItem(app)

      assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
      assert.strictEqual(dispatcher.postError.mock.callCount(), 0)
    })

    it('does nothing when the selected repository cannot move', () => {
      const cloning = {
        type: SelectionType.CloningRepository,
        repository: new CloningRepository('/repos/c', 'https://example.test/c'),
        progress: { kind: 'clone', title: 'Cloning', value: 0 },
      }
      const missing = {
        type: SelectionType.MissingRepository,
        repository: new Repository('/repos/m', 3, null, true),
      }

      for (const selectedState of [null, cloning, missing]) {
        const { app, dispatcher } = createApp(showing(2, selectedState))

        chooseItem(app)

        assert.strictEqual(dispatcher.moveTabToWindow.mock.callCount(), 0)
      }
    })
  })

  describe('the close button', () => {
    it('closes the window when it is the only tab', () => {
      const { app, dispatcher } = createApp(windowState(1, 2))

      app['onCloseTab']('t1')

      assert.deepStrictEqual(sends, [['close-window']])
      assert.strictEqual(dispatcher.closeTab.mock.callCount(), 0)
    })

    it('closes the tab when there are two or more', () => {
      const { app, dispatcher } = createApp(windowState(2, 2))

      app['onCloseTab']('t2')

      assert.deepStrictEqual(sends, [])
      assert.deepStrictEqual(
        dispatcher.closeTab.mock.calls.map(call => call.arguments),
        [['t2']]
      )
    })
  })

  describe('the tab strip', () => {
    /** The element App renders for the workspace. */
    const rendered = (state: IAppState) =>
      createApp(state).app['renderRepository']() as React.ReactElement<{
        showTabStrip: boolean
      }>

    it('shows one tab while another window is open', () => {
      const element = rendered(windowState(1, 2))

      assert.strictEqual(element.type, Workspace)
      assert.strictEqual(element.props.showTabStrip, true)
    })

    it('hands a tab dragged out of the strip to App', async () => {
      handlers.set('resolve-tab-drop', async () => ({
        kind: 'window',
        windowId: 7,
      }))
      const { app, dispatcher } = createApp(windowState(2, 2))
      const element = app['renderRepository']() as React.ReactElement<{
        onTabDraggedOut: (tabId: TabId) => Promise<void>
      }>

      await element.props.onTabDraggedOut('t2')

      assert.deepStrictEqual(
        dispatcher.moveTabToWindow.mock.calls.map(call => call.arguments),
        [['t2', { kind: 'window', windowId: 7 }]]
      )
    })

    it('shows no strip for one tab in a window of its own', () => {
      assert.notStrictEqual(rendered(windowState(1, 1)).type, Workspace)
    })

    it('shows the strip for two tabs whatever the window count', () => {
      for (const windowCount of [1, 2]) {
        const element = rendered(windowState(2, windowCount))

        assert.strictEqual(element.type, Workspace)
        assert.strictEqual(element.props.showTabStrip, true)
      }
    })
  })
})
