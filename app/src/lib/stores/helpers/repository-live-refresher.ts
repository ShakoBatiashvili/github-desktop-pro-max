import * as Path from 'path'

// Keeps the repositories that are on screen fresh without the user pressing
// anything. It is pure orchestration: the file system, the timers and the
// store are all injected (see ILiveRefresherDeps), so it can be tested with a
// fake clock and a fake watcher. The real file system adapter lives in
// repository-fs-watch.ts, and this file must stay free of `fs`.
//
// - A VISIBLE repository (shown in a pane) gets a recursive watcher over its
//   working tree. Every accepted event restarts a debounce, and when it fires
//   `refreshFull` runs (at the latest MaxDebounceWaitMs after the first event
//   that no refresh has served yet, however often events keep arriving).
// - A BACKGROUND repository (a tab that is not shown) is polled for a badge
//   (changed files, ahead, behind) about once a minute.
//
// Callers should call `setVisible` before `setBackground` when a repository
// moves from a background tab to a pane. Each call is reconciled on its own
// against the last list of the other kind, so the other order briefly sees
// the repository in neither list and tears it down; it is then added as a
// brand-new visible repository, which works but skips the catch-up refresh.
//
// Rules for the dependencies:
// - `refreshFull` and `readBadge` must always settle (resolve or reject). The
//   refresher never runs two `refreshFull` for one repository, so one that
//   hangs forever disables live refresh for that repository id for the whole
//   life of the refresher, and a hung `readBadge` stops that badge polling.
// - A dependency must not call back into `setVisible` or `setBackground`
//   synchronously from inside one of its own calls (for example `watch`,
//   `refreshFull` or `onModeChange` calling `setVisible` before it returns): a
//   call reconciles the whole state and is not re-entrant. Calling later, from
//   a callback or a promise, is fine.

/**
 * How a tracked repository is kept fresh (see `getMode`):
 *
 * - `live`: visible, and its watcher runs;
 * - `polling`: visible, but its watcher could not start or broke, so it is
 *   refreshed every VisibleFallbackPollMs instead;
 * - `background`: a tab that is not shown, whose badge is polled.
 */
export type LiveRefreshMode = 'live' | 'polling' | 'background'

/** How long events must be quiet before a visible repository is refreshed. */
export const WatchDebounceMs = 600

/**
 * Every accepted event restarts the debounce, so a file that is written more
 * often than WatchDebounceMs (a dev-server log inside the working tree, say)
 * would postpone the refresh for ever. When events keep arriving, the refresh
 * is therefore started at most this long after the FIRST event that no refresh
 * has served yet: whichever of the two timers comes first wins.
 */
export const MaxDebounceWaitMs = 5000

/** How often a background repository's badge is read. */
export const BackgroundPollMs = 60_000

/**
 * How often a visible repository is refreshed when its watcher could not be
 * started (for example EMFILE) or broke. A visible repository still needs fresh
 * data, so it is polled instead.
 */
export const VisibleFallbackPollMs = 10_000

/**
 * After a `refreshFull` starts, and for this long after it settles, writes to
 * `.git/index` and `.git/index.lock` are taken to be our own and are ignored.
 *
 * The git status code runs `git --no-optional-locks status`, which does not
 * write the index, so this is a defensive layer. Limitation: an event that is
 * suppressed here is dropped for good and no trailing refresh is scheduled, so
 * a real change to the index inside the window is not seen until the next
 * accepted event or the next focus refresh.
 */
export const SelfEventSuppressionMs = 500

/** The first badge reads of repositories added together are spread out. */
const BackgroundStaggerMs = 500

