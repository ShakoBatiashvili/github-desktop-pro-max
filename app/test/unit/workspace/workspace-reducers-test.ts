import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  IWorkspaceState,
  MaxPanes,
  MinPaneFraction,
  PaneId,
  TabId,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import {
  activeRepositoryId,
  closePane,
  closeTab,
  focusPane,
  openRepository,
  removeRepository,
  reorderTab,
  replaceRepository,
  resizePanes,
  showTabInActivePane,
  splitTab,
  visibleRepositoryIds,
} from '../../../src/lib/workspace/workspace-reducers'
import {
  deserializeWorkspace,
  serializeWorkspace,
} from '../../../src/lib/workspace/workspace-persistence'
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
 * Checks a state and freezes it, so that a later reducer call that mutates
 * its input throws.
 */
function ok(s: IWorkspaceState): IWorkspaceState {
  assertInvariants(s)
  return deepFreeze(s)
}

/**
 * Builds a state from tab ids (repository ids are 1, 2, 3, ... in strip
 * order), `[paneId, tabId]` pairs, the active pane (default: the first) and
 * the widths (default: equal).
 */
function ws(
  tabIds: ReadonlyArray<TabId>,
  panes: ReadonlyArray<readonly [PaneId, TabId]>,
  options: { active?: PaneId; widths?: ReadonlyArray<number> } = {}
): IWorkspaceState {
  return ok({
    tabs: tabIds.map((id, i) => ({ id, repositoryId: i + 1 })),
    panes: panes.map(([id, tabId]) => ({ id, tabId })),
    activePaneId: options.active ?? panes[0]?.[0] ?? null,
    paneWidths: options.widths ?? panes.map(() => 1 / panes.length),
  })
}

function idFactory(prefix: string): () => string {
  let next = 0
  return () => `${prefix}${++next}`
}

const tabIdsOf = (s: IWorkspaceState) => s.tabs.map(t => t.id)
const paneTabIdsOf = (s: IWorkspaceState) => s.panes.map(p => p.tabId)
const paneIdsOf = (s: IWorkspaceState) => s.panes.map(p => p.id)

function assertClose(
  actual: ReadonlyArray<number>,
  expected: ReadonlyArray<number>
) {
  assert.strictEqual(actual.length, expected.length)
  actual.forEach((value, i) => {
    assert.ok(
      Math.abs(value - expected[i]) <= 1e-9,
      `widths ${JSON.stringify(actual)} are not ${JSON.stringify(expected)}`
    )
  })
}

describe('emptyWorkspace', () => {
  it('has no tabs, no panes and nothing focused', () => {
    assert.deepStrictEqual(emptyWorkspace, {
      tabs: [],
      panes: [],
      activePaneId: null,
      paneWidths: [],
    })
    assertInvariants(emptyWorkspace)
  })

  it('is frozen, arrays included, because every reducer may return it as it is', () => {
    assert.ok(Object.isFrozen(emptyWorkspace))
    assert.ok(Object.isFrozen(emptyWorkspace.tabs))
    assert.ok(Object.isFrozen(emptyWorkspace.panes))
    assert.ok(Object.isFrozen(emptyWorkspace.paneWidths))
  })

  it('has a limit of 3 panes and a minimum pane fraction of 0.15', () => {
    assert.strictEqual(MaxPanes, 3)
    assert.strictEqual(MinPaneFraction, 0.15)
  })
})

