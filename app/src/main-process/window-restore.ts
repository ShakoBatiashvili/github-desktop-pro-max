// Opens the windows of the last session at launch. The launch window opens
// first and alone: it removes the stale saved workspaces (and does the reset
// after a repository import) before any other window reads the shared Local
// Storage. The other windows open once it has loaded, and the window that had
// the focus gets it back once they all have.
//
// No electron import: the main process passes its own `createWindow`, and
// tests drive this with fake windows.

import { IRect } from '../lib/workspace/window-placement'
import { IWindowRestorePlan } from '../lib/workspace/window-session'
import {
  lowestFreeSlot,
  MaxWorkspaceSlot,
  WorkspaceRestoreMode,
} from '../lib/workspace/window-slot'

export interface ICreateWindowOptions {
  readonly mode: WorkspaceRestoreMode

  /** Default: the lowest slot that no open window uses and that is not reserved (see nextWindowSlot). */
  readonly slot?: number

  /** Launch window only: the slots whose saved workspaces survive. */
  readonly keepSlots?: ReadonlyArray<number>

  /** 'empty' windows: explicit bounds (a drop point). */
  readonly placement?: IRect | null
}

export interface IRestorableWindow {
  readonly workspaceSlot: number
  onDidLoad(fn: () => void): void
  onClosed(fn: () => void): void
  revealAndFocus(): void
}

export interface IWindowRestoreDeps {
  /** Slots planned but not created yet; slot allocation for other new windows skips them. */
  readonly reservedSlots: Set<number>

  createWindow(options: ICreateWindowOptions): IRestorableWindow
}

/**
 * The slot for a new window: the lowest one not in `used`, or null when that
 * would be above MaxWorkspaceSlot. A larger slot does not survive the URL hash
 * (`ws=100` reads back as slot 0), so its window would share slot 0's saved
 * workspace and window state.
 */
export function nextWindowSlot(used: Iterable<number>): number | null {
  const slot = lowestFreeSlot(used)
  return slot <= MaxWorkspaceSlot ? slot : null
}

/**
 * Creates the launch window at once: { mode: 'launch', slot: plan.slots[0], keepSlots: plan.slots }; puts plan.slots[1..] in reservedSlots.
 * When the launch window has loaded, creates each other slot in ascending order with { mode: 'restore', slot }, deleting it from reservedSlots first.
 * When every one of them has loaded or closed, calls revealAndFocus on the window of plan.focusSlot if it is still open. Returns the launch window.
 *
 * A single-window plan focuses nothing: the launch window shows itself, with
 * the focus, when it has loaded.
 */
export function restoreWindows(
  plan: IWindowRestorePlan,
  deps: IWindowRestoreDeps
): IRestorableWindow {
  const [launchSlot, ...otherSlots] = plan.slots
  for (const slot of otherSlots) {
    deps.reservedSlots.add(slot)
  }

  const launchWindow = deps.createWindow({
    mode: 'launch',
    slot: launchSlot,
    keepSlots: plan.slots,
  })
  if (otherSlots.length === 0) {
    return launchWindow
  }

  const openWindows = new Map([[launchSlot, launchWindow]])
  launchWindow.onClosed(() => openWindows.delete(launchSlot))

  // The other windows that have neither loaded nor closed. A window that
  // loads and then closes leaves it once, so the focus happens once.
  const waiting = new Set(otherSlots)
  const settle = (slot: number) => {
    if (!waiting.delete(slot) || waiting.size > 0) {
      return
    }
    if (plan.focusSlot !== null) {
      openWindows.get(plan.focusSlot)?.revealAndFocus()
    }
  }

  launchWindow.onDidLoad(() => {
    for (const slot of otherSlots) {
      deps.reservedSlots.delete(slot)

      const window = deps.createWindow({ mode: 'restore', slot })
      openWindows.set(slot, window)

      window.onDidLoad(() => settle(slot))
      window.onClosed(() => {
        openWindows.delete(slot)
        settle(slot)
      })
    }
  })

  return launchWindow
}
