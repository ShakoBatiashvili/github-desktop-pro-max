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