describe('openRepository', () => {
  it('opening an already open repository focuses its tab and does not duplicate', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1', widths: [0.6, 0.4] }
    )

    for (const mode of ['tab', 'split'] as const) {
      const next = ok(openRepository(s, 2, mode, idFactory('n')))
      assert.deepStrictEqual(next.tabs, s.tabs)
      assert.deepStrictEqual(next.panes, s.panes)
      assert.deepStrictEqual(next.paneWidths, s.paneWidths)
      assert.strictEqual(next.activePaneId, 'p2')
      assert.strictEqual(activeRepositoryId(next), 2)
    }
  })

  it('opening the repository of the active pane changes nothing', () => {
    const s = ws(['A', 'B'], [['p1', 'A']])
    const next = ok(openRepository(s, 1, 'tab', idFactory('n')))
    assert.deepStrictEqual(next, s)
  })

  it('shows an open but hidden repository in the active pane in tab mode', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p2' }
    )
    const next = ok(openRepository(s, 3, 'tab', idFactory('n')))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'B', 'C'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'C'])
    assert.deepStrictEqual(paneIdsOf(next), ['p1', 'p2'])
    assert.strictEqual(next.activePaneId, 'p2')
  })

  it('splits an open but hidden repository into a new pane in split mode', () => {
    const s = ws(['A', 'B'], [['p1', 'A']])
    const next = ok(openRepository(s, 2, 'split', idFactory('n')))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'B'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'B'])
    assert.strictEqual(next.activePaneId, next.panes[1].id)
    assert.strictEqual(activeRepositoryId(next), 2)
  })

  it('creates the tab and the first pane in an empty workspace, in either mode', () => {
    for (const mode of ['tab', 'split'] as const) {
      const next = ok(openRepository(emptyWorkspace, 7, mode, idFactory('n')))
      assert.deepStrictEqual(next, {
        tabs: [{ id: 'n1', repositoryId: 7 }],
        panes: [{ id: 'n2', tabId: 'n1' }],
        activePaneId: 'n2',
        paneWidths: [1],
      })
    }
  })

  it('appends a new tab at the end of the strip and shows it in the active pane in tab mode', () => {
    const s = ws(
      ['A', 'B'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1' }
    )
    const next = ok(openRepository(s, 9, 'tab', idFactory('n')))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'B', 'n1'])
    assert.strictEqual(next.tabs[2].repositoryId, 9)
    // The replaced tab stays in the strip, hidden.
    assert.deepStrictEqual(paneTabIdsOf(next), ['n1', 'B'])
    assert.deepStrictEqual(paneIdsOf(next), ['p1', 'p2'])
    assert.strictEqual(next.activePaneId, 'p1')
    assert.strictEqual(activeRepositoryId(next), 9)
  })

  it('splits a new tab into a pane right of the active pane in split mode', () => {
    const s = ws(
      ['A', 'B'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1' }
    )
    const next = ok(openRepository(s, 9, 'split', idFactory('n')))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'B', 'n1'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'n1', 'B'])
    assert.strictEqual(next.activePaneId, 'n2')
    assert.strictEqual(activeRepositoryId(next), 9)
  })

  it('shows a new tab in the active pane when split mode has no room left', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ],
      { active: 'p2' }
    )
    const next = ok(openRepository(s, 9, 'split', idFactory('n')))
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'n1', 'C'])
    assert.strictEqual(next.activePaneId, 'p2')
    assert.strictEqual(activeRepositoryId(next), 9)
  })

  it('shows an open but hidden repository in the active pane when split mode has no room left', () => {
    const s = ws(
      ['A', 'B', 'C', 'D'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ],
      { active: 'p3' }
    )
    const next = ok(openRepository(s, 4, 'split', idFactory('n')))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'B', 'C', 'D'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'B', 'D'])
    assert.strictEqual(next.activePaneId, 'p3')
    assert.strictEqual(activeRepositoryId(next), 4)
  })

  it('never calls the id factory for a repository that is already visible', () => {
    const s = ws(['A', 'B'], [['p1', 'A']])
    const newId = () => {
      throw new Error('no id is needed')
    }
    assert.deepStrictEqual(ok(openRepository(s, 1, 'split', newId)), s)
  })
})

describe('focusPane', () => {
  const s = ws(
    ['A', 'B'],
    [
      ['p1', 'A'],
      ['p2', 'B'],
    ]
  )

  it('makes the pane the active pane', () => {
    const next = ok(focusPane(s, 'p2'))
    assert.strictEqual(next.activePaneId, 'p2')
    assert.deepStrictEqual(next.panes, s.panes)
    assert.deepStrictEqual(next.tabs, s.tabs)
  })

  it('returns the same state for the active pane and for an unknown pane', () => {
    assert.strictEqual(focusPane(s, 'p1'), s)
    assert.strictEqual(focusPane(s, 'nope'), s)
    assert.strictEqual(focusPane(emptyWorkspace, 'p1'), emptyWorkspace)
  })
})

describe('showTabInActivePane', () => {
  const s = ws(
    ['A', 'B', 'C'],
    [
      ['p1', 'A'],
      ['p2', 'B'],
    ],
    { active: 'p2', widths: [0.7, 0.3] }
  )

  it('replaces the active pane tab and keeps the replaced tab in the strip', () => {
    const next = ok(showTabInActivePane(s, 'C'))
    assert.deepStrictEqual(next.tabs, s.tabs)
    assert.deepStrictEqual(next.panes, [
      { id: 'p1', tabId: 'A' },
      { id: 'p2', tabId: 'C' },
    ])
    assert.strictEqual(next.activePaneId, 'p2')
    assert.deepStrictEqual(next.paneWidths, [0.7, 0.3])
  })

  it('focuses the pane that already shows the tab instead of duplicating it', () => {
    const next = ok(showTabInActivePane(s, 'A'))
    assert.deepStrictEqual(next.panes, s.panes)
    assert.strictEqual(next.activePaneId, 'p1')
  })

  it('returns the same state for an unknown tab', () => {
    assert.strictEqual(showTabInActivePane(s, 'nope'), s)
  })
})

