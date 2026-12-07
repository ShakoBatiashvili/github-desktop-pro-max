// Which windows were open when the app last stopped, so that the next launch
// can open them again. Pure: the main process reads and writes the JSON; this
// file only parses, updates and plans.

import { MaxWorkspaceSlot } from './window-slot'

export interface IWindowSession {
  /** Slots of the windows that are open (or were open when the app last stopped), ascending, unique, 0..MaxWorkspaceSlot. */
  readonly openSlots: ReadonlyArray<number>

  /** The slot of the window that had focus when the app last quit, or null. Always one of openSlots. */
  readonly focusedSlot: number | null
}

/** No windows and no focus. Shared, so frozen, array included. */
export const emptyWindowSession: IWindowSession = Object.freeze({
  openSlots: Object.freeze([]),
  focusedSlot: null,
})

function isSlot(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MaxWorkspaceSlot
  )
}

function ascending(slots: ReadonlyArray<number>): number[] {
  return [...slots].sort((a, b) => a - b)
}

/**
 * Never throws. Accepts only `{ version: 1, openSlots: number[], focusedSlot?: number | null }`;
 * drops slots that are not integers in 0..MaxWorkspaceSlot and duplicates, sorts,
 * and drops a focusedSlot that is not open. Anything else (another version, a
 * wrong shape, a focusedSlot that is not a number or null, bad JSON) gives
 * emptyWindowSession.
 */
export function parseWindowSession(json: string | null): IWindowSession {
  if (json === null) {
    return emptyWindowSession
  }

  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    return emptyWindowSession
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return emptyWindowSession
  }

  const { version, openSlots, focusedSlot } = value as Record<string, unknown>
  if (
    version !== 1 ||
    !Array.isArray(openSlots) ||
    (focusedSlot !== undefined &&
      focusedSlot !== null &&
      typeof focusedSlot !== 'number')
  ) {
    return emptyWindowSession
  }

  const slots = ascending([...new Set(openSlots.filter(isSlot))])
  if (slots.length === 0) {
    return emptyWindowSession
  }

  return {
    openSlots: slots,
    focusedSlot:
      typeof focusedSlot === 'number' && slots.includes(focusedSlot)
        ? focusedSlot
        : null,
  }
}

export function serializeWindowSession(s: IWindowSession): string {
  return JSON.stringify({
    version: 1,
    openSlots: s.openSlots,
    focusedSlot: s.focusedSlot,
  })
}

/**
 * Adds `slot`, keeping the order. The same object when it is already listed,
 * and also when it is not a whole number in 0..MaxWorkspaceSlot (a session
 * never holds one).
 */
export function withWindowOpened(
  s: IWindowSession,
  slot: number
): IWindowSession {
  if (!isSlot(slot) || s.openSlots.includes(slot)) {
    return s
  }
  return { ...s, openSlots: ascending([...s.openSlots, slot]) }
}

/**
 * Removes `slot`, and the focus when it was that slot. The same object when
 * it is not listed.
 */
export function withWindowClosed(
  s: IWindowSession,
  slot: number
): IWindowSession {
  if (!s.openSlots.includes(slot)) {
    return s
  }

  const openSlots = s.openSlots.filter(o => o !== slot)
  return openSlots.length === 0
    ? emptyWindowSession
    : {
        openSlots,
        focusedSlot: s.focusedSlot === slot ? null : s.focusedSlot,
      }
}

/**
 * Records which window has focus. The focus is null when `slot` is null or is
 * not open. The same object when nothing changes.
 */
export function withFocusedSlot(
  s: IWindowSession,
  slot: number | null
): IWindowSession {
  const focusedSlot = slot !== null && s.openSlots.includes(slot) ? slot : null
  return focusedSlot === s.focusedSlot ? s : { ...s, focusedSlot }
}

export interface IWindowRestorePlan {
  /** Slots to open, ascending; the first is the launch window. Never empty. */
  readonly slots: ReadonlyArray<number>

  /** Slot to focus once every restored window has loaded, or null. */
  readonly focusSlot: number | null
}

/**
 * What to open at launch. After a repository import (`importPending`) or with
 * no open slots it is slot 0 alone and no focus. Otherwise every saved slot and
 * the saved focus; a session without slot 0 stays without it (the first slot
 * takes the launch window's role).
 */
export function planWindowRestore(
  s: IWindowSession,
  options: { readonly importPending: boolean }
): IWindowRestorePlan {
  if (options.importPending || s.openSlots.length === 0) {
    return { slots: [0], focusSlot: null }
  }
  return { slots: s.openSlots, focusSlot: s.focusedSlot }
}
