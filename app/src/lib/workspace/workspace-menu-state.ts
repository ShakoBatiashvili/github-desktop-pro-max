import { MinPaneWidth } from './pane-layout'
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
 * The menu items for the workspace `s` in a window whose pane area is
 * `containerWidth` pixels wide (`null` when that is not known).
 */
export function getWorkspaceMenuState(
  s: IWorkspaceState,
  containerWidth: number | null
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
  }
}
