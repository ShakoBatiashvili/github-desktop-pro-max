import { describe, it } from 'node:test'
import assert from 'node:assert'
import { MaxWorkspaceSlot } from '../../../src/lib/workspace/window-slot'
import { IWindowRestorePlan } from '../../../src/lib/workspace/window-session'
import {
  ICreateWindowOptions,
  IRestorableWindow,
  nextWindowSlot,
  restoreWindows,
} from '../../../src/main-process/window-restore'

/** Records its callbacks; `load` and `close` fire them like an AppWindow. */
class FakeWindow implements IRestorableWindow {
  private readonly didLoadFns = new Array<() => void>()
  private readonly closedFns = new Array<() => void>()
  public focusCount = 0

  public constructor(public readonly workspaceSlot: number) {}

  public onDidLoad(fn: () => void) {
    this.didLoadFns.push(fn)
  }

  public onClosed(fn: () => void) {
    this.closedFns.push(fn)
  }

  public revealAndFocus() {
    this.focusCount++
  }

  public load() {
    this.didLoadFns.forEach(fn => fn())
  }

  public close() {
    this.closedFns.forEach(fn => fn())
  }
}

interface ICreatedWindow {
  readonly options: ICreateWindowOptions
  /** The reserved slots at the moment the window was created. */
  readonly reservedAtCreate: ReadonlyArray<number>
  readonly window: FakeWindow
}

function restore(plan: IWindowRestorePlan) {
  const created = new Array<ICreatedWindow>()
  const reservedSlots = new Set<number>()

  const launchWindow = restoreWindows(plan, {
    createWindow: options => {
      const window = new FakeWindow(options.slot ?? -1)
      created.push({ options, reservedAtCreate: [...reservedSlots], window })
      return window
    },
    reservedSlots,
  })

  const windowOf = (slot: number) => {
    const entry = created.find(c => c.options.slot === slot)
    assert.ok(entry !== undefined, `no window was created for slot ${slot}`)
    return entry.window
  }

  /** How often each created window was focused, by slot. */
  const focusCounts = () =>
    Object.fromEntries(created.map(c => [c.options.slot, c.window.focusCount]))

  return { created, reservedSlots, launchWindow, windowOf, focusCounts }
}

