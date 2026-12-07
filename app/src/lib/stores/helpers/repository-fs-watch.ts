import * as Fs from 'fs'
import * as Path from 'path'
import { ILiveRefresherDeps, IWatchHandle } from './repository-live-refresher'

// The real file system behind RepositoryLiveRefresher's `watch`. macOS only:
// it relies on `fs.watch(path, { recursive: true })`, which on macOS is backed
// by FSEvents (one stream for the whole tree, so a big working tree does not
// cost a file descriptor per directory).

export interface IFsWatchOptions {
  /** Where problems that are not fatal for the watcher are reported. */
  readonly log?: (message: string, error?: unknown) => void
}

/**
 * Where a `.git` FILE points: a linked worktree or a submodule has `.git` as a
 * file containing `gitdir: <path>`, and the repository's HEAD and index live
 * in that directory instead. Null when `.git` is not a file, or does not point
 * anywhere that could be resolved (which is logged).
 */
function resolveGitdir(
  root: string,
  log: IFsWatchOptions['log']
): string | null {
  const dotGit = Path.join(root, '.git')

  // `watch` has to return its handle at once, so this one small pointer file is
  // read synchronously.
  try {
    // eslint-disable-next-line no-sync
    if (!Fs.statSync(dotGit).isFile()) {
      return null
    }

    // eslint-disable-next-line no-sync
    const content = Fs.readFileSync(dotGit, 'utf8')
    const match = /^gitdir:\s*(.+?)\s*$/m.exec(content)
    if (match === null) {
      log?.(`${dotGit} is a file without a gitdir pointer, not watching it`)
      return null
    }

    // The pointer may be relative to the directory of the file.
    return Path.resolve(root, match[1])
  } catch (e) {
    if (e.code !== 'ENOENT') {
      log?.(`Could not read the gitdir pointer in ${dotGit}`, e)
    }
    return null
  }
}

/**
 * Creates the real `watch` for RepositoryLiveRefresher.
 *
 * Reports the changed file as an absolute path (`<root>/<relative>`), or null
 * when the platform does not say which file changed. When `<root>/.git` is a
 * file that points to a directory elsewhere, that directory is watched too and
 * its events are reported as `<root>/.git/<relative>`, so that the refresher's
 * filter and its own-index suppression see what they see for a normal
 * repository. Failing to watch the gitdir is logged and ignored; failing to
 * watch the root throws, and a watcher that fails later calls `onError`.
 */
export function createFsWatch(
  options: IFsWatchOptions = {}
): ILiveRefresherDeps['watch'] {
  const { log } = options

  return (root, onChange, onError): IWatchHandle => {
    const watchers: Fs.FSWatcher[] = []

    const open = (directory: string, toReported: (name: string) => string) => {
      // persistent: false so that a watcher that is somehow never closed
      // cannot keep a process alive.
      const watcher = Fs.watch(
        directory,
        { recursive: true, persistent: false },
        (_eventType, filename) => {
          onChange(filename ? toReported(filename.toString()) : null)
        }
      )
      // An unhandled 'error' event would crash the process.
      watcher.on('error', onError)
      watchers.push(watcher)
    }

    const close = () => {
      for (const watcher of watchers.splice(0)) {
        try {
          watcher.close()
        } catch (e) {
          log?.(`Could not close a watcher`, e)
        }
      }
    }

    // A failure here propagates: the refresher falls back to polling.
    open(root, name => Path.join(root, name))

    const gitdir = resolveGitdir(root, log)
    if (gitdir !== null) {
      try {
        open(gitdir, name => Path.join(root, '.git', name))
      } catch (e) {
        log?.(`Could not watch the gitdir ${gitdir} of ${root}`, e)
      }
    }

    return { close }
  }
}
