/** The id of a tab in a window's workspace. */
export type TabId = string

/** The id of a pane in a window's workspace. */
export type PaneId = string

/** A tab in the tab strip: one repository, at most one tab per repository. */
export interface IWorkspaceTab {
  readonly id: TabId
  readonly repositoryId: number
}

/** A pane (a column) showing one tab. A tab is shown in at most one pane. */
export interface IWorkspacePane {
  readonly id: PaneId
  readonly tabId: TabId
}

/**
 * The tabs and split panes of one window. Pure data: every function in
 * workspace-reducers.ts returns a new state and never mutates its input.
 */
export interface IWorkspaceState {
  /** The tab strip, in display order. */
  readonly tabs: ReadonlyArray<IWorkspaceTab>

  /** The panes, left to right. `[]` when there are no tabs, else 1..MaxPanes. */
  readonly panes: ReadonlyArray<IWorkspacePane>

  /** The focused pane, `null` only when there are no panes. */
  readonly activePaneId: PaneId | null

  /** The width of each pane as a fraction of the pane area: sums to 1, same length as `panes`. */
  readonly paneWidths: ReadonlyArray<number>
}

/** The most panes a window shows at once. */
export const MaxPanes = 3

/**
 * The smallest fraction of the pane area a pane may take when it is resized
 * (as long as `panes.length * MinPaneFraction <= 1`). The pixel minimum of a
 * pane (480 px) is enforced by the layout code, not here.
 */
export const MinPaneFraction = 0.15

/**
 * A workspace with no tabs, no panes and nothing focused. It is shared (the
 * reducers return it as it is), so it is frozen, arrays included.
 */
export const emptyWorkspace: IWorkspaceState = Object.freeze({
  tabs: Object.freeze([]),
  panes: Object.freeze([]),
  activePaneId: null,
  paneWidths: Object.freeze([]),
})
