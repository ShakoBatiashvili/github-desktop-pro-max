import { IWorkspaceState, PaneId, TabId } from './workspace-state'

// Read-only questions about a workspace that the store, the menus and the
// keyboard shortcuts ask. They never change the state and never throw: an id
// that is not in the state gives `null`.

/** The tab shown in the active pane, or `null` when nothing is focused. */
export function activeTabId(s: IWorkspaceState): TabId | null {
  const pane = s.panes.find(p => p.id === s.activePaneId)
  if (pane === undefined || !s.tabs.some(tab => tab.id === pane.tabId)) {
    return null
  }
  return pane.tabId
}

/** The tab of the repository, or `null` when it has none. */
export function tabIdForRepository(
  s: IWorkspaceState,
  repositoryId: number
): TabId | null {
  const tab = s.tabs.find(t => t.repositoryId === repositoryId)
  return tab === undefined ? null : tab.id
}

/** The pane that shows the tab, or `null` when the tab is hidden or unknown. */
export function paneIdForTab(s: IWorkspaceState, tabId: TabId): PaneId | null {
  const pane = s.panes.find(p => p.tabId === tabId)
  return pane === undefined ? null : pane.id
}

/**
 * The first tab that no pane shows, searching to the right of the active tab
 * and wrapping around the end of the strip. `null` when every tab is visible.
 */
export function nextHiddenTabId(s: IWorkspaceState): TabId | null {
  const count = s.tabs.length
  const active = activeTabId(s)
  // Without an active tab the search starts at the first tab.
  const start = s.tabs.findIndex(tab => tab.id === active)
  const shown = new Set(s.panes.map(pane => pane.tabId))

  // The last step lands on the active tab itself, which is shown.
  for (let offset = 1; offset <= count; offset++) {
    const tab = s.tabs[(start + offset) % count]
    if (!shown.has(tab.id)) {
      return tab.id
    }
  }

  return null
}

/**
 * The tab after (`1`) or before (`-1`) the active tab in the strip, wrapping
 * around. `null` with fewer than two tabs. The tab may be shown in another
 * pane: showing it then focuses that pane.
 */
export function cycleTabId(
  s: IWorkspaceState,
  direction: 1 | -1
): TabId | null {
  const count = s.tabs.length
  if (count < 2) {
    return null
  }

  const active = activeTabId(s)
  const index = s.tabs.findIndex(tab => tab.id === active)
  if (index === -1) {
    return null
  }

  return s.tabs[(index + direction + count) % count].id
}

/**
 * The tab a "go to tab <digit>" shortcut selects: the digits 1 to 8 are strip
 * positions (1 is the first tab), 9 is always the last tab. `null` when there is
 * no such tab or the digit is not an integer from 1 to 9.
 */
export function tabIdForShortcutIndex(
  s: IWorkspaceState,
  digit: number
): TabId | null {
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) {
    return null
  }

  const tab = digit === 9 ? s.tabs[s.tabs.length - 1] : s.tabs[digit - 1]
  return tab === undefined ? null : tab.id
}