/**
 * Paths that never start a refresh, matched against a path that is relative to
 * the repository root, split on `/`:
 *
 * - An entry without a `/` is a directory or file name. A path is ignored when
 *   any of its segments equals it, but only outside of `.git`.
 * - An entry with a `/` is matched from a `.git` segment on: `.git/objects`
 *   ignores everything under a `.git/objects` directory, also one that is
 *   below the root (a nested repository's own `.git`). It does NOT match a
 *   submodule's objects in the superproject, which modern git keeps in
 *   `.git/modules/<name>/objects`: such events are accepted. (When the
 *   submodule's own `.git` is a file, the adapter reports its gitdir under
 *   `<root>/.git`, so its `objects` directory is ignored like any other.)
 *
 * Everything else under `.git` is accepted (HEAD, index, refs, packed-refs, the
 * merge and rebase state), so a branch that happens to be called `build` or
 * `dist` still refreshes.
 *
 * LIMITATION: a TRACKED file under one of the build or cache directories (for
 * example a committed `dist/` or `build/`) does not trigger a live refresh. It
 * is picked up by the next refresh on window focus or by the poll fallback.
 * Change this list to change what is watched.
 */
export const DefaultIgnoredSegments: ReadonlyArray<string> = [
  'node_modules',
  '.git/objects',
  '.git/logs',
  '.git/lfs',
  // Common build and cache output.
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.turbo',
  '.cache',
  '__pycache__',
  '.venv',
]

export interface IWatchHandle {
  close(): void
}

export interface IRepositoryBadge {
  readonly changedFiles: number
  readonly ahead: number
  readonly behind: number
}

export interface ILiveRefresherRepository {
  readonly id: number
  readonly path: string
}

export interface ILiveRefresherDeps {
  /**
   * Starts a recursive watcher over `path` (the root of a working tree) and
   * returns a handle that stops it. May throw synchronously (for example
   * EMFILE) or call `onError` later; the repository then falls back to polling.
   *
   * `onChange` receives the ABSOLUTE path of what changed, or `null` when the
   * watcher does not know it. Events of the repository's `.git` directory must
   * be reported under `<path>/.git`, even when that directory lives elsewhere
   * (a linked worktree or a submodule).
   */
  watch(
    path: string,
    onChange: (changedPath: string | null) => void,
    onError: (error: Error) => void
  ): IWatchHandle
  refreshFull(repositoryId: number): Promise<void>
  readBadge(repositoryId: number): Promise<IRepositoryBadge>
  onBadge(repositoryId: number, badge: IRepositoryBadge): void

  /**
   * Called once each time the mode of a repository changes (see `getMode`),
   * with `null` when it is no longer tracked. Never for a call that changes
   * nothing, and not by `dispose`. A change is reported when `setVisible` or
   * `setBackground` has finished reconciling (in the order of the visible
   * list, then the background list; repositories that are gone first), or
   * when a watcher breaks later.
   */
  onModeChange?(repositoryId: number, mode: LiveRefreshMode | null): void

  // Injectable timers. The handles are opaque and only given back to the
  // matching clear function.
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  setInterval(callback: () => void, ms: number): unknown
  clearInterval(handle: unknown): void

  /** Where failures are reported, if anywhere. Nothing here ever throws. */
  log?(message: string, error?: unknown): void
}

/**
 * Whether a change at `relativePath` (relative to the repository root, using
 * `/`) is noise that must not start a refresh. See DefaultIgnoredSegments.
 */
export function isIgnoredPath(
  relativePath: string,
  ignored: ReadonlyArray<string> = DefaultIgnoredSegments
): boolean {
  const names = new Set<string>()
  const sequences: Array<ReadonlyArray<string>> = []
  for (const entry of ignored) {
    if (entry.includes('/')) {
      sequences.push(entry.split('/'))
    } else {
      names.add(entry)
    }
  }

  const segments = relativePath
    .split('/')
    .filter(segment => segment !== '' && segment !== '.')

  for (let i = 0; i < segments.length; i++) {
    if (segments[i] === '.git') {
      // From here on only the git specific entries apply: refs may be named
      // anything, including `build`.
      return sequences.some(sequence =>
        sequence.every((segment, j) => segments[i + j] === segment)
      )
    }
    if (names.has(segments[i])) {
      return true
    }
  }

  return false
}

/**
 * The state of one repository while it is visible or in the background. A new
 * object is made every time a repository is (re)started, and `alive` is cleared
 * when it is torn down: every timer, watcher and promise callback captures its
 * entry and checks `alive` first, which is what makes late callbacks harmless.
 */
