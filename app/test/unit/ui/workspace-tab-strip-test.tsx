import assert from 'node:assert'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import * as React from 'react'
import { act } from 'react-dom/test-utils'

import {
  TabDragMimeType,
  WorkspaceTabStrip,
} from '../../../src/ui/workspace/workspace-tab-strip'
import { Workspace } from '../../../src/ui/workspace/workspace'
import { Dispatcher } from '../../../src/ui/dispatcher'
import { IWorkspaceTabView } from '../../../src/ui/workspace/workspace-view'
import { TabId } from '../../../src/lib/workspace/workspace-state'
import { fireEvent, render, screen } from '../../helpers/ui/render'
import {
  advanceTimersBy,
  enableTestTimers,
  resetTestTimers,
} from '../../helpers/ui/timers'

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

const views: ReadonlyArray<IWorkspaceTabView> = [
  tabView('t1', 'desktop', { isVisible: true }),
  tabView('t2', 'api', { isActive: true, isVisible: true, changedFiles: 3 }),
  tabView('t3', 'docs', { ahead: 2, behind: 1 }),
]

function stripCallbacks() {
  return {
    onActivate: mock.fn((tabId: TabId) => {}),
    onSplit: mock.fn((tabId: TabId) => {}),
    onClose: mock.fn((tabId: TabId) => {}),
    onReorder: mock.fn((tabId: TabId, toIndex: number) => {}),
    onContextMenu: mock.fn((tabId: TabId) => {}),
    onDragStateChange: mock.fn((draggedTabId: TabId | null) => {}),
    onTabDragEnd: mock.fn((tabId: TabId) => {}),
  }
}

function renderStrip(
  props: Partial<React.ComponentProps<typeof WorkspaceTabStrip>> = {}
) {
  const callbacks = stripCallbacks()
  const view = render(
    <WorkspaceTabStrip tabs={views} canSplit={true} {...callbacks} {...props} />
  )
  return { view, ...callbacks }
}

const callArgs = (fn: { mock: { calls: ReadonlyArray<{ arguments: any }> } }) =>
  fn.mock.calls.map(call => call.arguments[0])

/**
 * How many elements match. Tests compare counts and indexes, not nodes: a
 * failing comparison of a DOM node prints the whole node and stalls the runner.
 */
const countOf = (root: ParentNode, selector: string) =>
  root.querySelectorAll(selector).length

/** The index of the focused tab among `tabs`, -1 when focus is elsewhere. */
const focusedIndex = (tabs: ReadonlyArray<HTMLElement>) =>
  tabs.findIndex(tab => tab === document.activeElement)

/** jsdom has no DataTransfer: a stand-in with what the strip uses. */
function dataTransferStub() {
  const data = new Map<string, string>()
  return {
    data,
    get types() {
      return [...data.keys()]
    },
    setData: (type: string, value: string) => {
      data.set(type, value)
    },
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: 'all',
    dropEffect: 'none',
    setDragImage: mock.fn((image: Element, x: number, y: number) => {}),
  }
}

/**
 * Dispatches a drag event. jsdom has no DragEvent, so the pointer position and
 * the data transfer are set on a plain event. Returns the event, to check
 * `defaultPrevented`.
 */
function dispatchDrag(
  type:
    | 'dragstart'
    | 'dragover'
    | 'dragenter'
    | 'dragleave'
    | 'drop'
    | 'dragend',
  target: Element,
  init: {
    readonly dataTransfer: ReturnType<typeof dataTransferStub>
    readonly clientX?: number
    readonly clientY?: number
  }
) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    dataTransfer: { value: init.dataTransfer },
    clientX: { value: init.clientX ?? 0 },
    clientY: { value: init.clientY ?? 0 },
  })
  fireEvent(target, event)
  return event
}