describe('splitTab', () => {
  it('split opens a new pane to the right up to 3 panes', () => {
    const newId = idFactory('n')
    const one = ws(['A', 'B', 'C'], [['p1', 'A']])

    const two = ok(splitTab(one, 'B', newId))
    assert.deepStrictEqual(paneTabIdsOf(two), ['A', 'B'])
    assert.strictEqual(two.panes[0].id, 'p1')
    assert.strictEqual(two.activePaneId, two.panes[1].id)
    assertClose(two.paneWidths, [0.5, 0.5])

    const three = ok(splitTab(two, 'C', newId))
    assert.deepStrictEqual(paneTabIdsOf(three), ['A', 'B', 'C'])
    assert.strictEqual(three.activePaneId, three.panes[2].id)
    assertClose(three.paneWidths, [1 / 3, 1 / 3, 1 / 3])
  })

  it('inserts the new pane immediately right of the active pane', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1', widths: [0.6, 0.4] }
    )
    const next = ok(splitTab(s, 'C', idFactory('n')))
    assert.deepStrictEqual(paneIdsOf(next), ['p1', 'n1', 'p2'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'C', 'B'])
    assert.strictEqual(next.activePaneId, 'n1')
    // The new pane gets 1/3, the others keep their proportions in the other 2/3.
    assertClose(next.paneWidths, [0.6 * (2 / 3), 1 / 3, 0.4 * (2 / 3)])
  })

  it('split is a no-op at 3 panes', () => {
    const s = ws(
      ['A', 'B', 'C', 'D'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ]
    )
    assert.strictEqual(splitTab(s, 'D', idFactory('n')), s)
  })

  it('focuses the pane that already shows the tab instead of adding a pane', () => {
    const s = ws(
      ['A', 'B'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1' }
    )
    const next = ok(splitTab(s, 'B', idFactory('n')))
    assert.deepStrictEqual(next.panes, s.panes)
    assert.strictEqual(next.activePaneId, 'p2')
  })

  it('returns the same state for an unknown tab', () => {
    const s = ws(['A'], [['p1', 'A']])
    assert.strictEqual(splitTab(s, 'nope', idFactory('n')), s)
    assert.strictEqual(
      splitTab(emptyWorkspace, 'A', idFactory('n')),
      emptyWorkspace
    )
  })

  it('scales the existing widths by n/(n+1) without applying the minimum', () => {
    // Only resizePanes enforces the minimum fraction.
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1', widths: [0.15, 0.85] }
    )
    const next = ok(splitTab(s, 'C', idFactory('n')))
    assertClose(next.paneWidths, [0.1, 1 / 3, 0.85 * (2 / 3)])
  })

  it('split with placement end inserts the pane after the last one and activates it', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1' }
    )

    const atEnd = ok(splitTab(s, 'C', idFactory('n'), { placement: 'end' }))
    assert.deepStrictEqual(paneTabIdsOf(atEnd), ['A', 'B', 'C'])
    assert.deepStrictEqual(paneIdsOf(atEnd), ['p1', 'p2', 'n1'])
    assert.strictEqual(atEnd.activePaneId, 'n1')
    assertClose(atEnd.paneWidths, [1 / 3, 1 / 3, 1 / 3])

    // The default (and 'active') still inserts right of the active pane.
    for (const next of [
      ok(splitTab(s, 'C', idFactory('n'))),
      ok(splitTab(s, 'C', idFactory('n'), { placement: 'active' })),
    ]) {
      assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'C', 'B'])
      assert.strictEqual(next.activePaneId, 'n1')
      assertClose(next.paneWidths, [1 / 3, 1 / 3, 1 / 3])
    }

    // Unequal widths: the existing panes keep their proportions either way.
    const unequal = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1', widths: [0.6, 0.4] }
    )
    const end = ok(splitTab(unequal, 'C', idFactory('n'), { placement: 'end' }))
    assertClose(end.paneWidths, [0.6 * (2 / 3), 0.4 * (2 / 3), 1 / 3])
    assert.ok(Math.abs(end.paneWidths.reduce((a, b) => a + b, 0) - 1) <= 1e-9)
  })
})

