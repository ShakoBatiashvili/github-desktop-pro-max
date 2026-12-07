/* eslint-disable no-sync */

import { describe, it } from 'node:test'
import assert from 'node:assert'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'
import { execFileSync } from 'child_process'
import {
  BackgroundPollMs,
  DefaultIgnoredSegments,
  ILiveRefresherDeps,
  IRepositoryBadge,
  IWatchHandle,
  LiveRefreshMode,
  MaxDebounceWaitMs,
  RepositoryLiveRefresher,
  SelfEventSuppressionMs,
  VisibleFallbackPollMs,
  WatchDebounceMs,
  isIgnoredPath,
} from '../../src/lib/stores/helpers/repository-live-refresher'
import { createFsWatch } from '../../src/lib/stores/helpers/repository-fs-watch'

// ---------------------------------------------------------------------------
// Test doubles
// ---------------------------------------------------------------------------

interface IFakeTimer {
  readonly id: number
  at: number
  readonly callback: () => void
  readonly every: number | null
}

/**
 * A virtual clock behind the injectable timer functions. `advance` runs the due
 * callbacks in order (a callback may schedule more timers that are also due),
 * and `pendingCount` lets a test prove that no timer is left behind.
 */
class FakeClock {
  private now = 0
  private nextId = 1
  private readonly timers = new Map<number, IFakeTimer>()

  public readonly setTimeout = (callback: () => void, ms: number) =>
    this.add(callback, ms, null)

  public readonly setInterval = (callback: () => void, ms: number) =>
    this.add(callback, ms, Math.max(1, ms))

  public readonly clearTimeout = (handle: unknown) => {
    this.timers.delete(handle as number)
  }

  public readonly clearInterval = (handle: unknown) => {
    this.timers.delete(handle as number)
  }

  public pendingCount() {
    return this.timers.size
  }

  /** The virtual time, in ms since the clock was made. */
  public get time() {
    return this.now
  }

  public advance(ms: number) {
    const target = this.now + ms

    for (;;) {
      let next: IFakeTimer | undefined
      for (const timer of this.timers.values()) {
        if (
          timer.at <= target &&
          (next === undefined ||
            timer.at < next.at ||
            (timer.at === next.at && timer.id < next.id))
        ) {
          next = timer
        }
      }

      if (next === undefined) {
        break
      }

      this.now = next.at
      if (next.every === null) {
        this.timers.delete(next.id)
      } else {
        next.at += next.every
      }
      next.callback()
    }

    this.now = target
  }

  private add(callback: () => void, ms: number, every: number | null) {
    const id = this.nextId++
    this.timers.set(id, { id, at: this.now + Math.max(0, ms), callback, every })
    return id
  }
}

interface IFakeWatcher {
  readonly path: string
  readonly onChange: (changedPath: string | null) => void
  readonly onError: (error: Error) => void
  closeCount: number
}

class FakeWatchService {
  public readonly watchers: IFakeWatcher[] = []
  public attempts = 0
  public failWith: Error | null = null

  public readonly watch = (
    path: string,
    onChange: (changedPath: string | null) => void,
    onError: (error: Error) => void
  ): IWatchHandle => {
    this.attempts++
    if (this.failWith !== null) {
      throw this.failWith
    }

    const watcher: IFakeWatcher = { path, onChange, onError, closeCount: 0 }
    this.watchers.push(watcher)
    return {
      close: () => {
        watcher.closeCount++
      },
    }
  }

  public latest(path: string): IFakeWatcher {
    const found = this.watchers.filter(w => w.path === path)
    assert.ok(found.length > 0, `no watcher was opened for ${path}`)
    return found[found.length - 1]
  }

  public allClosed() {
    return this.watchers.every(w => w.closeCount > 0)
  }
}

interface IPending<T> {
  readonly id: number
  readonly resolve: (value: T) => void
  readonly reject: (error: Error) => void
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

const badge: IRepositoryBadge = { changedFiles: 3, ahead: 1, behind: 2 }

type RefreshBehavior = 'auto' | 'manual' | 'reject' | 'throw'
type BadgeBehavior = 'auto' | 'manual' | 'reject'

class Harness {
  public readonly clock = new FakeClock()
  public readonly watcher = new FakeWatchService()
  public readonly refreshCalls: number[] = []
  /** The virtual time of each refreshFull call. */
  public readonly refreshTimes: number[] = []
  public readonly readCalls: number[] = []
  public readonly badges: Array<{ id: number; badge: IRepositoryBadge }> = []
  public readonly logs: Array<{ message: string; error?: unknown }> = []
  /** Every `onModeChange` call, in order. */
  public readonly modes: Array<{ id: number; mode: LiveRefreshMode | null }> =
    []
  public refreshBehavior: RefreshBehavior = 'auto'
  public badgeBehavior: BadgeBehavior = 'auto'
  public onBadgeThrows = false
  public onModeChangeThrows = false
  public readonly refresher: RepositoryLiveRefresher

  private readonly pendingRefreshes: Array<IPending<void>> = []
  private readonly pendingReads: Array<IPending<IRepositoryBadge>> = []
  private readonly active = new Map<number, number>()
  private readonly peak = new Map<number, number>()

  /** `log: false` gives no log function, `'throws'` one that always throws. */
  public constructor(options: { log?: boolean | 'throws' } = {}) {
    const deps: ILiveRefresherDeps = {
      watch: this.watcher.watch,
      refreshFull: id => this.refreshFull(id),
      readBadge: id => this.readBadge(id),
      onBadge: (id, value) => {
        if (this.onBadgeThrows) {
          throw new Error('onBadge exploded')
        }
        this.badges.push({ id, badge: value })
      },
      onModeChange: (id, mode) => {
        this.modes.push({ id, mode })
        if (this.onModeChangeThrows) {
          throw new Error('onModeChange exploded')
        }
      },
      setTimeout: this.clock.setTimeout,
      clearTimeout: this.clock.clearTimeout,
      setInterval: this.clock.setInterval,
      clearInterval: this.clock.clearInterval,
      log:
        options.log === false
          ? undefined
          : (message, error) => {
              this.logs.push({ message, error })
              if (options.log === 'throws') {
                throw new Error('the logger broke')
              }
            },
    }
    this.refresher = new RepositoryLiveRefresher(deps)
  }

  /** Reports a change under the repository, as the real watcher would. */
  public emit(repo: { path: string }, relative: string | null) {
    this.watcher
      .latest(repo.path)
      .onChange(relative === null ? null : Path.join(repo.path, relative))
  }

  /** Resolves the oldest refreshFull that is still waiting. */
  public settleRefresh() {
    const pending = this.pendingRefreshes.shift()
    assert.ok(pending, 'no refreshFull is waiting')
    this.active.set(pending.id, (this.active.get(pending.id) ?? 1) - 1)
    pending.resolve()
  }

