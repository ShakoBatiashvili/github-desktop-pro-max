import { splitFitsWindow } from '../../lib/workspace/workspace-menu-state'
import { MaxPanes } from '../../lib/workspace/workspace-state'

/**
 * How a click (or Enter) on a tab or a repository-list row opens it: in a new
 * pane for Cmd+click when a split is allowed (`canSplit`), else in the active
 * pane. A selection without an event opens a tab.
 */
export function openModeFromClick(
  event: { readonly metaKey: boolean } | null | undefined,
  canSplit: boolean
): 'tab' | 'split' {
  return event?.metaKey === true && canSplit ? 'split' : 'tab'
}

/**
 * Whether a split may open now: under `MaxPanes` panes, and room for the new
 * pane in a pane area `containerWidth` pixels wide (the split rule, DESIGN
 * 4.7; `null`, not measured, never refuses).
 */
export function canSplitNow(
  paneCount: number,
  containerWidth: number | null
): boolean {
  return paneCount < MaxPanes && splitFitsWindow(paneCount, containerWidth)
}

/**
 * Cmd+click on a repository-list row. App offers the split only while it was
 * allowed at App's last render, and the window may have been resized since,
 * so the rule is checked again with the width at click time: the repository
 * opens in a split when it still holds, else it is selected (a plain click).
 */
export function openRowInSplit<T>(
  repository: T,
  paneCount: number,
  containerWidth: number | null,
  actions: {
    readonly openInSplit: (repository: T) => void
    readonly select: (repository: T) => void
  }
): 'tab' | 'split' {
  if (canSplitNow(paneCount, containerWidth)) {
    actions.openInSplit(repository)
    return 'split'
  }

  actions.select(repository)
  return 'tab'
}