describe('closeTab', () => {
  it('closing the last tab yields the empty workspace', () => {
    const s = ws(['A'], [['p1', 'A']])
    assert.deepStrictEqual(ok(closeTab(s, 'A')), emptyWorkspace)
  })

  it('closing a tab shown in a pane moves that pane to a neighbouring tab or closes it', () => {
    // The next tab in the strip that is not shown in another pane.
    const withNext = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1', widths: [0.6, 0.4] }
    )
    const toNext = ok(closeTab(withNext, 'B'))
    assert.deepStrictEqual(tabIdsOf(toNext), ['A', 'C'])
    assert.deepStrictEqual(paneIdsOf(toNext), ['p1', 'p2'])
    assert.deepStrictEqual(paneTabIdsOf(toNext), ['A', 'C'])
    assert.deepStrictEqual(toNext.paneWidths, [0.6, 0.4])
    assert.strictEqual(toNext.activePaneId, 'p1')

    // Else the previous one.
    const withPrevious = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'C'],
      ],
      { active: 'p2' }
    )
    const toPrevious = ok(closeTab(withPrevious, 'C'))
    assert.deepStrictEqual(paneTabIdsOf(toPrevious), ['A', 'B'])
    assert.strictEqual(toPrevious.activePaneId, 'p2')

    // Else the pane closes and the widths are renormalized.
    const withoutSpare = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ],
      { active: 'p2', widths: [0.5, 0.3, 0.2] }
    )
    const closed = ok(closeTab(withoutSpare, 'B'))
    assert.deepStrictEqual(tabIdsOf(closed), ['A', 'C'])
    assert.deepStrictEqual(paneIdsOf(closed), ['p1', 'p3'])
    assertClose(closed.paneWidths, [0.5 / 0.7, 0.2 / 0.7])
    // The closed pane was active: focus moves to its right neighbour.
    assert.strictEqual(closed.activePaneId, 'p3')
  })

  it('skips tabs that are shown in another pane when looking for a neighbour', () => {
    const s = ws(
      ['A', 'B', 'C', 'D'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ]
    )
    const next = ok(closeTab(s, 'A'))
    // B and C are shown in other panes, so the pane takes D.
    assert.deepStrictEqual(paneTabIdsOf(next), ['D', 'B', 'C'])
    assert.deepStrictEqual(paneIdsOf(next), ['p1', 'p2', 'p3'])
  })

  it('takes the first free tab to the right of the closed one, else the first free tab to the left', () => {
    // B is closed; C and D are shown in other panes, so E is the first free
    // tab to the right. A is nearer (one step, against three), but the rule is
    // directional: right first, whatever the distance.
    const rightFirst = ws(
      ['A', 'B', 'C', 'D', 'E'],
      [
        ['p1', 'B'],
        ['p2', 'C'],
        ['p3', 'D'],
      ]
    )
    assert.deepStrictEqual(paneTabIdsOf(ok(closeTab(rightFirst, 'B'))), [
      'E',
      'C',
      'D',
    ])

    // C is closed and A and B are free on its left, nothing is free on its
    // right (D and E are shown in other panes): the first free tab to the
    // left, scanning away from C, is B.
    const leftFallback = ws(
      ['A', 'B', 'C', 'D', 'E'],
      [
        ['p1', 'C'],
        ['p2', 'D'],
        ['p3', 'E'],
      ]
    )
    assert.deepStrictEqual(paneTabIdsOf(ok(closeTab(leftFallback, 'C'))), [
      'B',
      'D',
      'E',
    ])

    // C is closed; A and E are free, both two steps away: right wins.
    const bothSides = ws(
      ['A', 'B', 'C', 'D', 'E'],
      [
        ['p1', 'C'],
        ['p2', 'B'],
        ['p3', 'D'],
      ]
    )
    assert.deepStrictEqual(paneTabIdsOf(ok(closeTab(bothSides, 'C'))), [
      'E',
      'B',
      'D',
    ])
  })

  it('prefers the next tab over the previous one', () => {
    const s = ws(['A', 'B', 'C'], [['p1', 'B']])
    assert.deepStrictEqual(paneTabIdsOf(ok(closeTab(s, 'B'))), ['C'])
  })

  it('moves the active pane to the left neighbour when the last pane closes', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ],
      { active: 'p3' }
    )
    const next = ok(closeTab(s, 'C'))
    assert.deepStrictEqual(paneIdsOf(next), ['p1', 'p2'])
    assert.strictEqual(next.activePaneId, 'p2')
  })

  it('keeps the active pane when another pane closes', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ],
      { active: 'p3' }
    )
    const next = ok(closeTab(s, 'A'))
    assert.deepStrictEqual(paneIdsOf(next), ['p2', 'p3'])
    assert.strictEqual(next.activePaneId, 'p3')
  })

  it('closing a hidden tab leaves the panes alone', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { widths: [0.7, 0.3] }
    )
    const next = ok(closeTab(s, 'C'))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'B'])
    assert.deepStrictEqual(next.panes, s.panes)
    assert.deepStrictEqual(next.paneWidths, [0.7, 0.3])
    assert.strictEqual(next.activePaneId, 'p1')
  })

  it('returns the same state for an unknown tab', () => {
    const s = ws(['A'], [['p1', 'A']])
    assert.strictEqual(closeTab(s, 'nope'), s)
  })
})

describe('closePane', () => {
  const three = ws(
    ['A', 'B', 'C'],
    [
      ['p1', 'A'],
      ['p2', 'B'],
      ['p3', 'C'],
    ],
    { active: 'p2', widths: [0.5, 0.3, 0.2] }
  )

  it('removes the pane, keeps its tab in the strip and renormalizes the widths', () => {
    const next = ok(closePane(three, 'p1'))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'B', 'C'])
    assert.deepStrictEqual(paneIdsOf(next), ['p2', 'p3'])
    assertClose(next.paneWidths, [0.6, 0.4])
    assert.strictEqual(next.activePaneId, 'p2')
  })

  it('moves the active pane to the right neighbour, else the left one', () => {
    const middle = ok(closePane(three, 'p2'))
    assert.deepStrictEqual(paneIdsOf(middle), ['p1', 'p3'])
    assert.strictEqual(middle.activePaneId, 'p3')

    const last = ok(closePane(focusPane(three, 'p3'), 'p3'))
    assert.deepStrictEqual(paneIdsOf(last), ['p1', 'p2'])
    assert.strictEqual(last.activePaneId, 'p2')
  })

  it('is a no-op when only one pane remains or the pane is unknown', () => {
    const one = ws(['A', 'B'], [['p1', 'A']])
    assert.strictEqual(closePane(one, 'p1'), one)
    assert.strictEqual(closePane(three, 'nope'), three)
    assert.strictEqual(closePane(emptyWorkspace, 'p1'), emptyWorkspace)
  })
})

