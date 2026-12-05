import assert from 'node:assert'
import { EventEmitter } from 'node:events'
import { describe, it, mock } from 'node:test'
import type { WebContents } from 'electron'
import {
  AdoptTabTimeoutMs,
  createTabMoveCoordinator,
  ITabMoveCoordinatorDeps,
  ITabMoveWindow,
} from '../../../src/main-process/tab-move-coordinator'
import {
  IMoveTabRequest,
  MoveTabResult,
} from '../../../src/lib/workspace/tab-move'

/** A window's web contents: the events of a real one, `send` recorded. */
class FakeWebContents extends EventEmitter {
  public readonly send = mock.fn()
  public destroyed = false
  public readonly isDestroyed = () => this.destroyed
}

interface IFakeWindow {
  readonly window: ITabMoveWindow
  readonly contents: FakeWebContents
}

function fakeWindow(id: number): IFakeWindow {
  const contents = new FakeWebContents()
  return {
    window: { id, webContents: contents as unknown as WebContents },
    contents,
  }
}

const toWindow = (windowId: number): IMoveTabRequest => ({
  repositoryId: 7,
  path: '/r/a',
  target: { kind: 'window', windowId },
})

const toNewWindow = (
  at: { readonly x: number; readonly y: number } | null = null
): IMoveTabRequest => ({
  repositoryId: 7,
  path: '/r/a',
  target: { kind: 'new-window', at },
})

/** Lets pending promise callbacks (such as a resolved openWindow) run. */
const flush = () => new Promise<void>(resolve => setImmediate(resolve))

/** A promise and the functions that settle it. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => (resolve = r))
  return { promise, resolve }
}

/**
 * The promise's value, or 'still pending' when it has not settled within
 * `ms`: a move that hangs fails its test instead of the whole run.
 */
async function settledWithin<T>(
  promise: Promise<T>,
  ms = 50
): Promise<T | 'still pending'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const pending = new Promise<'still pending'>(resolve => {
    timer = setTimeout(() => resolve('still pending'), ms)
  })
  try {
    return await Promise.race([promise, pending])
  } finally {
    clearTimeout(timer)
  }
}

/** Nothing of a settled move is left on the web contents. */
function assertNoListeners(...windows: ReadonlyArray<IFakeWindow>) {
  for (const { window, contents } of windows) {
    for (const event of ['destroyed', 'render-process-gone']) {
      assert.strictEqual(
        contents.listenerCount(event),
        0,
        `window ${window.id} has no '${event}' listener left`
      )
    }
  }
}

/**
 * A coordinator with a source window (id 1) and a target window (id 2) open;
 * `openWindow` opens no window unless the test gives its own.
 */
function setup(overrides: Partial<ITabMoveCoordinatorDeps> = {}) {
  const source = fakeWindow(1)
  const target = fakeWindow(2)
  const windows = new Map([
    [1, source.window],
    [2, target.window],
  ])
  const findWindow = mock.fn((id: number) => windows.get(id) ?? null)
  const openWindow = mock.fn(async (): Promise<ITabMoveWindow | null> => null)
  const closeWindow = mock.fn((_: ITabMoveWindow) => {})
  const revealWindow = mock.fn((_: ITabMoveWindow) => {})
  const coordinator = createTabMoveCoordinator({
    findWindow,
    openWindow,
    closeWindow,
    revealWindow,
    ...overrides,
  })
  return {
    coordinator,
    source,
    target,
    windows,
    findWindow,
    openWindow,
    closeWindow,
    revealWindow,
  }
}

/** The arguments of each `closeWindow` / `revealWindow` call: the window ids. */
const calledWindowIds = (fn: {
  readonly mock: {
    readonly calls: ReadonlyArray<{
      readonly arguments: ReadonlyArray<unknown>
    }>
  }
}) => fn.mock.calls.map(c => (c.arguments[0] as ITabMoveWindow).id)

