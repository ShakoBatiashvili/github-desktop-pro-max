import {
  IWorkspacePane,
  IWorkspaceState,
  IWorkspaceTab,
  MaxPanes,
  MinPaneFraction,
  PaneId,
  TabId,
  emptyWorkspace,
} from './workspace-state'

// Every function in this file is pure: it returns a new state (or the very
// same state when there is nothing to change) and never mutates its input.
// Ids come from the injected `newId`, which is the only source of tab and
// pane ids.

/** How far the pane widths may be from summing to 1 before they are rescaled. */
const WidthTolerance = 1e-9

const sum = (values: ReadonlyArray<number>) =>
  values.reduce((total, value) => total + value, 0)

/** `count` equal fractions of the pane area. */
export function equalPaneWidths(count: number): ReadonlyArray<number> {
  return Array.from({ length: count }, () => 1 / count)
}

/**
 * Scales positive widths so that they sum to 1. Widths that already do (within
 * 1e-9) are returned as they are, so that a valid state does not drift when it
 * is saved and restored. Falls back to equal fractions when the total is not a
 * positive finite number.
 */
export function normalizePaneWidths(
  widths: ReadonlyArray<number>
): ReadonlyArray<number> {
  const total = sum(widths)

  if (!Number.isFinite(total) || total <= 0) {
    return equalPaneWidths(widths.length)
  }

  if (Math.abs(total - 1) <= WidthTolerance) {
    return [...widths]
  }

  return widths.map(width => width / total)
}

/**
 * Normalizes the widths (negative ones count as 0) and keeps each one at or
 * above `MinPaneFraction`: a pane that falls below it is pinned at the minimum
 * and the other panes share what is left in proportion to their widths. That
 * can push another pane under the minimum, so it repeats until nothing changes.
 * Normalizing after clamping, as a single pass, would undo the clamp.
 */
function fitPaneWidths(widths: ReadonlyArray<number>): ReadonlyArray<number> {
  const count = widths.length
  const fractions = normalizePaneWidths(widths.map(width => Math.max(width, 0)))

  // With so many panes that they cannot all have the minimum, skip it.
  if (count * MinPaneFraction > 1) {
    return fractions
  }

  const pinned = fractions.map(() => false)
  let result = fractions

  for (;;) {
    let pinnedMore = false
    result.forEach((width, i) => {
      if (!pinned[i] && width < MinPaneFraction) {
        pinned[i] = true
        pinnedMore = true
      }
    })

    if (!pinnedMore) {
      return result
    }

    const freeTotal = sum(fractions.filter((_, i) => !pinned[i]))
    const remaining = 1 - pinned.filter(Boolean).length * MinPaneFraction
    if (freeTotal <= 0 || remaining <= 0) {
      return equalPaneWidths(count)
    }

    result = fractions.map((width, i) =>
      pinned[i] ? MinPaneFraction : (width / freeTotal) * remaining
    )
  }
}

const findTabById = (s: IWorkspaceState, tabId: TabId) =>
  s.tabs.find(tab => tab.id === tabId)

const findTabByRepository = (s: IWorkspaceState, repositoryId: number) =>
  s.tabs.find(tab => tab.repositoryId === repositoryId)

const findPaneShowing = (s: IWorkspaceState, tabId: TabId) =>
  s.panes.find(pane => pane.tabId === tabId)

/** The index of the active pane, or -1 when there is none. */
const activePaneIndex = (s: IWorkspaceState) =>
  s.panes.findIndex(pane => pane.id === s.activePaneId)

/** A workspace with a single pane showing `tab`, which is active. */
function singlePaneWorkspace(
  tabs: ReadonlyArray<IWorkspaceTab>,
  tab: IWorkspaceTab,
  newId: () => string
): IWorkspaceState {
  const pane: IWorkspacePane = { id: newId(), tabId: tab.id }
  return { tabs, panes: [pane], activePaneId: pane.id, paneWidths: [1] }
}

