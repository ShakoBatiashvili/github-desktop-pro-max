/* eslint-disable no-sync */

import { describe, it } from 'node:test'
import assert from 'node:assert'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'
import { createFsWatch } from '../../src/lib/stores/helpers/repository-fs-watch'
import { IWatchHandle } from '../../src/lib/stores/helpers/repository-live-refresher'

// These tests use the real file system (and so the real macOS watcher) inside
// a temporary directory they create and remove. No git binary is involved: a
// linked worktree or a submodule is just a `.git` file that points at a
// directory, which is all the adapter looks at.

const skip =
  process.platform === 'darwin'
    ? false
    : 'the real file watcher tests only run on macOS'

const sleep = (ms: number) =>
  new Promise<void>(resolve => setTimeout(resolve, ms))

async function waitFor(condition: () => boolean, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (!condition() && Date.now() < deadline) {
    await sleep(25)
  }
  return condition()
}

/** Time for the watcher to start, and for events replayed from setup to pass. */
const WatcherStartupMs = 800

interface IScenario {
  readonly temp: string
  readonly root: string
  readonly changes: Array<string | null>
  readonly errors: Error[]
  readonly logs: string[]
  readonly handle: IWatchHandle
}

async function withScenario(
  prepare: (temp: string, root: string) => void,
  run: (scenario: IScenario) => Promise<void>
) {
  // realpath: the system temp directory is a symlink on macOS.
  const temp = Fs.realpathSync(
    Fs.mkdtempSync(Path.join(Os.tmpdir(), 'pro-max-fs-watch-'))
  )
  let handle: IWatchHandle | null = null

  try {
    const root = Path.join(temp, 'work')
    Fs.mkdirSync(root)
    prepare(temp, root)

    const changes: Array<string | null> = []
    const errors: Error[] = []
    const logs: string[] = []
    handle = createFsWatch({ log: message => logs.push(message) })(
      root,
      changedPath => changes.push(changedPath),
      error => errors.push(error)
    )
    await sleep(WatcherStartupMs)
    changes.length = 0

    await run({ temp, root, changes, errors, logs, handle })
  } finally {
    handle?.close()
    Fs.rmSync(temp, { recursive: true, force: true })
  }
}