interface ITracked {
  readonly repository: ILiveRefresherRepository
  readonly mode: 'visible' | 'background'
  alive: boolean

  // Visible
  handle: IWatchHandle | null
  watchFailed: boolean
  debounceTimer: unknown | null
  /** Started by the first event no refresh has served yet. */
  maxWaitTimer: unknown | null
  fallbackTimer: unknown | null
  suppressTimer: unknown | null
  /**
   * True from the start of a refresh of this repository until
   * SelfEventSuppressionMs after it settles, also when the refresh was started
   * by an earlier entry of the same repository (see startVisible).
   */
  suppressing: boolean
  /** An event came in during a refresh, so one more refresh is owed. */
  dirty: boolean

  // Background
  firstPollTimer: unknown | null
  pollTimer: unknown | null
  reading: boolean
}

const newTracked = (
  repository: ILiveRefresherRepository,
  mode: 'visible' | 'background'
): ITracked => ({
  repository,
  mode,
  alive: true,
  handle: null,
  watchFailed: false,
  debounceTimer: null,
  maxWaitTimer: null,
  fallbackTimer: null,
  suppressTimer: null,
  suppressing: false,
  dirty: false,
  firstPollTimer: null,
  pollTimer: null,
  reading: false,
})

const uniqueById = (repositories: ReadonlyArray<ILiveRefresherRepository>) => {
  const seen = new Set<number>()
  return repositories.filter(({ id }) => {
    if (seen.has(id)) {
      return false
    }
    seen.add(id)
    return true
  })
}

export class RepositoryLiveRefresher {
  private readonly tracked = new Map<number, ITracked>()
  /** Repositories with a `refreshFull` running, whoever started it. */
  private readonly refreshing = new Set<number>()
  private visible: ReadonlyArray<ILiveRefresherRepository> = []
  private background: ReadonlyArray<ILiveRefresherRepository> = []
  private disposed = false
  /** The last mode given to `onModeChange`, per repository. */
  private readonly reportedModes = new Map<number, LiveRefreshMode>()
  /** True while `reconcile` runs: it reports the changes when it is done. */
  private reconciling = false

  // The timer functions are called bare (never as `this.deps.setTimeout`): a
  // browser's `window.setTimeout` throws "Illegal invocation" when it is
  // called as a method of another object.
  private readonly startTimeout: (callback: () => void, ms: number) => unknown
  private readonly stopTimeout: (handle: unknown) => void
  private readonly startInterval: (callback: () => void, ms: number) => unknown
  private readonly stopInterval: (handle: unknown) => void

  public constructor(private readonly deps: ILiveRefresherDeps) {
    const { setTimeout, clearTimeout, setInterval, clearInterval } = deps
    this.startTimeout = (callback, ms) => setTimeout(callback, ms)
    this.stopTimeout = handle => clearTimeout(handle)
    this.startInterval = (callback, ms) => setInterval(callback, ms)
    this.stopInterval = handle => clearInterval(handle)
  }

  /**
   * The repositories that are shown: each gets a watcher. Idempotent and based
   * on the difference with the previous call: nothing that is unchanged is
   * restarted. A repository that is also in the background list counts as
   * visible, and one that is in neither list is torn down completely.
   */
  public setVisible(repositories: ReadonlyArray<ILiveRefresherRepository>) {
    if (this.disposed) {
      return
    }
    this.visible = uniqueById(repositories)
    this.reconcile()
  }

  /**
   * The repositories of tabs that are not shown: each has its badge polled. The
   * first poll of a repository that is new here is immediate, and the first
   * polls of several new repositories are staggered by 500 ms each, counted
   * among the new ones in the order given, so that opening many tabs does not
   * start that many `git status` at once. Idempotent and diff based, like
   * `setVisible`.
   */
  public setBackground(repositories: ReadonlyArray<ILiveRefresherRepository>) {
    if (this.disposed) {
      return
    }
    this.background = uniqueById(repositories)
    this.reconcile()
  }

