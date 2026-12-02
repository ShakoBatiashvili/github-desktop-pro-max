// A window's workspace is saved under a key that names its slot. The slot is
// not `BrowserWindow.id`: that restarts at 1 on every launch and is reused
// within a session, while Local Storage is shared by every window of the app.
// Instead the main process hands each new window the lowest slot that no open
// window uses, and the window reads it from its URL hash (`#lc=US&ws=1`).
//
// Pure functions only, so that the main process and the renderer can use them
// and tests need no window.

/**
 * The prefix of the Local Storage key that holds the saved workspace of one
 * window slot. The value stores repository ids, so the keys that start with it
 * are cleared after a repository import (see repository-keyed-state.ts).
 */
export const WorkspaceStorageKeyPrefix = 'promax.workspace.'

/** The Local Storage key of the saved workspace of the window in `slot`. */
export function workspaceStorageKey(slot: number): string {
  return `${WorkspaceStorageKeyPrefix}${slot}`
}

/** `ws=<one or two digits>` as a whole parameter of the hash. */
const SlotParameter = /(?:^#|&)ws=(\d{1,2})(?:&|$)/

/**
 * Reads the workspace slot from a URL hash such as `#lc=US&ws=2`: a whole
 * number from 0 to 99. A hash without `ws`, or with a value that is not one or
 * two digits, is slot 0.
 */
export function parseWorkspaceSlot(hash: string): number {
  const match = SlotParameter.exec(hash)
  return match === null ? 0 : Number(match[1])
}

/** The smallest non-negative integer that is not in `used`. */
export function lowestFreeSlot(used: Iterable<number>): number {
  const taken = new Set(used)

  let slot = 0
  while (taken.has(slot)) {
    slot++
  }
  return slot
}