describe('createFsWatch', () => {
  it(
    'reports a changed file as an absolute path under the watched root',
    { skip, timeout: 20_000 },
    async () => {
      await withScenario(
        (_temp, root) => Fs.mkdirSync(Path.join(root, 'src')),
        async ({ root, changes, errors, logs }) => {
          Fs.writeFileSync(Path.join(root, 'src', 'a.txt'), 'a')
          const expected = Path.join(root, 'src', 'a.txt')

          assert.ok(
            await waitFor(() => changes.includes(expected), 3_000),
            `no event for ${expected}, got ${JSON.stringify(changes)}`
          )
          assert.deepStrictEqual(errors, [])
          assert.deepStrictEqual(logs, [])
        }
      )
    }
  )

  it(
    'reports changes inside a .git directory under the root',
    { skip, timeout: 20_000 },
    async () => {
      await withScenario(
        (_temp, root) => Fs.mkdirSync(Path.join(root, '.git')),
        async ({ root, changes, logs }) => {
          Fs.writeFileSync(Path.join(root, '.git', 'HEAD'), 'ref: x\n')
          const expected = Path.join(root, '.git', 'HEAD')

          assert.ok(
            await waitFor(() => changes.includes(expected), 3_000),
            `no event for ${expected}, got ${JSON.stringify(changes)}`
          )
          assert.deepStrictEqual(logs, [], 'a .git directory needs no pointer')
        }
      )
    }
  )

  it(
    'also watches the gitdir a .git file points to (relative pointer)',
    { skip, timeout: 20_000 },
    async () => {
      await withScenario(
        (temp, root) => {
          const gitdir = Path.join(temp, 'main', '.git', 'worktrees', 'wt')
          Fs.mkdirSync(gitdir, { recursive: true })
          Fs.writeFileSync(
            Path.join(root, '.git'),
            'gitdir: ../main/.git/worktrees/wt\n'
          )
        },
        async ({ temp, root, changes, logs }) => {
          const gitdir = Path.join(temp, 'main', '.git', 'worktrees', 'wt')
          Fs.writeFileSync(Path.join(gitdir, 'index'), 'x')

          // The gitdir event is reported where it logically belongs, inside
          // the root's .git, so the refresher's filter and its own-index
          // suppression see the same path as for an ordinary repository.
          const expected = Path.join(root, '.git', 'index')
          assert.ok(
            await waitFor(() => changes.includes(expected), 3_000),
            `no event for ${expected}, got ${JSON.stringify(changes)}`
          )

          Fs.writeFileSync(Path.join(root, 'file.txt'), 'x')
          assert.ok(
            await waitFor(
              () => changes.includes(Path.join(root, 'file.txt')),
              3_000
            ),
            'the working tree is still watched'
          )
          assert.deepStrictEqual(logs, [])
        }
      )
    }
  )

  it(
    'also watches the gitdir a .git file points to (absolute pointer)',
    { skip, timeout: 20_000 },
    async () => {
      await withScenario(
        (temp, root) => {
          const gitdir = Path.join(temp, 'elsewhere', 'wt-gitdir')
          Fs.mkdirSync(gitdir, { recursive: true })
          Fs.writeFileSync(Path.join(root, '.git'), `gitdir: ${gitdir}\n`)
        },
        async ({ temp, root, changes }) => {
          const gitdir = Path.join(temp, 'elsewhere', 'wt-gitdir')
          Fs.mkdirSync(Path.join(gitdir, 'refs', 'heads'), { recursive: true })
          Fs.writeFileSync(Path.join(gitdir, 'refs', 'heads', 'main'), 'x')

          const expected = Path.join(root, '.git', 'refs', 'heads', 'main')
          assert.ok(
            await waitFor(() => changes.includes(expected), 3_000),
            `no event for ${expected}, got ${JSON.stringify(changes)}`
          )
        }
      )
    }
  )

  it(
    'logs and carries on when the gitdir pointer cannot be resolved',
    { skip, timeout: 20_000 },
    async () => {
      for (const content of [
        'gitdir: ../does-not-exist\n',
        'this is not a pointer\n',
      ]) {
        await withScenario(
          (_temp, root) => Fs.writeFileSync(Path.join(root, '.git'), content),
          async ({ root, changes, errors, logs }) => {
            assert.strictEqual(logs.length, 1, `logged once for: ${content}`)

            Fs.writeFileSync(Path.join(root, 'file.txt'), 'x')
            assert.ok(
              await waitFor(
                () => changes.includes(Path.join(root, 'file.txt')),
                3_000
              ),
              'the working tree is still watched'
            )
            assert.deepStrictEqual(errors, [], 'not a watch error')
          }
        )
      }
    }
  )

  it(
    'one close stops both the root and the gitdir watcher, and close can then be called again',
    { skip, timeout: 20_000 },
    async () => {
      await withScenario(
        (temp, root) => {
          Fs.mkdirSync(Path.join(temp, 'gitdir'))
          Fs.writeFileSync(Path.join(root, '.git'), 'gitdir: ../gitdir\n')
        },
        async ({ temp, root, changes, handle }) => {
          // A single close() must stop everything (a second call must not be
          // needed to finish the job).
          handle.close()

          Fs.writeFileSync(Path.join(root, 'file.txt'), 'x')
          Fs.writeFileSync(Path.join(temp, 'gitdir', 'index'), 'x')
          await sleep(1_000)
          assert.deepStrictEqual(
            changes,
            [],
            'neither the root nor the gitdir reports after one close'
          )

          // Idempotent: closing again is harmless, and it stays quiet.
          assert.doesNotThrow(() => handle.close())
          Fs.writeFileSync(Path.join(root, 'file.txt'), 'y')
          Fs.writeFileSync(Path.join(temp, 'gitdir', 'index'), 'y')
          await sleep(1_000)
          assert.deepStrictEqual(changes, [])
        }
      )
    }
  )

  it(
    'throws synchronously when the directory cannot be watched',
    { skip },
    () => {
      const missing = Path.join(
        Os.tmpdir(),
        `pro-max-fs-watch-missing-${process.pid}-${Date.now()}`
      )
      assert.throws(() =>
        createFsWatch()(
          missing,
          () => {},
          () => {}
        )
      )
    }
  )
})
