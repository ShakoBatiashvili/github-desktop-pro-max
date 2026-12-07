import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  IWorkspaceState,
  PaneId,
  TabId,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import {
  activeTabId,
  cycleTabId,
  nextHiddenTabId,
  paneIdForTab,
  tabIdForRepository,
  tabIdForShortcutIndex,
} from '../../../src/lib/workspace/workspace-selectors'
import { assertInvariants } from '../../helpers/workspace-invariants'

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }
  return value
}

/**
 * Builds a frozen state from tab ids (repository ids are 1, 2, 3, ... in strip
 * order), `[paneId, tabId]` pairs, the active pane (default: the first) and
 * equal widths.
 */
function ws(
  tabIds: ReadonlyArray<TabId>,
  panes: ReadonlyArray<readonly [PaneId, TabId]>,
  active?: PaneId
): IWorkspaceState {
  const s: IWorkspaceState = {
    tabs: tabIds.map((id, i) => ({ id, repositoryId: i + 1 })),
    panes: panes.map(([id, tabId]) => ({ id, tabId })),
    activePaneId: active ?? panes[0]?.[0] ?? null,
    paneWidths: panes.map(() => 1 / panes.length),
  }
  assertInvariants(s)
  return deepFreeze(s)
}

describe('activeTabId', () => {
  it("activeTabId is the active pane's tab and null when empty", () => {
    const s = ws(
      ['a', 'b', 'c'],
      [
        ['p1', 'c'],
        ['p2', 'a'],
      ],
      'p2'
    )

    assert.strictEqual(activeTabId(s), 'a')
    assert.strictEqual(activeTabId({ ...s, activePaneId: 'p1' }), 'c')
    assert.strictEqual(activeTabId(emptyWorkspace), null)
  })

  it('is null when the active pane is not a pane of the state', () => {
    const s = ws(['a'], [['p1', 'a']])
    assert.strictEqual(activeTabId({ ...s, activePaneId: 'nope' }), null)
    assert.strictEqual(activeTabId({ ...s, activePaneId: null }), null)
  })
})

describe('tabIdForRepository and paneIdForTab', () => {
  const s = ws(
    ['a', 'b', 'c'],
    [
      ['p1', 'c'],
      ['p2', 'a'],
    ]
  )

  it('find the tab of a repository and the pane that shows a tab', () => {
    assert.strictEqual(tabIdForRepository(s, 1), 'a')
    assert.strictEqual(tabIdForRepository(s, 3), 'c')
    assert.strictEqual(paneIdForTab(s, 'c'), 'p1')
    assert.strictEqual(paneIdForTab(s, 'a'), 'p2')
  })

  it('tabIdForRepository and paneIdForTab return null for unknown ids', () => {
    assert.strictEqual(tabIdForRepository(s, 99), null)
    assert.strictEqual(tabIdForRepository(emptyWorkspace, 1), null)
    assert.strictEqual(paneIdForTab(s, 'unknown'), null)
    assert.strictEqual(paneIdForTab(emptyWorkspace, 'a'), null)
  })

  it('paneIdForTab is null for a tab that no pane shows', () => {
    assert.strictEqual(paneIdForTab(s, 'b'), null)
  })
})

describe('nextHiddenTabId', () => {
  const tabs = ['a', 'b', 'c', 'd']

  it('nextHiddenTabId searches right of the active tab and wraps', () => {
    // b and d are shown; a and c are hidden.
    const panes = [
      ['p1', 'b'],
      ['p2', 'd'],
    ] as const

    assert.strictEqual(nextHiddenTabId(ws(tabs, panes, 'p1')), 'c')
    assert.strictEqual(nextHiddenTabId(ws(tabs, panes, 'p2')), 'a')
  })

  it('is null when every tab is visible and in an empty workspace', () => {
    assert.strictEqual(
      nextHiddenTabId(
        ws(
          ['a', 'b', 'c'],
          [
            ['p1', 'a'],
            ['p2', 'b'],
            ['p3', 'c'],
          ]
        )
      ),
      null
    )
    assert.strictEqual(nextHiddenTabId(ws(['a'], [['p1', 'a']])), null)
    assert.strictEqual(nextHiddenTabId(emptyWorkspace), null)
  })

  it('takes the nearest hidden tab to the right, not the first hidden tab of the strip', () => {
    const s = ws(
      ['a', 'b', 'c', 'd', 'e'],
      [
        ['p1', 'c'],
        ['p2', 'd'],
      ],
      'p1'
    )

    // c is active; d is shown, so e is the first hidden tab to its right.
    assert.strictEqual(nextHiddenTabId(s), 'e')
  })

  it('wraps past the end of the strip when the only hidden tab is to the left', () => {
    const s = ws(
      ['a', 'b', 'c'],
      [
        ['p1', 'b'],
        ['p2', 'c'],
      ],
      'p2'
    )

    assert.strictEqual(nextHiddenTabId(s), 'a')
  })
})