  public pendingRefreshCount() {
    return this.pendingRefreshes.length
  }

  /** Resolves the oldest readBadge that is still waiting. */
  public settleRead(value: IRepositoryBadge = badge) {
    const pending = this.pendingReads.shift()
    assert.ok(pending, 'no readBadge is waiting')
    pending.resolve(value)
  }

  public peakConcurrentRefreshes(id: number) {
    return this.peak.get(id) ?? 0
  }

  private refreshFull(id: number): Promise<void> {
    this.refreshCalls.push(id)
    this.refreshTimes.push(this.clock.time)

    const count = (this.active.get(id) ?? 0) + 1
    this.active.set(id, count)
    this.peak.set(id, Math.max(this.peak.get(id) ?? 0, count))
    const done = () => this.active.set(id, (this.active.get(id) ?? 1) - 1)

    switch (this.refreshBehavior) {
      case 'throw':
        done()
        throw new Error('refreshFull threw synchronously')
      case 'reject':
        done()
        return Promise.reject(new Error('refreshFull failed'))
      case 'manual':
        return new Promise<void>((resolve, reject) => {
          this.pendingRefreshes.push({ id, resolve, reject })
        })
      case 'auto':
        done()
        return Promise.resolve()
    }
  }

  private readBadge(id: number): Promise<IRepositoryBadge> {
    this.readCalls.push(id)

    switch (this.badgeBehavior) {
      case 'reject':
        return Promise.reject(new Error('readBadge failed'))
      case 'manual':
        return new Promise<IRepositoryBadge>((resolve, reject) => {
          this.pendingReads.push({ id, resolve, reject })
        })
      case 'auto':
        return Promise.resolve(badge)
    }
  }
}

async function withoutUnhandledRejections(run: () => Promise<void>) {
  const seen: unknown[] = []
  const listener = (reason: unknown) => {
    seen.push(reason)
  }
  process.on('unhandledRejection', listener)
  try {
    await run()
    await flush()
    await flush()
  } finally {
    process.off('unhandledRejection', listener)
  }
  assert.deepStrictEqual(seen, [], 'an unhandled rejection escaped')
}

const A = { id: 1, path: '/work/repo-a' }
const B = { id: 2, path: '/work/repo-b' }
const C = { id: 3, path: '/work/repo-c' }
const D = { id: 4, path: '/work/repo-d' }
const E = { id: 5, path: '/work/repo-e' }
const F = { id: 6, path: '/work/repo-f' }

// ---------------------------------------------------------------------------
// The path filter
// ---------------------------------------------------------------------------

describe('timings', () => {
  it('match the spec and the controller rulings', () => {
    assert.strictEqual(WatchDebounceMs, 600)
    assert.strictEqual(MaxDebounceWaitMs, 5000)
    assert.strictEqual(BackgroundPollMs, 60_000)
    assert.strictEqual(VisibleFallbackPollMs, 10_000)
    assert.strictEqual(SelfEventSuppressionMs, 500)
  })
})

describe('isIgnoredPath', () => {
  it('ignores dependency, build output and git object directories', () => {
    const ignored = [
      'node_modules',
      'node_modules/foo/index.js',
      'packages/x/node_modules/y',
      'node_modules/foo/.git/index',
      '.git/objects',
      '.git/objects/ab/cdef',
      '.git/objects/pack/pack-1.pack',
      '.git/logs/HEAD',
      '.git/logs/refs/heads/main',
      '.git/lfs/objects/ab/cd',
      'sub/.git/objects/ab',
      'dist/index.js',
      'build/x',
      'out/x',
      'target/debug/x',
      '.next/cache/x',
      '.turbo/x',
      '.cache/x',
      '__pycache__/x.pyc',
      '.venv/lib/python3',
      'packages/app/dist/main.js',
      'a/b/build',
    ]

    for (const path of ignored) {
      assert.strictEqual(isIgnoredPath(path), true, `${path} should be ignored`)
    }
  })

  it('accepts everything else, including the git state files', () => {
    const accepted = [
      '',
      '.git',
      '.git/HEAD',
      '.git/index',
      '.git/index.lock',
      '.git/refs/heads/main',
      '.git/refs/tags/v1',
      '.git/packed-refs',
      '.git/MERGE_HEAD',
      '.git/CHERRY_PICK_HEAD',
      '.git/rebase-merge/head-name',
      '.git/rebase-apply/patch',
      '.git/FETCH_HEAD',
      'src/a.ts',
      'src/builder/x.ts',
      'src/outer.ts',
      'distance.txt',
      'build.gradle',
      'sub/.git/index',
      './src/a.ts',
      'src//a.ts',
    ]

    for (const path of accepted) {
      assert.strictEqual(
        isIgnoredPath(path),
        false,
        `${path} should be accepted`
      )
    }
  })

  it('does not swallow branch names that look like an ignored directory', () => {
    // Inside .git only .git/objects, .git/logs and .git/lfs are ignored: a
    // branch called build or dist is a real ref update.
    for (const path of [
      '.git/refs/heads/build',
      '.git/refs/heads/dist',
      '.git/refs/heads/feature/out',
      '.git/refs/heads/node_modules',
      '.git/refs/tags/target',
      '.git/refs/remotes/origin/.cache',
    ]) {
      assert.strictEqual(isIgnoredPath(path), false, `${path}`)
    }
  })

  it('uses the list it is given', () => {
    assert.strictEqual(isIgnoredPath('vendor/x'), false)
    assert.strictEqual(isIgnoredPath('vendor/x', ['vendor']), true)
    assert.strictEqual(isIgnoredPath('node_modules/x', ['vendor']), false)
  })

  it('has the documented default list', () => {
    assert.deepStrictEqual(
      [...DefaultIgnoredSegments].sort(),
      [
        'node_modules',
        '.git/objects',
        '.git/logs',
        '.git/lfs',
        'dist',
        'build',
        'out',
        'target',
        '.next',
        '.turbo',
        '.cache',
        '__pycache__',
        '.venv',
      ].sort()
    )
  })
})

// ---------------------------------------------------------------------------
// Visible repositories: the watcher and the debounce
// ---------------------------------------------------------------------------

describe('RepositoryLiveRefresher', () => {
  describe('visible repositories', () => {
    it('debounces a burst of 100 events into one refreshFull after 600ms', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      for (let i = 0; i < 100; i++) {
        h.emit(A, `src/file-${i}.ts`)
        h.clock.advance(1)
      }
      // The last event came at t=99, so the refresh is due at t=699.
      h.clock.advance(598)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])

      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      h.clock.advance(60_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })

    it('refreshes exactly 600ms after a single event, not before', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      assert.strictEqual(h.watcher.watchers.length, 1)
      assert.strictEqual(h.watcher.watchers[0].path, A.path)

      h.emit(A, 'src/a.ts')
      h.clock.advance(599)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])

      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })

    it('ignores node_modules and .git/objects events', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      for (const ignored of [
        'node_modules/react/index.js',
        'packages/x/node_modules/y/z.js',
        '.git/objects/ab/cdef',
        '.git/objects/pack/pack-1.pack',
        '.git/logs/HEAD',
        '.git/lfs/objects/ab/cd',
        'dist/bundle.js',
        'build/out.o',
        'target/debug/app',
        '.next/cache/x',
        '__pycache__/m.pyc',
      ]) {
        h.emit(A, ignored)
      }

      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])
      assert.strictEqual(
        h.clock.pendingCount(),
        0,
        'an ignored event must not even start a debounce'
      )

      h.emit(A, 'src/real-change.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })

    it('accepts .git/HEAD, .git/index, refs and merge or rebase state events', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      const accepted = [
        '.git/HEAD',
        '.git/index',
        '.git/refs/heads/main',
        '.git/refs/heads/build',
        '.git/refs/heads/feature/out',
        '.git/refs/tags/v1.0',
        '.git/packed-refs',
        '.git/MERGE_HEAD',
        '.git/rebase-merge/head-name',
        '.git/rebase-apply/patch',
        '.git/CHERRY_PICK_HEAD',
        'src/a.ts',
      ]

      for (const relative of accepted) {
        const before = h.refreshCalls.length
        h.emit(A, relative)
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.strictEqual(
          h.refreshCalls.length,
          before + 1,
          `${relative} should trigger a refresh`
        )
        // Let the self-event window of the finished refresh pass.
        h.clock.advance(SelfEventSuppressionMs + 1)
      }
    })

    it('treats unknown paths and paths outside the root as accepted', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      const outside: Array<string | null> = [
        null,
        '/elsewhere/file.txt',
        '/elsewhere/node_modules/x',
        // A sibling that only shares a name prefix with the root.
        `${A.path}-other/node_modules/x`,
        '/work/repo-a/../repo-b/x',
      ]

      for (const changedPath of outside) {
        const before = h.refreshCalls.length
        h.watcher.latest(A.path).onChange(changedPath)
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.strictEqual(
          h.refreshCalls.length,
          before + 1,
          `${String(changedPath)} should be accepted`
        )
        h.clock.advance(SelfEventSuppressionMs + 1)
      }
    })

    it('reads a relative event path relative to the repository root', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      h.watcher.latest(A.path).onChange('node_modules/x/y.js')
      h.clock.advance(5_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])

      h.watcher.latest(A.path).onChange('src/y.js')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })

    it('only refreshes the repository the event belongs to', async () => {
      const h = new Harness()
      h.refresher.setVisible([A, B])

      h.emit(B, 'src/b.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [2])
    })
  })

  // -------------------------------------------------------------------------
  // Our own writes
  // -------------------------------------------------------------------------

  describe('self-event suppression', () => {
    it('ignores the index write caused by its own refresh', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // While the refresh runs, git rewrites the index.
      h.emit(A, '.git/index')
      h.emit(A, '.git/index.lock')
      h.clock.advance(2_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(
        h.refreshCalls,
        [1],
        'the ignored index writes must not schedule a second refresh'
      )

      // The window lasts SelfEventSuppressionMs after the refresh settled.
      h.clock.advance(SelfEventSuppressionMs - 1)
      h.emit(A, '.git/index')
      h.emit(A, '.git/index.lock')
      h.clock.advance(WatchDebounceMs + 1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // The window is over: an index write is a real change again.
      h.emit(A, '.git/index')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
    })

    it('suppresses only the index files and only for its own repository', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A, B])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // Another file in .git, a working tree file, and B's index all count.
      h.emit(A, '.git/HEAD')
      h.emit(B, '.git/index')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(
        h.refreshCalls,
        [1, 2],
        "B's index event is accepted; A's refresh is still running"
      )

      h.settleRefresh() // A's first refresh: the .git/HEAD event made it dirty
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 2, 1])
    })

    it('ends the window even when the refresh failed', async () => {
      await withoutUnhandledRejections(async () => {
        const h = new Harness()
        h.refreshBehavior = 'reject'
        h.refresher.setVisible([A])

        h.emit(A, 'src/a.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1])

        h.emit(A, '.git/index')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1], 'still inside the window')

        h.clock.advance(SelfEventSuppressionMs)
        assert.strictEqual(h.clock.pendingCount(), 0)

        h.emit(A, '.git/index')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1, 1])
      })
    })

    it('keeps ignoring the index while a refresh that an earlier entry started is still running', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // Torn down and added back while the refresh is in flight.
      h.refresher.setVisible([])
      h.refresher.setVisible([A])

      // The refresh of the repository is still ours: its index writes are too.
      h.emit(A, '.git/index')
      h.emit(A, '.git/index.lock')
      h.clock.advance(WatchDebounceMs * 2)
      await flush()

      h.settleRefresh()
      await flush()
      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(
        h.refreshCalls,
        [1],
        'no refresh for our own writes'
      )
    })

    it('keeps ignoring the index for 500ms after a refresh that an earlier entry started settles', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      h.refresher.setVisible([])
      h.refresher.setVisible([A])

      h.settleRefresh()
      await flush()

      // Inside the tail of the window, on the entry that exists now.
      h.clock.advance(SelfEventSuppressionMs - 1)
      h.emit(A, '.git/index')
      h.emit(A, '.git/index.lock')
      h.clock.advance(WatchDebounceMs + 1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // After the tail the index is a real change again, and the tail left no
      // timer behind.
      h.emit(A, '.git/index')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
      h.settleRefresh()
      await flush()
      h.clock.advance(SelfEventSuppressionMs)
      assert.strictEqual(h.clock.pendingCount(), 0)
    })
  })

  // -------------------------------------------------------------------------
  // Concurrency
  // -------------------------------------------------------------------------

  describe('coalescing', () => {
    it('a refresh storm does not run two refreshFull for one repository concurrently', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // A storm: an event every 100 ms for 3 s while the refresh is running.
      for (let i = 0; i < 30; i++) {
        h.emit(A, `src/storm-${i}.ts`)
        h.clock.advance(100)
        await flush()
      }
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1], 'no second concurrent call')
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)

      // Exactly one more refresh follows the first one, not thirty.
      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)

      h.settleRefresh()
      await flush()
      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
    })

    it('coalesces events that arrive during a refresh into exactly one more', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()

      // Sparse events: each debounce fires while the first refresh still runs.
      for (let i = 0; i < 5; i++) {
        h.emit(A, `src/more-${i}.ts`)
        h.clock.advance(700)
        await flush()
      }
      assert.deepStrictEqual(h.refreshCalls, [1])

      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])

      h.settleRefresh()
      await flush()
      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)
    })

    it('an event during a refresh is refreshed by its own debounce when the refresh settles first', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      h.clock.advance(100)
      h.emit(A, 'src/b.ts') // debounce due 600 ms later, nothing owed yet
      h.clock.advance(100)
      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1], 'still debouncing')

      h.clock.advance(WatchDebounceMs - 101)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
    })

    it('waits for the debounce when a refresh is owed and events are still arriving as it settles', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // A first event during the refresh: its debounce fires while the refresh
      // still runs, so one more refresh is owed (dirty).
      h.emit(A, 'src/b.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      // More events, so a new debounce is pending when the refresh settles.
      h.emit(A, 'src/c.ts')
      h.clock.advance(100)
      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(
        h.refreshCalls,
        [1],
        'no immediate refresh while events are still arriving'
      )

      // Exactly one refresh, after the debounce.
      h.clock.advance(WatchDebounceMs - 101)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])

      h.settleRefresh()
      await flush()
      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)
    })

    it('the window of the first refresh does not end the window of the refresh that follows at once', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      h.emit(A, 'src/b.ts')
      h.clock.advance(WatchDebounceMs) // owed: dirty
      h.settleRefresh() // #1 settles and #2 starts at once
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])

      // #1's 500 ms tail would be over by now; #2 is still running.
      h.clock.advance(SelfEventSuppressionMs + 50)
      h.emit(A, '.git/index') // written by #2
      h.clock.advance(WatchDebounceMs)
      h.settleRefresh()
      await flush()
      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(
        h.refreshCalls,
        [1, 1],
        "#2's own index write was suppressed"
      )
    })

    it('refreshes different repositories independently', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A, B])

      h.emit(A, 'src/a.ts')
      h.emit(B, 'src/b.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 2])
    })

    it('does not run a second refresh when a repository is re-added during one', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      h.refresher.setVisible([])
      h.refresher.setVisible([A])
      h.emit(A, 'src/b.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1], 'the old refresh still runs')

      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)
    })

    it('the catch-up refresh of a background to visible move never overlaps a refresh in flight', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])
      h.refresher.setBackground([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1], 'a refresh is in flight')

      h.refresher.setVisible([]) // to the background
      h.refresher.setVisible([A]) // and back: a catch-up refresh is owed
      assert.deepStrictEqual(h.refreshCalls, [1], 'not started on top of it')
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)

      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1], 'one catch-up refresh')
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)

      h.settleRefresh()
      await flush()
      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
    })

    it('starts nothing when a refresh settles after its repository was removed', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()

      h.emit(A, 'src/b.ts')
      h.refresher.setVisible([])
      h.settleRefresh()
      await flush()

      assert.strictEqual(h.clock.pendingCount(), 0)
      h.clock.advance(60_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })
  })

  // -------------------------------------------------------------------------
  // Starvation
  // -------------------------------------------------------------------------

  describe('the max-wait guard', () => {
    it('refreshes about every 5 seconds while a file in the tree is written every 500ms', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      // A dev-server log: more often than the 600 ms debounce, for 20 s.
      for (let i = 0; i < 40; i++) {
        h.emit(A, 'logs/dev-server.log')
        h.clock.advance(500)
        await flush()
      }

      // From the first event that no refresh had served, not from the last.
      assert.deepStrictEqual(h.refreshTimes, [
        MaxDebounceWaitMs,
        2 * MaxDebounceWaitMs,
        3 * MaxDebounceWaitMs,
        4 * MaxDebounceWaitMs,
      ])
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)

      // When the writes stop nothing more runs, and no timer is left behind.
      h.clock.advance(SelfEventSuppressionMs)
      assert.strictEqual(h.clock.pendingCount(), 0)
      h.clock.advance(60_000)
      await flush()
      assert.strictEqual(h.refreshCalls.length, 4)
    })

    it('does not refresh before the max wait while events keep restarting the debounce', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      for (let i = 0; i < 9; i++) {
        h.emit(A, 'logs/dev-server.log')
        h.clock.advance(500)
        await flush()
      }
      h.emit(A, 'logs/dev-server.log') // t = 4500
      h.clock.advance(499) // t = 4999
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])

      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshTimes, [MaxDebounceWaitMs])
    })

    it('still gives a single burst exactly one refresh after 600ms and leaves no timer', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      for (let i = 0; i < 5; i++) {
        h.emit(A, `src/file-${i}.ts`)
      }
      h.clock.advance(WatchDebounceMs - 1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])

      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshTimes, [WatchDebounceMs])

      // The max-wait timer of the burst was cleared with its debounce.
      h.clock.advance(SelfEventSuppressionMs)
      assert.strictEqual(h.clock.pendingCount(), 0)
      h.clock.advance(60_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })

    it('follows a running refresh at once when the events kept coming for the max wait', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1], 'refresh #1 is running')

      // Events every 500 ms for the whole max wait, all during refresh #1.
      for (let i = 0; i < 10; i++) {
        h.emit(A, 'logs/dev-server.log')
        h.clock.advance(500)
        await flush()
      }
      assert.deepStrictEqual(h.refreshCalls, [1], 'never two at once')

      // The max wait passed during the refresh, so one more is owed: it starts
      // as soon as #1 settles, without waiting for a quiet moment.
      h.settleRefresh()
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
      assert.strictEqual(h.peakConcurrentRefreshes(A.id), 1)
    })

    it('is cleared by teardown and by dispose', async () => {
      const h = new Harness()
      h.refresher.setVisible([A, B])

      h.emit(A, 'src/a.ts')
      h.emit(B, 'src/b.ts')
      assert.strictEqual(
        h.clock.pendingCount(),
        4,
        'a debounce and a max-wait timer for each repository'
      )

      h.refresher.setVisible([A]) // B is torn down
      assert.strictEqual(h.clock.pendingCount(), 2)

      h.refresher.dispose()
      assert.strictEqual(h.clock.pendingCount(), 0)

      h.clock.advance(2 * MaxDebounceWaitMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])
    })
  })

  // -------------------------------------------------------------------------
  // Failures
  // -------------------------------------------------------------------------

  describe('failing refreshes', () => {
    it('a rejected refreshFull does not break the schedule', async () => {
      await withoutUnhandledRejections(async () => {
        const h = new Harness()
        h.refreshBehavior = 'reject'
        h.refresher.setVisible([A])

        h.emit(A, 'src/a.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1])
        assert.strictEqual(h.logs.length, 1)
        assert.match(String(h.logs[0].error), /refreshFull failed/)

        h.refreshBehavior = 'auto'
        h.clock.advance(SelfEventSuppressionMs + 1)
        h.emit(A, 'src/b.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1, 1])
        assert.strictEqual(h.logs.length, 1)
      })
    })

    it('a refreshFull that throws synchronously does not break the schedule', async () => {
      await withoutUnhandledRejections(async () => {
        const h = new Harness()
        h.refreshBehavior = 'throw'
        h.refresher.setVisible([A])

        h.emit(A, 'src/a.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1])
        assert.strictEqual(h.logs.length, 1)

        h.refreshBehavior = 'auto'
        h.clock.advance(SelfEventSuppressionMs + 1)
        h.emit(A, 'src/b.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1, 1])
      })
    })

    it('survives a rejected refreshFull when no log function is given', async () => {
      await withoutUnhandledRejections(async () => {
        const h = new Harness({ log: false })
        h.refreshBehavior = 'reject'
        h.refresher.setVisible([A])

        h.emit(A, 'src/a.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1])
      })
    })

    it('a log function that throws does not stall the schedule', async () => {
      await withoutUnhandledRejections(async () => {
        const h = new Harness({ log: 'throws' })
        h.refreshBehavior = 'reject'
        h.refresher.setVisible([A])

        h.emit(A, 'src/a.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1])
        assert.strictEqual(h.logs.length, 1, 'the failure was reported')

        // The repository is not dead: the next change still refreshes.
        h.refreshBehavior = 'auto'
        h.clock.advance(SelfEventSuppressionMs + 1)
        h.emit(A, 'src/b.ts')
        h.clock.advance(WatchDebounceMs)
        await flush()
        await flush()
        assert.deepStrictEqual(h.refreshCalls, [1, 1])
      })
    })

    it('falls back to polling that repository when watch throws EMFILE', async () => {
      const h = new Harness()
      const emfile = Object.assign(
        new Error('EMFILE: too many open files, watch'),
        { code: 'EMFILE' }
      )
      h.watcher.failWith = emfile
      h.refresher.setVisible([A])

      assert.strictEqual(h.logs.length, 1)
      assert.strictEqual(h.logs[0].error, emfile)

      h.clock.advance(VisibleFallbackPollMs - 1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])
      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
      h.clock.advance(VisibleFallbackPollMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])

      // No automatic retry loop, however long it runs.
      h.watcher.failWith = null
      h.clock.advance(120_000)
      await flush()
      assert.strictEqual(h.watcher.attempts, 1)

      // Removing and re-adding the repository tries a watcher again, and stops
      // the polling once it works.
      h.refresher.setVisible([])
      assert.strictEqual(h.clock.pendingCount(), 0)
      h.refresher.setVisible([A])
      assert.strictEqual(h.watcher.attempts, 2)
      assert.strictEqual(h.watcher.watchers.length, 1)
      const callsBefore = h.refreshCalls.length
      h.clock.advance(60_000)
      await flush()
      assert.strictEqual(h.refreshCalls.length, callsBefore)
      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.strictEqual(h.refreshCalls.length, callsBefore + 1)
    })

    it('only the repository whose watch failed falls back to polling', async () => {
      const h = new Harness()
      h.watcher.failWith = new Error('EMFILE')
      h.refresher.setVisible([A])
      h.watcher.failWith = null
      h.refresher.setVisible([A, B])

      assert.strictEqual(h.watcher.watchers.length, 1)
      assert.strictEqual(h.watcher.watchers[0].path, B.path)

      h.emit(B, 'src/b.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [2])

      h.clock.advance(VisibleFallbackPollMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [2, 1])
    })

    it('falls back to polling when onError fires', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      const watcher = h.watcher.latest(A.path)

      watcher.onError(new Error('the watcher broke'))
      assert.strictEqual(watcher.closeCount, 1, 'the watcher is closed')
      assert.strictEqual(h.logs.length, 1)

      // A second error, or a late event from the dead watcher, changes nothing.
      watcher.onError(new Error('again'))
      watcher.onChange(Path.join(A.path, 'src/a.ts'))
      assert.strictEqual(watcher.closeCount, 1)
      assert.strictEqual(h.logs.length, 1)
      assert.strictEqual(h.clock.pendingCount(), 1, 'one poll interval only')

      h.clock.advance(VisibleFallbackPollMs - 1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])
      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
      h.clock.advance(VisibleFallbackPollMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 1])
      assert.strictEqual(h.watcher.attempts, 1)
    })

    it('does not lose a debounced refresh that was pending when the watcher failed', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])

      h.emit(A, 'src/a.ts')
      h.watcher.latest(A.path).onError(new Error('the watcher broke'))
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })

    it('handles onError that fires before watch has returned', async () => {
      const h = new Harness()
      let closeCount = 0
      const refresher = new RepositoryLiveRefresher({
        watch: (_path, _onChange, onError): IWatchHandle => {
          onError(new Error('failed while starting'))
          return { close: () => closeCount++ }
        },
        refreshFull: async id => {
          h.refreshCalls.push(id)
        },
        readBadge: async () => badge,
        onBadge: () => {},
        setTimeout: h.clock.setTimeout,
        clearTimeout: h.clock.clearTimeout,
        setInterval: h.clock.setInterval,
        clearInterval: h.clock.clearInterval,
      })
      refresher.setVisible([A])

      assert.strictEqual(closeCount, 1, 'the handle returned late is closed')
      h.clock.advance(VisibleFallbackPollMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])

      refresher.dispose()
      assert.strictEqual(closeCount, 1)
      assert.strictEqual(h.clock.pendingCount(), 0)
    })
  })

  // -------------------------------------------------------------------------
  // Diffing
  // -------------------------------------------------------------------------

  describe('setVisible and setBackground', () => {
    it('are idempotent and do not restart anything', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      h.refresher.setVisible([A])
      h.refresher.setVisible([{ ...A }])
      assert.strictEqual(h.watcher.attempts, 1)
      assert.strictEqual(h.clock.pendingCount(), 0)

      // A pending debounce survives a repeated call: it is not restarted.
      h.emit(A, 'src/a.ts')
      h.clock.advance(300)
      h.refresher.setVisible([A])
      h.clock.advance(300)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
      assert.strictEqual(h.watcher.attempts, 1)
      assert.strictEqual(h.watcher.watchers[0].closeCount, 0)

      h.refresher.setBackground([B])
      h.refresher.setBackground([B])
      h.refresher.setBackground([{ ...B }])
      assert.deepStrictEqual(h.readCalls, [2])
      await flush() // the first read is finished, so the next poll may run
      h.clock.advance(BackgroundPollMs)
      await flush()
      assert.deepStrictEqual(h.readCalls, [2, 2], 'one poll interval only')
    })

    it('treats a repository in both lists as visible', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      h.refresher.setBackground([A, B])

      assert.strictEqual(h.watcher.watchers.length, 1)
      assert.strictEqual(h.watcher.watchers[0].closeCount, 0)
      assert.deepStrictEqual(h.readCalls, [2], 'A is not polled for a badge')
      await flush()
      h.clock.advance(BackgroundPollMs)
      await flush()
      assert.deepStrictEqual(h.readCalls, [2, 2])
    })

    it('tears a repository down completely when it is in neither list', async () => {
      const h = new Harness()
      h.refresher.setVisible([A, B])
      h.emit(B, 'src/b.ts') // a debounce is pending for B

      h.refresher.setVisible([A])
      assert.strictEqual(h.watcher.latest(B.path).closeCount, 1)
      assert.strictEqual(h.watcher.latest(A.path).closeCount, 0)
      assert.strictEqual(
        h.clock.pendingCount(),
        0,
        'the debounce was cancelled'
      )

      // A late event from B's closed watcher is ignored.
      h.watcher.latest(B.path).onChange(Path.join(B.path, 'src/late.ts'))
      assert.strictEqual(h.clock.pendingCount(), 0)
      h.clock.advance(10_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])

      h.refresher.setBackground([C])
      h.refresher.setBackground([])
      assert.strictEqual(h.clock.pendingCount(), 0, 'the poll was cancelled')
      h.clock.advance(BackgroundPollMs * 2)
      await flush()
      assert.deepStrictEqual(h.readCalls, [3])
    })

    it('restarts a repository whose path changed', () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      h.refresher.setVisible([{ id: A.id, path: '/work/moved' }])

      assert.strictEqual(h.watcher.watchers.length, 2)
      assert.strictEqual(h.watcher.watchers[0].closeCount, 1)
      assert.strictEqual(h.watcher.watchers[1].path, '/work/moved')
      assert.strictEqual(h.watcher.watchers[1].closeCount, 0)
    })

    it('ignores a repeated id inside one list', () => {
      const h = new Harness()
      h.refresher.setVisible([A, { id: A.id, path: A.path }])
      assert.strictEqual(h.watcher.watchers.length, 1)
    })

    it('a repeated id with two different paths is stable across identical calls', () => {
      const h = new Harness()
      const list = [A, { id: A.id, path: '/work/other-path' }]

      // The first entry wins, and calling again with the same list changes
      // nothing: the watcher is not restarted every time.
      h.refresher.setVisible(list)
      h.refresher.setVisible(list)
      h.refresher.setVisible(list)
      assert.strictEqual(h.watcher.watchers.length, 1)
      assert.strictEqual(h.watcher.watchers[0].path, A.path)
      assert.strictEqual(h.watcher.watchers[0].closeCount, 0)

      h.refresher.setBackground([B, { id: B.id, path: '/work/other-path' }])
      h.refresher.setBackground([B, { id: B.id, path: '/work/other-path' }])
      assert.deepStrictEqual(h.readCalls, [2], 'one read, not one per call')
    })

    it('a repo moving from visible to background stops its watcher and starts polling', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      h.refresher.setBackground([A]) // visible wins
      const watcher = h.watcher.latest(A.path)
      assert.deepStrictEqual(h.readCalls, [])

      h.emit(A, 'src/a.ts') // a debounce is pending
      h.refresher.setVisible([]) // A is still in the background list
      assert.strictEqual(watcher.closeCount, 1)

      // The first badge read is immediate, and the pending debounce is gone.
      assert.deepStrictEqual(h.readCalls, [1])
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])
      assert.deepStrictEqual(h.badges, [{ id: 1, badge }])

      // Polling continues every minute.
      h.clock.advance(BackgroundPollMs - WatchDebounceMs - 1)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1])
      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1, 1])

      // The old watcher is dead: a late event does nothing.
      watcher.onChange(Path.join(A.path, 'src/late.ts'))
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])
    })

    it('a repo moving from background to visible starts a watcher and refreshes once', async () => {
      const h = new Harness()
      h.refresher.setBackground([A])
      assert.deepStrictEqual(h.readCalls, [1])

      h.refresher.setVisible([A])
      assert.strictEqual(h.watcher.watchers.length, 1)
      assert.strictEqual(h.watcher.watchers[0].path, A.path)
      assert.deepStrictEqual(
        h.refreshCalls,
        [1],
        'one refresh at once, to catch what was missed'
      )

      await flush()
      h.clock.advance(BackgroundPollMs * 3)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1], 'the poll stopped')
      assert.deepStrictEqual(h.refreshCalls, [1])
      assert.strictEqual(h.clock.pendingCount(), 0)
    })

    it('does not refresh a repository that was newly made visible', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      await flush()
      h.clock.advance(60_000)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [])
    })
  })

  // -------------------------------------------------------------------------
  // Background badges
  // -------------------------------------------------------------------------

  describe('background repositories', () => {
    it('polls the badge every minute and delivers it', async () => {
      const h = new Harness()
      h.refresher.setBackground([A])
      assert.deepStrictEqual(h.readCalls, [1], 'the first poll is immediate')

      await flush()
      assert.deepStrictEqual(h.badges, [{ id: 1, badge }])

      h.clock.advance(BackgroundPollMs - 1)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1])
      h.clock.advance(1)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1, 1])
      h.clock.advance(BackgroundPollMs)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1, 1, 1])
      assert.strictEqual(h.badges.length, 3)
    })

    it('staggers the first polls by 500ms per repository, in the order given', async () => {
      const h = new Harness()
      const advance = async (ms: number) => {
        h.clock.advance(ms)
        await flush()
      }
      h.refresher.setBackground([A, B, C])
      assert.deepStrictEqual(h.readCalls, [1])

      await advance(499)
      assert.deepStrictEqual(h.readCalls, [1])
      await advance(1)
      assert.deepStrictEqual(h.readCalls, [1, 2])
      await advance(499)
      assert.deepStrictEqual(h.readCalls, [1, 2])
      await advance(1)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3])

      // Each repository keeps its own phase: a minute after its first poll.
      await advance(BackgroundPollMs - 1000 - 1)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3])
      await advance(1)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3, 1])
      await advance(500)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3, 1, 2])
      await advance(500)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3, 1, 2, 3])
      await advance(BackgroundPollMs)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3, 1, 2, 3, 1, 2, 3])
    })

    it('staggers only the repositories that are new in a call', async () => {
      const h = new Harness()
      h.refresher.setBackground([A, B, C])
      h.clock.advance(1000)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3])

      h.refresher.setBackground([A, B, C, D, E])
      assert.deepStrictEqual(h.readCalls, [1, 2, 3, 4], 'D is immediate')
      h.clock.advance(499)
      assert.deepStrictEqual(h.readCalls, [1, 2, 3, 4])
      h.clock.advance(1)
      assert.deepStrictEqual(
        h.readCalls,
        [1, 2, 3, 4, 5],
        'E follows 500ms later'
      )
    })

    it('drops the late result of a repository that was torn down while reading', async () => {
      const h = new Harness()
      h.badgeBehavior = 'manual'
      h.refresher.setBackground([A])
      assert.deepStrictEqual(h.readCalls, [1])

      h.refresher.setBackground([])
      h.settleRead()
      await flush()
      assert.deepStrictEqual(h.badges, [])
    })

    it('drops the result of an earlier stay in the background after a round trip', async () => {
      const h = new Harness()
      h.badgeBehavior = 'manual'
      h.refresher.setBackground([A])
      h.refresher.setBackground([])
      h.refresher.setBackground([A]) // a new stay with its own read
      assert.deepStrictEqual(h.readCalls, [1, 1])

      h.settleRead({ changedFiles: 99, ahead: 99, behind: 99 }) // the old read
      await flush()
      assert.deepStrictEqual(h.badges, [])

      h.settleRead() // the current read
      await flush()
      assert.deepStrictEqual(h.badges, [{ id: 1, badge }])
    })

    it('drops a result that arrives after dispose', async () => {
      const h = new Harness()
      h.badgeBehavior = 'manual'
      h.refresher.setBackground([A])
      h.refresher.dispose()
      h.settleRead()
      await flush()
      assert.deepStrictEqual(h.badges, [])
    })

    it('skips a poll while the previous read for that repository is still running', async () => {
      const h = new Harness()
      h.badgeBehavior = 'manual'
      h.refresher.setBackground([A])
      h.clock.advance(BackgroundPollMs * 3)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1], 'no piling up of slow reads')

      h.settleRead()
      await flush()
      h.clock.advance(BackgroundPollMs)
      await flush()
      assert.deepStrictEqual(h.readCalls, [1, 1])
    })

    it('a rejected readBadge is logged and the poll keeps running', async () => {
      await withoutUnhandledRejections(async () => {
        const h = new Harness()
        h.badgeBehavior = 'reject'
        h.refresher.setBackground([A])
        await flush()
        assert.strictEqual(h.logs.length, 1)
        assert.match(String(h.logs[0].error), /readBadge failed/)

        h.badgeBehavior = 'auto'
        h.clock.advance(BackgroundPollMs)
        await flush()
        assert.deepStrictEqual(h.readCalls, [1, 1])
        assert.deepStrictEqual(h.badges, [{ id: 1, badge }])
      })
    })

    it('an onBadge that throws is logged and the poll keeps running', async () => {
      await withoutUnhandledRejections(async () => {
        const h = new Harness()
        h.onBadgeThrows = true
        h.refresher.setBackground([A])
        await flush()
        assert.strictEqual(h.logs.length, 1)

        h.onBadgeThrows = false
        h.clock.advance(BackgroundPollMs)
        await flush()
        assert.deepStrictEqual(h.badges, [{ id: 1, badge }])
      })
    })
  })

  // -------------------------------------------------------------------------
  // Modes
  // -------------------------------------------------------------------------

  describe('getMode and onModeChange', () => {
    it('getMode is live for a watched visible repository', () => {
      const h = new Harness()
      assert.strictEqual(h.refresher.getMode(A.id), null)

      h.refresher.setVisible([A])
      assert.strictEqual(h.refresher.getMode(A.id), 'live')
      assert.strictEqual(h.refresher.getMode(B.id), null)

      // Visible wins over the background list.
      h.refresher.setBackground([A])
      assert.strictEqual(h.refresher.getMode(A.id), 'live')
    })

    it('getMode is polling after the watch fails', () => {
      const h = new Harness()
      h.watcher.failWith = new Error('EMFILE')
      h.refresher.setVisible([A])
      assert.strictEqual(h.refresher.getMode(A.id), 'polling')

      h.watcher.failWith = null
      h.refresher.setVisible([A, B])
      assert.strictEqual(h.refresher.getMode(B.id), 'live')
      h.watcher.latest(B.path).onError(new Error('the watcher broke'))
      assert.strictEqual(h.refresher.getMode(B.id), 'polling')
      assert.strictEqual(h.refresher.getMode(A.id), 'polling')
    })

    it('getMode is background for a background repository', () => {
      const h = new Harness()
      h.refresher.setBackground([A, B])
      assert.strictEqual(h.refresher.getMode(A.id), 'background')
      // Also while its first poll still waits for its turn.
      assert.strictEqual(h.refresher.getMode(B.id), 'background')
    })

    it('getMode is null after the repository leaves both lists', () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      h.refresher.setBackground([B])
      h.refresher.setVisible([])
      h.refresher.setBackground([])
      assert.strictEqual(h.refresher.getMode(A.id), null)
      assert.strictEqual(h.refresher.getMode(B.id), null)

      h.refresher.setVisible([A])
      h.refresher.dispose()
      assert.strictEqual(h.refresher.getMode(A.id), null)
    })

    it('onModeChange fires once per change', () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      h.refresher.setVisible([A])
      h.refresher.setVisible([{ ...A }])
      assert.deepStrictEqual(h.modes, [{ id: 1, mode: 'live' }])

      h.watcher.latest(A.path).onError(new Error('the watcher broke'))
      // A watcher that breaks later is reported at once, not at the next call.
      assert.deepStrictEqual(h.modes, [
        { id: 1, mode: 'live' },
        { id: 1, mode: 'polling' },
      ])
      h.refresher.setVisible([A]) // still polling, nothing restarted
      h.refresher.setBackground([A]) // visible wins: no change
      h.refresher.setVisible([]) // now only in the background list
      h.refresher.setBackground([A])
      h.refresher.setBackground([])
      h.refresher.setBackground([])

      assert.deepStrictEqual(h.modes, [
        { id: 1, mode: 'live' },
        { id: 1, mode: 'polling' },
        { id: 1, mode: 'background' },
        { id: 1, mode: null },
      ])
      assert.strictEqual(h.refresher.getMode(A.id), null)
    })

    it('onModeChange reports each repository of a call, in the order given', () => {
      const h = new Harness()
      h.refresher.setVisible([B, A])
      h.refresher.setBackground([C, A])
      assert.deepStrictEqual(h.modes, [
        { id: 2, mode: 'live' },
        { id: 1, mode: 'live' },
        { id: 3, mode: 'background' },
      ])

      // A path change restarts the repository but its mode stays the same.
      h.modes.length = 0
      h.refresher.setVisible([B, { id: A.id, path: '/work/moved' }])
      assert.deepStrictEqual(h.modes, [])
    })

    it('a watch that fails on start is reported as polling only', () => {
      const h = new Harness()
      h.watcher.failWith = new Error('EMFILE')
      h.refresher.setVisible([A])
      assert.deepStrictEqual(h.modes, [{ id: 1, mode: 'polling' }])

      let closeCount = 0
      const modes = new Array<LiveRefreshMode | null>()
      const refresher = new RepositoryLiveRefresher({
        watch: (_path, _onChange, onError): IWatchHandle => {
          onError(new Error('failed while starting'))
          return { close: () => closeCount++ }
        },
        refreshFull: async () => {},
        readBadge: async () => badge,
        onBadge: () => {},
        onModeChange: (_id, mode) => modes.push(mode),
        setTimeout: h.clock.setTimeout,
        clearTimeout: h.clock.clearTimeout,
        setInterval: h.clock.setInterval,
        clearInterval: h.clock.clearInterval,
      })
      refresher.setVisible([A])
      assert.deepStrictEqual(modes, ['polling'])
      assert.strictEqual(refresher.getMode(A.id), 'polling')
      refresher.dispose()
      assert.strictEqual(closeCount, 1)
    })

    it('an onModeChange that throws is logged and the refresher keeps working', async () => {
      const h = new Harness()
      h.onModeChangeThrows = true
      h.refresher.setVisible([A, B])
      assert.strictEqual(h.modes.length, 2, 'B is reported despite A')
      assert.strictEqual(h.logs.length, 2)
      assert.match(String(h.logs[0].error), /onModeChange exploded/)

      h.emit(A, 'src/a.ts')
      h.clock.advance(WatchDebounceMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1])
    })

    it('dispose reports nothing', () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      h.refresher.setBackground([B])
      h.modes.length = 0

      h.refresher.dispose()
      assert.deepStrictEqual(h.modes, [])
      assert.strictEqual(h.refresher.getMode(A.id), null)
      assert.strictEqual(h.refresher.getMode(B.id), null)
    })
  })

  // -------------------------------------------------------------------------
  // dispose
  // -------------------------------------------------------------------------

  describe('dispose', () => {
    it('dispose closes every watcher and timer', async () => {
      const h = new Harness()
      h.refreshBehavior = 'manual'
      h.badgeBehavior = 'manual'

      h.refresher.setVisible([A, B, C])
      h.refresher.setBackground([D, E, F]) // D reads now, E and F are staggered

      h.emit(A, 'src/a.ts')
      h.emit(B, 'src/b.ts')
      h.clock.advance(WatchDebounceMs) // A and B start refreshing, E starts reading
      await flush()
      h.emit(C, 'src/c.ts') // a debounce pending for C
      assert.deepStrictEqual(h.refreshCalls, [1, 2])
      assert.deepStrictEqual(h.readCalls, [4, 5], 'F is still waiting its turn')
      assert.ok(h.clock.pendingCount() > 0)

      h.refresher.dispose()

      assert.strictEqual(h.watcher.watchers.length, 3)
      for (const watcher of h.watcher.watchers) {
        assert.strictEqual(watcher.closeCount, 1, `${watcher.path} was closed`)
      }
      assert.strictEqual(h.clock.pendingCount(), 0)

      // In-flight work settling later starts nothing and delivers nothing.
      h.settleRefresh()
      h.settleRefresh()
      h.settleRead()
      h.settleRead()
      await flush()
      assert.strictEqual(h.clock.pendingCount(), 0)
      assert.deepStrictEqual(h.badges, [])

      h.clock.advance(10 * BackgroundPollMs)
      await flush()
      assert.deepStrictEqual(h.refreshCalls, [1, 2])
      assert.deepStrictEqual(h.readCalls, [4, 5])
    })

    it('ignores callbacks and calls after dispose, and can be called twice', async () => {
      const h = new Harness()
      h.refresher.setVisible([A])
      const watcher = h.watcher.latest(A.path)

      h.refresher.dispose()
      h.refresher.dispose()
      assert.strictEqual(watcher.closeCount, 1, 'closed once, not twice')

      watcher.onChange(Path.join(A.path, 'src/a.ts'))
      watcher.onError(new Error('late'))
      h.refresher.setVisible([A, B])
      h.refresher.setBackground([C])
      h.clock.advance(10 * BackgroundPollMs)
      await flush()

      assert.strictEqual(h.watcher.attempts, 1)
      assert.deepStrictEqual(h.refreshCalls, [])
      assert.deepStrictEqual(h.readCalls, [])
      assert.strictEqual(h.clock.pendingCount(), 0)
      assert.deepStrictEqual(h.logs, [])
    })
  })
})

