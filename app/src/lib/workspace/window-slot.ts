// A window's workspace is saved under a key that names its slot. The slot is
// not `BrowserWindow.id`: that restarts at 1 on every launch and is reused
// within a session, while Local Storage is shared by every window of the app.
// Instead the main process hands each new window the lowest slot that no open
// window uses, and the window reads it from its URL hash (`#lc=US&ws=1`).
//
// The same hash says how the window starts its workspace: `wsmode` is one of
// `launch`, `restore` and `empty` (see WorkspaceRestoreMode), and the launch
// window also gets `keep=<a>.<b>...`, the slots whose saved workspaces survive
// (`#lc=US&ws=0&wsmode=launch&keep=0.1`).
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

/** The largest slot: `ws=` reads one or two digits. */
export const MaxWorkspaceSlot = 99

/**
 * How a window starts its workspace.
 *
 * - `launch`: the first window of a launch. Restores its slot; when that is
 *   empty, falls back like upstream (last selected, first, first unsnoozed).
 * - `restore`: another window of the last session. Restores its slot; never
 *   falls back.
 * - `empty`: a window opened for a repository. Removes its slot's saved
 *   workspace and starts empty; never falls back.
 */
export type WorkspaceRestoreMode = 'launch' | 'restore' | 'empty'

export interface IWindowLaunchOptions {
  readonly slot: number
  readonly mode: WorkspaceRestoreMode

  /**
   * Only for the launch window: the slots whose saved workspaces survive; every
   * other `promax.workspace.<0..99>` is removed. Null otherwise.
   */
  readonly keepSlots: ReadonlyArray<number> | null
}

const RestoreModes: ReadonlyArray<WorkspaceRestoreMode> = [
  'launch',
  'restore',
  'empty',
]

/** `wsmode=<text>` as a whole parameter of the hash. */
const ModeParameter = /(?:^#|&)wsmode=([^&]*)(?:&|$)/

/** `keep=<a>.<b>...` as a whole parameter of the hash: one or two digits each. */
const KeepParameter = /(?:^#|&)keep=(\d{1,2}(?:\.\d{1,2})*)(?:&|$)/

/** What follows the key prefix in the key of a slot's workspace. */
const SlotDigits = /^\d{1,2}$/

function ascendingUnique(slots: ReadonlyArray<number>): number[] {
  return [...new Set(slots)].sort((a, b) => a - b)
}

/**
 * The hash parameters that tell a window how to start: `ws=<slot>&wsmode=<mode>`,
 * then `&keep=<a>.<b>...` (ascending, unique) when `keepSlots` is not null. No
 * leading `#` or `&`, so the caller joins it to the other parameters. An empty
 * `keepSlots` writes `keep=`, which reads back as no list (nothing is removed).
 */
export function windowLaunchHashParameters(
  options: IWindowLaunchOptions
): string {
  const parameters = `ws=${options.slot}&wsmode=${options.mode}`
  if (options.keepSlots === null) {
    return parameters
  }
  return `${parameters}&keep=${ascendingUnique(options.keepSlots).join('.')}`
}

/**
 * Reads a whole hash such as `#lc=US&ws=1&wsmode=restore`. The slot is read as
 * by parseWorkspaceSlot. A `wsmode` that is absent or not one of the three
 * modes gives 'launch' for slot 0 and 'empty' for any other slot (what a window
 * did before modes existed). `keep` is read only when the mode is 'launch';
 * absent or invalid, it is null.
 */
export function parseWindowLaunchOptions(hash: string): IWindowLaunchOptions {
  const slot = parseWorkspaceSlot(hash)

  const written = ModeParameter.exec(hash)?.[1]
  const mode =
    RestoreModes.find(m => m === written) ?? (slot === 0 ? 'launch' : 'empty')

  const keep = mode === 'launch' ? KeepParameter.exec(hash) : null
  const keepSlots =
    keep === null ? null : ascendingUnique(keep[1].split('.').map(Number))

  return { slot, mode, keepSlots }
}

/**
 * The keys among `keys` of the form `promax.workspace.<one or two digits>`
 * whose slot is not in `keepSlots`, in the order given. Other keys are never
 * returned, so that nothing but a saved workspace is removed.
 */
export function staleWorkspaceKeys(
  keys: Iterable<string>,
  keepSlots: ReadonlyArray<number>
): ReadonlyArray<string> {
  const kept = new Set(keepSlots)

  const stale = new Array<string>()
  for (const key of keys) {
    if (!key.startsWith(WorkspaceStorageKeyPrefix)) {
      continue
    }
    const digits = key.slice(WorkspaceStorageKeyPrefix.length)
    if (SlotDigits.test(digits) && !kept.has(Number(digits))) {
      stale.push(key)
    }
  }
  return stale
}
