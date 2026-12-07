import assert from 'node:assert/strict'
import { execFile } from 'child_process'
import { readdir, unlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { before, describe, it } from 'node:test'
import { setTimeout as sleep } from 'timers/promises'
import { promisify } from 'util'
import { createFsWatch } from '../../../src/lib/stores/helpers/repository-fs-watch'
import { RepositoryLiveRefresher } from '../../../src/lib/stores/helpers/repository-live-refresher'

const git = promisify(execFile)
const target =
  process.env.PROMAX_LARGE_REPO_PATH ??
  join(tmpdir(), 'promax-large-repository')
const enabled =
  process.env.PROMAX_LARGE_REPO === '1' && process.platform === 'darwin'

function watchRepository(refresh: () => void) {
  const refresher = new RepositoryLiveRefresher({
    watch: createFsWatch(),
    refreshFull: async () => refresh(),
    readBadge: async () => ({ changedFiles: 0, ahead: 0, behind: 0 }),
    onBadge: () => {},
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: handle =>
      clearTimeout(handle as ReturnType<typeof setTimeout>),
    setInterval: (callback, ms) => setInterval(callback, ms),
    clearInterval: handle =>
      clearInterval(handle as ReturnType<typeof setInterval>),
  })
  refresher.setVisible([{ id: 1, path: target }])
  assert.equal(refresher.getMode(1), 'live')
  return refresher
}

describe(
  'real large-repository watcher',
  { skip: !enabled, timeout: 90_000 },
  () => {
    before(async () => {
      const script = resolve(
        __dirname,
        '../../../../script/pro-max/make-large-repository.mjs'
      )
      await git(process.execPath, [script, target, '--reuse'])
    })

    it('watching a 100k-file repository costs at most 5 file descriptors', async t => {
      const before = (await readdir('/dev/fd')).length
      const errors = new Array<Error>()
      const watcher = createFsWatch()(
        target,
        () => {},
        error => errors.push(error)
      )
      t.after(() => watcher.close())
      await sleep(2000)
      const added = (await readdir('/dev/fd')).length - before
      t.diagnostic('descriptor delta: ' + added)
      assert.ok(added <= 5)
      assert.deepEqual(errors, [])
    })

    it('a write in a 100k-file repository is reported within 2 s', async t => {
      let report = () => {}
      const watcher = watchRepository(() => report())
      t.after(() => watcher.dispose())
      await sleep(1200)
      const changed = new Promise<true>(resolve => {
        report = () => resolve(true)
      })
      const newFile = join(target, 'files', 'd0500', 'new.txt')
      const start = performance.now()
      await writeFile(newFile, 'watch test\n', { flag: 'wx' })
      try {
        assert.equal(await Promise.race([changed, sleep(2000, false)]), true)
        t.diagnostic('refresh ms: ' + Math.round(performance.now() - start))
      } finally {
        await unlink(newFile)
      }
    })

    it('a 10k-file storm coalesces into a bounded number of refreshes', async t => {
      let refreshes = 0
      const watcher = watchRepository(() => refreshes++)
      await sleep(1200)
      refreshes = 0
      const start = performance.now()
      const env = {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
        ),
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      }
      try {
        await git('git', ['checkout', 'storm'], { cwd: target, env })
        const stormMs = performance.now() - start
        await sleep(7000)
        t.diagnostic(
          'storm ms: ' + Math.round(stormMs) + ', refreshes: ' + refreshes
        )
        assert.ok(refreshes >= 1 && refreshes <= Math.ceil(stormMs / 5000) + 2)
      } finally {
        watcher.dispose()
        await git('git', ['checkout', 'main'], { cwd: target, env })
      }
    })
  }
)
