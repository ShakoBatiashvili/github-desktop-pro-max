import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  INotifierTimers,
  SharedStateKind,
  SharedStateNotifyDelayMs,
  createCoalescedNotifier,
  isSharedStateKind,
} from '../../../src/lib/workspace/shared-state-sync'

/** Timers that only run when the test says so, and record what was asked. */
class FakeTimers implements INotifierTimers<number> {
  private nextHandle = 1
  private readonly pending = new Map<number, () => void>()

  /** The delay of every timer that was started, in order. */
  public readonly delays = new Array<number>()

  public setTimeout(fn: () => void, ms: number): number {
    const handle = this.nextHandle++
    this.pending.set(handle, fn)
    this.delays.push(ms)
    return handle
  }

  public clearTimeout(handle: number) {
    this.pending.delete(handle)
  }

  /** How many timers are waiting to fire. */
  public get pendingCount() {
    return this.pending.size
  }

  /** Fires the timers that are waiting now, oldest first. */
  public fireAll() {
    const fns = [...this.pending.values()]
    this.pending.clear()
    for (const fn of fns) {
      fn()
    }
  }
}

function setup() {
  const timers = new FakeTimers()
  const sent = new Array<SharedStateKind>()
  const notifier = createCoalescedNotifier(
    kind => sent.push(kind),
    SharedStateNotifyDelayMs,
    timers
  )
  return { timers, sent, notifier }
}

describe('createCoalescedNotifier', () => {
  it('the first notify of a kind sends after the delay', () => {
    const { timers, sent, notifier } = setup()

    notifier.notify('repositories')

    assert.deepStrictEqual(timers.delays, [250])
    assert.deepStrictEqual(sent, [])

    timers.fireAll()

    assert.deepStrictEqual(sent, ['repositories'])
  })

  it('notifies within the delay are merged', () => {
    const { timers, sent, notifier } = setup()

    notifier.notify('repositories')
    notifier.notify('repositories')
    notifier.notify('repositories')

    assert.strictEqual(timers.pendingCount, 1)
    assert.deepStrictEqual(timers.delays, [250])

    timers.fireAll()

    assert.deepStrictEqual(sent, ['repositories'])
  })

  it('each kind is sent on its own', () => {
    const { timers, sent, notifier } = setup()

    notifier.notify('repositories')
    notifier.notify('accounts')
    notifier.notify('repositories')

    assert.strictEqual(timers.pendingCount, 2)

    timers.fireAll()

    assert.deepStrictEqual(sent, ['repositories', 'accounts'])
  })

  it('a notify after the send starts a new delay', () => {
    const { timers, sent, notifier } = setup()

    notifier.notify('repositories')
    timers.fireAll()
    notifier.notify('repositories')

    assert.deepStrictEqual(timers.delays, [250, 250])
    assert.deepStrictEqual(sent, ['repositories'])

    timers.fireAll()

    assert.deepStrictEqual(sent, ['repositories', 'repositories'])
  })

  it('dispose cancels a pending send', () => {
    const { timers, sent, notifier } = setup()

    notifier.notify('repositories')
    notifier.notify('accounts')
    notifier.dispose()

    assert.strictEqual(timers.pendingCount, 0)

    timers.fireAll()

    assert.deepStrictEqual(sent, [])
  })

  it('a disposed notifier starts no new delay', () => {
    const { timers, sent, notifier } = setup()

    notifier.dispose()
    notifier.notify('repositories')

    assert.strictEqual(timers.pendingCount, 0)

    timers.fireAll()

    assert.deepStrictEqual(sent, [])
  })

  it('a notify made while sending starts a new delay', () => {
    const timers = new FakeTimers()
    const sent = new Array<SharedStateKind>()
    const notifier = createCoalescedNotifier(
      kind => {
        sent.push(kind)
        if (sent.length === 1) {
          notifier.notify(kind)
        }
      },
      SharedStateNotifyDelayMs,
      timers
    )

    notifier.notify('repositories')
    timers.fireAll()

    assert.deepStrictEqual(sent, ['repositories'])
    assert.strictEqual(timers.pendingCount, 1)

    timers.fireAll()

    assert.deepStrictEqual(sent, ['repositories', 'repositories'])
  })
})

describe('isSharedStateKind', () => {
  it('isSharedStateKind accepts only the two kinds', () => {
    assert.strictEqual(isSharedStateKind('repositories'), true)
    assert.strictEqual(isSharedStateKind('accounts'), true)

    assert.strictEqual(isSharedStateKind('preferences'), false)
    assert.strictEqual(isSharedStateKind(1), false)
    assert.strictEqual(isSharedStateKind(null), false)
    assert.strictEqual(isSharedStateKind(undefined), false)
    assert.strictEqual(isSharedStateKind({}), false)
  })
})