describe('reorderTab', () => {
  const s = ws(
    ['A', 'B', 'C', 'D'],
    [
      ['p1', 'B'],
      ['p2', 'D'],
    ],
    { active: 'p2' }
  )

  it('moves the tab to the index and leaves the panes pointing at the same tabs', () => {
    const next = ok(reorderTab(s, 'A', 2))
    assert.deepStrictEqual(tabIdsOf(next), ['B', 'C', 'A', 'D'])
    assert.deepStrictEqual(next.panes, s.panes)
    assert.strictEqual(next.activePaneId, 'p2')
    assert.deepStrictEqual(next.paneWidths, s.paneWidths)
    // Repository ids travel with their tabs.
    assert.deepStrictEqual(
      next.tabs.map(t => t.repositoryId),
      [2, 3, 1, 4]
    )
  })

  it('clamps the index to the strip', () => {
    assert.deepStrictEqual(tabIdsOf(ok(reorderTab(s, 'B', 99))), [
      'A',
      'C',
      'D',
      'B',
    ])
    assert.deepStrictEqual(tabIdsOf(ok(reorderTab(s, 'C', -5))), [
      'C',
      'A',
      'B',
      'D',
    ])
  })

  it('returns the same state for an unknown tab or a move to the same place', () => {
    assert.strictEqual(reorderTab(s, 'nope', 1), s)
    assert.strictEqual(reorderTab(s, 'B', 1), s)
    assert.strictEqual(reorderTab(s, 'B', Number.NaN), s)
  })
})

describe('resizePanes', () => {
  const two = ws(
    ['A', 'B'],
    [
      ['p1', 'A'],
      ['p2', 'B'],
    ]
  )
  const three = ws(
    ['A', 'B', 'C'],
    [
      ['p1', 'A'],
      ['p2', 'B'],
      ['p3', 'C'],
    ]
  )

  it('resizePanes normalizes and keeps each pane above the minimum fraction', () => {
    // Normalizes widths that do not sum to 1.
    assertClose(ok(resizePanes(three, [2, 1, 1])).paneWidths, [0.5, 0.25, 0.25])
    assertClose(ok(resizePanes(two, [30, 10])).paneWidths, [0.75, 0.25])

    // Widths that are already valid are kept.
    assertClose(
      ok(resizePanes(three, [0.5, 0.3, 0.2])).paneWidths,
      [0.5, 0.3, 0.2]
    )

    // A pane below the minimum is raised to it, the others share the rest.
    assertClose(
      ok(resizePanes(three, [0.9, 0.05, 0.05])).paneWidths,
      [0.7, 0.15, 0.15]
    )
    assertClose(ok(resizePanes(three, [0, 0, 1])).paneWidths, [0.15, 0.15, 0.7])
    assertClose(ok(resizePanes(two, [0.02, 0.98])).paneWidths, [0.15, 0.85])
    assertClose(ok(resizePanes(two, [-3, 4])).paneWidths, [0.15, 0.85])

    // Normalizing must not push a pane back under the minimum.
    for (const widths of [
      [0.15, 0.15, 5],
      [100, 0.1, 0.1],
      [1, 1, 0],
    ]) {
      for (const width of ok(resizePanes(three, widths)).paneWidths) {
        assert.ok(
          width >= MinPaneFraction - 1e-9,
          `${width} is below the minimum`
        )
      }
    }

    // Raising one pane can squeeze another below the minimum: repeat until stable.
    assertClose(
      ok(resizePanes(three, [0.17, 0.83, 0])).paneWidths,
      [0.15, 0.7, 0.15]
    )

    // Nothing to share out: equal fractions.
    assertClose(ok(resizePanes(three, [0, 0, 0])).paneWidths, [
      1 / 3,
      1 / 3,
      1 / 3,
    ])
  })

  it('falls back to equal fractions when the widths cannot be added up', () => {
    // Finite numbers whose sum overflows.
    assertClose(ok(resizePanes(three, [1e308, 1e308, 1e308])).paneWidths, [
      1 / 3,
      1 / 3,
      1 / 3,
    ])
  })

  it('keeps tabs, panes and the active pane as they are', () => {
    const next = ok(resizePanes(three, [0.2, 0.3, 0.5]))
    assert.deepStrictEqual(next.tabs, three.tabs)
    assert.deepStrictEqual(next.panes, three.panes)
    assert.strictEqual(next.activePaneId, three.activePaneId)
  })

  it('returns the same state for a wrong number of widths or a non-finite width', () => {
    assert.strictEqual(resizePanes(three, [0.5, 0.5]), three)
    assert.strictEqual(resizePanes(three, [0.25, 0.25, 0.25, 0.25]), three)
    assert.strictEqual(resizePanes(two, [Number.NaN, 0.5]), two)
    assert.strictEqual(resizePanes(two, [Number.POSITIVE_INFINITY, 0.5]), two)
    assert.strictEqual(resizePanes(two, [0.5, Number.NEGATIVE_INFINITY]), two)
    assert.strictEqual(resizePanes(emptyWorkspace, [1]), emptyWorkspace)
    assert.strictEqual(resizePanes(emptyWorkspace, []), emptyWorkspace)
  })
})

