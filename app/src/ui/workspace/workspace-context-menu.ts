import { IMenuItem } from '../../lib/menu-item'
import { MinPaneWidth } from '../../lib/workspace/pane-layout'
import { canMoveTab, canMoveTabToNewWindow } from '../../lib/workspace/tab-move'
import { KeyboardResizeStepPx, resizeAtDivider } from './pane-resize'
import { IWorkspaceTabView } from './workspace-view'

// The native context menus of a tab and of a divider between panes. Pure: the
// menus are data; App shows them with `showContextualMenu`.

/** How far Widen Left Pane / Widen Right Pane move a divider (DESIGN 4.6). */
export const DividerMenuStepPx = 4 * KeyboardResizeStepPx

/** The two neighbours of a divider may share two thirds from this width. */
const TwoThirdsMinTotalPx = 3 * MinPaneWidth

const separator: IMenuItem = { type: 'separator' }

/** What a tab's menu does; App binds each to the tab it was opened on. */
export interface ITabContextMenuActions {
  readonly openInNewWindow: () => void
  readonly moveToNewWindow: () => void
  readonly moveToWindow: (windowId: number) => void

  /** Through `reorderTab` (16b). */
  readonly moveLeft: () => void
  readonly moveRight: () => void
  readonly close: () => void
}

/**
 * The menu of a tab at `index` in a strip of `tabCount` tabs (DESIGN 9.5):
 * Open in New Window, Move to New Window, Move to Window (one item per other
 * window in `moveTargets`), Move Tab Left, Move Tab Right and Close Tab. Move
 * Tab Left and Right are the single-pointer and menu alternative to dragging
 * (DESIGN 10.4 item 12). The only tab cannot be closed from here (its close
 * button closes the window), nor moved to a new window (Decision 5), but it can
 * move into another open one.
 */
export function buildTabContextMenu(
  view: IWorkspaceTabView,
  index: number,
  tabCount: number,
  moveTargets: ReadonlyArray<{
    readonly windowId: number
    readonly label: string
  }>,
  actions: ITabContextMenuActions
): ReadonlyArray<IMenuItem> {
  return [
    {
      label: 'Open in New Window',
      action: actions.openInNewWindow,
      enabled: canMoveTab(view),
    },
    {
      label: 'Move to New Window',
      action: actions.moveToNewWindow,
      enabled: canMoveTabToNewWindow(tabCount, view),
    },
    {
      label: 'Move to Window',
      enabled: canMoveTab(view) && moveTargets.length > 0,
      // No submenu without a target: an empty one would open as a blank flyout.
      submenu:
        moveTargets.length > 0
          ? moveTargets.map(({ windowId, label }) => ({
              label,
              action: () => actions.moveToWindow(windowId),
            }))
          : undefined,
    },
    separator,
    {
      label: 'Move Tab Left',
      action: actions.moveLeft,
      enabled: index > 0,
    },
    {
      label: 'Move Tab Right',
      action: actions.moveRight,
      enabled: index < tabCount - 1,
    },
    separator,
    {
      label: 'Close Tab',
      action: actions.close,
      enabled: tabCount >= 2,
    },
  ]
}

/** A resize the divider menu offers (DESIGN 4.6). */
export type DividerMenuResize =
  | 'equal'
  | 'left-two-thirds'
  | 'right-two-thirds'
  | 'widen-left'
  | 'widen-right'

/**
 * The divider's native menu (DESIGN 4.6, 10.4 item 13). widthsPx = the visible
 * panes' widths; the divider sits between pane dividerIndex and dividerIndex +
 * 1. L, R = those two widths, T = L + R.
 */
export function buildDividerContextMenu(
  widthsPx: ReadonlyArray<number>,
  dividerIndex: number,
  actions: {
    readonly makeEqual: () => void
    readonly leftTwoThirds: () => void
    readonly rightTwoThirds: () => void
    readonly widenLeft: () => void
    readonly widenRight: () => void
  }
): ReadonlyArray<IMenuItem> {
  const left = widthsPx[dividerIndex] ?? 0
  const right = widthsPx[dividerIndex + 1] ?? 0
  const total = left + right
  const spread =
    widthsPx.length > 0 ? Math.max(...widthsPx) - Math.min(...widthsPx) : 0

  return [
    {
      label: 'Make Panes Equal Width',
      action: actions.makeEqual,
      enabled: spread > 1,
    },
    {
      label: 'Make Left Pane Two Thirds',
      action: actions.leftTwoThirds,
      enabled: total >= TwoThirdsMinTotalPx,
    },
    {
      label: 'Make Right Pane Two Thirds',
      action: actions.rightTwoThirds,
      enabled: total >= TwoThirdsMinTotalPx,
    },
    separator,
    {
      label: 'Widen Left Pane',
      action: actions.widenLeft,
      enabled: right > MinPaneWidth,
    },
    {
      label: 'Widen Right Pane',
      action: actions.widenRight,
      enabled: left > MinPaneWidth,
    },
  ]
}

/**
 * The visible pane widths after a divider menu item, in pixels. Only the two
 * neighbours of the divider change (as with a keyboard step, through
 * `resizeAtDivider`, so neither goes under `MinPaneWidth`), except for
 * `'equal'`, which gives every visible pane the same share. The caller turns
 * the result into fractions with `pixelsToFractions` and writes the store once.
 */
export function resizeForDividerMenu(
  widthsPx: ReadonlyArray<number>,
  dividerIndex: number,
  resize: DividerMenuResize
): ReadonlyArray<number> {
  const left = widthsPx[dividerIndex] ?? 0
  const right = widthsPx[dividerIndex + 1] ?? 0
  const total = left + right
  const moveBy = (deltaPx: number) =>
    resizeAtDivider(widthsPx, dividerIndex, deltaPx, MinPaneWidth)

  switch (resize) {
    case 'equal': {
      const sum = widthsPx.reduce((a, b) => a + b, 0)
      return widthsPx.map(() => sum / widthsPx.length)
    }
    case 'left-two-thirds':
      return moveBy(Math.round((2 * total) / 3) - left)
    case 'right-two-thirds':
      return moveBy(total - Math.round((2 * total) / 3) - left)
    case 'widen-left':
      return moveBy(DividerMenuStepPx)
    case 'widen-right':
      return moveBy(-DividerMenuStepPx)
  }
}
