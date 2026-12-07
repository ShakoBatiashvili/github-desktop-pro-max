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
 * Looks up an id inside the pane that contains `from` (or the document when
 * there is none). With two or more panes each pane renders its own copy of
 * ids like `repository-sidebar`, so `document.getElementById` would find the
 * first pane's. Inside a pane only that pane is searched.
 */
export function getElementByIdInPane(
  from: Element | null,
  id: string
): HTMLElement | null {
  const pane = from?.closest(`.${PaneClassName}`) ?? null
  if (pane === null) {
    return document.getElementById(id)
  }

  // An attribute selector, so that the id needs no CSS escaping.
  const quoted = id.replace(/["\\]/g, '\\$&')
  return pane.querySelector<HTMLElement>(`[id="${quoted}"]`)
}

/**
 * The first match of `selector` inside the active pane. With one pane there is
 * no pane root, so it is the first match in the whole document. While panes
 * are rendered it is never another pane's element, even when the active pane
 * has no match: focusing that element would make its pane the active one.
 * `selector` must be a single selector, not a comma-separated list: only its
 * first part would be scoped to the pane.
 */
export function queryInActivePane<T extends Element>(
  selector: string
): T | null {
  const inActivePane = document.querySelector<T>(
    `.${ActivePaneClassName} ${selector}`
  )
  if (
    inActivePane !== null ||
    document.querySelector(`.${PaneClassName}`) !== null
  ) {
    return inActivePane
  }

  return document.querySelector<T>(selector)
}
