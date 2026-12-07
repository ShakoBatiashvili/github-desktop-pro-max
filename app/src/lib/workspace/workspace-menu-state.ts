import { CloningRepository } from '../../models/cloning-repository'
import { Repository } from '../../models/repository'
import { MinPaneWidth } from './pane-layout'
import { canMoveTab } from './tab-move'
import { nextHiddenTabId } from './workspace-selectors'
import { IWorkspaceState, MaxPanes } from './workspace-state'

// Which workspace menu items are enabled. Pure: the width is passed in, so the
// menu, App and the tab strip can ask the same questions.

/** The enabled state of the workspace items of the application menu. */
export interface IWorkspaceMenuState {
  /** File > Close Tab (Cmd+W): closes the window with fewer than two tabs. */
  readonly closeTab: boolean

  /** View > Split Tab Right (Cmd+\). */
  readonly splitTabRight: boolean

  /** View > Show Next Tab (Cmd+Shift+]). */
  readonly showNextTab: boolean

  /** View > Show Previous Tab (Cmd+Shift+[). */
  readonly showPreviousTab: boolean

  /** Window > Move Tab to New Window (no accelerator). */
  readonly moveTabToNewWindow: boolean
}

/**
 * The new pane would be visible: floor(containerWidth / MinPaneWidth) >=
 * max(paneCount, 1) + 1. null (not measured yet) never refuses.
 *
 * A split adds a pane at the right, and the layout hides panes from the right
 * when they do not fit at `MinPaneWidth` (DESIGN 4.7), so without this rule
 * the new, active pane could be hidden at once.
 */
export function splitFitsWindow(
  paneCount: number,
  containerWidth: number | null
): boolean {
  if (containerWidth === null) {
    return true
  }

  return Math.floor(containerWidth / MinPaneWidth) >= Math.max(paneCount, 1) + 1
}

/**
 * Whether the repository a window shows (its selected state, `null` when none)
 * can move to another window: it is neither cloning nor missing, the rule the
 * store applies to a move (`canMoveTab`).
 */
export function isSelectionMovable(
  selection: {
    readonly repository: Repository | CloningRepository
  } | null
): boolean {
  if (selection === null) {
    return false
  }

  const { repository } = selection
  return canMoveTab({
    isCloning: repository instanceof CloningRepository,
    isMissing: repository instanceof Repository && repository.missing,
  })
}

/**
 * The menu items for the workspace `s` in a window whose pane area is
 * `containerWidth` pixels wide (`null` when that is not known).
 * `activeTabMovable` is whether the active tab's repository can move to
 * another window (`isSelectionMovable`).
 */
export function getWorkspaceMenuState(
  s: IWorkspaceState,
  containerWidth: number | null,
  activeTabMovable: boolean
): IWorkspaceMenuState {
  const canCycle = s.tabs.length >= 2

  return {
    closeTab: true,
    splitTabRight:
      s.panes.length < MaxPanes &&
      nextHiddenTabId(s) !== null &&
      splitFitsWindow(s.panes.length, containerWidth),
    showNextTab: canCycle,
    showPreviousTab: canCycle,
    moveTabToNewWindow: s.tabs.length >= 2 && activeTabMovable,
  }
}
