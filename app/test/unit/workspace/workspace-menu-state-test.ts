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
  isSelectionMovable,
  splitFitsWindow,
} from '../../../src/lib/workspace/workspace-menu-state'
import { CloningRepository } from '../../../src/models/cloning-repository'
import { Repository } from '../../../src/models/repository'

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
      getWorkspaceMenuState(emptyWorkspace, null, true).closeTab,
      true
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A'], ['A']), 1440, true).closeTab,
      true
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B', 'C'], ['A', 'B', 'C']), 960, true)
        .closeTab,
      true
    )
  })

  it('split right is disabled at three panes', () => {
    const three = ws(['A', 'B', 'C', 'D'], ['A', 'B', 'C'])
    assert.strictEqual(
      getWorkspaceMenuState(three, 4000, true).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(three, null, true).splitTabRight,
      false
    )

    const two = ws(['A', 'B', 'C', 'D'], ['A', 'B'])
    assert.strictEqual(
      getWorkspaceMenuState(two, 4000, true).splitTabRight,
      true
    )
  })

  it('split right is disabled when every tab is visible', () => {
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B'], ['A', 'B']), 4000, true)
        .splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A'], ['A']), 4000, true).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(emptyWorkspace, 4000, true).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B'], ['A']), 4000, true).splitTabRight,
      true
    )
  })

  it('split right is disabled when the window has no room for another pane', () => {
    const twoPanes = ws(['A', 'B', 'C'], ['A', 'B'])
    // floor(1280 / 480) = 2 < 2 + 1
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, 1280, true).splitTabRight,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, 1439, true).splitTabRight,
      false
    )
    // floor(1440 / 480) = 3 >= 2 + 1
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, 1440, true).splitTabRight,
      true
    )

    const onePane = ws(['A', 'B'], ['A'])
    assert.strictEqual(
      getWorkspaceMenuState(onePane, 960, true).splitTabRight,
      true
    )
    assert.strictEqual(
      getWorkspaceMenuState(onePane, 959, true).splitTabRight,
      false
    )

    // Not measured yet: the width never refuses.
    assert.strictEqual(
      getWorkspaceMenuState(twoPanes, null, true).splitTabRight,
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
    const one = getWorkspaceMenuState(ws(['A'], ['A']), 1440, true)
    assert.strictEqual(one.showNextTab, false)
    assert.strictEqual(one.showPreviousTab, false)

    const none = getWorkspaceMenuState(emptyWorkspace, 1440, true)
    assert.strictEqual(none.showNextTab, false)
    assert.strictEqual(none.showPreviousTab, false)

    const two = getWorkspaceMenuState(ws(['A', 'B'], ['A']), 1440, true)
    assert.strictEqual(two.showNextTab, true)
    assert.strictEqual(two.showPreviousTab, true)
  })

  it('move tab to new window needs two tabs and a movable active repository', () => {
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B'], ['A']), 1440, true)
        .moveTabToNewWindow,
      true
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A'], ['A']), 1440, true).moveTabToNewWindow,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A', 'B'], ['A']), 1440, false)
        .moveTabToNewWindow,
      false
    )

    // No tab at all, and tabs that are not movable either way.
    assert.strictEqual(
      getWorkspaceMenuState(emptyWorkspace, 1440, true).moveTabToNewWindow,
      false
    )
    assert.strictEqual(
      getWorkspaceMenuState(ws(['A'], ['A']), 1440, false).moveTabToNewWindow,
      false
    )
  })
})

describe('isSelectionMovable', () => {
  it('only a repository that is there can move', () => {
    const repository = new Repository('/some/path', 1, null, false)
    const missing = new Repository('/missing/path', 2, null, true)
    const cloning = new CloningRepository(
      '/cloning/path',
      'https://example.test/owner/name.git'
    )

    assert.strictEqual(isSelectionMovable({ repository }), true)
    assert.strictEqual(isSelectionMovable({ repository: missing }), false)
    assert.strictEqual(isSelectionMovable({ repository: cloning }), false)
    assert.strictEqual(isSelectionMovable(null), false)
  })
})
