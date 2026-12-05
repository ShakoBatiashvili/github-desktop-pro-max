import assert from 'node:assert'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import * as React from 'react'
import { act } from 'react-dom/test-utils'

import { PaneArea } from '../../../src/ui/workspace/pane-area'
import { Pane } from '../../../src/ui/workspace/pane'
import { PaneDivider } from '../../../src/ui/workspace/pane-divider'
import { Workspace } from '../../../src/ui/workspace/workspace'
import { Dispatcher } from '../../../src/ui/dispatcher'
import {
  KeyboardResizeStepPx,
  dividerOffsetsPx,
  pixelsToFractions,
  resizeAtDivider,
} from '../../../src/ui/workspace/pane-resize'
import {
  MinPaneWidth,
  computePaneLayout,
} from '../../../src/lib/workspace/pane-layout'
import {
  IWorkspacePane,
  IWorkspaceState,
  PaneId,
} from '../../../src/lib/workspace/workspace-state'
import { fireEvent, render } from '../../helpers/ui/render'

const names: Record<string, string> = {
  p1: 'desktop',
  p2: 'api',
  p3: 'docs',
}

function workspaceOf(
  paneWidths: ReadonlyArray<number>,
  activePaneId: PaneId = 'p1'
): IWorkspaceState {
  const panes = paneWidths.map((_, i) => ({
    id: `p${i + 1}`,
    tabId: `t${i + 1}`,
  }))
  return {
    tabs: panes.map((pane, i) => ({ id: pane.tabId, repositoryId: i + 1 })),
    panes,
    activePaneId,
    paneWidths,
  }
}

const third = 1 / 3

function renderPane(pane: IWorkspacePane, widthPx: number, isActive: boolean) {
  return (
    <Pane
      key={pane.id}
      paneId={pane.id}
      repositoryName={names[pane.id]}
      isActive={isActive}
      widthPx={widthPx}
      header={<div className="test-header">{names[pane.id]}</div>}
      onFocus={() => {}}
    >
      <div className="test-body">{names[pane.id]}</div>
    </Pane>
  )
}

function renderArea(
  workspace: IWorkspaceState,
  containerWidth: number,
  props: Partial<React.ComponentProps<typeof PaneArea>> = {}
) {
  const onResize = mock.fn((fractions: ReadonlyArray<number>) => {})
  const onActivePaneHidden = mock.fn((paneId: PaneId) => {})
  const onDividerContextMenu = mock.fn(
    (index: number, widthsPx: ReadonlyArray<number>) => {}
  )
  const view = render(
    <PaneArea
      workspace={workspace}
      containerWidth={containerWidth}
      renderPane={renderPane}
      onResize={onResize}
      onActivePaneHidden={onActivePaneHidden}
      onDividerContextMenu={onDividerContextMenu}
      {...props}
    />
  )
  const panes = () =>
    Array.from(view.container.querySelectorAll<HTMLElement>('.workspace-pane'))
  const dividers = () =>
    Array.from(
      view.container.querySelectorAll<HTMLElement>('.workspace-pane-divider')
    )
  return {
    view,
    panes,
    dividers,
    onResize,
    onActivePaneHidden,
    onDividerContextMenu,
  }
}

const widthOf = (element: HTMLElement) => element.style.width

