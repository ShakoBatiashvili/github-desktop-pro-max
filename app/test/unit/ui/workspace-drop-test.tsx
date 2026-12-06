import assert from 'node:assert'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import * as React from 'react'
import { act } from 'react-dom/test-utils'

import { Workspace } from '../../../src/ui/workspace/workspace'
import { TabDragMimeType } from '../../../src/ui/workspace/workspace-tab-strip'
import { Dispatcher } from '../../../src/ui/dispatcher'
import { IWorkspaceTabView } from '../../../src/ui/workspace/workspace-view'
import { TabId } from '../../../src/lib/workspace/workspace-state'
import { fireEvent, render, screen } from '../../helpers/ui/render'
import { enableTestTimers, resetTestTimers } from '../../helpers/ui/timers'

function tabView(
  tabId: string,
  title: string,
  overrides: Partial<IWorkspaceTabView> = {}
): IWorkspaceTabView {
  return {
    tabId,
    repositoryId: Number(tabId.replace(/\D/g, '')),
    title,
    name: title,
    path: '/fixtures',
    branchName: null,
    defaultBranchName: null,
    disambiguation: null,
    paneId: null,
    paneIndex: null,
    isActive: false,
    isVisible: false,
    changedFiles: 0,
    ahead: 0,
    behind: 0,
    isCloning: false,
    isMissing: false,
    liveMode: null,
    ...overrides,
  }
}

// desktop and api are shown in the two panes, docs in none.
const views: ReadonlyArray<IWorkspaceTabView> = [
  tabView('t1', 'desktop', { isActive: true, isVisible: true }),
  tabView('t2', 'api', { isVisible: true }),
  tabView('t3', 'docs'),
]

function dataTransferStub() {
  const data = new Map<string, string>()
  return {
    get types() {
      return [...data.keys()]
    },
    setData: (type: string, value: string) => {
      data.set(type, value)
    },
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: 'all',
    dropEffect: 'none',
    setDragImage: () => {},
  }
}

/** A drag event on a plain Event: jsdom has no DragEvent. */
function dispatchDrag(
  type:
    | 'dragstart'
    | 'dragenter'
    | 'dragover'
    | 'dragleave'
    | 'drop'
    | 'dragend',
  target: Element,
  dataTransfer: ReturnType<typeof dataTransferStub>
) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  fireEvent(target, event)
  return event
}

/** A ResizeObserver whose measurements the test reports. */
class StubResizeObserver {
  public static instances: Array<StubResizeObserver> = []
  public readonly observed = new Array<Element>()

  public constructor(private readonly callback: ResizeObserverCallback) {
    StubResizeObserver.instances.push(this)
  }

  public observe(target: Element) {
    this.observed.push(target)
  }

  public unobserve() {}

  public disconnect() {}

  public resize(width: number) {
    const entries = this.observed.map(
      target =>
        ({
          target,
          contentRect: { width } as DOMRectReadOnly,
        } as ResizeObserverEntry)
    )
    act(() => this.callback(entries, this as unknown as ResizeObserver))
  }
}

function bodyResizeObserver() {
  const observer = StubResizeObserver.instances.find(instance =>
    instance.observed.some(element =>
      element.classList.contains('workspace__body')
    )
  )
  assert.ok(observer !== undefined, 'Workspace observes the body')
  return observer
}

function renderWorkspace(
  props: Partial<React.ComponentProps<typeof Workspace>> = {}
) {
  const splitTab = mock.fn(
    async (
      tabId: TabId,
      options?: { readonly placement?: 'active' | 'end' }
    ) => {}
  )
  const activateTab = mock.fn(async (tabId: TabId) => {})
  const reorderTab = mock.fn(async (tabId: TabId, toIndex: number) => {})
  const onTabDraggedOut = mock.fn((tabId: TabId) => {})
  const dispatcher = {
    splitTab,
    activateTab,
    reorderTab,
  } as unknown as Dispatcher
  const view = render(
    <Workspace
      tabs={views}
      showTabStrip={true}
      canSplit={true}
      paneCount={2}
      dispatcher={dispatcher}
      onTabContextMenu={() => {}}
      onCloseTab={() => {}}
      onTabDraggedOut={onTabDraggedOut}
      {...props}
    >
      <div className="test-child" />
    </Workspace>
  )

  const zones = () =>
    Array.from(
      view.container.querySelectorAll<HTMLElement>(
        '.workspace__body > .workspace__split-zone'
      )
    )
  const workspace = () =>
    view.container.querySelector('.workspace') as HTMLElement

  return {
    view,
    splitTab,
    activateTab,
    reorderTab,
    onTabDraggedOut,
    zones,
    workspace,
  }
}

