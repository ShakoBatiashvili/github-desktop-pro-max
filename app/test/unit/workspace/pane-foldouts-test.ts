import { describe, it } from 'node:test'
import assert from 'node:assert'

import {
  PaneHeaderFoldouts,
  foldoutToCloseOnPaneChange,
} from '../../../src/ui/workspace/pane-foldouts'
import { FoldoutType } from '../../../src/lib/app-state'

describe('pane-foldouts', () => {
  it('the pane header hosts the branch, push/pull and worktree foldouts', () => {
    assert.deepStrictEqual(PaneHeaderFoldouts, [
      FoldoutType.Branch,
      FoldoutType.PushPull,
      FoldoutType.Worktree,
    ])
  })

  it('closes the branch foldout when the active pane changes', () => {
    assert.strictEqual(
      foldoutToCloseOnPaneChange('p1', 'p2', FoldoutType.Branch),
      FoldoutType.Branch
    )
    // The other two header foldouts close as well.
    assert.strictEqual(
      foldoutToCloseOnPaneChange('p2', 'p1', FoldoutType.PushPull),
      FoldoutType.PushPull
    )
    assert.strictEqual(
      foldoutToCloseOnPaneChange('p1', 'p3', FoldoutType.Worktree),
      FoldoutType.Worktree
    )
    // The workspace was emptied or restored: still a change of pane.
    assert.strictEqual(
      foldoutToCloseOnPaneChange('p1', null, FoldoutType.Branch),
      FoldoutType.Branch
    )
    assert.strictEqual(
      foldoutToCloseOnPaneChange(null, 'p1', FoldoutType.Branch),
      FoldoutType.Branch
    )
  })

  it('keeps the repository foldout open', () => {
    // The repository list, the app menu and the add menu are window chrome,
    // not part of a pane header.
    for (const foldout of [
      FoldoutType.Repository,
      FoldoutType.AppMenu,
      FoldoutType.AddMenu,
    ]) {
      assert.strictEqual(foldoutToCloseOnPaneChange('p1', 'p2', foldout), null)
    }
    assert.strictEqual(foldoutToCloseOnPaneChange('p1', 'p2', null), null)
  })

  it('does nothing when the active pane is unchanged', () => {
    for (const foldout of PaneHeaderFoldouts) {
      assert.strictEqual(foldoutToCloseOnPaneChange('p2', 'p2', foldout), null)
    }
    assert.strictEqual(
      foldoutToCloseOnPaneChange(null, null, FoldoutType.Branch),
      null
    )
  })
})