/**
 * Removes the pane at `index` from a workspace whose tab strip is `tabs`. The
 * other widths are rescaled to sum to 1. When the closed pane was active, the
 * pane to its right becomes active, else the one to its left.
 */
function removePaneAt(
  s: IWorkspaceState,
  index: number,
  tabs: ReadonlyArray<IWorkspaceTab>
): IWorkspaceState {
  const closed = s.panes[index]
  const panes = s.panes.filter((_, i) => i !== index)

  if (panes.length === 0) {
    return { tabs, panes: [], activePaneId: null, paneWidths: [] }
  }

  const neighbour = panes[index] ?? panes[index - 1]

  return {
    tabs,
    panes,
    activePaneId: s.activePaneId === closed.id ? neighbour.id : s.activePaneId,
    paneWidths: normalizePaneWidths(s.paneWidths.filter((_, i) => i !== index)),
  }
}

/**
 * Opens a repository. A repository that already has a tab never gets a second
 * one: if it is visible its pane is focused (whatever the mode), otherwise it
 * is shown in the active pane (`'tab'`) or in a new pane (`'split'`). A new
 * repository gets a tab at the end of the strip, shown the same way. In an
 * empty workspace both modes create the first pane. Afterwards the active pane
 * shows the repository.
 *
 * When `'split'` has no room left (already `MaxPanes` panes) the repository is
 * shown in the active pane instead, so that opening it always shows it.
 */
export function openRepository(
  s: IWorkspaceState,
  repositoryId: number,
  mode: 'tab' | 'split',
  newId: () => string
): IWorkspaceState {
  const existing = findTabByRepository(s, repositoryId)

  if (existing !== undefined) {
    const visiblePane = findPaneShowing(s, existing.id)
    if (visiblePane !== undefined) {
      return focusPane(s, visiblePane.id)
    }
    if (s.panes.length === 0) {
      return singlePaneWorkspace(s.tabs, existing, newId)
    }
    return mode === 'split'
      ? splitOrShow(s, existing.id, newId)
      : showTabInActivePane(s, existing.id)
  }

  const tab: IWorkspaceTab = { id: newId(), repositoryId }
  const withTab: IWorkspaceState = { ...s, tabs: [...s.tabs, tab] }

  if (s.panes.length === 0) {
    return singlePaneWorkspace(withTab.tabs, tab, newId)
  }

  return mode === 'split'
    ? splitOrShow(withTab, tab.id, newId)
    : showTabInActivePane(withTab, tab.id)
}

/** Splits the tab into a new pane, or shows it in the active pane at `MaxPanes`. */
function splitOrShow(s: IWorkspaceState, tabId: TabId, newId: () => string) {
  return s.panes.length >= MaxPanes
    ? showTabInActivePane(s, tabId)
    : splitTab(s, tabId, newId)
}

/** Makes the pane the active pane. Unknown panes change nothing. */
export function focusPane(s: IWorkspaceState, paneId: PaneId): IWorkspaceState {
  if (s.activePaneId === paneId || !s.panes.some(pane => pane.id === paneId)) {
    return s
  }

  return { ...s, activePaneId: paneId }
}

/**
 * Shows the tab in the active pane. The tab it replaces stays in the strip,
 * hidden. A tab appears in at most one pane, so a tab that is already visible
 * is focused where it is instead. Unknown tabs change nothing.
 */
export function showTabInActivePane(
  s: IWorkspaceState,
  tabId: TabId
): IWorkspaceState {
  if (findTabById(s, tabId) === undefined) {
    return s
  }

  const visiblePane = findPaneShowing(s, tabId)
  if (visiblePane !== undefined) {
    return focusPane(s, visiblePane.id)
  }

  const index = activePaneIndex(s)
  if (index === -1) {
    return s
  }

  return {
    ...s,
    panes: s.panes.map((pane, i) => (i === index ? { ...pane, tabId } : pane)),
  }
}

