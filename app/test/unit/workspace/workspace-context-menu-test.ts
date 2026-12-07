import { describe, it, mock } from 'node:test'
import assert from 'node:assert'
import { IMenuItem } from '../../../src/lib/menu-item'
import {
  DividerMenuStepPx,
  buildDividerContextMenu,
  buildTabContextMenu,
  resizeForDividerMenu,
} from '../../../src/ui/workspace/workspace-context-menu'
import { IWorkspaceTabView } from '../../../src/ui/workspace/workspace-view'
import { MinPaneWidth } from '../../../src/lib/workspace/pane-layout'

function tabView(
  overrides: Partial<IWorkspaceTabView> = {}
): IWorkspaceTabView {
  return {
    tabId: 't1',
    repositoryId: 1,
    title: 'desktop',
    name: 'desktop',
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

function tabActions() {
  return {
    openInNewWindow: mock.fn(() => {}),
    moveToNewWindow: mock.fn(() => {}),
    moveToWindow: mock.fn((windowId: number) => {}),
    moveLeft: mock.fn(() => {}),
    moveRight: mock.fn(() => {}),
    close: mock.fn(() => {}),
  }
}

/** The other windows "Move to Window" offers, as `moveTargetLabels` lists them. */
const twoTargets = [
  { windowId: 4, label: 'Window 1: repo-b' },
  { windowId: 7, label: 'Window 2: repo-a and 2 more' },
]

const noTargets: ReadonlyArray<{
  readonly windowId: number
  readonly label: string
}> = []

function dividerActions() {
  return {
    makeEqual: mock.fn(() => {}),
    leftTwoThirds: mock.fn(() => {}),
    rightTwoThirds: mock.fn(() => {}),
    widenLeft: mock.fn(() => {}),
    widenRight: mock.fn(() => {}),
  }
}

/** Labels, with `---` for a separator. */
const labelsOf = (items: ReadonlyArray<IMenuItem>) =>
  items.map(item => (item.type === 'separator' ? '---' : item.label))

const byLabel = (items: ReadonlyArray<IMenuItem>, label: string) => {
  const item = items.find(i => i.label === label)
  assert.ok(item !== undefined, `no item ${label}`)
  return item
}

const isEnabled = (items: ReadonlyArray<IMenuItem>, label: string) =>
  byLabel(items, label).enabled !== false

describe('buildTabContextMenu', () => {
  it('has Open in New Window and Close Tab', () => {
    const items = buildTabContextMenu(tabView(), 1, 3, noTargets, tabActions())

    assert.deepStrictEqual(labelsOf(items), [
      'Open in New Window',
      'Move to New Window',
      'Move to Window',
      '---',
      'Move Tab Left',
      'Move Tab Right',
      '---',
      'Close Tab',
    ])
    assert.strictEqual(isEnabled(items, 'Open in New Window'), true)
    assert.strictEqual(isEnabled(items, 'Close Tab'), true)
  })

  it('lists Open in New Window, Move to New Window, Move to Window and Close Tab', () => {
    const items = buildTabContextMenu(tabView(), 1, 3, twoTargets, tabActions())

    assert.deepStrictEqual(labelsOf(items), [
      'Open in New Window',
      'Move to New Window',
      'Move to Window',
      '---',
      'Move Tab Left',
      'Move Tab Right',
      '---',
      'Close Tab',
    ])
    assert.deepStrictEqual(
      items.map(item => item.type === 'separator'),
      [false, false, false, true, false, false, true, false]
    )

    // Every item is enabled here, and none is bound to an application menu id.
    for (const item of items) {
      assert.ok(!('id' in item), 'no menu id')
      if (item.type !== 'separator') {
        assert.strictEqual(item.enabled, true, `${item.label} is enabled`)
      }
    }
    // Only Move to Window opens a submenu.
    assert.deepStrictEqual(
      items.filter(item => item.submenu !== undefined).map(i => i.label),
      ['Move to Window']
    )
  })

  it('Open in New Window is disabled for cloning and missing repositories', () => {
    for (const view of [
      tabView({ isCloning: true }),
      tabView({ isMissing: true }),
    ]) {
      const items = buildTabContextMenu(view, 0, 2, noTargets, tabActions())
      assert.strictEqual(isEnabled(items, 'Open in New Window'), false)
      assert.strictEqual(isEnabled(items, 'Close Tab'), true)
    }
  })

  it('the move items are disabled for cloning and missing repositories', () => {
    for (const view of [
      tabView({ isCloning: true }),
      tabView({ isMissing: true }),
    ]) {
      const items = buildTabContextMenu(view, 1, 3, twoTargets, tabActions())
      assert.strictEqual(isEnabled(items, 'Open in New Window'), false)
      assert.strictEqual(isEnabled(items, 'Move to New Window'), false)
      assert.strictEqual(isEnabled(items, 'Move to Window'), false)
      // The tab can still be reordered and closed.
      assert.strictEqual(isEnabled(items, 'Move Tab Left'), true)
      assert.strictEqual(isEnabled(items, 'Close Tab'), true)
    }
  })

  it('Move to New Window needs two tabs', () => {
    const only = buildTabContextMenu(tabView(), 0, 1, twoTargets, tabActions())
    assert.strictEqual(isEnabled(only, 'Move to New Window'), false)
    // The only tab may still go into an open window (Decision 5).
    assert.strictEqual(isEnabled(only, 'Move to Window'), true)

    const two = buildTabContextMenu(tabView(), 0, 2, twoTargets, tabActions())
    assert.strictEqual(isEnabled(two, 'Move to New Window'), true)
  })

  it('Move to Window lists the other windows and calls back with the window id', () => {
    const actions = tabActions()
    const items = buildTabContextMenu(tabView(), 1, 3, twoTargets, actions)

    const submenu = byLabel(items, 'Move to Window').submenu
    assert.ok(submenu !== undefined, 'a submenu')
    assert.deepStrictEqual(
      submenu.map(item => item.label),
      ['Window 1: repo-b', 'Window 2: repo-a and 2 more']
    )
    assert.ok(submenu.every(item => item.enabled !== false))

    submenu[1].action?.()

    assert.deepStrictEqual(
      actions.moveToWindow.mock.calls.map(call => call.arguments),
      [[7]]
    )
    assert.strictEqual(actions.moveToNewWindow.mock.callCount(), 0)
  })

  it('Move to Window is disabled when no other window is open', () => {
    const items = buildTabContextMenu(tabView(), 1, 3, noTargets, tabActions())

    assert.strictEqual(isEnabled(items, 'Move to Window'), false)
    assert.strictEqual(byLabel(items, 'Move to Window').submenu, undefined)
    // A new window does not need another one.
    assert.strictEqual(isEnabled(items, 'Move to New Window'), true)
  })

  it('Close Tab is disabled for the only tab', () => {
    const items = buildTabContextMenu(tabView(), 0, 1, noTargets, tabActions())
    assert.strictEqual(isEnabled(items, 'Close Tab'), false)
    assert.strictEqual(isEnabled(items, 'Move Tab Left'), false)
    assert.strictEqual(isEnabled(items, 'Move Tab Right'), false)
  })

  it('Move Tab Left is disabled on the first tab and Move Tab Right on the last', () => {
    const first = buildTabContextMenu(tabView(), 0, 3, noTargets, tabActions())
    assert.strictEqual(isEnabled(first, 'Move Tab Left'), false)
    assert.strictEqual(isEnabled(first, 'Move Tab Right'), true)

    const middle = buildTabContextMenu(tabView(), 1, 3, noTargets, tabActions())
    assert.strictEqual(isEnabled(middle, 'Move Tab Left'), true)
    assert.strictEqual(isEnabled(middle, 'Move Tab Right'), true)

    const last = buildTabContextMenu(tabView(), 2, 3, noTargets, tabActions())
    assert.strictEqual(isEnabled(last, 'Move Tab Left'), true)
    assert.strictEqual(isEnabled(last, 'Move Tab Right'), false)
  })

  it('actions call the callbacks', () => {
    const actions = tabActions()
    const items = buildTabContextMenu(tabView(), 1, 3, twoTargets, actions)

    byLabel(items, 'Open in New Window').action?.()
    byLabel(items, 'Move to New Window').action?.()
    byLabel(items, 'Move Tab Left').action?.()
    byLabel(items, 'Move Tab Right').action?.()
    byLabel(items, 'Close Tab').action?.()

    assert.strictEqual(actions.openInNewWindow.mock.callCount(), 1)
    assert.strictEqual(actions.moveToNewWindow.mock.callCount(), 1)
    assert.strictEqual(actions.moveToWindow.mock.callCount(), 0)
    assert.strictEqual(actions.moveLeft.mock.callCount(), 1)
    assert.strictEqual(actions.moveRight.mock.callCount(), 1)
    assert.strictEqual(actions.close.mock.callCount(), 1)
  })
})

describe('buildDividerContextMenu', () => {
  it('the divider menu lists six items with a separator after the third', () => {
    const items = buildDividerContextMenu([720, 720], 0, dividerActions())

    assert.deepStrictEqual(labelsOf(items), [
      'Make Panes Equal Width',
      'Make Left Pane Two Thirds',
      'Make Right Pane Two Thirds',
      '---',
      'Widen Left Pane',
      'Widen Right Pane',
    ])

    const actions = dividerActions()
    const all = buildDividerContextMenu([1000, 1000], 0, actions)
    for (const item of all) {
      item.action?.()
    }
    assert.strictEqual(actions.makeEqual.mock.callCount(), 1)
    assert.strictEqual(actions.leftTwoThirds.mock.callCount(), 1)
    assert.strictEqual(actions.rightTwoThirds.mock.callCount(), 1)
    assert.strictEqual(actions.widenLeft.mock.callCount(), 1)
    assert.strictEqual(actions.widenRight.mock.callCount(), 1)
  })

  it('Make Panes Equal Width is enabled only when the visible widths differ by more than 1px', () => {
    const label = 'Make Panes Equal Width'
    const enabled = (widths: ReadonlyArray<number>, index = 0) =>
      isEnabled(buildDividerContextMenu(widths, index, dividerActions()), label)

    // computePaneLayout gives the odd pixel to the left pane.
    assert.strictEqual(enabled([720, 719]), false)
    assert.strictEqual(enabled([640, 640]), false)
    assert.strictEqual(enabled([722, 720]), true)
    // Every visible pane counts, not only the two neighbours.
    assert.strictEqual(enabled([480, 480, 600], 0), true)
    assert.strictEqual(enabled([480, 481, 480], 1), false)
  })

  it('the two-thirds items need the two neighbours to total at least 1440', () => {
    const enabled = (widths: ReadonlyArray<number>, index: number) => {
      const items = buildDividerContextMenu(widths, index, dividerActions())
      return [
        isEnabled(items, 'Make Left Pane Two Thirds'),
        isEnabled(items, 'Make Right Pane Two Thirds'),
      ]
    }

    assert.deepStrictEqual(enabled([720, 720], 0), [true, true])
    assert.deepStrictEqual(enabled([720, 719], 0), [false, false])
    // Three panes at 1440px: each pair totals 960.
    assert.deepStrictEqual(enabled([480, 480, 480], 0), [false, false])
    assert.deepStrictEqual(enabled([480, 480, 480], 1), [false, false])
    assert.deepStrictEqual(enabled([600, 1000, 440], 0), [true, true])
    assert.deepStrictEqual(enabled([600, 1000, 440], 1), [true, true])
  })

  it('Widen Left Pane needs the right neighbour above 480 and Widen Right Pane the left', () => {
    const enabled = (widths: ReadonlyArray<number>, index = 0) => {
      const items = buildDividerContextMenu(widths, index, dividerActions())
      return [
        isEnabled(items, 'Widen Left Pane'),
        isEnabled(items, 'Widen Right Pane'),
      ]
    }

    assert.deepStrictEqual(enabled([960, 480]), [false, true])
    assert.deepStrictEqual(enabled([480, 960]), [true, false])
    assert.deepStrictEqual(enabled([481, 481]), [true, true])
    assert.deepStrictEqual(enabled([480, 480]), [false, false])
    // The divider between panes 2 and 3 looks at those two.
    assert.deepStrictEqual(enabled([480, 700, 480], 1), [false, true])
  })
})

describe('resizeForDividerMenu', () => {
  it('moves only the two neighbours in 64px steps and to two thirds', () => {
    assert.strictEqual(DividerMenuStepPx, 64)

    assert.deepStrictEqual(
      resizeForDividerMenu([700, 740], 0, 'widen-left'),
      [764, 676]
    )
    assert.deepStrictEqual(
      resizeForDividerMenu([700, 740], 0, 'widen-right'),
      [636, 804]
    )
    // Until the other neighbour is at 480.
    assert.deepStrictEqual(resizeForDividerMenu([700, 520], 0, 'widen-left'), [
      740,
      MinPaneWidth,
    ])
    assert.deepStrictEqual(
      resizeForDividerMenu([500, 800, 640], 1, 'widen-right'),
      [500, 736, 704]
    )

    // T = 1440: L = 960 and R = 480, or the other way round.
    assert.deepStrictEqual(
      resizeForDividerMenu([720, 720], 0, 'left-two-thirds'),
      [960, 480]
    )
    assert.deepStrictEqual(
      resizeForDividerMenu([720, 720], 0, 'right-two-thirds'),
      [480, 960]
    )
    // T = 1601: round(2T / 3) = 1067.
    assert.deepStrictEqual(
      resizeForDividerMenu([480, 800, 801], 1, 'left-two-thirds'),
      [480, 1067, 534]
    )
    assert.deepStrictEqual(
      resizeForDividerMenu([480, 800, 801], 1, 'right-two-thirds'),
      [480, 534, 1067]
    )
  })

  it('makes every visible pane equal', () => {
    const equal = resizeForDividerMenu([1000, 500, 500], 1, 'equal')
    assert.strictEqual(equal.length, 3)
    for (const width of equal) {
      assert.ok(Math.abs(width - 2000 / 3) < 1e-9, `${width}`)
    }
  })
})