describe('PaneArea', () => {
  it('renders every pane at 1600px with widths from computePaneLayout', () => {
    const workspace = workspaceOf([0.5, 0.25, 0.25])
    const { view, panes } = renderArea(workspace, 1600)

    const area = view.container.querySelector('.workspace-pane-area')
    assert.ok(area !== null)

    const expected = computePaneLayout(1600, workspace.paneWidths).widthsPx
    assert.strictEqual(expected.length, 3)
    assert.deepStrictEqual(
      panes().map(widthOf),
      expected.map(w => `${w}px`)
    )
    assert.deepStrictEqual(
      panes().map(p => p.getAttribute('data-pane-id')),
      ['p1', 'p2', 'p3']
    )
    assert.ok(panes()[0].classList.contains('workspace-pane--active'))
    assert.ok(panes()[1].classList.contains('workspace-pane--inactive'))
    // The pane body is its own container inside the pane (10.4 item 8).
    assert.ok(
      panes()[0].querySelector('.workspace-pane__body > .test-body') !== null
    )
  })

  it('renders two of three panes at 1000px', () => {
    const workspace = workspaceOf([third, third, third])
    const { panes, dividers, onActivePaneHidden } = renderArea(workspace, 1000)

    assert.deepStrictEqual(
      panes().map(p => p.getAttribute('data-pane-id')),
      ['p1', 'p2']
    )
    assert.deepStrictEqual(panes().map(widthOf), ['500px', '500px'])
    assert.strictEqual(dividers().length, 1)
    assert.strictEqual(onActivePaneHidden.mock.callCount(), 0)
  })

  it('calls onActivePaneHidden with the rightmost visible pane when the active pane is hidden', () => {
    const workspace = workspaceOf([third, third, third], 'p3')
    const { view, onActivePaneHidden } = renderArea(workspace, 1000)

    assert.deepStrictEqual(
      onActivePaneHidden.mock.calls.map(call => call.arguments[0]),
      ['p2']
    )

    // Re-rendering before the store answers does not report it again.
    view.rerender(
      <PaneArea
        workspace={{ ...workspace }}
        containerWidth={1000}
        renderPane={renderPane}
        onResize={() => {}}
        onActivePaneHidden={onActivePaneHidden}
        onDividerContextMenu={() => {}}
      />
    )
    assert.strictEqual(onActivePaneHidden.mock.callCount(), 1)
  })

  it('renders n-1 dividers at the pane edges', () => {
    const workspace = workspaceOf([third, third, third])
    const { panes, dividers } = renderArea(workspace, 1600)

    const widths = computePaneLayout(1600, workspace.paneWidths).widthsPx
    const offsets = dividerOffsetsPx(widths)

    assert.strictEqual(panes().length, 3)
    assert.strictEqual(dividers().length, 2)
    assert.deepStrictEqual(
      dividers().map(d => d.style.left),
      offsets.map(o => `${Math.round(o)}px`)
    )
    for (const divider of dividers()) {
      assert.strictEqual(divider.getAttribute('role'), 'separator')
      assert.strictEqual(divider.getAttribute('aria-orientation'), 'vertical')
      assert.strictEqual(divider.getAttribute('tabindex'), '0')
    }
    // Panes and dividers are interleaved, so Tab order follows the screen.
    const area = panes()[0].parentElement as HTMLElement
    assert.deepStrictEqual(
      Array.from(area.children).map(child =>
        child.classList.contains('workspace-pane') ? 'pane' : 'divider'
      ),
      ['pane', 'divider', 'pane', 'divider', 'pane']
    )
  })

  it('ArrowRight on a divider resizes by KeyboardResizeStepPx', () => {
    const workspace = workspaceOf([third, third, third])
    const { dividers, onResize } = renderArea(workspace, 1600)
    const widths = computePaneLayout(1600, workspace.paneWidths).widthsPx

    fireEvent.keyDown(dividers()[0], { key: 'ArrowRight' })

    assert.strictEqual(onResize.mock.callCount(), 1)
    assert.deepStrictEqual(
      onResize.mock.calls[0].arguments[0],
      pixelsToFractions(
        resizeAtDivider(widths, 0, KeyboardResizeStepPx, MinPaneWidth),
        workspace.paneWidths
      )
    )

    fireEvent.keyDown(dividers()[1], { key: 'ArrowLeft' })
    assert.strictEqual(onResize.mock.callCount(), 2)
  })

  it('a mouse drag previews and resizes once on release', () => {
    const workspace = workspaceOf([0.5, 0.5])
    const { panes, dividers, onResize } = renderArea(workspace, 1200)

    assert.deepStrictEqual(panes().map(widthOf), ['600px', '600px'])

    fireEvent.mouseDown(dividers()[0], { clientX: 600, button: 0 })
    fireEvent.mouseMove(document, { clientX: 650 })
    assert.deepStrictEqual(panes().map(widthOf), ['650px', '550px'])

    fireEvent.mouseMove(document, { clientX: 700 })
    assert.deepStrictEqual(panes().map(widthOf), ['700px', '500px'])
    // The store is not written while the mouse moves.
    assert.strictEqual(onResize.mock.callCount(), 0)

    fireEvent.mouseUp(document, { clientX: 700 })

    assert.strictEqual(onResize.mock.callCount(), 1)
    assert.deepStrictEqual(
      onResize.mock.calls[0].arguments[0],
      pixelsToFractions([700, 500], workspace.paneWidths)
    )
    // The released widths stay until the store answers.
    assert.deepStrictEqual(panes().map(widthOf), ['700px', '500px'])

    // Moving the mouse after the release does nothing.
    fireEvent.mouseMove(document, { clientX: 900 })
    assert.deepStrictEqual(panes().map(widthOf), ['700px', '500px'])
    assert.strictEqual(onResize.mock.callCount(), 1)
  })

  it('a drag stops at the 480px minimum', () => {
    const workspace = workspaceOf([0.5, 0.5])
    const { panes, dividers, onResize } = renderArea(workspace, 1200)

    fireEvent.mouseDown(dividers()[0], { clientX: 600, button: 0 })
    fireEvent.mouseMove(document, { clientX: 1100 })
    assert.deepStrictEqual(panes().map(widthOf), ['720px', '480px'])

    fireEvent.mouseUp(document, { clientX: 1100 })
    assert.strictEqual(onResize.mock.callCount(), 1)
    const [left, right] = onResize.mock.calls[0].arguments[0]
    assert.ok(Math.abs(left - 0.6) < 1e-9, `left ${left}`)
    assert.ok(Math.abs(right - 0.4) < 1e-9, `right ${right}`)
  })

  it('a keyboard step at the 480px minimum writes nothing', () => {
    // [480, 720]: the left pane is already at the minimum.
    const { panes, dividers, onResize } = renderArea(
      workspaceOf([0.4, 0.6]),
      1200
    )
    assert.deepStrictEqual(panes().map(widthOf), ['480px', '720px'])

    fireEvent.keyDown(dividers()[0], { key: 'ArrowLeft' })

    assert.strictEqual(onResize.mock.callCount(), 0)
    assert.deepStrictEqual(panes().map(widthOf), ['480px', '720px'])
  })

  it('a divider unmounted in the middle of a drag drops its document listeners', t => {
    const onDrag = mock.fn((index: number, deltaPx: number) => {})
    const onDragEnd = mock.fn(() => {})
    const view = render(
      <PaneDivider
        index={0}
        offsetPx={600}
        leftFraction={0.5}
        onDrag={onDrag}
        onDragEnd={onDragEnd}
        onKeyboardResize={() => {}}
        onContextMenu={() => {}}
      />
    )

    // Spies installed after the render, so React's own document listeners
    // are not among the calls.
    const added = t.mock.method(document, 'addEventListener')
    const removed = t.mock.method(document, 'removeEventListener')
    const dragListeners = () =>
      added.mock.calls
        .map(call => call.arguments)
        .filter(([type]) => type === 'mousemove' || type === 'mouseup')

    fireEvent.mouseDown(
      view.container.querySelector('.workspace-pane-divider') as Element,
      { clientX: 600, button: 0 }
    )
    assert.deepStrictEqual(
      dragListeners().map(([type]) => type),
      ['mousemove', 'mouseup']
    )

    view.unmount()

    for (const [type, listener] of dragListeners()) {
      assert.ok(
        removed.mock.calls.some(
          call => call.arguments[0] === type && call.arguments[1] === listener
        ),
        `the ${type} listener was removed`
      )
    }

    fireEvent.mouseMove(document, { clientX: 700 })
    fireEvent.mouseUp(document, { clientX: 700 })
    assert.strictEqual(onDrag.mock.callCount(), 0)
    assert.strictEqual(onDragEnd.mock.callCount(), 0)
  })

  it('every pane root carries data-repository-name', () => {
    const { panes } = renderArea(workspaceOf([third, third, third]), 1600)

    assert.deepStrictEqual(
      panes().map(p => p.getAttribute('data-repository-name')),
      ['desktop', 'api', 'docs']
    )
  })

  it("the divider's aria-valuenow is the left pane's share of its two neighbours", () => {
    // [1000, 500, 500]: the same 2:1:1 proportions as 800, 400, 400, which
    // computePaneLayout cannot produce because 400 is below MinPaneWidth.
    const workspace = workspaceOf([0.5, 0.25, 0.25])
    const { dividers } = renderArea(workspace, 2000)

    assert.deepStrictEqual(
      computePaneLayout(2000, workspace.paneWidths).widthsPx,
      [1000, 500, 500]
    )
    assert.deepStrictEqual(
      dividers().map(d => d.getAttribute('aria-valuenow')),
      ['67', '50']
    )
  })

  it('right-clicking a divider reports its index and the visible widths', () => {
    const workspace = workspaceOf([0.5, 0.25, 0.25])
    const { dividers, onDividerContextMenu } = renderArea(workspace, 2000)

    fireEvent.contextMenu(dividers()[1])

    assert.strictEqual(onDividerContextMenu.mock.callCount(), 1)
    assert.deepStrictEqual(onDividerContextMenu.mock.calls[0].arguments, [
      1,
      [1000, 500, 500],
    ])
  })
})