// ---------------------------------------------------------------------------
// One real file watcher
// ---------------------------------------------------------------------------

const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms))

async function waitFor(condition: () => boolean, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (!condition() && Date.now() < deadline) {
    await sleep(25)
  }
  return condition()
}

describe('RepositoryLiveRefresher with the real file system', () => {
  it(
    'calls refreshFull once after a file is written in a real git repository',
    {
      timeout: 30_000,
      skip:
        process.platform === 'darwin'
          ? false
          : 'the real file watcher test only runs on macOS',
    },
    async () => {
      // realpath: the system temp directory is a symlink on macOS.
      const temp = Fs.realpathSync(
        Fs.mkdtempSync(Path.join(Os.tmpdir(), 'pro-max-live-refresher-'))
      )
      let refresher: RepositoryLiveRefresher | null = null

      try {
        // No real user or system git configuration may be read.
        const emptyConfig = Path.join(temp, 'empty-gitconfig')
        Fs.writeFileSync(emptyConfig, '')
        const repoPath = Path.join(temp, 'repo')
        Fs.mkdirSync(repoPath)
        execFileSync('git', ['init', '--quiet', repoPath], {
          stdio: 'ignore',
          env: {
            ...process.env,
            GIT_CONFIG_GLOBAL: emptyConfig,
            GIT_CONFIG_SYSTEM: emptyConfig,
          },
        })

        let refreshCount = 0
        const logs: string[] = []
        refresher = new RepositoryLiveRefresher({
          watch: createFsWatch({ log: message => logs.push(message) }),
          refreshFull: async () => {
            refreshCount++
          },
          readBadge: async () => badge,
          onBadge: () => {},
          setTimeout: (callback, ms) => setTimeout(callback, ms),
          clearTimeout: handle =>
            clearTimeout(handle as ReturnType<typeof setTimeout>),
          setInterval: (callback, ms) => setInterval(callback, ms),
          clearInterval: handle =>
            clearInterval(handle as ReturnType<typeof setInterval>),
          log: message => logs.push(message),
        })
        refresher.setVisible([{ id: 1, path: repoPath }])

        // Let the watcher start up, and let any event replayed from the
        // `git init` just above settle, so that only our write is counted.
        await sleep(1_500)
        const baseline = refreshCount

        Fs.writeFileSync(Path.join(repoPath, 'hello.txt'), 'hello\n')

        const refreshed = await waitFor(
          () => refreshCount - baseline >= 1,
          3_000
        )
        assert.ok(refreshed, `no refresh within 3s (log: ${logs.join('; ')})`)

        // One write, one refresh: the burst of events was debounced.
        await sleep(1_000)
        assert.strictEqual(refreshCount - baseline, 1)
      } finally {
        refresher?.dispose()
        Fs.rmSync(temp, { recursive: true, force: true })
      }
    }
  )
})