/** Starts dragging the tab titled `title`. */
function dragTab(title: string) {
  const dataTransfer = dataTransferStub()
  const tab = screen
    .getAllByRole('tab')
    .find(t => t.getAttribute('data-repository-name') === title)
  assert.ok(tab !== undefined)
  dispatchDrag('dragstart', tab, dataTransfer)
  return { tab, dataTransfer }
}

describe('Workspace split zone', () => {
  let originalGlobal: typeof ResizeObserver
  let originalWindow: typeof ResizeObserver

  beforeEach(() => {
    StubResizeObserver.instances = []
    originalGlobal = globalThis.ResizeObserver
    originalWindow = window.ResizeObserver
    Object.assign(globalThis, { ResizeObserver: StubResizeObserver })
    Object.assign(window, { ResizeObserver: StubResizeObserver })
  })

  afterEach(() => {
    Object.assign(globalThis, { ResizeObserver: originalGlobal })
    Object.assign(window, { ResizeObserver: originalWindow })
  })

  it('the split zone appears while a tab is dragged', () => {
    const { zones, workspace } = renderWorkspace()
    assert.strictEqual(zones().length, 0)
    assert.ok(!workspace().classList.contains('workspace--dragging-tab'))

    const { tab, dataTransfer } = dragTab('docs')

    assert.strictEqual(zones().length, 1)
    const [zone] = zones()
    assert.ok(!zone.classList.contains('workspace__split-zone--refused'))
    assert.strictEqual(zone.getAttribute('data-reason'), null)
    assert.strictEqual(zone.getAttribute('aria-hidden'), 'true')
    assert.strictEqual(
      zone.querySelector('.workspace__split-zone-pill')?.textContent,
      'Split'
    )
    assert.ok(workspace().classList.contains('workspace--dragging-tab'))

    dispatchDrag('dragend', tab, dataTransfer)
    assert.strictEqual(zones().length, 0)
    assert.ok(!workspace().classList.contains('workspace--dragging-tab'))
  })

  it('dropping on the split zone splits the dragged tab', () => {
    const { zones, splitTab } = renderWorkspace()
    const { dataTransfer } = dragTab('docs')
    const [zone] = zones()

    dispatchDrag('dragenter', zone, dataTransfer)
    assert.ok(zone.classList.contains('workspace__split-zone--over'))
    const over = dispatchDrag('dragover', zone, dataTransfer)
    assert.strictEqual(over.defaultPrevented, true)
    assert.strictEqual(dataTransfer.dropEffect, 'move')

    dispatchDrag('drop', zone, dataTransfer)

    assert.deepStrictEqual(
      splitTab.mock.calls.map(call => call.arguments),
      [['t3', { placement: 'end' }]]
    )
  })

  it('dragging a tab shown in a pane shows no split zone', () => {
    const { view, zones } = renderWorkspace()

    for (const title of ['desktop', 'api']) {
      const { tab, dataTransfer } = dragTab(title)
      assert.strictEqual(zones().length, 0, title)
      assert.equal(
        view.container.querySelectorAll('.workspace__split-zone--refused')
          .length,
        0
      )
      dispatchDrag('dragend', tab, dataTransfer)
    }
    view.unmount()

    // Not the refused zone either, at three panes.
    const threePanes = renderWorkspace({ canSplit: false, paneCount: 3 })
    const { tab, dataTransfer } = dragTab('desktop')
    assert.strictEqual(threePanes.zones().length, 0)
    dispatchDrag('dragend', tab, dataTransfer)
  })

  it('the split zone is refused when canSplit is false', () => {
    const { zones, splitTab } = renderWorkspace({
      canSplit: false,
      paneCount: 3,
    })
    const { dataTransfer } = dragTab('docs')

    assert.strictEqual(zones().length, 1)
    const [zone] = zones()
    assert.ok(zone.classList.contains('workspace__split-zone--refused'))
    assert.strictEqual(zone.getAttribute('data-reason'), 'panes')
    assert.strictEqual(
      zone.querySelector('.workspace__split-zone-pill')?.textContent,
      '3 panes max'
    )

    dispatchDrag('dragenter', zone, dataTransfer)
    assert.ok(!zone.classList.contains('workspace__split-zone--over'))
    const over = dispatchDrag('dragover', zone, dataTransfer)
    assert.strictEqual(over.defaultPrevented, false)
    dispatchDrag('drop', zone, dataTransfer)
    assert.strictEqual(splitTab.mock.callCount(), 0)
  })

  it('the split zone is refused when the window has no room for another pane', () => {
    const { view, zones, splitTab } = renderWorkspace({ paneCount: 2 })
    const observer = bodyResizeObserver()
    assert.ok(observer !== undefined)
    assert.ok(
      observer.observed.includes(
        view.container.querySelector('.workspace__body') as Element
      ),
      'Workspace measures its body'
    )

    // floor(1280 / 480) = 2 < 2 + 1
    observer.resize(1280)
    const { tab, dataTransfer } = dragTab('docs')

    const [zone] = zones()
    assert.ok(zone.classList.contains('workspace__split-zone--refused'))
    assert.strictEqual(zone.getAttribute('data-reason'), 'width')
    assert.strictEqual(
      zone.querySelector('.workspace__split-zone-pill')?.textContent,
      'Window too narrow'
    )
    const over = dispatchDrag('dragover', zone, dataTransfer)
    assert.strictEqual(over.defaultPrevented, false)
    dispatchDrag('drop', zone, dataTransfer)
    assert.strictEqual(splitTab.mock.callCount(), 0)
    dispatchDrag('dragend', tab, dataTransfer)

    // At 1440px a third pane fits.
    observer.resize(1440)
    dragTab('docs')
    assert.ok(!zones()[0].classList.contains('workspace__split-zone--refused'))
  })

  it('at three panes in a narrow window the zone gives the pane limit as the reason', () => {
    // Both reasons hold below 1920px with three panes; `panes` wins.
    const { zones } = renderWorkspace({ canSplit: false, paneCount: 3 })
    const observer = bodyResizeObserver()
    observer.resize(1440)
    dragTab('docs')

    const [zone] = zones()
    assert.ok(zone.classList.contains('workspace__split-zone--refused'))
    assert.strictEqual(zone.getAttribute('data-reason'), 'panes')
    assert.strictEqual(
      zone.querySelector('.workspace__split-zone-pill')?.textContent,
      '3 panes max'
    )
  })

  it('Cmd+click on a tab splits only while the window has room for another pane', () => {
    const { splitTab, activateTab } = renderWorkspace({ paneCount: 2 })
    const observer = bodyResizeObserver()
    const docs = () => screen.getAllByRole('tab')[2]

    // Not measured yet: the width never refuses.
    fireEvent.click(docs(), { metaKey: true })
    assert.deepStrictEqual(
      splitTab.mock.calls.map(call => call.arguments[0]),
      ['t3']
    )

    // Refused by the width: a plain activate, as at three panes.
    observer.resize(1280)
    fireEvent.click(docs(), { metaKey: true })
    assert.strictEqual(splitTab.mock.callCount(), 1)
    assert.deepStrictEqual(
      activateTab.mock.calls.map(call => call.arguments[0]),
      ['t3']
    )

    observer.resize(1440)
    fireEvent.click(docs(), { metaKey: true })
    assert.strictEqual(splitTab.mock.callCount(), 2)
  })

  it('a tab drag carries only the workspace tab type', () => {
    renderWorkspace()
    const { dataTransfer } = dragTab('docs')

    assert.deepStrictEqual(dataTransfer.types, [TabDragMimeType])
    assert.strictEqual(dataTransfer.getData(TabDragMimeType), 't3')
  })
})