describe('WorkspaceTabStrip', () => {
  afterEach(() => resetTestTimers())

  it('does not animate restored tabs and keeps a later tab entering for 160 ms', () => {
    enableTestTimers(['setTimeout'])
    const { view, ...callbacks } = renderStrip({
      isWorkspaceRestored: false,
      tabs: [],
    })
    const withTabs = (tabs: ReadonlyArray<IWorkspaceTabView>) => (
      <WorkspaceTabStrip
        tabs={tabs}
        canSplit={true}
        isWorkspaceRestored={true}
        {...callbacks}
      />
    )
    view.rerender(withTabs(views.slice(0, 2)))
    const entering = () => countOf(view.container, '.workspace-tab--entering')
    assert.strictEqual(entering(), 0)
    view.rerender(withTabs(views))
    assert.strictEqual(entering(), 1)
    view.rerender(withTabs([...views]))
    advanceTimersBy(159)
    assert.strictEqual(entering(), 1)
    advanceTimersBy(1)
    assert.strictEqual(entering(), 0)
  })

  it('renders one tab per view with role tab and aria-selected on the active one', () => {
    const { view } = renderStrip()

    const strip = view.container.querySelector('.workspace-tab-strip')
    assert.ok(strip !== null)
    assert.strictEqual(strip.getAttribute('role'), null)

    const tablist = screen.getByRole('tablist')
    assert.ok(tablist.classList.contains('workspace-tab-strip__tabs'))
    assert.ok(tablist.parentElement === strip, 'the tablist is in the strip')
    assert.strictEqual(tablist.getAttribute('aria-label'), 'Open repositories')
    assert.strictEqual(tablist.getAttribute('aria-orientation'), 'horizontal')

    const tabs = screen.getAllByRole('tab')
    assert.strictEqual(tabs.length, 3)
    assert.deepStrictEqual(
      tabs.map(tab => tab.getAttribute('aria-selected')),
      ['false', 'true', 'false']
    )
    assert.deepStrictEqual(
      tabs.map(tab => tab.getAttribute('data-repository-name')),
      ['desktop', 'api', 'docs']
    )
    assert.deepStrictEqual(
      tabs.map(
        tab => tab.querySelector('.workspace-tab__title')?.textContent ?? null
      ),
      ['desktop', 'api', 'docs']
    )
    assert.ok(tabs[1].classList.contains('workspace-tab--active'))
    assert.ok(tabs[0].classList.contains('workspace-tab--visible'))
    assert.ok(!tabs[2].classList.contains('workspace-tab--visible'))
    // Roving tabindex: only the active tab is in the Tab order.
    assert.deepStrictEqual(
      tabs.map(tab => tab.getAttribute('tabindex')),
      ['-1', '0', '-1']
    )
    // Ahead/behind renders only when there is something to show.
    assert.equal(countOf(tabs[0], '.workspace-tab__ahead-behind'), 0)
    assert.match(
      tabs[2].querySelector('.workspace-tab__ahead-behind')?.textContent ?? '',
      /2.*1/
    )
  })

  it('marks cloning and missing tabs', () => {
    renderStrip({
      tabs: [
        tabView('t1', 'new', { isCloning: true }),
        tabView('t2', 'old', { isMissing: true }),
      ],
    })

    const tabs = screen.getAllByRole('tab')
    assert.ok(tabs[0].classList.contains('workspace-tab--cloning'))
    assert.ok(tabs[1].classList.contains('workspace-tab--missing'))
  })

  it('click activates', () => {
    const { onActivate, onSplit } = renderStrip()

    fireEvent.click(screen.getAllByRole('tab')[2])

    assert.deepStrictEqual(callArgs(onActivate), ['t3'])
    assert.strictEqual(onSplit.mock.callCount(), 0)
  })

  it('Cmd+click splits when canSplit', () => {
    const { onActivate, onSplit } = renderStrip()

    fireEvent.click(screen.getAllByRole('tab')[2], { metaKey: true })

    assert.deepStrictEqual(callArgs(onSplit), ['t3'])
    assert.strictEqual(onActivate.mock.callCount(), 0)
  })

  it('Cmd+click activates when canSplit is false', () => {
    const { onActivate, onSplit } = renderStrip({ canSplit: false })

    fireEvent.click(screen.getAllByRole('tab')[2], { metaKey: true })

    assert.deepStrictEqual(callArgs(onActivate), ['t3'])
    assert.strictEqual(onSplit.mock.callCount(), 0)
  })

  it('the close button closes without activating', () => {
    enableTestTimers(['setTimeout'])
    const { view, onActivate, onClose } = renderStrip()

    const close = view.container.querySelector<HTMLButtonElement>(
      '[aria-label="Close docs"]'
    )
    assert.ok(close !== null)
    assert.ok(close.classList.contains('workspace-tab__close'))
    assert.strictEqual(close.getAttribute('aria-hidden'), 'true')
    assert.strictEqual(close.getAttribute('tabindex'), '-1')

    fireEvent.click(close)

    // The pointer close waits for the 120ms fade (DESIGN 10.4 item 6).
    assert.strictEqual(onClose.mock.callCount(), 0)
    assert.ok(
      screen.getAllByRole('tab')[2].classList.contains('workspace-tab--closing')
    )

    // A second click during the fade does nothing.
    fireEvent.click(close)

    // Exactly 120ms: not a moment earlier.
    advanceTimersBy(119)
    assert.strictEqual(onClose.mock.callCount(), 0)
    advanceTimersBy(1)

    assert.deepStrictEqual(callArgs(onClose), ['t3'])
    assert.strictEqual(onActivate.mock.callCount(), 0)
  })

  it('a pending close is dropped when the tab goes away', () => {
    enableTestTimers(['setTimeout'])
    const onClose = mock.fn((tabId: TabId) => {})
    const props = { ...stripCallbacks(), canSplit: true, onClose }
    const view = render(<WorkspaceTabStrip tabs={views} {...props} />)

    fireEvent.click(
      view.container.querySelector('[aria-label="Close docs"]') as Element
    )
    view.rerender(<WorkspaceTabStrip tabs={views.slice(0, 2)} {...props} />)
    advanceTimersBy(120)

    assert.strictEqual(onClose.mock.callCount(), 0)
  })

  it('the badge shows the changed count and is absent at 0', () => {
    renderStrip()

    const tabs = screen.getAllByRole('tab')
    assert.strictEqual(
      tabs[1].querySelector('.workspace-tab__badge')?.textContent,
      '3'
    )
    assert.equal(countOf(tabs[0], '.workspace-tab__badge'), 0)
    assert.equal(countOf(tabs[2], '.workspace-tab__badge'), 0)
  })

  it('badges update when the views change', () => {
    const callbacks = stripCallbacks()
    const view = render(
      <WorkspaceTabStrip tabs={views} canSplit={true} {...callbacks} />
    )
    const badgeTexts = () =>
      screen
        .getAllByRole('tab')
        .map(
          tab => tab.querySelector('.workspace-tab__badge')?.textContent ?? null
        )

    assert.deepStrictEqual(badgeTexts(), [null, '3', null])

    // The store refreshed the repositories: new counts, same tabs.
    view.rerender(
      <WorkspaceTabStrip
        tabs={[
          { ...views[0], changedFiles: 5 },
          { ...views[1], changedFiles: 0 },
          { ...views[2], changedFiles: 12 },
        ]}
        canSplit={true}
        {...callbacks}
      />
    )

    assert.deepStrictEqual(badgeTexts(), ['5', null, '12'])
  })

  it('Home and End move focus and either Delete key closes immediately', () => {
    const { onClose, onActivate } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    tabs[1].focus()
    fireEvent.keyDown(tabs[1], { key: 'Home' })
    assert.strictEqual(focusedIndex(tabs), 0)
    fireEvent.keyDown(tabs[0], { key: 'End' })
    assert.strictEqual(focusedIndex(tabs), 2)
    fireEvent.keyDown(tabs[2], { key: 'Delete' })
    fireEvent.keyDown(tabs[2], { key: 'Backspace' })
    assert.deepStrictEqual(callArgs(onClose), ['t3', 't3'])
    assert.strictEqual(onActivate.mock.callCount(), 0)
  })

  it('arrow keys move focus between tabs and Enter activates', () => {
    const { onActivate } = renderStrip()
    const tabs = screen.getAllByRole('tab')

    tabs[1].focus()
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' })
    assert.strictEqual(focusedIndex(tabs), 2)

    // Wraps around both ends.
    fireEvent.keyDown(tabs[2], { key: 'ArrowRight' })
    assert.strictEqual(focusedIndex(tabs), 0)
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' })
    assert.strictEqual(focusedIndex(tabs), 2)

    // Moving focus does not activate (manual activation).
    assert.strictEqual(onActivate.mock.callCount(), 0)
    // The focused tab carries the roving tab stop.
    assert.strictEqual(tabs[2].getAttribute('tabindex'), '0')
    assert.strictEqual(tabs[1].getAttribute('tabindex'), '-1')

    fireEvent.keyDown(tabs[2], { key: 'Enter' })
    assert.deepStrictEqual(callArgs(onActivate), ['t3'])

    fireEvent.keyDown(tabs[2], { key: 'ArrowLeft' })
    fireEvent.keyDown(tabs[1], { key: ' ' })
    assert.deepStrictEqual(callArgs(onActivate), ['t3', 't2'])
  })

  it('dragging a tab onto another reorders it', () => {
    const { onReorder, onDragStateChange } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    const dataTransfer = dataTransferStub()

    assert.ok(tabs.every(tab => tab.getAttribute('draggable') === 'true'))

    dispatchDrag('dragstart', tabs[0], { dataTransfer })
    assert.deepStrictEqual(
      dataTransfer.data,
      new Map([[TabDragMimeType, 't1']])
    )
    assert.strictEqual(dataTransfer.effectAllowed, 'move')
    assert.deepStrictEqual(callArgs(onDragStateChange), ['t1'])

    // No layout in jsdom: the index is the one of the tab under the pointer.
    dispatchDrag('dragover', tabs[2], { dataTransfer })
    dispatchDrag('drop', tabs[2], { dataTransfer })
    assert.deepStrictEqual(
      onReorder.mock.calls.map(call => call.arguments),
      [['t1', 2]]
    )

    dispatchDrag('dragend', tabs[0], { dataTransfer })
    assert.deepStrictEqual(callArgs(onDragStateChange), ['t1', null])
    assert.strictEqual(onReorder.mock.callCount(), 1)
  })

  it('dragstart sets only the tab type', () => {
    renderStrip()
    const tabs = screen.getAllByRole('tab')
    const dataTransfer = dataTransferStub()
    const setData = mock.method(dataTransfer, 'setData')

    dispatchDrag('dragstart', tabs[1], { dataTransfer })

    // No text/plain or text/uri-list: Finder, Terminal and editors refuse the
    // drop, so the gesture stays a tab move.
    assert.deepStrictEqual(
      setData.mock.calls.map(call => call.arguments),
      [[TabDragMimeType, 't2']]
    )
    assert.strictEqual(dataTransfer.effectAllowed, 'move')
  })

  it('dragend reports the tab', () => {
    const { onTabDragEnd } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    const dataTransfer = dataTransferStub()

    dispatchDrag('dragstart', tabs[1], { dataTransfer })
    assert.strictEqual(onTabDragEnd.mock.callCount(), 0)

    dispatchDrag('dragend', tabs[1], { dataTransfer })
    assert.deepStrictEqual(callArgs(onTabDragEnd), ['t2'])
  })

  it('dragend reports the tab after a drop at its own slot cleared the drag', () => {
    const { onTabDragEnd, onReorder } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    const dataTransfer = dataTransferStub()

    dispatchDrag('dragstart', tabs[1], { dataTransfer })
    dispatchDrag('dragover', tabs[1], { dataTransfer })
    dispatchDrag('drop', tabs[1], { dataTransfer })
    assert.strictEqual(onReorder.mock.callCount(), 0)

    dispatchDrag('dragend', tabs[1], { dataTransfer })
    assert.deepStrictEqual(callArgs(onTabDragEnd), ['t2'])
  })

  it('right-click opens the context menu for that tab', () => {
    const { onContextMenu, onActivate } = renderStrip()

    const notCancelled = fireEvent.contextMenu(screen.getAllByRole('tab')[1])

    assert.deepStrictEqual(callArgs(onContextMenu), ['t2'])
    assert.strictEqual(notCancelled, false, 'the default menu is prevented')
    assert.strictEqual(onActivate.mock.callCount(), 0)
  })

  it('Cmd+Enter on a focused tab calls onSplit, stops propagation and is default-prevented', t => {
    const { onSplit, onActivate } = renderStrip()
    const tabs = screen.getAllByRole('tab')

    // Mimics CommitMessage.onKeyDown, which listens on window.
    const commit = mock.fn(() => {})
    let reachedWindow = 0
    const onWindowKeyDown = (event: KeyboardEvent) => {
      reachedWindow++
      if (event.defaultPrevented) {
        return
      }
      if (event.metaKey && event.key === 'Enter') {
        commit()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    t.after(() => window.removeEventListener('keydown', onWindowKeyDown))

    tabs[2].focus()
    const notCancelled = fireEvent.keyDown(tabs[2], {
      key: 'Enter',
      metaKey: true,
    })

    assert.deepStrictEqual(callArgs(onSplit), ['t3'])
    assert.strictEqual(onActivate.mock.callCount(), 0)
    assert.strictEqual(notCancelled, false, 'default-prevented')
    assert.strictEqual(reachedWindow, 0, 'propagation stopped')
    assert.strictEqual(commit.mock.callCount(), 0)
  })

  it('Cmd+Enter activates the focused tab when a split is not allowed', () => {
    const { onSplit, onActivate } = renderStrip({ canSplit: false })
    const tabs = screen.getAllByRole('tab')

    tabs[2].focus()
    const notCancelled = fireEvent.keyDown(tabs[2], {
      key: 'Enter',
      metaKey: true,
    })

    assert.deepStrictEqual(callArgs(onActivate), ['t3'])
    assert.strictEqual(onSplit.mock.callCount(), 0)
    assert.strictEqual(notCancelled, false)
  })

  it('Alt+Right moves the focused tab one place right and Alt+Left one left, and nothing at the ends', () => {
    const callbacks = stripCallbacks()
    const view = render(
      <WorkspaceTabStrip tabs={views} canSplit={true} {...callbacks} />
    )
    const { onReorder } = callbacks
    const tabs = screen.getAllByRole('tab')
    const reorders = () => onReorder.mock.calls.map(call => call.arguments)

    tabs[1].focus()
    assert.strictEqual(
      fireEvent.keyDown(tabs[1], { key: 'ArrowRight', altKey: true }),
      false
    )
    assert.deepStrictEqual(reorders(), [['t2', 2]])

    fireEvent.keyDown(tabs[1], { key: 'ArrowLeft', altKey: true })
    assert.deepStrictEqual(reorders(), [
      ['t2', 2],
      ['t2', 0],
    ])

    // Nothing at the ends.
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft', altKey: true })
    fireEvent.keyDown(tabs[2], { key: 'ArrowRight', altKey: true })
    assert.strictEqual(onReorder.mock.callCount(), 2)
    // Alt+arrows do not move the focus.
    assert.strictEqual(focusedIndex(tabs), 1)

    // When the store answers, focus stays on the moved tab.
    tabs[1].focus()
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight', altKey: true })
    view.rerender(
      <WorkspaceTabStrip
        tabs={[views[0], views[2], views[1]]}
        canSplit={true}
        {...callbacks}
      />
    )
    const reordered = screen.getAllByRole('tab')
    assert.deepStrictEqual(
      reordered.map(tab => tab.getAttribute('data-repository-name')),
      ['desktop', 'docs', 'api']
    )
    assert.strictEqual(focusedIndex(reordered), 2)
  })

  it('the drag image is a preview of the pressed tab', () => {
    const { view } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    const preview = () =>
      view.container.querySelector<HTMLElement>(
        '.workspace-tab-strip > .workspace-tab-drag-preview'
      )

    // Always mounted, outside the tablist, hidden from assistive technology.
    assert.ok(preview() !== null)
    assert.strictEqual(preview()?.getAttribute('aria-hidden'), 'true')
    assert.strictEqual(
      countOf(screen.getByRole('tablist'), '.workspace-tab-drag-preview'),
      0
    )

    fireEvent.pointerDown(tabs[1])
    const card = preview()?.querySelector('.workspace-tab-drag-preview__card')
    assert.ok(card !== null && card !== undefined)
    assert.strictEqual(
      card.querySelector('.workspace-tab__title')?.textContent,
      'api'
    )
    assert.strictEqual(
      card.querySelector('.workspace-tab__badge')?.textContent,
      '3'
    )
    assert.equal(countOf(card, '.workspace-tab__close'), 0)

    // Without a pointerdown first, the drag fills the preview itself, before
    // the image is taken.
    const dataTransfer = dataTransferStub()
    const titleAtImage = new Array<string | null | undefined>()
    dataTransfer.setDragImage.mock.mockImplementation((image: Element) => {
      titleAtImage.push(
        image.querySelector('.workspace-tab__title')?.textContent
      )
    })
    dispatchDrag('dragstart', tabs[2], {
      dataTransfer,
      clientX: 30,
      clientY: 12,
    })
    assert.deepStrictEqual(titleAtImage, ['docs'])
    assert.strictEqual(dataTransfer.setDragImage.mock.callCount(), 1)
    const [image, x, y] = dataTransfer.setDragImage.mock.calls[0].arguments
    assert.ok(image === preview(), 'the image is the preview')
    // The pointer's offset in the tab (no layout: the tab is at 0, 0) + 16.
    assert.deepStrictEqual([x, y], [46, 28])
  })
})

describe('WorkspaceTabStrip drag modes', () => {
  let frames = new Map<number, FrameRequestCallback>()
  let nextFrameId = 1
  let originalRequestAnimationFrame: typeof requestAnimationFrame
  let originalCancelAnimationFrame: typeof cancelAnimationFrame

  beforeEach(() => {
    frames = new Map()
    originalRequestAnimationFrame = window.requestAnimationFrame
    originalCancelAnimationFrame = window.cancelAnimationFrame
    const fakeRequest = (cb: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, cb)
      return id
    }
    const fakeCancel = (id: number) => {
      frames.delete(id)
    }
    Object.assign(globalThis, {
      requestAnimationFrame: fakeRequest,
      cancelAnimationFrame: fakeCancel,
    })
    Object.assign(window, {
      requestAnimationFrame: fakeRequest,
      cancelAnimationFrame: fakeCancel,
    })
  })

  afterEach(() => {
    resetTestTimers()
    const restore = {
      requestAnimationFrame: originalRequestAnimationFrame,
      cancelAnimationFrame: originalCancelAnimationFrame,
    }
    Object.assign(globalThis, restore)
    Object.assign(window, restore)
    delete (window as { matchMedia?: unknown }).matchMedia
  })

  /** Runs the animation frames requested so far. */
  function nextFrame() {
    const pending = [...frames.values()]
    frames = new Map()
    act(() => pending.forEach(cb => cb(0)))
  }

  /**
   * Gives the tabs a layout: 220px wide with a 4px gap, the first at 10px in
   * the strip's content (so the slot pitch is 224px).
   */
  function layOut(tabs: ReadonlyArray<HTMLElement>) {
    tabs.forEach((tab, i) => {
      Object.defineProperties(tab, {
        offsetLeft: { configurable: true, value: 10 + i * 224 },
        offsetWidth: { configurable: true, value: 220 },
      })
    })
  }

  /** The x of a pointer over slot `index`. */
  const overSlot = (index: number) => 10 + index * 224 + 100

  const classesOf = (tabs: ReadonlyArray<HTMLElement>, name: string) =>
    tabs.map(tab => tab.classList.contains(`workspace-tab--${name}`))

  const scroller = () => screen.getByRole('tablist')

  /** Starts a drag of `tabs[index]` and lets the first frame pass. */
  function startDrag(tabs: ReadonlyArray<HTMLElement>, index: number) {
    const dataTransfer = dataTransferStub()
    fireEvent.pointerDown(tabs[index])
    dispatchDrag('dragstart', tabs[index], { dataTransfer })
    return dataTransfer
  }

  it('slide mode: tabs shift to open the landing slot, and the reorder clears them', () => {
    assert.strictEqual(typeof window.matchMedia, 'undefined')
    const callbacks = stripCallbacks()
    const view = render(
      <WorkspaceTabStrip tabs={views} canSplit={true} {...callbacks} />
    )
    const tabs = screen.getAllByRole('tab')
    layOut(tabs)

    const dataTransfer = startDrag(tabs, 0)
    assert.strictEqual(scroller().getAttribute('data-drag'), 'slide')
    assert.strictEqual(
      scroller().style.getPropertyValue('--workspace-drag-pitch'),
      '224px'
    )
    // The source is marked one frame later, after the drag image was taken.
    assert.deepStrictEqual(classesOf(tabs, 'dragging'), [false, false, false])
    nextFrame()
    assert.deepStrictEqual(classesOf(tabs, 'dragging'), [true, false, false])

    const over = dispatchDrag('dragover', tabs[2], {
      dataTransfer,
      clientX: overSlot(2),
    })
    assert.strictEqual(over.defaultPrevented, true)
    assert.strictEqual(dataTransfer.dropEffect, 'move')
    assert.deepStrictEqual(classesOf(tabs, 'shift-left'), [false, true, true])
    assert.deepStrictEqual(classesOf(tabs, 'shift-right'), [
      false,
      false,
      false,
    ])
    assert.strictEqual(
      tabs[0].style.getPropertyValue('--workspace-drag-slots'),
      '2'
    )

    dispatchDrag('drop', tabs[2], { dataTransfer, clientX: overSlot(2) })
    assert.deepStrictEqual(
      callbacks.onReorder.mock.calls.map(call => call.arguments),
      [['t1', 2]]
    )

    // dragend before the store answers leaves the slide in place.
    dispatchDrag('dragend', tabs[0], { dataTransfer })
    assert.deepStrictEqual(classesOf(tabs, 'dragging'), [true, false, false])
    assert.deepStrictEqual(classesOf(tabs, 'shift-left'), [false, true, true])
    assert.strictEqual(scroller().getAttribute('data-drag'), 'slide')

    view.rerender(
      <WorkspaceTabStrip
        tabs={[views[1], views[2], views[0]]}
        canSplit={true}
        {...callbacks}
      />
    )
    const reordered = screen.getAllByRole('tab')
    assert.deepStrictEqual(
      reordered.map(tab => tab.getAttribute('data-repository-name')),
      ['api', 'docs', 'desktop']
    )
    for (const name of ['dragging', 'shift-left', 'shift-right']) {
      assert.deepStrictEqual(classesOf(reordered, name), [false, false, false])
    }
    assert.strictEqual(scroller().getAttribute('data-drag'), null)
    assert.strictEqual(
      reordered[2].style.getPropertyValue('--workspace-drag-slots'),
      ''
    )
  })

  it('slide mode: tabs left of the source shift right', () => {
    renderStrip()
    const tabs = screen.getAllByRole('tab')
    layOut(tabs)

    const dataTransfer = startDrag(tabs, 2)
    nextFrame()
    dispatchDrag('dragover', tabs[0], { dataTransfer, clientX: overSlot(0) })

    assert.deepStrictEqual(classesOf(tabs, 'shift-right'), [true, true, false])
    assert.deepStrictEqual(classesOf(tabs, 'shift-left'), [false, false, false])
    assert.strictEqual(
      tabs[2].style.getPropertyValue('--workspace-drag-slots'),
      '-2'
    )

    // Leaving the strip clears the preview: the tabs slide back.
    dispatchDrag('dragleave', scroller(), { dataTransfer })
    assert.deepStrictEqual(classesOf(tabs, 'shift-right'), [
      false,
      false,
      false,
    ])
  })

  it('bar mode under reduced motion: nothing moves and the target shows the bar', () => {
    Object.assign(window, {
      matchMedia: (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
      }),
    })
    renderStrip()
    const tabs = screen.getAllByRole('tab')
    layOut(tabs)

    const dataTransfer = startDrag(tabs, 0)
    nextFrame()
    assert.strictEqual(scroller().getAttribute('data-drag'), 'bar')

    dispatchDrag('dragover', tabs[2], { dataTransfer, clientX: overSlot(2) })
    assert.deepStrictEqual(classesOf(tabs, 'drop-after'), [false, false, true])
    assert.deepStrictEqual(classesOf(tabs, 'drop-before'), [
      false,
      false,
      false,
    ])
    assert.deepStrictEqual(classesOf(tabs, 'shift-left'), [false, false, false])
    assert.strictEqual(
      tabs[0].style.getPropertyValue('--workspace-drag-slots'),
      ''
    )

    dispatchDrag('dragover', tabs[0], { dataTransfer, clientX: overSlot(0) })
    assert.deepStrictEqual(classesOf(tabs, 'drop-after'), [false, false, false])
    assert.deepStrictEqual(classesOf(tabs, 'drop-before'), [
      false,
      false,
      false,
    ])

    // dragend always removes the bar.
    dispatchDrag('dragover', tabs[1], { dataTransfer, clientX: overSlot(1) })
    assert.deepStrictEqual(classesOf(tabs, 'drop-after'), [false, true, false])
    dispatchDrag('dragend', tabs[0], { dataTransfer })
    assert.deepStrictEqual(classesOf(tabs, 'drop-after'), [false, false, false])
  })

  it('a refused reorder slides back 500ms after the drop', () => {
    enableTestTimers(['setTimeout'])
    const { onReorder } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    layOut(tabs)

    const dataTransfer = startDrag(tabs, 0)
    nextFrame()
    dispatchDrag('dragover', tabs[2], { dataTransfer, clientX: overSlot(2) })
    dispatchDrag('drop', tabs[2], { dataTransfer, clientX: overSlot(2) })
    dispatchDrag('dragend', tabs[0], { dataTransfer })
    assert.strictEqual(onReorder.mock.callCount(), 1)

    advanceTimersBy(499)
    assert.deepStrictEqual(classesOf(tabs, 'dragging'), [true, false, false])
    assert.deepStrictEqual(classesOf(tabs, 'shift-left'), [false, true, true])

    advanceTimersBy(1)
    assert.deepStrictEqual(classesOf(tabs, 'dragging'), [false, false, false])
    assert.deepStrictEqual(classesOf(tabs, 'shift-left'), [false, false, false])
    assert.strictEqual(
      tabs[0].style.getPropertyValue('--workspace-drag-slots'),
      ''
    )
    assert.strictEqual(scroller().getAttribute('data-drag'), 'slide')

    advanceTimersBy(160)
    assert.strictEqual(scroller().getAttribute('data-drag'), null)
  })

  it('a drop at the source index clears everything at once', () => {
    const { onReorder } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    layOut(tabs)

    const dataTransfer = startDrag(tabs, 1)
    nextFrame()
    dispatchDrag('dragover', tabs[1], { dataTransfer, clientX: overSlot(1) })
    dispatchDrag('drop', tabs[1], { dataTransfer, clientX: overSlot(1) })

    assert.strictEqual(onReorder.mock.callCount(), 0)
    assert.deepStrictEqual(classesOf(tabs, 'dragging'), [false, false, false])
    assert.strictEqual(scroller().getAttribute('data-drag'), null)
    dispatchDrag('dragend', tabs[1], { dataTransfer })
    assert.strictEqual(scroller().getAttribute('data-drag'), null)
  })

  it('a cancelled drag removes the classes at once and data-drag 160ms later', () => {
    enableTestTimers(['setTimeout'])
    const { onReorder, onDragStateChange } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    layOut(tabs)

    const dataTransfer = startDrag(tabs, 0)
    nextFrame()
    dispatchDrag('dragover', tabs[2], { dataTransfer, clientX: overSlot(2) })
    // Escape: dragend with no drop.
    dispatchDrag('dragend', tabs[0], { dataTransfer })

    assert.strictEqual(onReorder.mock.callCount(), 0)
    assert.deepStrictEqual(callArgs(onDragStateChange), ['t1', null])
    assert.deepStrictEqual(classesOf(tabs, 'dragging'), [false, false, false])
    assert.deepStrictEqual(classesOf(tabs, 'shift-left'), [false, false, false])
    assert.strictEqual(scroller().getAttribute('data-drag'), 'slide')

    advanceTimersBy(159)
    assert.strictEqual(scroller().getAttribute('data-drag'), 'slide')
    advanceTimersBy(1)
    assert.strictEqual(scroller().getAttribute('data-drag'), null)
  })

  it('a drag that did not start in the strip gets no preview and no drop', () => {
    const { onReorder } = renderStrip()
    const tabs = screen.getAllByRole('tab')
    layOut(tabs)
    const dataTransfer = dataTransferStub()
    dataTransfer.setData(TabDragMimeType, 'other-window-tab')

    const over = dispatchDrag('dragover', tabs[2], {
      dataTransfer,
      clientX: overSlot(2),
    })
    dispatchDrag('drop', tabs[2], { dataTransfer, clientX: overSlot(2) })

    assert.strictEqual(over.defaultPrevented, false)
    assert.strictEqual(onReorder.mock.callCount(), 0)
    assert.strictEqual(scroller().getAttribute('data-drag'), null)
  })
})