describe('Workspace measuring the pane area', () => {
  class StubResizeObserver {
    public static instances: Array<StubResizeObserver> = []
    public readonly observed = new Array<Element>()
    public disconnects = 0

    public constructor(private readonly callback: ResizeObserverCallback) {
      StubResizeObserver.instances.push(this)
    }

    public observe(target: Element) {
      this.observed.push(target)
    }

    public unobserve() {}

    public disconnect() {
      this.disconnects++
    }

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

  let originalGlobal: typeof ResizeObserver | undefined
  let originalWindow: typeof ResizeObserver | undefined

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

  /**
   * A Workspace whose body is the pane area at the width the Workspace
   * measured (as App renders it with two panes or more).
   */
  function renderMeasured(
    workspace: IWorkspaceState,
    onActivePaneHidden: (paneId: PaneId) => void = () => {}
  ) {
    return render(
      <Workspace
        tabs={[]}
        showTabStrip={false}
        canSplit={true}
        paneCount={workspace.panes.length}
        dispatcher={{} as Dispatcher}
        onTabContextMenu={() => {}}
        onCloseTab={() => {}}
        onTabDraggedOut={() => {}}
      >
        {containerWidth => (
          <PaneArea
            workspace={workspace}
            containerWidth={containerWidth}
            renderPane={renderPane}
            onResize={() => {}}
            onActivePaneHidden={onActivePaneHidden}
            onDividerContextMenu={() => {}}
          />
        )}
      </Workspace>
    )
  }

  it('does not render panes or report a hidden active pane before the first measurement', () => {
    const onActivePaneHidden = mock.fn((paneId: PaneId) => {})
    const view = renderMeasured(
      workspaceOf([third, third, third], 'p3'),
      onActivePaneHidden
    )

    assert.ok(view.container.querySelector('.workspace-pane-area') !== null)
    assert.equal(view.container.querySelectorAll('.workspace-pane').length, 0)
    assert.strictEqual(onActivePaneHidden.mock.callCount(), 0)

    // One observer, on the workspace body that holds the pane area.
    assert.strictEqual(StubResizeObserver.instances.length, 1)
    const [observer] = StubResizeObserver.instances
    assert.ok(observer !== undefined)
    assert.ok(
      observer.observed.includes(
        view.container.querySelector('.workspace__body') as Element
      )
    )

    // A zero width is not a measurement either.
    observer.resize(0)
    assert.equal(view.container.querySelectorAll('.workspace-pane').length, 0)
    assert.strictEqual(onActivePaneHidden.mock.callCount(), 0)

    observer.resize(1000)
    assert.strictEqual(
      view.container.querySelectorAll('.workspace-pane').length,
      2
    )
    assert.deepStrictEqual(
      onActivePaneHidden.mock.calls.map(call => call.arguments[0]),
      ['p2']
    )
  })

  it('disconnects its ResizeObserver when it unmounts', () => {
    const view = renderMeasured(workspaceOf([0.5, 0.5]))
    const [observer] = StubResizeObserver.instances
    observer.resize(1200)
    assert.equal(view.container.querySelectorAll('.workspace-pane').length, 2)

    const before = observer.disconnects
    view.unmount()

    assert.ok(observer.disconnects > before, 'disconnected on unmount')
  })
})
