// Moving a tab to another window: what is asked, what comes back, and the
// rules for the "Move to Window" menu and for dragging a tab out of the strip.
// Pure, so that the main process and the renderer can both use it.

import { IRect } from './window-placement'

/** Where a tab goes: a new window (opened at a drop point, if any) or an open one. */
export type MoveTabTarget =
  | {
      readonly kind: 'new-window'
      readonly at: { readonly x: number; readonly y: number } | null
    }
  | { readonly kind: 'window'; readonly windowId: number }

export interface IMoveTabRequest {
  readonly repositoryId: number
  readonly path: string
  readonly target: MoveTabTarget
}

/** What the target window did with a tab it was asked to adopt. */
export type AdoptTabResult = 'opened' | 'focused' | 'failed'

/** What the source window learns. */
export type MoveTabResult = AdoptTabResult | 'target-gone' | 'timed-out'

export function isAdoptTabResult(value: unknown): value is AdoptTabResult {
  return value === 'opened' || value === 'focused' || value === 'failed'
}

/**
 * The longest repository path a move request may carry: the longest path any
 * supported platform allows (Windows' extended-length paths).
 */
export const MaxMoveTabPathLength = 32_767

/** A plain object (not null, not an array), to read untrusted fields from. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function isMoveTabTarget(value: unknown): value is MoveTabTarget {
  const target = asRecord(value)
  if (target === null) {
    return false
  }

  if (target.kind === 'window') {
    return Number.isInteger(target.windowId)
  }

  if (target.kind !== 'new-window') {
    return false
  }

  if (target.at === null) {
    return true
  }
  const at = asRecord(target.at)
  return at !== null && Number.isFinite(at.x) && Number.isFinite(at.y)
}

/**
 * Whether the value has the shape of an IMoveTabRequest: the main process gets
 * it from a renderer and does not trust it. An integer repository id, a
 * non-empty path of at most MaxMoveTabPathLength characters, and either an
 * open window's integer id or a new window with `at` null or a finite point.
 */
export function isMoveTabRequest(value: unknown): value is IMoveTabRequest {
  const request = asRecord(value)
  return (
    request !== null &&
    Number.isInteger(request.repositoryId) &&
    typeof request.path === 'string' &&
    request.path.length > 0 &&
    request.path.length <= MaxMoveTabPathLength &&
    isMoveTabTarget(request.target)
  )
}

/** Only 'opened' and 'focused' remove the tab from the source window. */
export function shouldReleaseSourceTab(result: MoveTabResult): boolean {
  return result === 'opened' || result === 'focused'
}

/**
 * null for 'opened' and 'focused'; otherwise the error text shown to the user.
 * Every failure says that the tab stays where it was.
 */
export function moveTabFailureMessage(result: MoveTabResult): string | null {
  switch (result) {
    case 'opened':
    case 'focused':
      return null
    case 'target-gone':
      return 'The other window closed before it could take the tab. The tab stays here.'
    case 'timed-out':
      return 'The other window did not respond. The tab stays here.'
    case 'failed':
      return 'The tab could not be moved. It stays here.'
  }
}

/** Another window, as the main process lists it for "Move to Window". */
export interface IMoveTabTargetWindow {
  readonly windowId: number
  readonly slot: number
  readonly activeRepositoryName: string | null
  readonly tabCount: number
}

/**
 * The menu items of "Move to Window", sorted by slot: `Window <slot + 1>: <name>`,
 * followed by ` and <tabCount - 1> more` when the window has more than one tab;
 * `Window <slot + 1>` alone when it has no active repository.
 */
export function moveTargetLabels(
  targets: ReadonlyArray<IMoveTabTargetWindow>
): ReadonlyArray<{ readonly windowId: number; readonly label: string }> {
  return [...targets]
    .sort((a, b) => a.slot - b.slot)
    .map(({ windowId, slot, activeRepositoryName, tabCount }) => {
      const name = `Window ${slot + 1}`
      if (activeRepositoryName === null) {
        return { windowId, label: name }
      }

      const others = tabCount > 1 ? ` and ${tabCount - 1} more` : ''
      return { windowId, label: `${name}: ${activeRepositoryName}${others}` }
    })
}

/** Where a tab dragged out of the strip was released, as resolved by the main process. */
export type TabDropTarget =
  | { readonly kind: 'source' }
  | { readonly kind: 'window'; readonly windowId: number }
  | { readonly kind: 'outside'; readonly x: number; readonly y: number }

export interface IDropWindow {
  readonly windowId: number
  readonly bounds: IRect
  readonly isVisible: boolean
}

/**
 * `windows` is front to back (the caller lists the most recently focused
 * first). The first visible window whose bounds contain the cursor (the left
 * and top edges are inside, the right and bottom edges are outside) decides:
 * the source gives 'source', another window gives 'window'. When none does,
 * the tab was released 'outside', at the cursor.
 */
export function tabDropTarget(
  cursor: { readonly x: number; readonly y: number },
  sourceWindowId: number,
  windows: ReadonlyArray<IDropWindow>
): TabDropTarget {
  const hit = windows.find(
    ({ bounds, isVisible }) =>
      isVisible &&
      cursor.x >= bounds.x &&
      cursor.x < bounds.x + bounds.width &&
      cursor.y >= bounds.y &&
      cursor.y < bounds.y + bounds.height
  )

  if (hit === undefined) {
    return { kind: 'outside', x: cursor.x, y: cursor.y }
  }
  return hit.windowId === sourceWindowId
    ? { kind: 'source' }
    : { kind: 'window', windowId: hit.windowId }
}

/**
 * What a drop asks for: nothing for 'source'; a new window at the cursor for
 * 'outside', unless the window has a single tab (moving it would leave an empty
 * window behind); the window it was dropped on for 'window'.
 */
export function moveTargetForDrop(
  drop: TabDropTarget,
  tabCount: number
): MoveTabTarget | null {
  switch (drop.kind) {
    case 'source':
      return null
    case 'outside':
      return tabCount < 2
        ? null
        : { kind: 'new-window', at: { x: drop.x, y: drop.y } }
    case 'window':
      return { kind: 'window', windowId: drop.windowId }
  }
}

/** A tab whose repository is cloning or missing cannot move (same rule as 16b's "Open in New Window"). */
export function canMoveTab(view: {
  readonly isCloning: boolean
  readonly isMissing: boolean
}): boolean {
  return !view.isCloning && !view.isMissing
}

/** canMoveTab, and at least two tabs: the last tab of a window does not leave it for a new one. */
export function canMoveTabToNewWindow(
  tabCount: number,
  view: { readonly isCloning: boolean; readonly isMissing: boolean }
): boolean {
  return tabCount >= 2 && canMoveTab(view)
}