  /**
   * How the repository is kept fresh right now: `live` (visible and watched),
   * `polling` (visible, but its watcher failed), `background` (badge polled),
   * or null when it is in neither list (and after `dispose`).
   */
  public getMode(repositoryId: number): LiveRefreshMode | null {
    const entry = this.tracked.get(repositoryId)
    if (entry === undefined) {
      return null
    }
    if (entry.mode === 'background') {
      return 'background'
    }
    return entry.watchFailed ? 'polling' : 'live'
  }

  /**
   * Closes every watcher and clears every timer. Safe to call twice. Reports
   * no mode change.
   */
  public dispose() {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.visible = []
    this.background = []
    for (const entry of [...this.tracked.values()]) {
      this.teardown(entry)
    }
    this.reportedModes.clear()
  }

  private reconcile() {
    this.reconciling = true
    try {
      this.reconcileEntries()
    } finally {
      this.reconciling = false
    }
    this.reportModes()
  }

  /**
   * Gives `onModeChange` every repository whose mode differs from the one it
   * was last given: first those that are no longer tracked (null), then the
   * visible list and the background list in their order.
   */
  private reportModes() {
    const onModeChange = this.deps.onModeChange
    if (onModeChange === undefined || this.disposed) {
      return
    }

    const changes = new Array<{ id: number; mode: LiveRefreshMode | null }>()
    for (const id of [...this.reportedModes.keys()]) {
      if (!this.tracked.has(id)) {
        this.reportedModes.delete(id)
        changes.push({ id, mode: null })
      }
    }
    for (const { id } of [...this.visible, ...this.background]) {
      const mode = this.getMode(id)
      if (mode !== null && this.reportedModes.get(id) !== mode) {
        this.reportedModes.set(id, mode)
        changes.push({ id, mode })
      }
    }

    for (const { id, mode } of changes) {
      try {
        onModeChange(id, mode)
      } catch (e) {
        this.logError(`Reporting the mode of repository ${id} failed`, e)
      }
    }
  }

  private reconcileEntries() {
    const wanted = new Map<
      number,
      { repository: ILiveRefresherRepository; mode: 'visible' | 'background' }
    >()
    for (const repository of this.visible) {
      wanted.set(repository.id, { repository, mode: 'visible' })
    }
    for (const repository of this.background) {
      if (!wanted.has(repository.id)) {
        wanted.set(repository.id, { repository, mode: 'background' })
      }
    }

    // Tear down what is gone or changed first, remembering which repositories
    // come from the background: they were not watched, so they may have
    // changed unseen.
    const catchUp = new Set<number>()
    for (const [id, entry] of [...this.tracked]) {
      const want = wanted.get(id)
      if (
        want === undefined ||
        want.mode !== entry.mode ||
        want.repository.path !== entry.repository.path
      ) {
        if (want?.mode === 'visible' && entry.mode === 'background') {
          catchUp.add(id)
        }
        this.teardown(entry)
      }
    }

    for (const repository of this.visible) {
      if (!this.tracked.has(repository.id)) {
        const entry = this.startVisible(repository)
        if (catchUp.has(repository.id)) {
          this.refresh(entry)
        }
      }
    }

    let staggerIndex = 0
    for (const repository of this.background) {
      const want = wanted.get(repository.id)
      if (want?.mode === 'background' && !this.tracked.has(repository.id)) {
        this.startBackground(repository, staggerIndex * BackgroundStaggerMs)
        staggerIndex++
      }
    }
  }

  private teardown(entry: ITracked) {
    entry.alive = false
    if (this.tracked.get(entry.repository.id) === entry) {
      this.tracked.delete(entry.repository.id)
    }

    this.closeHandle(entry)
    this.clearTimer(entry, 'debounceTimer', this.stopTimeout)
    this.clearTimer(entry, 'maxWaitTimer', this.stopTimeout)
    this.clearTimer(entry, 'suppressTimer', this.stopTimeout)
    this.clearTimer(entry, 'firstPollTimer', this.stopTimeout)
    this.clearTimer(entry, 'fallbackTimer', this.stopInterval)
    this.clearTimer(entry, 'pollTimer', this.stopInterval)
  }

