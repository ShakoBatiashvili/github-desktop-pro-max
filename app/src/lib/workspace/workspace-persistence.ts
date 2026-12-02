import { equalPaneWidths, normalizePaneWidths } from './workspace-reducers'
import {
  IWorkspacePane,
  IWorkspaceState,
  IWorkspaceTab,
  MaxPanes,
  PaneId,
  TabId,
  emptyWorkspace,
} from './workspace-state'

/** The version of the saved format. A file with another version is not read. */
const WorkspaceFormatVersion = 1

/** Saves the workspace as JSON, for `deserializeWorkspace` to read back. */
export function serializeWorkspace(s: IWorkspaceState): string {
  return JSON.stringify({
    version: WorkspaceFormatVersion,
    tabs: s.tabs.map(({ id, repositoryId }) => ({ id, repositoryId })),
    panes: s.panes.map(({ id, tabId }) => ({ id, tabId })),
    activePaneId: s.activePaneId,
    paneWidths: s.paneWidths,
  })
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Reads a saved workspace and repairs it. Never throws: anything that is not a
 * version 1 workspace of the right shape (including `null`, a value that is
 * not a string and malformed JSON) gives the empty workspace. Otherwise the
 * result always satisfies the workspace invariants:
 *
 * - tabs of repositories that are not in `validRepositoryIds`, second and later
 *   tabs of a repository, and tabs that repeat an earlier tab id are dropped;
 * - panes that show a dropped or unknown tab or a tab that an earlier pane
 *   shows, and panes that repeat an earlier pane id, are dropped, and at most
 *   `MaxPanes` (the first ones) are kept;
 * - the widths are normalized, or are equal fractions when they are missing,
 *   invalid or do not match the panes that are left;
 * - the active pane is the first pane when the saved one is not a pane.
 */
export function deserializeWorkspace(
  json: string | null,
  validRepositoryIds: ReadonlySet<number>
): IWorkspaceState {
  try {
    return repair(json, validRepositoryIds)
  } catch {
    return emptyWorkspace
  }
}

function repair(
  json: unknown,
  validRepositoryIds: ReadonlySet<number>
): IWorkspaceState {
  if (typeof json !== 'string') {
    return emptyWorkspace
  }

  const saved: unknown = JSON.parse(json)
  if (
    !isRecord(saved) ||
    saved.version !== WorkspaceFormatVersion ||
    !Array.isArray(saved.tabs) ||
    !Array.isArray(saved.panes)
  ) {
    return emptyWorkspace
  }

  const tabs: IWorkspaceTab[] = []
  const tabIds = new Set<TabId>()
  const repositoryIds = new Set<number>()
  for (const entry of saved.tabs) {
    if (
      isRecord(entry) &&
      typeof entry.id === 'string' &&
      typeof entry.repositoryId === 'number' &&
      validRepositoryIds.has(entry.repositoryId) &&
      !tabIds.has(entry.id) &&
      !repositoryIds.has(entry.repositoryId)
    ) {
      tabs.push({ id: entry.id, repositoryId: entry.repositoryId })
      tabIds.add(entry.id)
      repositoryIds.add(entry.repositoryId)
    }
  }

  if (tabs.length === 0) {
    return emptyWorkspace
  }

  const panes: IWorkspacePane[] = []
  const paneIds = new Set<PaneId>()
  const shownTabIds = new Set<TabId>()
  for (const entry of saved.panes) {
    if (
      panes.length < MaxPanes &&
      isRecord(entry) &&
      typeof entry.id === 'string' &&
      typeof entry.tabId === 'string' &&
      tabIds.has(entry.tabId) &&
      !paneIds.has(entry.id) &&
      !shownTabIds.has(entry.tabId)
    ) {
      panes.push({ id: entry.id, tabId: entry.tabId })
      paneIds.add(entry.id)
      shownTabIds.add(entry.tabId)
    }
  }

  if (panes.length === 0) {
    // Every pane was lost but some tabs remain: show the first tab. There is no
    // id factory here, so the pane id is derived from the tab id (and made to
    // differ from every tab id, so that tab and pane ids stay distinct).
    let id = `${tabs[0].id}-pane`
    while (tabIds.has(id)) {
      id += '-'
    }
    panes.push({ id, tabId: tabs[0].id })
  }

  const activePaneId = panes.some(pane => pane.id === saved.activePaneId)
    ? (saved.activePaneId as PaneId)
    : panes[0].id

  return {
    tabs,
    panes,
    activePaneId,
    paneWidths: repairWidths(saved.paneWidths, panes.length),
  }
}

/**
 * The saved widths if they are usable for `count` panes (normalized), else
 * equal fractions.
 */
function repairWidths(widths: unknown, count: number): ReadonlyArray<number> {
  if (
    !Array.isArray(widths) ||
    widths.length !== count ||
    !widths.every(w => typeof w === 'number' && Number.isFinite(w) && w > 0)
  ) {
    return equalPaneWidths(count)
  }

  // Widths of wildly different magnitudes can underflow to 0 when normalized.
  const normalized = normalizePaneWidths(widths)
  return normalized.every(width => width > 0)
    ? normalized
    : equalPaneWidths(count)
}
