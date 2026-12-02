import assert from 'node:assert'
import {
  IWorkspaceState,
  MaxPanes,
} from '../../src/lib/workspace/workspace-state'

/**
 * The invariants of the brief, plus the structural ones that follow from the
 * shape of the state. Called after every reducer call in the workspace tests.
 */
export function assertInvariants(s: IWorkspaceState) {
  const unique = (values: ReadonlyArray<unknown>) =>
    new Set(values).size === values.length

  const tabIds = s.tabs.map(t => t.id)
  assert.ok(unique(tabIds), 'tab ids are unique')
  assert.ok(
    unique(s.tabs.map(t => t.repositoryId)),
    'a repository has at most one tab'
  )
  assert.ok(unique(s.panes.map(p => p.id)), 'pane ids are unique')
  assert.ok(unique(s.panes.map(p => p.tabId)), 'a tab is in at most one pane')
  for (const pane of s.panes) {
    assert.ok(tabIds.includes(pane.tabId), 'a pane shows an existing tab')
  }

  assert.ok(s.panes.length <= MaxPanes, 'at most MaxPanes panes')
  assert.strictEqual(
    s.panes.length === 0,
    s.tabs.length === 0,
    'panes exist exactly when tabs exist'
  )

  assert.strictEqual(s.paneWidths.length, s.panes.length, 'one width per pane')
  for (const width of s.paneWidths) {
    assert.ok(Number.isFinite(width) && width > 0, `width ${width} is positive`)
  }
  if (s.panes.length > 0) {
    const sum = s.paneWidths.reduce((a, b) => a + b, 0)
    assert.ok(Math.abs(sum - 1) <= 1e-9, `widths sum to 1 (got ${sum})`)
  }

  if (s.panes.length === 0) {
    assert.strictEqual(s.activePaneId, null)
  } else {
    assert.ok(
      s.panes.some(p => p.id === s.activePaneId),
      'the active pane is a pane'
    )
  }
}
