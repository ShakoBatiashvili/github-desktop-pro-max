import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  IWorkspaceState,
  PaneId,
  TabId,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import {
  getWorkspaceMenuState,
  splitFitsWindow,
} from '../../../src/lib/workspace/workspace-menu-state'

/**
 * A state with the tabs `tabIds` (repository ids 1, 2, 3, ...) and one pane
 * per entry of `shown`, the first one active, at equal widths.
 */
function ws(
  tabIds: ReadonlyArray<TabId>,
  shown: ReadonlyArray<TabId>
): IWorkspaceState {
  const panes = shown.map((tabId, i) => ({ id: `p${i + 1}` as PaneId, tabId }))
  return {
    tabs: tabIds.map((id, i) => ({ id, repositoryId: i + 1 })),
    panes,
    activePaneId: panes.length > 0 ? panes[0].id : null,
    paneWidths: panes.map(() => 1 / panes.length),
  }
}

describe('getWorkspaceMenuState', () => {
  it('close tab is always enabled', () => {
    assert.strictEqual(
      getWorkspaceMenuState(emptyWorkspace, null).closeTab,
      true
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A'], ['A']), 1440).closeTab,
      true
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B', 'C'], ['A', 'B', 'C']), 960).closeTab,
      true
    )
  })

  it('split right is disabled at three panes', () => {
    const three = ws(['A', 'B', 'C', 'D'], ['A', 'B', 'C'])
    assert.strictEqual(getWorkspaceMenuState(three, 4000).splitTabRight, false)
    assert.strictEqual(getWorkspaceMenuState(three, null).splitTabRight, false)

    const two = ws(['A', 'B', 'C', 'D'], ['A', 'B'])
    assert.strictEqual(getWorkspaceMenuState(two, 4000).splitTabRight, true)
  })

  it('split right is disabled when every tab is visible', () => {
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B'], ['A', 'B']), 4000).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A'], ['A']), 4000).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(emptyWorkspace, 4000).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B'], ['A']), 4000).splitTabRight,
      true
    )
  })

  it('split right is disabled when the window has no room for another pane', () => {
    const twoPanes = ws(['A', 'B', 'C'], ['A', 'B'])
    // floor(1280 / 480) = 2 < 2 + 1
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, 1280).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, 1439).splitTabRight,
      false
    )
    // floor(1440 / 480) = 3 >= 2 + 1
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, 1440).splitTabRight,
      true
    )

    const onePane = ws(['A', 'B'], ['A'])
    assert.strictEqual(getWorkspaceMenuState(onePane, 960).splitTabRight, true)
    assert.strictEqual(getWorkspaceMenuState(onePane, 959).splitTabRight, false)

    // Not measured yet: the width never refuses.
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, null).splitTabRight,
      true
    )

    assert.strictEqual(splitFitsWindow(2, 1280), false)
    assert.strictEqual(splitFitsWindow(2, 1440), true)
    assert.strictEqual(splitFitsWindow(1, 960), true)
    assert.strictEqual(splitFitsWindow(1, 959.5), false)
    assert.strictEqual(splitFitsWindow(3, 1919), false)
    assert.strictEqual(splitFitsWindow(3, 1920), true)
    assert.strictEqual(splitFitsWindow(2, null), true)
    // Zero panes count as one: a split needs room for two.
    assert.strictEqual(splitFitsWindow(0, 960), true)
    assert.strictEqual(splitFitsWindow(0, 959), false)
  })

  it('next and previous need two tabs', () => {
    const one = getWorkspaceMenuState(ws(['A'], ['A']), 1440)
    assert.strictEqual(one.showNextTab, false)
    assert.strictEqual(one.showPreviousTab, false)

    const none = getWorkspaceMenuState(emptyWorkspace, 1440)
    assert.strictEqual(none.showNextTab, false)
    assert.strictEqual(none.showPreviousTab, false)

    const two = getWorkspaceMenuState(ws(['A', 'B'], ['A']), 1440)
    assert.strictEqual(two.showNextTab, true)
    assert.strictEqual(two.showPreviousTab, true)
  })
})