describe('removeRepository', () => {
  it('removeRepository removes its tab and pane', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
        ['p3', 'C'],
      ],
      { active: 'p2' }
    )
    const next = ok(removeRepository(s, 2))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'C'])
    assert.deepStrictEqual(paneIdsOf(next), ['p1', 'p3'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'C'])
    assertClose(next.paneWidths, [0.5, 0.5])
    assert.strictEqual(next.activePaneId, 'p3')
    assert.ok(!visibleRepositoryIds(next).includes(2))
  })

  it('moves a pane to a neighbouring tab when there is one to show', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ]
    )
    const next = ok(removeRepository(s, 2))
    assert.deepStrictEqual(paneTabIdsOf(next), ['A', 'C'])
  })

  it('removing the last repository yields the empty workspace', () => {
    const s = ws(['A'], [['p1', 'A']])
    assert.deepStrictEqual(ok(removeRepository(s, 1)), emptyWorkspace)
  })

  it('returns the same state for a repository without a tab', () => {
    const s = ws(['A'], [['p1', 'A']])
    assert.strictEqual(removeRepository(s, 99), s)
    assert.strictEqual(removeRepository(emptyWorkspace, 1), emptyWorkspace)
  })
})

describe('replaceRepository', () => {
  it('replaceRepository keeps the tab id, position, pane and focus', () => {
    const newId = idFactory('t')
    const opened = ok(openRepository(emptyWorkspace, 1, 'tab', newId))
    const s = ok(openRepository(opened, 2, 'split', newId))
    assert.strictEqual(s.panes.length, 2)

    const next = ok(replaceRepository(s, 1, 9))

    assert.strictEqual(next.tabs[0].id, s.tabs[0].id)
    assert.strictEqual(next.tabs[0].repositoryId, 9)
    assert.deepStrictEqual(next.tabs[1], s.tabs[1])
    assert.deepStrictEqual(next.panes, s.panes)
    assert.strictEqual(next.activePaneId, s.activePaneId)
    assert.deepStrictEqual(next.paneWidths, s.paneWidths)
    assert.deepStrictEqual(visibleRepositoryIds(next), [9, 2])
    assert.strictEqual(activeRepositoryId(next), 2)
  })

  it('replaceRepository swaps a hidden tab where it stands in the strip', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'C'],
      ],
      { active: 'p2' }
    )

    const next = ok(replaceRepository(s, 2, 9))

    assert.deepStrictEqual(next.tabs, [
      { id: 'A', repositoryId: 1 },
      { id: 'B', repositoryId: 9 },
      { id: 'C', repositoryId: 3 },
    ])
    assert.deepStrictEqual(next.panes, s.panes)
    assert.strictEqual(next.activePaneId, 'p2')
  })

  it('replaceRepository closes the old tab when the new repository already has a tab', () => {
    // Tab 1 is visible and active, tab 2 is hidden.
    const s = ws(['A', 'B'], [['p1', 'A']])

    const next = ok(replaceRepository(s, 1, 2))

    assert.ok(!next.tabs.some(t => t.repositoryId === 1))
    assert.strictEqual(next.tabs.filter(t => t.repositoryId === 2).length, 1)
    assert.deepStrictEqual(tabIdsOf(next), ['B'])
    assert.deepStrictEqual(paneIdsOf(next), ['p1'])
    assert.strictEqual(activeRepositoryId(next), 2)
  })

  it('replaceRepository shows the existing hidden tab in the active pane even when closing picked another one', () => {
    // Closing A would move p1 to B (the first free tab to its right), but the
    // repository it is replaced by is C.
    const s = ws(['A', 'B', 'C'], [['p1', 'A']])

    const next = ok(replaceRepository(s, 1, 3))

    assert.deepStrictEqual(tabIdsOf(next), ['B', 'C'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['C'])
    assert.strictEqual(activeRepositoryId(next), 3)
  })

  it('replaceRepository focuses the existing pane when the new repository is visible elsewhere', () => {
    // A is active in p1; B is shown in p2; C is hidden. Closing A moves p1 to
    // C, and the focus then goes to the pane that shows B.
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1' }
    )

    const next = ok(replaceRepository(s, 1, 2))

    assert.deepStrictEqual(tabIdsOf(next), ['B', 'C'])
    assert.deepStrictEqual(paneIdsOf(next), ['p1', 'p2'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['C', 'B'])
    assert.strictEqual(next.activePaneId, 'p2')
    assert.strictEqual(activeRepositoryId(next), 2)
  })

  it('replaceRepository closes the pane of the old tab when no other tab is free and focuses the existing pane', () => {
    const s = ws(
      ['A', 'B'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p1' }
    )

    const next = ok(replaceRepository(s, 1, 2))

    assert.deepStrictEqual(tabIdsOf(next), ['B'])
    assert.deepStrictEqual(paneIdsOf(next), ['p2'])
    assert.strictEqual(next.activePaneId, 'p2')
    assertClose(next.paneWidths, [1])
  })

  it('replaceRepository leaves the focus alone when the old tab was not in the active pane', () => {
    const s = ws(
      ['A', 'B', 'C'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      { active: 'p2' }
    )

    const next = ok(replaceRepository(s, 1, 3))

    // p1 moved to the tab that closing A picked (B is shown, so C); the
    // active pane is still the one that shows B.
    assert.deepStrictEqual(tabIdsOf(next), ['B', 'C'])
    assert.deepStrictEqual(paneTabIdsOf(next), ['C', 'B'])
    assert.strictEqual(next.activePaneId, 'p2')
    assert.strictEqual(activeRepositoryId(next), 2)
  })

  it('replaceRepository returns the same state for an unknown repository or onto itself', () => {
    const s = ws(
      ['A', 'B'],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ]
    )

    assert.strictEqual(replaceRepository(s, 99, 1), s)
    assert.strictEqual(replaceRepository(s, 99, 100), s)
    assert.strictEqual(replaceRepository(s, 1, 1), s)
    assert.strictEqual(replaceRepository(s, 2, 2), s)
    assert.strictEqual(replaceRepository(emptyWorkspace, 1, 2), emptyWorkspace)
    assert.strictEqual(replaceRepository(emptyWorkspace, 1, 1), emptyWorkspace)
  })
})