/**
 * Removes the tab. The pane that showed it switches to the next tab of the
 * strip that no other pane shows (the first one to the right of the closed tab,
 * else the first one to its left), or closes when there is none. When the
 * closed pane was active, focus moves to the pane on its right, else on its
 * left. Closing the last tab yields the empty workspace. Unknown tabs change
 * nothing.
 */
export function closeTab(s: IWorkspaceState, tabId: TabId): IWorkspaceState {
  const index = s.tabs.findIndex(tab => tab.id === tabId)
  if (index === -1) {
    return s
  }

  const tabs = s.tabs.filter((_, i) => i !== index)
  if (tabs.length === 0) {
    return emptyWorkspace
  }

  const paneIndex = s.panes.findIndex(pane => pane.tabId === tabId)
  if (paneIndex === -1) {
    return { ...s, tabs }
  }

  const shownElsewhere = new Set(
    s.panes.filter((_, i) => i !== paneIndex).map(pane => pane.tabId)
  )

  // The first free tab to the right of the closed one, else the first free tab
  // to the left (scanning away from it). `s.tabs` still holds the closed tab.
  const rightOfClosed = s.tabs.slice(index + 1)
  const leftOfClosed = s.tabs.slice(0, index).reverse()
  const replacement = [...rightOfClosed, ...leftOfClosed].find(
    tab => !shownElsewhere.has(tab.id)
  )

  if (replacement !== undefined) {
    return {
      ...s,
      tabs,
      panes: s.panes.map((pane, i) =>
        i === paneIndex ? { ...pane, tabId: replacement.id } : pane
      ),
    }
  }

  return removePaneAt(s, paneIndex, tabs)
}

/**
 * Moves the tab to `toIndex` in the strip (clamped to the strip). The panes
 * keep pointing at the same tabs. Unknown tabs and moves that change nothing
 * return the same state.
 */
export function reorderTab(
  s: IWorkspaceState,
  tabId: TabId,
  toIndex: number
): IWorkspaceState {
  const from = s.tabs.findIndex(tab => tab.id === tabId)
  if (from === -1 || Number.isNaN(toIndex)) {
    return s
  }

  const to = Math.min(Math.max(Math.trunc(toIndex), 0), s.tabs.length - 1)
  if (to === from) {
    return s
  }

  const tabs = [...s.tabs]
  const [moved] = tabs.splice(from, 1)
  tabs.splice(to, 0, moved)
  return { ...s, tabs }
}

/** The pane fractions after inserting a new pane of equal share at index. */
export function splitPaneWidths(
  paneWidths: ReadonlyArray<number>,
  index: number
): ReadonlyArray<number> {
  const count = paneWidths.length
  const widths = paneWidths.map(width => (width * count) / (count + 1))
  widths.splice(index, 0, 1 / (count + 1))
  return normalizePaneWidths(widths)
}

/**
 * Shows the tab in a new pane immediately to the right of the active pane
 * (`placement: 'active'`, the default) or after the last pane (`'end'`, a drop
 * on the split zone at the window's right edge). The new pane becomes active.
 * It takes 1/(n+1) of the width and the n existing panes keep their
 * proportions in the rest. A tab that is already visible is focused instead
 * (no duplicate pane for it), and nothing happens at `MaxPanes` panes or for
 * an unknown tab.
 */
export function splitTab(
  s: IWorkspaceState,
  tabId: TabId,
  newId: () => string,
  options?: { readonly placement?: 'active' | 'end' }
): IWorkspaceState {
  if (findTabById(s, tabId) === undefined) {
    return s
  }

  const visiblePane = findPaneShowing(s, tabId)
  if (visiblePane !== undefined) {
    return focusPane(s, visiblePane.id)
  }

  const count = s.panes.length
  if (count >= MaxPanes) {
    return s
  }

  // Right of the active pane; at the far right if asked to or if, wrongly,
  // none is active.
  const active = activePaneIndex(s)
  const at = options?.placement === 'end' || active === -1 ? count : active + 1
  const pane: IWorkspacePane = { id: newId(), tabId }

  return {
    ...s,
    panes: [...s.panes.slice(0, at), pane, ...s.panes.slice(at)],
    activePaneId: pane.id,
    paneWidths: splitPaneWidths(s.paneWidths, at),
  }
}

