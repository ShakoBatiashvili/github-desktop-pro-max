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

function tabView(
  tabId: string,
  title: string,
  overrides: Partial<IWorkspaceTabView> = {}
): IWorkspaceTabView {
  return {
    tabId,
    repositoryId: Number(tabId.replace(/\D/g, '')),
    title,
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
  const dispatcher = { splitTab, activateTab } as unknown as Dispatcher
  const view = render(
    <Workspace
      tabs={views}
      showTabStrip={true}
      canSplit={true}
      paneCount={2}
      dispatcher={dispatcher}
      onTabContextMenu={() => {}}
      onCloseTab={() => {}}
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

  return { view, splitTab, activateTab, zones, workspace }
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
    const [observer] = StubResizeObserver.instances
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
    const [observer] = StubResizeObserver.instances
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
    const [observer] = StubResizeObserver.instances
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
      >
        {body}
      </Workspace>
    )
    const view = render(element(paneCount))
    const [observer] = StubResizeObserver.instances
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