  private clearTimer(
    entry: ITracked,
    key:
      | 'debounceTimer'
      | 'maxWaitTimer'
      | 'suppressTimer'
      | 'firstPollTimer'
      | 'fallbackTimer'
      | 'pollTimer',
    stop: (handle: unknown) => void
  ) {
    const handle = entry[key]
    if (handle !== null) {
      entry[key] = null
      stop(handle)
    }
  }

  private closeHandle(entry: ITracked) {
    const handle = entry.handle
    entry.handle = null
    if (handle !== null) {
      this.closeQuietly(handle, entry.repository)
    }
  }

  private closeQuietly(
    handle: IWatchHandle,
    repository: ILiveRefresherRepository
  ) {
    try {
      handle.close()
    } catch (e) {
      this.logError(
        `Could not close the watcher of repository ${repository.id}`,
        e
      )
    }
  }

  private logError(message: string, error?: unknown) {
    try {
      this.deps.log?.(message, error)
    } catch {
      // A broken logger must not break the refresher.
    }
  }

  // --- Visible repositories ------------------------------------------------

  private startVisible(repository: ILiveRefresherRepository): ITracked {
    const entry = newTracked(repository, 'visible')
    // A refresh that an earlier entry of this repository started is still
    // running: its window (and the tail after it settles, see
    // onRefreshSettled) covers the new entry too.
    entry.suppressing = this.refreshing.has(repository.id)
    this.tracked.set(repository.id, entry)

    try {
      const handle = this.deps.watch(
        repository.path,
        changedPath => this.onChange(entry, changedPath),
        error => this.onWatchError(entry, error)
      )

      if (entry.alive && !entry.watchFailed) {
        entry.handle = handle
      } else {
        // onError fired before watch returned.
        this.closeQuietly(handle, repository)
      }
    } catch (e) {
      this.onWatchError(entry, e)
    }

    return entry
  }

  private onWatchError(entry: ITracked, error: Error) {
    if (!entry.alive || entry.watchFailed) {
      return
    }
    entry.watchFailed = true
    this.closeHandle(entry)

    this.logError(
      `The watcher of repository ${entry.repository.id} failed, polling every ${VisibleFallbackPollMs} ms instead`,
      error
    )

    // No retry loop: the watcher is tried again only when the repository is
    // removed and added back. A debounce that is already pending still fires.
    entry.fallbackTimer = this.startInterval(() => {
      if (entry.alive && !this.refreshing.has(entry.repository.id)) {
        this.refresh(entry)
      }
    }, VisibleFallbackPollMs)

    // A watcher that fails while `reconcile` starts it is reported by
    // `reconcile` itself, once it has finished.
    if (!this.reconciling) {
      this.reportModes()
    }
  }

  private onChange(entry: ITracked, changedPath: string | null) {
    if (!entry.alive || entry.watchFailed) {
      return
    }

    const relative = this.relativeToRoot(entry.repository.path, changedPath)
    if (relative !== null) {
      if (isIgnoredPath(relative)) {
        return
      }
      if (
        entry.suppressing &&
        (relative === '.git/index' || relative === '.git/index.lock')
      ) {
        return
      }
    }

    // Every event restarts the quiet-period debounce...
    this.clearTimer(entry, 'debounceTimer', this.stopTimeout)
    entry.debounceTimer = this.startTimeout(() => {
      entry.debounceTimer = null
      this.onQuiet(entry)
    }, WatchDebounceMs)

    // ...but the first one that no refresh has served yet also starts a timer
    // that is NOT restarted, so a steady stream of events cannot starve the
    // refresh for ever.
    if (entry.maxWaitTimer === null) {
      entry.maxWaitTimer = this.startTimeout(() => {
        entry.maxWaitTimer = null
        this.onQuiet(entry)
      }, MaxDebounceWaitMs)
    }
  }

  /** The debounce or the max-wait timer fired: refresh, or owe one. */
  private onQuiet(entry: ITracked) {
    // This refresh serves every event so far: both timers are done.
    this.clearTimer(entry, 'debounceTimer', this.stopTimeout)
    this.clearTimer(entry, 'maxWaitTimer', this.stopTimeout)

    if (!entry.alive) {
      return
    }
    if (this.refreshing.has(entry.repository.id)) {
      entry.dirty = true
    } else {
      entry.dirty = false
      this.refresh(entry)
    }
  }