/**
 * Closes the pane but keeps its tab in the strip, hidden. The other widths are
 * rescaled to sum to 1 and, if the pane was active, focus moves to the pane on
 * its right, else on its left. Does nothing when only one pane remains or the
 * pane is unknown.
 */
export function closePane(s: IWorkspaceState, paneId: PaneId): IWorkspaceState {
  const index = s.panes.findIndex(pane => pane.id === paneId)
  if (index === -1 || s.panes.length <= 1) {
    return s
  }

  return removePaneAt(s, index, s.tabs)
}

/**
 * Sets the pane widths. They are normalized to sum to 1 and each pane is kept
 * at or above `MinPaneFraction`. Returns the same state when there is not
 * exactly one width per pane or a width is not a finite number.
 */
export function resizePanes(
  s: IWorkspaceState,
  widths: ReadonlyArray<number>
): IWorkspaceState {
  if (
    s.panes.length === 0 ||
    widths.length !== s.panes.length ||
    !widths.every(Number.isFinite)
  ) {
    return s
  }

  return { ...s, paneWidths: fitPaneWidths(widths) }
}

/** Removes the tab of the repository, like `closeTab`. */
export function removeRepository(
  s: IWorkspaceState,
  repositoryId: number
): IWorkspaceState {
  const tab = findTabByRepository(s, repositoryId)
  return tab === undefined ? s : closeTab(s, tab.id)
}

/**
 * Points the tab of `fromRepositoryId` at `toRepositoryId`, keeping the tab id,
 * its place in the strip, its pane and the focus. This is for a repository that
 * becomes another one: a finished clone, a switched or recovered worktree.
 *
 * When `toRepositoryId` already has a tab the repository would get a second
 * one, so the `from` tab is closed instead (`closeTab` rules) and, if it was
 * shown in the active pane, the `to` tab is shown there (`showTabInActivePane`,
 * which focuses the pane that already shows it). Unknown `fromRepositoryId` and
 * `from === to` return the same state.
 */
export function replaceRepository(
  s: IWorkspaceState,
  fromRepositoryId: number,
  toRepositoryId: number
): IWorkspaceState {
  const from = findTabByRepository(s, fromRepositoryId)
  if (from === undefined || fromRepositoryId === toRepositoryId) {
    return s
  }

  const to = findTabByRepository(s, toRepositoryId)
  if (to === undefined) {
    return {
      ...s,
      tabs: s.tabs.map(tab =>
        tab === from ? { ...tab, repositoryId: toRepositoryId } : tab
      ),
    }
  }

  const wasInActivePane = findPaneShowing(s, from.id)?.id === s.activePaneId
  const closed = closeTab(s, from.id)
  return wasInActivePane ? showTabInActivePane(closed, to.id) : closed
}

/** The repository ids of the tabs shown in the panes, in pane order. */
export function visibleRepositoryIds(
  s: IWorkspaceState
): ReadonlyArray<number> {
  const ids: number[] = []
  for (const pane of s.panes) {
    const tab = findTabById(s, pane.tabId)
    if (tab !== undefined) {
      ids.push(tab.repositoryId)
    }
  }
  return ids
}

/** The repository shown in the active pane, or `null`. */
export function activeRepositoryId(s: IWorkspaceState): number | null {
  const pane = s.panes.find(p => p.id === s.activePaneId)
  const tab = pane === undefined ? undefined : findTabById(s, pane.tabId)
  return tab === undefined ? null : tab.repositoryId
}