describe('Workspace tab drag out', () => {
  beforeEach(() => enableTestTimers(['setTimeout']))
  afterEach(() => resetTestTimers())

  const idsOf = (fn: { mock: { calls: ReadonlyArray<{ arguments: any }> } }) =>
    fn.mock.calls.map(call => call.arguments[0])

  /** The dataTransfer of a tab of another window: no local dragstart ran. */
  function foreignTabDrag() {
    const dataTransfer = dataTransferStub()
    dataTransfer.setData(TabDragMimeType, 'tab-of-another-window')
    return dataTransfer
  }

  /** A drag that starts and ends without any drop, to see it dragged out. */
  function dragAndRelease(title: string) {
    const { tab, dataTransfer } = dragTab(title)
    dispatchDrag('dragend', tab, dataTransfer)
  }

  it('a drag that ends without a drop here is dragged out', () => {
    const { onTabDraggedOut } = renderWorkspace()
    const { tab, dataTransfer } = dragTab('docs')
    assert.strictEqual(onTabDraggedOut.mock.callCount(), 0)

    dispatchDrag('dragend', tab, dataTransfer)

    assert.deepStrictEqual(idsOf(onTabDraggedOut), ['t3'])
  })

  it('a drag that ends after a reorder drop is not dragged out', () => {
    const { onTabDraggedOut, reorderTab } = renderWorkspace()
    const { tab, dataTransfer } = dragTab('docs')
    const [first] = screen.getAllByRole('tab')

    dispatchDrag('dragover', first, dataTransfer)
    dispatchDrag('drop', first, dataTransfer)
    assert.deepStrictEqual(
      reorderTab.mock.calls.map(call => call.arguments),
      [['t3', 0]]
    )
    dispatchDrag('dragend', tab, dataTransfer)
    assert.strictEqual(onTabDraggedOut.mock.callCount(), 0)

    // The next drag starts afresh: released without a drop, it is dragged out.
    dragAndRelease('docs')
    assert.deepStrictEqual(idsOf(onTabDraggedOut), ['t3'])
  })

  it('a drag that ends after a split-zone drop is not dragged out', () => {
    const { zones, splitTab, onTabDraggedOut } = renderWorkspace()
    const { tab, dataTransfer } = dragTab('docs')
    const [zone] = zones()

    dispatchDrag('dragenter', zone, dataTransfer)
    dispatchDrag('dragover', zone, dataTransfer)
    dispatchDrag('drop', zone, dataTransfer)
    assert.strictEqual(splitTab.mock.callCount(), 1)
    dispatchDrag('dragend', tab, dataTransfer)
    assert.strictEqual(onTabDraggedOut.mock.callCount(), 0)

    dragAndRelease('docs')
    assert.deepStrictEqual(idsOf(onTabDraggedOut), ['t3'])
  })

  it('a drag released over a refused split zone is dragged out', () => {
    // The refused zone takes no drop: the drag ends elsewhere, and the main
    // process finds that the cursor is still in this window.
    const { zones, splitTab, onTabDraggedOut } = renderWorkspace({
      canSplit: false,
      paneCount: 3,
    })
    const { tab, dataTransfer } = dragTab('docs')

    const over = dispatchDrag('dragover', zones()[0], dataTransfer)
    dispatchDrag('dragend', tab, dataTransfer)

    assert.strictEqual(over.defaultPrevented, false)
    assert.strictEqual(splitTab.mock.callCount(), 0)
    assert.deepStrictEqual(idsOf(onTabDraggedOut), ['t3'])
  })

  it('a tab dragged in from another window is accepted on dragover', () => {
    const { workspace } = renderWorkspace()
    const dataTransfer = foreignTabDrag()
    const tab = screen.getAllByRole('tab')[0]
    const body = workspace().querySelector('.test-child') as Element

    for (const target of [workspace(), body, tab]) {
      dataTransfer.dropEffect = 'none'
      const over = dispatchDrag('dragover', target, dataTransfer)

      assert.strictEqual(over.defaultPrevented, true)
      assert.strictEqual(dataTransfer.dropEffect, 'move')
    }
  })

  it('a drop from another window neither reorders nor splits', () => {
    const { workspace, reorderTab, splitTab, onTabDraggedOut } =
      renderWorkspace()
    const dataTransfer = foreignTabDrag()
    const tab = screen.getAllByRole('tab')[0]
    const body = workspace().querySelector('.test-child') as Element

    for (const target of [tab, body]) {
      dispatchDrag('dragover', target, dataTransfer)
      const drop = dispatchDrag('drop', target, dataTransfer)

      // Accepted, so that the drag ends as a drop; the source window moves it.
      assert.strictEqual(drop.defaultPrevented, true)
    }

    assert.strictEqual(reorderTab.mock.callCount(), 0)
    assert.strictEqual(splitTab.mock.callCount(), 0)
    assert.strictEqual(onTabDraggedOut.mock.callCount(), 0)
  })

  it('other drags are not accepted by the workspace', () => {
    const { workspace } = renderWorkspace()
    const body = workspace().querySelector('.test-child') as Element

    // Files and text are App's: the workspace neither takes nor refuses them.
    const text = dataTransferStub()
    text.setData('text/plain', 'x')
    for (const type of ['dragover', 'drop'] as const) {
      assert.strictEqual(dispatchDrag(type, body, text).defaultPrevented, false)
    }

    // A drag of this window's own tab is the strip's and the split zone's.
    const { dataTransfer } = dragTab('docs')
    for (const type of ['dragover', 'drop'] as const) {
      assert.strictEqual(
        dispatchDrag(type, body, dataTransfer).defaultPrevented,
        false
      )
    }
  })
})