describe('visibleRepositoryIds and activeRepositoryId', () => {
  const s = ws(
    ['A', 'B', 'C', 'D'],
    [
      ['p1', 'D'],
      ['p2', 'B'],
    ],
    { active: 'p2' }
  )

  it('lists the repositories shown in the panes, in pane order', () => {
    assert.deepStrictEqual(visibleRepositoryIds(s), [4, 2])
    assert.deepStrictEqual(visibleRepositoryIds(emptyWorkspace), [])
  })

  it('returns the repository shown in the active pane, or null', () => {
    assert.strictEqual(activeRepositoryId(s), 2)
    assert.strictEqual(activeRepositoryId(focusPane(s, 'p1')), 4)
    assert.strictEqual(activeRepositoryId(emptyWorkspace), null)
  })
})

/** A small seeded PRNG (mulberry32), so a failing run can be replayed. */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('random operation sequences', () => {
  const repositoryIds = [1, 2, 3, 4, 5, 6]
  const validIds = new Set([...repositoryIds, 7, 8])

  /** Applies one random operation and returns the new state and its name. */
  function step(
    s: IWorkspaceState,
    random: () => number,
    newId: () => string
  ): [IWorkspaceState, string] {
    const int = (n: number) => Math.floor(random() * n)
    // Mostly real ids, sometimes an unknown one.
    const pick = <T>(values: ReadonlyArray<T>, unknown: T): T =>
      values.length === 0 || random() < 0.1
        ? unknown
        : values[int(values.length)]
    const repository = () => 1 + int(8)
    const tabId = () =>
      pick(
        s.tabs.map(t => t.id),
        'unknown-tab'
      )
    const paneId = () =>
      pick(
        s.panes.map(p => p.id),
        'unknown-pane'
      )

    switch (int(9)) {
      case 0: {
        const r = repository()
        return [openRepository(s, r, 'tab', newId), `open(${r}, tab)`]
      }
      case 1: {
        const r = repository()
        return [openRepository(s, r, 'split', newId), `open(${r}, split)`]
      }
      case 2: {
        const p = paneId()
        return [focusPane(s, p), `focus(${p})`]
      }
      case 3: {
        const t = tabId()
        return [showTabInActivePane(s, t), `show(${t})`]
      }
      case 4: {
        const t = tabId()
        return [closeTab(s, t), `closeTab(${t})`]
      }
      case 5: {
        const t = tabId()
        const to = int(12) - 3
        return [reorderTab(s, t, to), `reorder(${t}, ${to})`]
      }
      case 6: {
        const t = tabId()
        return [splitTab(s, t, newId), `split(${t})`]
      }
      case 7: {
        if (random() < 0.5) {
          const p = paneId()
          return [closePane(s, p), `closePane(${p})`]
        }
        const r = repository()
        return [removeRepository(s, r), `remove(${r})`]
      }
      default: {
        const odd = [0, -1, 1e9, Number.NaN, Number.POSITIVE_INFINITY]
        const length = random() < 0.1 ? s.panes.length + 1 : s.panes.length
        const widths = Array.from({ length }, () =>
          random() < 0.15 ? odd[int(odd.length)] : random() * 5
        )
        return [resizePanes(s, widths), `resize(${JSON.stringify(widths)})`]
      }
    }
  }

  it('keep every invariant after every step (500 sequences)', () => {
    for (let run = 0; run < 500; run++) {
      const random = mulberry32(run + 1)
      const newId = idFactory(`r${run}-`)
      const trail: string[] = []
      let s: IWorkspaceState = emptyWorkspace

      try {
        const steps = 5 + Math.floor(random() * 40)
        for (let i = 0; i < steps; i++) {
          const before = JSON.stringify(s)
          const [next, operation] = step(s, random, newId)
          trail.push(operation)

          ok(next)
          assert.strictEqual(
            JSON.stringify(s),
            before,
            'the input is untouched'
          )

          // Only resizePanes enforces the minimum fraction.
          if (operation.startsWith('resize(') && next !== s) {
            for (const width of next.paneWidths) {
              assert.ok(
                width >= MinPaneFraction - 1e-9,
                `width ${width} is below the minimum`
              )
            }
          }

          const visible = visibleRepositoryIds(next)
          assert.strictEqual(visible.length, next.panes.length)
          const active = activeRepositoryId(next)
          assert.strictEqual(
            active,
            next.panes.length === 0
              ? null
              : visible[next.panes.findIndex(p => p.id === next.activePaneId)]
          )

          const opened = /^open\((\d+), /.exec(operation)
          if (opened !== null) {
            assert.strictEqual(
              active,
              Number(opened[1]),
              'the opened repository is active'
            )
          }
          const removed = /^remove\((\d+)\)$/.exec(operation)
          if (removed !== null) {
            assert.ok(
              !next.tabs.some(t => t.repositoryId === Number(removed[1]))
            )
          }

          assert.deepStrictEqual(
            deserializeWorkspace(serializeWorkspace(next), validIds),
            next,
            'the state survives a save and a restore'
          )

          s = next
        }
      } catch (e) {
        throw new Error(
          `run ${run} after [${trail.join(', ')}]: ${(e as Error).message}`
        )
      }
    }
  })

  it('can reach three panes and an empty workspace again', () => {
    // Guards against a generator that never leaves the one-pane states.
    let sawThreePanes = false
    let sawEmptyAgain = false
    for (let run = 0; run < 500; run++) {
      const random = mulberry32(run + 1)
      const newId = idFactory(`r${run}-`)
      let s: IWorkspaceState = emptyWorkspace
      let hadTabs = false
      for (let i = 0; i < 30; i++) {
        s = step(s, random, newId)[0]
        sawThreePanes = sawThreePanes || s.panes.length === MaxPanes
        hadTabs = hadTabs || s.tabs.length > 0
        sawEmptyAgain = sawEmptyAgain || (hadTabs && s.tabs.length === 0)
      }
    }
    assert.ok(sawThreePanes)
    assert.ok(sawEmptyAgain)
  })

  it('replaceRepository keeps every invariant after every step (500 sequences)', () => {
    // Counts the paths taken, so that a generator that never reaches one of
    // them cannot make the test pass for nothing.
    const reached = { inPlace: 0, intoHidden: 0, intoVisible: 0, none: 0 }

    for (let run = 0; run < 500; run++) {
      const random = mulberry32(run + 1)
      const newId = idFactory(`r${run}-`)
      const trail: string[] = []
      let s: IWorkspaceState = emptyWorkspace

      try {
        const steps = 5 + Math.floor(random() * 40)
        for (let i = 0; i < steps; i++) {
          const [afterStep, operation] = step(s, random, newId)
          trail.push(operation)
          s = ok(afterStep)

          // The steps use the repositories 1..8: 9 never has a tab.
          const from = 1 + Math.floor(random() * 9)
          const to = 1 + Math.floor(random() * 9)
          trail.push(`replace(${from}, ${to})`)

          const before = JSON.stringify(s)
          const next = ok(replaceRepository(s, from, to))
          assert.strictEqual(
            JSON.stringify(s),
            before,
            'the input is untouched'
          )

          const fromTab = s.tabs.find(t => t.repositoryId === from)
          const toTab = s.tabs.find(t => t.repositoryId === to)

          if (fromTab === undefined || from === to) {
            reached.none++
            assert.strictEqual(next, s)
          } else if (toTab === undefined) {
            reached.inPlace++
            assert.deepStrictEqual(
              next.tabs,
              s.tabs.map(t => (t === fromTab ? { ...t, repositoryId: to } : t))
            )
            assert.deepStrictEqual(next.panes, s.panes)
            assert.strictEqual(next.activePaneId, s.activePaneId)
            assert.deepStrictEqual(next.paneWidths, s.paneWidths)
          } else {
            if (s.panes.some(p => p.tabId === toTab.id)) {
              reached.intoVisible++
            } else {
              reached.intoHidden++
            }
            assert.ok(!next.tabs.some(t => t.repositoryId === from))
            assert.strictEqual(
              next.tabs.filter(t => t.repositoryId === to).length,
              1
            )
            assert.strictEqual(next.tabs.length, s.tabs.length - 1)
            assert.ok(next.tabs.some(t => t.id === toTab.id))
            if (activeRepositoryId(s) === from) {
              assert.strictEqual(
                activeRepositoryId(next),
                to,
                'the active pane shows the repository it was replaced by'
              )
            }
          }

          s = next
        }
      } catch (e) {
        throw new Error(
          `run ${run} after [${trail.join(', ')}]: ${(e as Error).message}`
        )
      }
    }

    assert.ok(reached.none > 0, `reached ${JSON.stringify(reached)}`)
    assert.ok(reached.inPlace > 0, `reached ${JSON.stringify(reached)}`)
    assert.ok(reached.intoHidden > 0, `reached ${JSON.stringify(reached)}`)
    assert.ok(reached.intoVisible > 0, `reached ${JSON.stringify(reached)}`)
  })
})
