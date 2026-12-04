// Which pane an element belongs to. With two or more panes several copies of
// the same component are mounted at once (one per pane), and the ones that
// listen on `window` or `document` must act only in the active pane. With one
// pane there is no `.workspace-pane` ancestor, so every check passes.

/** The class of every pane root (see pane.tsx). */
export const PaneClassName = 'workspace-pane'

/** The extra class of the focused pane's root. */
export const ActivePaneClassName = 'workspace-pane--active'

/** The extra class of every other pane's root. */
export const InactivePaneClassName = 'workspace-pane--inactive'

/** Whether the element is inside a pane that is not the active pane. */
export function isInsideInactivePane(element: Element | null): boolean {
  return (element?.closest(`.${InactivePaneClassName}`) ?? null) !== null
}

/**
 * The first match of `selector` inside the active pane, else the first match
 * in the whole document (one pane: there is no pane root). `selector` must be
 * a single selector, not a comma-separated list: only its first part would be
 * scoped to the pane.
 */
export function queryInActivePane<T extends Element>(
  selector: string
): T | null {
  return (
    document.querySelector<T>(`.${ActivePaneClassName} ${selector}`) ??
    document.querySelector<T>(selector)
  )
}