  /**
   * The path relative to the repository root with `/` separators, or null when
   * it is unknown or not under the root (such an event is always accepted). A
   * relative path is taken to be relative to the root already.
   */
  private relativeToRoot(root: string, changedPath: string | null) {
    if (changedPath === null) {
      return null
    }

    const relative = Path.isAbsolute(changedPath)
      ? Path.relative(root, changedPath)
      : Path.normalize(changedPath)

    if (
      relative === '..' ||
      relative.startsWith(`..${Path.sep}`) ||
      Path.isAbsolute(relative)
    ) {
      return null
    }

    return Path.sep === '/' ? relative : relative.split(Path.sep).join('/')
  }

  /**
   * Runs `refreshFull`, never two at once for one repository: if one is
   * running (even one started by a repository entry that has since been torn
   * down), one more is owed and runs when it settles.
   */
  private refresh(entry: ITracked) {
    const id = entry.repository.id
    if (this.refreshing.has(id)) {
      entry.dirty = true
      return
    }

    this.refreshing.add(id)
    entry.suppressing = true
    // The tail of an earlier refresh must not end this one's window early.
    this.clearTimer(entry, 'suppressTimer', this.stopTimeout)
    // Every event so far is served by this refresh.
    this.clearTimer(entry, 'maxWaitTimer', this.stopTimeout)

    let result: Promise<void>
    try {
      result = Promise.resolve(this.deps.refreshFull(id))
    } catch (e) {
      result = Promise.reject(e)
    }

    result
      .then(
        () => undefined,
        e => this.logError(`Refreshing repository ${id} failed`, e)
      )
      .then(() => this.onRefreshSettled(entry))
  }

  private onRefreshSettled(entry: ITracked) {
    const id = entry.repository.id
    this.refreshing.delete(id)

    // The repository may have been torn down and re-added while this refresh
    // was running. The window belongs to the repository, not to the entry that
    // started the refresh, so the tail starts on the current entry.
    const current = this.tracked.get(id)
    if (current === undefined || current.mode !== 'visible') {
      return
    }

    // Keep ignoring our own index writes a little longer.
    this.clearTimer(current, 'suppressTimer', this.stopTimeout)
    current.suppressTimer = this.startTimeout(() => {
      current.suppressTimer = null
      current.suppressing = false
    }, SelfEventSuppressionMs)

    if (!current.dirty) {
      return
    }

    current.dirty = false
    if (current.debounceTimer === null) {
      this.refresh(current)
    }
    // Otherwise events are still arriving, and the debounce will refresh.
  }

  // --- Background repositories ---------------------------------------------

  private startBackground(
    repository: ILiveRefresherRepository,
    delayMs: number
  ) {
    const entry = newTracked(repository, 'background')
    this.tracked.set(repository.id, entry)

    const begin = () => {
      entry.pollTimer = this.startInterval(
        () => this.pollBadge(entry),
        BackgroundPollMs
      )
      this.pollBadge(entry)
    }

    if (delayMs === 0) {
      begin()
    } else {
      entry.firstPollTimer = this.startTimeout(() => {
        entry.firstPollTimer = null
        if (entry.alive) {
          begin()
        }
      }, delayMs)
    }
  }

  private pollBadge(entry: ITracked) {
    // Never pile up reads behind a slow one.
    if (!entry.alive || entry.reading) {
      return
    }
    entry.reading = true
    const id = entry.repository.id

    let result: Promise<IRepositoryBadge>
    try {
      result = Promise.resolve(this.deps.readBadge(id))
    } catch (e) {
      result = Promise.reject(e)
    }

    result
      .then(
        badge => {
          // A repository that was torn down meanwhile gets nothing.
          if (entry.alive) {
            try {
              this.deps.onBadge(id, badge)
            } catch (e) {
              this.logError(
                `Delivering the badge of repository ${id} failed`,
                e
              )
            }
          }
        },
        e => this.logError(`Reading the badge of repository ${id} failed`, e)
      )
      .then(() => {
        entry.reading = false
      })
  }
}