describe('Workspace body width', () => {
  let originalGlobal: typeof ResizeObserver
  let originalWindow: typeof ResizeObserver

  beforeEach(() => {
    StubResizeObserver.instances = []
    originalGlobal = globalThis.ResizeObserver
    originalWindow = window.ResizeObserver
    Object.assign(globalThis, { ResizeObserver: StubResizeObserver })
    Object.assign(window, { ResizeObserver: StubResizeObserver })
  })

  afterEach(() => {
    Object.assign(globalThis, { ResizeObserver: originalGlobal })
    Object.assign(window, { ResizeObserver: originalWindow })
  })

  function renderBody(paneCount: number) {
    const body = mock.fn((containerWidth: number | null) => (
      <div className="test-child" />
    ))
    const element = (count: number) => (
      <Workspace
        tabs={views}
        showTabStrip={true}
        canSplit={true}
        paneCount={count}
        dispatcher={{} as Dispatcher}
        onTabContextMenu={() => {}}
        onCloseTab={() => {}}
        onTabDraggedOut={() => {}}
      >
        {body}
      </Workspace>
    )
    const view = render(element(paneCount))
    const observer = bodyResizeObserver()
    const widths = () => body.mock.calls.map(call => call.arguments[0])
    return { view, observer, widths, element }
  }

  it('with one pane, a resize re-renders the body only when the number of 480px columns changes', () => {
    const { observer, widths } = renderBody(1)
    assert.deepStrictEqual(widths(), [null])

    // The first measurement always counts.
    observer.resize(1000)
    assert.deepStrictEqual(widths(), [null, 1000])

    // floor(W / 480) stays 2.
    observer.resize(1100)
    observer.resize(1200)
    assert.deepStrictEqual(widths(), [null, 1000])

    // 3 columns: a split would now fit.
    observer.resize(1440)
    assert.deepStrictEqual(widths(), [null, 1000, 1440])
  })

  it('with two panes, every width reaches the body', () => {
    const { observer, widths } = renderBody(2)

    observer.resize(1000)
    observer.resize(1100)
    observer.resize(1200)

    assert.deepStrictEqual(widths(), [null, 1000, 1100, 1200])
  })

  it('a second pane gets the latest width, not the one-pane state', () => {
    const { view, observer, widths, element } = renderBody(1)
    observer.resize(1000)
    observer.resize(1200)

    view.rerender(element(2))

    const all = widths()
    assert.strictEqual(all[all.length - 1], 1200)
  })
})
