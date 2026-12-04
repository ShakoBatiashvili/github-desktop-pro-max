import { FoldoutType } from '../../lib/app-state'
import { PaneId } from '../../lib/workspace/workspace-state'

/**
 * The foldouts that open from the active pane's header with two or more panes
 * (from the toolbar with one). The others (repository list, app menu, add
 * menu) belong to the window.
 */
export const PaneHeaderFoldouts: ReadonlyArray<FoldoutType> = [
  FoldoutType.Branch,
  FoldoutType.PushPull,
  FoldoutType.Worktree,
]

/**
 * The foldout to close because the active pane changed: a header foldout
 * opened for the previous pane would otherwise stay open under the header of
 * another pane, for another repository. `null` when the active pane is the
 * same or when the open foldout (if any) is not a header foldout.
 */
export function foldoutToCloseOnPaneChange(
  previousActivePaneId: PaneId | null,
  activePaneId: PaneId | null,
  currentFoldout: FoldoutType | null
): FoldoutType | null {
  if (previousActivePaneId === activePaneId || currentFoldout === null) {
    return null
  }

  return PaneHeaderFoldouts.includes(currentFoldout) ? currentFoldout : null
}