describe('restoreWindows', () => {
  it('opens only the launch window until it has loaded', () => {
    const { created, reservedSlots, launchWindow } = restore({
      slots: [0, 2, 5],
      focusSlot: 2,
    })

    assert.deepStrictEqual(
      created.map(c => c.options),
      [{ mode: 'launch', slot: 0, keepSlots: [0, 2, 5] }]
    )
    assert.deepStrictEqual(reservedSlots, new Set([2, 5]))
    assert.strictEqual(launchWindow, created[0].window)
  })

  it('opens the other windows after the launch window has loaded', () => {
    const { created, reservedSlots, windowOf } = restore({
      slots: [0, 2, 5],
      focusSlot: 2,
    })

    windowOf(0).load()

    assert.deepStrictEqual(
      created.map(c => c.options),
      [
        { mode: 'launch', slot: 0, keepSlots: [0, 2, 5] },
        { mode: 'restore', slot: 2 },
        { mode: 'restore', slot: 5 },
      ]
    )
    // Each slot leaves the reserved set before its window is created.
    assert.deepStrictEqual(
      created.map(c => c.reservedAtCreate),
      [[2, 5], [5], []]
    )
    assert.deepStrictEqual(reservedSlots, new Set())
  })

  it('focuses the saved window once every window has loaded', () => {
    const { windowOf, focusCounts } = restore({
      slots: [0, 2, 5],
      focusSlot: 2,
    })

    windowOf(0).load()
    windowOf(2).load()
    assert.deepStrictEqual(focusCounts(), { 0: 0, 2: 0, 5: 0 })

    windowOf(5).load()
    assert.deepStrictEqual(focusCounts(), { 0: 0, 2: 1, 5: 0 })
  })

  it('a window that closes before it loads does not block the focus', () => {
    const { windowOf, focusCounts } = restore({
      slots: [0, 2, 5],
      focusSlot: 2,
    })

    windowOf(0).load()
    windowOf(2).load()
    windowOf(5).close()

    assert.deepStrictEqual(focusCounts(), { 0: 0, 2: 1, 5: 0 })
  })

  it('a focused slot whose window closed is not focused', () => {
    const { windowOf, focusCounts } = restore({
      slots: [0, 2, 5],
      focusSlot: 2,
    })

    windowOf(0).load()
    windowOf(2).load()
    windowOf(2).close()
    windowOf(5).load()

    assert.deepStrictEqual(focusCounts(), { 0: 0, 2: 0, 5: 0 })
  })

  it('a single-window plan reserves nothing and focuses nothing', () => {
    const { created, reservedSlots, windowOf, focusCounts } = restore({
      slots: [0],
      focusSlot: 0,
    })

    assert.deepStrictEqual(
      created.map(c => c.options),
      [{ mode: 'launch', slot: 0, keepSlots: [0] }]
    )
    assert.deepStrictEqual(created[0].reservedAtCreate, [])

    windowOf(0).load()

    assert.strictEqual(created.length, 1)
    assert.deepStrictEqual(reservedSlots, new Set())
    assert.deepStrictEqual(focusCounts(), { 0: 0 })
  })

  it('the launch window can be a slot other than 0', () => {
    const { created, reservedSlots, windowOf, focusCounts } = restore({
      slots: [1, 3],
      focusSlot: null,
    })

    assert.deepStrictEqual(
      created.map(c => c.options),
      [{ mode: 'launch', slot: 1, keepSlots: [1, 3] }]
    )
    assert.deepStrictEqual(reservedSlots, new Set([3]))

    windowOf(1).load()
    assert.deepStrictEqual(created[1].options, { mode: 'restore', slot: 3 })

    windowOf(3).load()
    assert.deepStrictEqual(focusCounts(), { 1: 0, 3: 0 })
  })

  it('focuses the launch window when it had the focus', () => {
    const { windowOf, focusCounts } = restore({
      slots: [0, 2],
      focusSlot: 0,
    })

    windowOf(0).load()
    assert.deepStrictEqual(focusCounts(), { 0: 0, 2: 0 })

    windowOf(2).load()
    assert.deepStrictEqual(focusCounts(), { 0: 1, 2: 0 })
  })

  it('a launch window that closed during the restore is not focused', () => {
    const { windowOf, focusCounts } = restore({
      slots: [0, 2],
      focusSlot: 0,
    })

    windowOf(0).load()
    windowOf(0).close()
    windowOf(2).load()

    assert.deepStrictEqual(focusCounts(), { 0: 0, 2: 0 })
  })

  it('a window that loads and then closes is counted once', () => {
    const { windowOf, focusCounts } = restore({
      slots: [0, 2, 5],
      focusSlot: 0,
    })

    windowOf(0).load()
    windowOf(2).load()
    windowOf(2).close()
    assert.deepStrictEqual(focusCounts(), { 0: 0, 2: 0, 5: 0 })

    windowOf(5).load()
    windowOf(5).close()
    assert.deepStrictEqual(focusCounts(), { 0: 1, 2: 0, 5: 0 })
  })
})

describe('nextWindowSlot', () => {
  const slotsUpTo = (last: number) =>
    Array.from({ length: last + 1 }, (_, slot) => slot)

  it('is the lowest free slot', () => {
    assert.strictEqual(nextWindowSlot([]), 0)
    assert.strictEqual(nextWindowSlot([0, 1, 3]), 2)
    assert.strictEqual(nextWindowSlot(new Set([1, 2])), 0)
  })

  it('is the last slot when only that one is free', () => {
    assert.strictEqual(
      nextWindowSlot(slotsUpTo(MaxWorkspaceSlot - 1)),
      MaxWorkspaceSlot
    )
  })

  it('is null when every slot from 0 to 99 is used', () => {
    assert.strictEqual(MaxWorkspaceSlot, 99)
    assert.strictEqual(nextWindowSlot(slotsUpTo(99)), null)
    assert.strictEqual(nextWindowSlot([...slotsUpTo(99), 100, 101]), null)
  })
})
