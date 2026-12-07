import assert from 'node:assert'
import { describe, it, TestContext } from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ipcRenderer } from 'electron'
import { TestStatsDatabase } from '../../helpers/databases'
import { TestActivityMonitor } from '../../helpers/test-activity-monitor'
import { StatsStore } from '../../../src/lib/stats'
import { getChangeLog } from '../../../src/lib/release-notes'
import { updateStore, UpdateStatus } from '../../../src/ui/lib/update-store'
import { getThankYouByUser } from '../../../src/lib/thank-you'

/**
 * Replaces the global `fetch` with a mock that records every call and rejects,
 * so any automatic network request made by the code under test is both
 * detected and loud.
 */
function forbidFetch(t: TestContext) {
  return t.mock.method(globalThis, 'fetch', async (input: unknown) => {
    throw new Error(`Unexpected network request: ${String(input)}`)
  })
}

/** Reads a repository file; tests run with the repository root as cwd. */
const readSource = (path: string) => readFile(resolve(path), 'utf8')

/** Every file below `dir` whose name matches `pattern`, repository-relative. */
async function sourceFilesIn(dir: string, pattern: RegExp) {
  const entries = await readdir(resolve(dir), { recursive: true })
  return entries.filter(e => pattern.test(e)).map(e => join(dir, e))
}

// The identifiers are assembled from fragments so that this file does not
// contain them itself (a repository-wide search for them must come back empty).
const updaterPattern = new RegExp(
  [
    ['auto', 'Updater'],
    ['__UPDATES', '_URL__'],
    ['getUpdates', 'URL'],
    ['squirrel', '-updater'],
    ['squirrel', '-error-parser'],
    ['handleSquirrel', 'Event'],
  ]
    .map(parts => parts.join(''))
    .join('|')
)

describe('no automatic network calls', () => {
  describe('UpdateStore', () => {
    it('checkForUpdates makes no fetch or autoUpdater call', async t => {
      const fetchMock = forbidFetch(t)
      const invoke = t.mock.method(
        ipcRenderer,
        'invoke',
        async (_channel: string, ..._args: ReadonlyArray<unknown>) => undefined
      )

      await updateStore.checkForUpdates(false, false)
      await updateStore.checkForUpdates(true, true)

      assert.strictEqual(fetchMock.mock.callCount(), 0)
      assert.deepStrictEqual(
        invoke.mock.calls.map(c => c.arguments[0]),
        []
      )
      assert.strictEqual(
        updateStore.state.status,
        UpdateStatus.UpdateNotChecked
      )
    })

    it('never reports an update, release notes or a priority update', async t => {
      const fetchMock = forbidFetch(t)

      await updateStore.checkForUpdates(false, true)

      assert.strictEqual(
        updateStore.state.status,
        UpdateStatus.UpdateNotChecked
      )
      assert.strictEqual(updateStore.state.lastSuccessfulCheck, null)
      assert.strictEqual(updateStore.state.newReleases, null)
      assert.strictEqual(updateStore.state.prioritizeUpdate, false)
      assert.strictEqual(fetchMock.mock.callCount(), 0)
    })
  })

  describe('release notes', () => {
    it('getChangeLog (the latest-release fetch) returns an empty result and makes no fetch', async t => {
      const fetchMock = forbidFetch(t)

      assert.deepStrictEqual(await getChangeLog(), [])
      assert.deepStrictEqual(await getChangeLog(250), [])
      assert.strictEqual(fetchMock.mock.callCount(), 0)
    })

    it('the thank-you lookup that runs at startup makes no fetch', async t => {
      const fetchMock = forbidFetch(t)

      assert.strictEqual((await getThankYouByUser(false)).size, 0)
      assert.strictEqual((await getThankYouByUser(true)).size, 0)
      assert.strictEqual(fetchMock.mock.callCount(), 0)
    })
  })

  describe('StatsStore', () => {
    it('never calls fetch when submitting', async t => {
      const fetchMock = forbidFetch(t)
      const statsDb = new TestStatsDatabase()
      await statsDb.reset()
      t.after(() => statsDb.close())
      localStorage.removeItem('has-sent-stats-opt-in-ping')
      t.after(() => {
        localStorage.removeItem('has-sent-stats-opt-in-ping')
        localStorage.removeItem('last-daily-stats-report')
        localStorage.removeItem('stats-opt-out')
      })

      // The default `post` is used on purpose: no fake is injected.
      const store = new StatsStore(statsDb, new TestActivityMonitor())
      await store.increment('commits')

      await store.sendStats([], [])
      await store.reportStats([], [])
      await store.setOptOut(false, true)
      await store.setOptOut(true, true)

      assert.strictEqual(fetchMock.mock.callCount(), 0)
    })

    it('contains no code that can upload usage data', async () => {
      const files = await sourceFilesIn('app/src/lib/stats', /\.ts$/)
      assert.ok(files.length > 0)

      for (const file of files) {
        const source = await readSource(file)
        assert.ok(!/\bfetch\s*\(/.test(source), `${file} calls fetch`)
        assert.ok(!/StatsEndpoint/.test(source), `${file} names an endpoint`)
        assert.ok(!/cafe\.github\.com/.test(source), `${file} names a host`)
        assert.ok(
          !/ENABLE_TELEMETRY/.test(source),
          `${file} still hides the upload behind a flag`
        )
      }
    })

    it('has no telemetry flag and no crash-report upload', async () => {
      const exceptionReporting = await readSource(
        'app/src/main-process/exception-reporting.ts'
      )
      assert.ok(!/net\.request|ENABLE_TELEMETRY/.test(exceptionReporting))
      await assert.rejects(readSource('app/src/lib/telemetry-flag.ts'))
    })
  })

  describe('main process', () => {
    it('has no auto-updater, update feed or Squirrel code', async () => {
      for (const removed of [
        'app/src/main-process/squirrel-updater.ts',
        'app/src/lib/squirrel-error-parser.ts',
        'app/src/lib/get-updater-guid.ts',
        'app/src/ui/lib/releases.ts',
        'app/src/ui/banners/update-available.tsx',
        'app/src/ui/installing-update/installing-update.tsx',
        'app/test/e2e/mock-update-server.ts',
      ]) {
        await assert.rejects(readSource(removed), `${removed} still exists`)
      }

      const files = [
        ...(await sourceFilesIn('app/src', /\.tsx?$/)),
        ...(await sourceFilesIn('script', /\.ts$/)),
        'app/app-info.ts',
        'app/webpack.common.ts',
      ].filter(f => !f.includes(join('script', 'pro-max')))

      const offenders: string[] = []
      for (const file of files) {
        const source = await readSource(file)
        if (updaterPattern.test(source)) {
          offenders.push(file)
        }
      }

      assert.deepStrictEqual(offenders, [])
    })

    it('does not name the update or release-notes hosts', async () => {
      const files = [
        ...(await sourceFilesIn('app/src', /\.tsx?$/)),
        ...(await sourceFilesIn('script', /\.ts$/)),
        'app/app-info.ts',
        'package.json',
        'changelog.json',
      ].filter(f => !f.includes(join('script', 'pro-max')))

      const hosts = ['central.github.', 'desktop-plus.', 'updates.desktop']
      const offenders: string[] = []
      for (const file of files) {
        const source = await readSource(file)
        if (
          hosts.some(
            h => source.includes(h + 'org') || source.includes(h + 'com')
          )
        ) {
          offenders.push(file)
        }
      }

      assert.deepStrictEqual(offenders, [])
    })
  })
})