describe('Workspace', () => {
  afterEach(() => resetTestTimers())

  it('routes the strip to the dispatcher and holds its children in the body', () => {
    enableTestTimers(['setTimeout'])
    const calls = new Array<string>()
    const dispatcher = {
      activateTab: async (tabId: TabId) => {
        calls.push(`activate ${tabId}`)
      },
      splitTab: async (tabId: TabId) => {
        calls.push(`split ${tabId}`)
      },
    } as unknown as Dispatcher
    // App decides what a close button closes (a tab, or the window), so the
    // strip's close goes to it and not to the dispatcher.
    const onCloseTab = (tabId: TabId) => {
      calls.push(`close ${tabId}`)
    }

    const view = render(
      <Workspace
        tabs={views}
        showTabStrip={true}
        canSplit={true}
        paneCount={2}
        dispatcher={dispatcher}
        onTabContextMenu={() => {}}
        onCloseTab={onCloseTab}
        onTabDraggedOut={() => {}}
      >
        <div className="test-child" />
      </Workspace>
    )

    assert.ok(
      view.container.querySelector(
        '.workspace > .workspace-tab-strip + .workspace__body > .test-child'
      ) !== null
    )

    const tabs = screen.getAllByRole('tab')
    fireEvent.click(tabs[0])
    fireEvent.click(tabs[2], { metaKey: true })
    fireEvent.click(
      view.container.querySelector('[aria-label="Close api"]') as Element
    )
    advanceTimersBy(120)

    assert.deepStrictEqual(calls, ['activate t1', 'split t3', 'close t2'])

    view.rerender(
      <Workspace
        tabs={views}
        showTabStrip={false}
        canSplit={true}
        paneCount={2}
        dispatcher={dispatcher}
        onTabContextMenu={() => {}}
        onCloseTab={onCloseTab}
        onTabDraggedOut={() => {}}
      >
        <div className="test-child" />
      </Workspace>
    )
    assert.equal(countOf(view.container, '.workspace-tab-strip'), 0)
    assert.ok(view.container.querySelector('.workspace__body > .test-child'))
  })

  it('routes a tab context menu and keyboard reorders to App and the dispatcher', () => {
    const reorders = new Array<string>()
    const dispatcher = {
      reorderTab: async (tabId: TabId, toIndex: number) => {
        reorders.push(`${tabId} to ${toIndex}`)
      },
    } as unknown as Dispatcher
    const onTabContextMenu = mock.fn((tabId: TabId) => {})

    render(
      <Workspace
        tabs={views}
        showTabStrip={true}
        canSplit={true}
        paneCount={2}
        dispatcher={dispatcher}
        onTabContextMenu={onTabContextMenu}
        onCloseTab={() => {}}
        onTabDraggedOut={() => {}}
      >
        <div />
      </Workspace>
    )

    const tabs = screen.getAllByRole('tab')
    fireEvent.contextMenu(tabs[2])
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight', altKey: true })

    assert.deepStrictEqual(callArgs(onTabContextMenu), ['t3'])
    assert.deepStrictEqual(reorders, ['t1 to 1'])
  })

  it('shows the strip with one tab and hands its close button to App', () => {
    enableTestTimers(['setTimeout'])
    // Closing a tab goes through App: the dispatcher is not asked, which is
    // what closes a window's only tab instead of the store ignoring it.
    const dispatcher = {} as unknown as Dispatcher
    const onCloseTab = mock.fn((tabId: TabId) => {})
    const onlyTab = views.slice(0, 1)

    const view = render(
      <Workspace
        tabs={onlyTab}
        showTabStrip={true}
        canSplit={true}
        paneCount={1}
        dispatcher={dispatcher}
        onTabContextMenu={() => {}}
        onCloseTab={onCloseTab}
        onTabDraggedOut={() => {}}
      >
        <div className="test-child" />
      </Workspace>
    )

    assert.strictEqual(screen.getAllByRole('tab').length, 1)
    assert.ok(
      view.container.querySelector(
        '.workspace > .workspace-tab-strip + .workspace__body > .test-child'
      ) !== null
    )

    fireEvent.click(
      view.container.querySelector('[aria-label="Close desktop"]') as Element
    )
    advanceTimersBy(120)

    assert.deepStrictEqual(callArgs(onCloseTab), ['t1'])
  })
})