describe('cycleTabId', () => {
  const s = (active: PaneId) =>
    ws(
      ['a', 'b', 'c'],
      [
        ['p1', 'a'],
        ['p2', 'c'],
      ],
      active
    )

  it('cycleTabId wraps both ways and is null below two tabs', () => {
    // p1 shows a (the first tab), p2 shows c (the last tab).
    assert.strictEqual(cycleTabId(s('p1'), 1), 'b')
    assert.strictEqual(cycleTabId(s('p1'), -1), 'c')
    assert.strictEqual(cycleTabId(s('p2'), 1), 'a')
    assert.strictEqual(cycleTabId(s('p2'), -1), 'b')

    assert.strictEqual(cycleTabId(ws(['a'], [['p1', 'a']]), 1), null)
    assert.strictEqual(cycleTabId(ws(['a'], [['p1', 'a']]), -1), null)
    assert.strictEqual(cycleTabId(emptyWorkspace, 1), null)
    assert.strictEqual(cycleTabId(emptyWorkspace, -1), null)
  })

  it('cycles through a strip of two tabs in both directions', () => {
    const two = ws(['a', 'b'], [['p1', 'b']])
    assert.strictEqual(cycleTabId(two, 1), 'a')
    assert.strictEqual(cycleTabId(two, -1), 'a')
  })

  it('may land on a tab that another pane shows', () => {
    // The caller activates it, which focuses that pane.
    const next = cycleTabId(s('p1'), -1)
    assert.strictEqual(next, 'c')
    assert.strictEqual(paneIdForTab(s('p1'), next!), 'p2')
  })
})

describe('tabIdForShortcutIndex', () => {
  const three = ws(['t0', 't1', 't2'], [['p1', 't0']])

  it('tabIdForShortcutIndex maps 1..8 to positions and 9 to the last tab', () => {
    assert.strictEqual(tabIdForShortcutIndex(three, 1), 't0')
    assert.strictEqual(tabIdForShortcutIndex(three, 2), 't1')
    assert.strictEqual(tabIdForShortcutIndex(three, 3), 't2')
    assert.strictEqual(tabIdForShortcutIndex(three, 4), null)
    assert.strictEqual(tabIdForShortcutIndex(three, 9), 't2')
    assert.strictEqual(tabIdForShortcutIndex(three, 0), null)
    assert.strictEqual(tabIdForShortcutIndex(three, 10), null)
  })

  it('maps 9 to the last tab, not to the ninth, in a long strip', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `t${i}`)
    const twelve = ws(ids, [['p1', 't0']])

    assert.strictEqual(tabIdForShortcutIndex(twelve, 8), 't7')
    assert.strictEqual(tabIdForShortcutIndex(twelve, 9), 't11')
    assert.strictEqual(tabIdForShortcutIndex(twelve, 10), null)
  })

  it('is null for a digit that is not an integer from 1 to 9 and for an empty workspace', () => {
    for (const digit of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.strictEqual(tabIdForShortcutIndex(three, digit), null, `${digit}`)
    }
    assert.strictEqual(tabIdForShortcutIndex(emptyWorkspace, 1), null)
    assert.strictEqual(tabIdForShortcutIndex(emptyWorkspace, 9), null)
  })
})