describe('tab move coordinator', () => {
  it('waits fifteen seconds for an answer by default', () => {
    assert.strictEqual(AdoptTabTimeoutMs, 15_000)
  })

  it('asks an existing window and resolves with its answer', async () => {
    const { coordinator, source, target, closeWindow } = setup()

    const result = coordinator.move(source.window.webContents, toWindow(2))

    assert.deepStrictEqual(target.contents.send.mock.calls[0].arguments, [
      'adopt-tab',
      0,
      7,
      '/r/a',
    ])
    assert.strictEqual(source.contents.send.mock.callCount(), 0)
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'opened')
    assert.strictEqual(await result, 'opened')
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source, target)
  })

  it('ignores answers from other windows and for unknown requests', async () => {
    const { coordinator, source, target } = setup()
    const other = fakeWindow(3)

    const result = coordinator.move(source.window.webContents, toWindow(2))

    coordinator.acceptAdoptResult(source.window.webContents, 0, 'failed')
    coordinator.acceptAdoptResult(other.window.webContents, 0, 'failed')
    coordinator.acceptAdoptResult(target.window.webContents, 1, 'failed')
    coordinator.acceptAdoptResult(target.window.webContents, 42, 'failed')
    coordinator.acceptAdoptResult(
      target.window.webContents,
      '0' as unknown as number,
      'failed'
    )
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'focused')

    assert.strictEqual(await result, 'focused')
    assertNoListeners(source, target)
  })

  it('an unknown target window resolves target-gone', async () => {
    const { coordinator, source, target, closeWindow } = setup()

    const result = await coordinator.move(
      source.window.webContents,
      toWindow(99)
    )

    assert.strictEqual(result, 'target-gone')
    assert.strictEqual(target.contents.send.mock.callCount(), 0)
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source, target)
  })

  it('a target destroyed before answering resolves target-gone', async () => {
    const { coordinator, source, target, closeWindow } = setup()

    const result = coordinator.move(source.window.webContents, toWindow(2))
    target.contents.destroyed = true
    target.contents.emit('destroyed')

    assert.strictEqual(await result, 'target-gone')
    // Its answer can no longer change anything.
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'opened')
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source, target)
  })

  it('a target whose renderer is gone resolves target-gone', async () => {
    const { coordinator, source, target } = setup()

    const result = coordinator.move(source.window.webContents, toWindow(2))
    target.contents.emit('render-process-gone', {}, { reason: 'crashed' })

    assert.strictEqual(await result, 'target-gone')
    assertNoListeners(source, target)
  })

  it('a destroyed target is not asked', async () => {
    const { coordinator, source, target } = setup()
    target.contents.destroyed = true

    const result = await coordinator.move(
      source.window.webContents,
      toWindow(2)
    )

    assert.strictEqual(result, 'target-gone')
    assert.strictEqual(target.contents.send.mock.callCount(), 0)
    assertNoListeners(source, target)
  })

  it('no answer within the timeout resolves timed-out', async () => {
    const { coordinator, source, target } = setup({ timeoutMs: 1 })

    const result = await coordinator.move(
      source.window.webContents,
      toWindow(2)
    )

    assert.strictEqual(result, 'timed-out')
    assertNoListeners(source, target)
  })

  it('a late answer after the timeout is ignored', async () => {
    const { coordinator, source, target, revealWindow } = setup({
      timeoutMs: 1,
    })

    const first = await coordinator.move(source.window.webContents, toWindow(2))
    assert.strictEqual(first, 'timed-out')
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'opened')
    assert.strictEqual(revealWindow.mock.callCount(), 0)

    const second = coordinator.move(source.window.webContents, toWindow(2))
    assert.deepStrictEqual(target.contents.send.mock.calls[1].arguments, [
      'adopt-tab',
      1,
      7,
      '/r/a',
    ])
    // The late answer to the first request does not settle the second one.
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'failed')
    coordinator.acceptAdoptResult(target.window.webContents, 1, 'opened')
    assert.strictEqual(await second, 'opened')
    assertNoListeners(source, target)
  })

  it('moving to the source window fails', async () => {
    const { coordinator, source, target, closeWindow } = setup()

    const result = await coordinator.move(
      source.window.webContents,
      toWindow(1)
    )

    assert.strictEqual(result, 'failed')
    assert.strictEqual(source.contents.send.mock.callCount(), 0)
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source, target)
  })

  it('a new window is opened and asked', async () => {
    const opened = fakeWindow(3)
    const openWindow = mock.fn(async () => opened.window)
    const { coordinator, source, closeWindow } = setup({ openWindow })

    const result = coordinator.move(
      source.window.webContents,
      toNewWindow({ x: 10, y: 20 })
    )
    await flush()

    assert.strictEqual(openWindow.mock.callCount(), 1)
    const [from, at] = openWindow.mock.calls[0]
      .arguments as ReadonlyArray<unknown>
    assert.strictEqual(from, source.window.webContents)
    assert.deepStrictEqual(at, { x: 10, y: 20 })
    assert.deepStrictEqual(opened.contents.send.mock.calls[0].arguments, [
      'adopt-tab',
      0,
      7,
      '/r/a',
    ])
    coordinator.acceptAdoptResult(opened.window.webContents, 0, 'opened')
    assert.strictEqual(await result, 'opened')
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source, opened)
  })

  it('a new window without a drop point is opened next to the source', async () => {
    const opened = fakeWindow(3)
    const openWindow = mock.fn(async () => opened.window)
    const { coordinator, source } = setup({ openWindow })

    const result = coordinator.move(source.window.webContents, toNewWindow())
    await flush()

    const [, at] = openWindow.mock.calls[0].arguments as ReadonlyArray<unknown>
    assert.strictEqual(at, null)
    coordinator.acceptAdoptResult(opened.window.webContents, 0, 'opened')
    assert.strictEqual(await result, 'opened')
  })

  it('a new window that does not adopt is closed again', async () => {
    const opened = fakeWindow(3)
    const { coordinator, source, closeWindow } = setup({
      openWindow: async () => opened.window,
    })

    const result = coordinator.move(source.window.webContents, toNewWindow())
    await flush()
    coordinator.acceptAdoptResult(opened.window.webContents, 0, 'failed')

    assert.strictEqual(await result, 'failed')
    assert.deepStrictEqual(calledWindowIds(closeWindow), [3])
    assertNoListeners(source, opened)
  })

  it('a new window that times out is closed again', async () => {
    const opened = fakeWindow(3)
    const { coordinator, source, closeWindow } = setup({
      openWindow: async () => opened.window,
      timeoutMs: 1,
    })

    const result = await coordinator.move(
      source.window.webContents,
      toNewWindow()
    )

    assert.strictEqual(result, 'timed-out')
    assert.deepStrictEqual(calledWindowIds(closeWindow), [3])
    assertNoListeners(source, opened)
  })

  it('a new window that closes before loading resolves target-gone', async () => {
    const { coordinator, source, closeWindow } = setup({
      openWindow: async () => null,
    })

    const result = await coordinator.move(
      source.window.webContents,
      toNewWindow()
    )

    assert.strictEqual(result, 'target-gone')
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source)
  })

  it('a new window that never loads resolves target-gone and is given up', async () => {
    let signal: AbortSignal | undefined
    const { coordinator, source, closeWindow } = setup({
      // Never resolves: the main process closes its window on the abort.
      openWindow: (_source, _at, s) => {
        signal = s
        return new Promise<ITabMoveWindow | null>(() => {})
      },
      timeoutMs: 1,
    })

    const result = await coordinator.move(
      source.window.webContents,
      toNewWindow()
    )

    assert.strictEqual(result, 'target-gone')
    assert.strictEqual(signal?.aborted, true)
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source)
  })

  it('a new window that could not be opened fails', async () => {
    const { coordinator, source } = setup({
      openWindow: async () => {
        throw new Error('no window')
      },
    })

    const result = await coordinator.move(
      source.window.webContents,
      toNewWindow()
    )

    assert.strictEqual(result, 'failed')
    assertNoListeners(source)
  })

  it('a "new" window that is the source itself is neither asked nor closed', async () => {
    const { coordinator, source, closeWindow } = setup({
      openWindow: async () => source.window,
    })

    const result = await coordinator.move(
      source.window.webContents,
      toNewWindow()
    )

    assert.strictEqual(result, 'failed')
    assert.strictEqual(source.contents.send.mock.callCount(), 0)
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source)
  })

  it('an invalid answer counts as failed', async () => {
    const { coordinator, source, target } = setup()

    const result = coordinator.move(source.window.webContents, toWindow(2))
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'bogus')

    assert.strictEqual(await result, 'failed')
    assertNoListeners(source, target)
  })

  it('answering twice changes nothing', async () => {
    const { coordinator, source, target, revealWindow } = setup()

    const result = coordinator.move(source.window.webContents, toWindow(2))
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'opened')
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'failed')

    assert.strictEqual(await result, 'opened')
    assert.deepStrictEqual(calledWindowIds(revealWindow), [2])
  })

  it('two moves at once get their own answers', async () => {
    const { coordinator, source, target } = setup()

    const first = coordinator.move(source.window.webContents, toWindow(2))
    const second = coordinator.move(source.window.webContents, {
      ...toWindow(2),
      repositoryId: 8,
      path: '/r/b',
    })

    assert.deepStrictEqual(
      target.contents.send.mock.calls.map(c => c.arguments),
      [
        ['adopt-tab', 0, 7, '/r/a'],
        ['adopt-tab', 1, 8, '/r/b'],
      ]
    )
    coordinator.acceptAdoptResult(target.window.webContents, 1, 'focused')
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'failed')
    assert.deepStrictEqual(await Promise.all([first, second]), [
      'failed',
      'focused',
    ])
    assertNoListeners(source, target)
  })

  it('an invalid request fails without touching a window', async () => {
    const { coordinator, source, target, findWindow, openWindow } = setup()

    for (const request of [
      null,
      'move',
      { ...toWindow(2), repositoryId: 1.5 },
      { ...toWindow(2), path: '' },
      { ...toWindow(2), target: { kind: 'window', windowId: '2' } },
      { ...toWindow(2), target: { kind: 'new-window' } },
      { ...toWindow(2), target: { kind: 'new-window', at: { x: NaN, y: 0 } } },
    ]) {
      const result = await coordinator.move(
        source.window.webContents,
        request as unknown as IMoveTabRequest
      )
      assert.strictEqual(result, 'failed', JSON.stringify(request))
    }

    assert.strictEqual(findWindow.mock.callCount(), 0)
    assert.strictEqual(openWindow.mock.callCount(), 0)
    assert.strictEqual(target.contents.send.mock.callCount(), 0)
    assertNoListeners(source, target)
  })

  it('a source closed or crashed while the target is asked resolves target-gone', async () => {
    for (const event of ['destroyed', 'render-process-gone']) {
      const { coordinator, source, target, closeWindow, revealWindow } = setup()

      const result = coordinator.move(source.window.webContents, toWindow(2))
      source.contents.emit(event, {}, { reason: 'crashed' })

      assert.strictEqual(await result, 'target-gone', event)
      // An existing window is never closed, and a late answer changes nothing.
      coordinator.acceptAdoptResult(target.window.webContents, 0, 'opened')
      assert.strictEqual(closeWindow.mock.callCount(), 0, event)
      assert.strictEqual(revealWindow.mock.callCount(), 0, event)
      assertNoListeners(source, target)
    }
  })

  it('a source closed while the new window loads closes that window', async () => {
    const opening = deferred<ITabMoveWindow | null>()
    let signal: AbortSignal | undefined
    const { coordinator, source, closeWindow } = setup({
      openWindow: (_source, _at, s) => {
        signal = s
        return opening.promise
      },
    })

    const result = coordinator.move(source.window.webContents, toNewWindow())
    source.contents.emit('destroyed')

    assert.strictEqual(await result, 'target-gone')
    assert.strictEqual(signal?.aborted, true)

    // The window loads anyway: it is closed, never asked.
    const opened = fakeWindow(3)
    opening.resolve(opened.window)
    await flush()
    assert.strictEqual(opened.contents.send.mock.callCount(), 0)
    assert.deepStrictEqual(calledWindowIds(closeWindow), [3])
    assertNoListeners(source, opened)
  })

  it('a source that crashes while the new window is asked closes that window', async () => {
    const opened = fakeWindow(3)
    const { coordinator, source, closeWindow } = setup({
      openWindow: async () => opened.window,
    })

    const result = coordinator.move(source.window.webContents, toNewWindow())
    await flush()
    assert.strictEqual(opened.contents.send.mock.callCount(), 1)
    source.contents.emit('render-process-gone', {}, { reason: 'crashed' })

    assert.strictEqual(await result, 'target-gone')
    coordinator.acceptAdoptResult(opened.window.webContents, 0, 'opened')
    assert.deepStrictEqual(calledWindowIds(closeWindow), [3])
    assertNoListeners(source, opened)
  })

  it('reveals the target window once it has taken the tab', async () => {
    for (const answer of ['opened', 'focused'] as const) {
      const { coordinator, source, target, revealWindow } = setup()

      const result = coordinator.move(source.window.webContents, toWindow(2))
      assert.strictEqual(revealWindow.mock.callCount(), 0, answer)
      coordinator.acceptAdoptResult(target.window.webContents, 0, answer)

      assert.strictEqual(await result, answer)
      assert.deepStrictEqual(calledWindowIds(revealWindow), [2], answer)
    }

    const opened = fakeWindow(3)
    const { coordinator, source, revealWindow, closeWindow } = setup({
      openWindow: async () => opened.window,
    })
    const result = coordinator.move(source.window.webContents, toNewWindow())
    await flush()
    coordinator.acceptAdoptResult(opened.window.webContents, 0, 'opened')
    assert.strictEqual(await result, 'opened')
    assert.deepStrictEqual(calledWindowIds(revealWindow), [3])
    assert.strictEqual(closeWindow.mock.callCount(), 0)
  })

  it('does not reveal the target after a failure', async () => {
    const outcomes = new Array<MoveTabResult>()

    {
      const { coordinator, source, target, revealWindow } = setup()
      const result = coordinator.move(source.window.webContents, toWindow(2))
      coordinator.acceptAdoptResult(target.window.webContents, 0, 'failed')
      outcomes.push(await result)
      assert.strictEqual(revealWindow.mock.callCount(), 0, 'failed')
    }
    {
      const { coordinator, source, revealWindow } = setup({ timeoutMs: 1 })
      outcomes.push(
        await coordinator.move(source.window.webContents, toWindow(2))
      )
      assert.strictEqual(revealWindow.mock.callCount(), 0, 'timed-out')
    }
    {
      const { coordinator, source, target, revealWindow } = setup()
      const result = coordinator.move(source.window.webContents, toWindow(2))
      target.contents.emit('destroyed')
      outcomes.push(await result)
      assert.strictEqual(revealWindow.mock.callCount(), 0, 'target-gone')
    }

    assert.deepStrictEqual(outcomes, ['failed', 'timed-out', 'target-gone'])
  })

  it('works without revealWindow', async () => {
    const { coordinator, source, target } = setup({ revealWindow: undefined })

    const result = coordinator.move(source.window.webContents, toWindow(2))
    coordinator.acceptAdoptResult(target.window.webContents, 0, 'opened')

    assert.strictEqual(await result, 'opened')
  })

  it('a revealWindow that throws does not keep the move from resolving', async () => {
    const { coordinator, source, target } = setup({
      revealWindow: () => {
        throw new Error('reveal failed')
      },
    })

    const result = coordinator.move(source.window.webContents, toWindow(2))
    assert.doesNotThrow(() =>
      coordinator.acceptAdoptResult(target.window.webContents, 0, 'opened')
    )

    assert.strictEqual(await settledWithin(result), 'opened')
    assertNoListeners(source, target)
  })

  it('a closeWindow that throws does not keep the move from resolving', async () => {
    const opened = fakeWindow(3)
    const closeWindow = mock.fn((_: ITabMoveWindow) => {
      throw new Error('close failed')
    })
    const { coordinator, source } = setup({
      openWindow: async () => opened.window,
      closeWindow,
    })

    const result = coordinator.move(source.window.webContents, toNewWindow())
    await flush()
    assert.doesNotThrow(() =>
      coordinator.acceptAdoptResult(opened.window.webContents, 0, 'failed')
    )

    assert.strictEqual(await settledWithin(result), 'failed')
    assert.deepStrictEqual(calledWindowIds(closeWindow), [3])
    assertNoListeners(source, opened)
  })

  it('a send that throws resolves target-gone and closes a new window', async () => {
    const opened = fakeWindow(3)
    opened.contents.send.mock.mockImplementation(() => {
      throw new Error('send failed')
    })
    const { coordinator, source, closeWindow } = setup({
      openWindow: async () => opened.window,
    })

    const result = coordinator.move(source.window.webContents, toNewWindow())

    assert.strictEqual(await settledWithin(result), 'target-gone')
    assert.deepStrictEqual(calledWindowIds(closeWindow), [3])
    assertNoListeners(source, opened)
  })

  it('a send that throws resolves target-gone and leaves an open window open', async () => {
    const { coordinator, source, target, closeWindow } = setup()
    target.contents.send.mock.mockImplementation(() => {
      throw new Error('send failed')
    })

    const result = coordinator.move(source.window.webContents, toWindow(2))

    assert.strictEqual(await settledWithin(result), 'target-gone')
    assert.strictEqual(closeWindow.mock.callCount(), 0)
    assertNoListeners(source, target)
  })
})
