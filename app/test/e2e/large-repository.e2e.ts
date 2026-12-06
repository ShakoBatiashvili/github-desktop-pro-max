/* eslint-disable no-sync */

import { execFile, execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { promisify } from 'util'
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { launchIsolatedApp } from './e2e-fixtures'
import { e2eProcessEnv } from './test-helpers'
import {
  addLocalRepository,
  closeApp,
  completeWelcomeFlow,
  createTempRepository,
  ensureContainerWidth,
  paneFor,
  tabFor,
} from './workspace-helpers'

const run = promisify(execFile)
const enabled =
  process.env.PROMAX_LARGE_REPO === '1' && process.platform === 'darwin'
const target =
  process.env.PROMAX_LARGE_REPO_PATH ??
  path.join(os.tmpdir(), 'promax-large-repository')
const profile = path.join(os.tmpdir(), 'promax-e2e-large-repository')
const script = path.resolve(
  __dirname,
  '../../../script/pro-max/make-large-repository.mjs'
)
const env = {
  ...e2eProcessEnv,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
}
const activePane = /(^|\s)workspace-pane--active(\s|$)/

function report(metric: string, value: number) {
  console.log('[large-repository] ' + metric + ' ' + value)
}

test.describe.serial('Large repository in an isolated window', () => {
  test.skip(
    !enabled,
    'Use PROMAX_LARGE_REPO=1 on macOS to exercise the 100k-file fixture'
  )
  test.setTimeout(600_000)

  let app: ElectronApplication | undefined
  let page: Page
  let root: string | undefined
  let createdFile: string | undefined
  let baseline = 0
  let largeName: string

  async function rendererDescriptors() {
    if (app === undefined) {
      throw new Error('The app is not running')
    }
    const window = await app.browserWindow(page)
    const pid = await window.evaluate(w => w.webContents.getOSProcessId())
    const { stdout } = await run('/usr/sbin/lsof', [
      '-n',
      '-P',
      '-F',
      'ft',
      '-p',
      String(pid),
    ])
    return stdout.split('\n').filter(line => line.startsWith('f')).length
  }

  test.beforeAll(async () => {
    execFileSync(process.execPath, [script, target, '--reuse'], {
      stdio: 'pipe',
    })
    const physicalTarget = fs.realpathSync(target)
    largeName = path.basename(physicalTarget)
    root = fs.mkdtempSync(
      path.join(fs.realpathSync(os.tmpdir()), 'promax-large-e2e-')
    )
    const small = createTempRepository(root, 'small-repository')
    const launched = await launchIsolatedApp({
      userDataDir: profile,
      freshUserData: true,
    })
    app = launched.app
    page = launched.window
    await completeWelcomeFlow(page)
    await addLocalRepository(page, small)
    await ensureContainerWidth(app, page, 1000)
    await expect(page.locator('[id="repository"]:visible')).toHaveCount(1)
    baseline = await rendererDescriptors()
  })

  test.afterAll(async () => {
    try {
      if (app !== undefined) {
        await closeApp(app)
      }
    } finally {
      if (createdFile !== undefined) {
        fs.rmSync(createdFile, { force: true })
      }
      if (root !== undefined) {
        fs.rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test('a 100k-file repository opens live next to a small one', async () => {
    const start = performance.now()
    await addLocalRepository(page, target)
    await tabFor(page, 'small-repository').click({ modifiers: ['Meta'] })
    await expect(
      paneFor(page, largeName).locator('.workspace-pane-header__live')
    ).toHaveAttribute('data-mode', 'live', { timeout: 60_000 })
    await expect(
      paneFor(page, 'small-repository').locator('.workspace-pane-header__live')
    ).toHaveAttribute('data-mode', 'live')
    report('time to live ms', Math.round(performance.now() - start))
  })

  test('the renderer holds at most 50 more descriptors with the large repository open', async () => {
    const delta = (await rendererDescriptors()) - baseline
    report('renderer descriptor delta', delta)
    expect(delta).toBeLessThanOrEqual(50)
  })

  test('a write appears in the large repository pane within 30 s', async () => {
    const file = 'promax-watch-e2e.txt'
    const filePath = path.join(target, 'files', 'd0500', file)
    const pane = paneFor(page, largeName)
    await expect(
      pane.getByRole('heading', { name: 'No local changes' })
    ).toBeVisible()
    const start = performance.now()
    fs.writeFileSync(filePath, 'watch fixture edit\n', { flag: 'wx' })
    createdFile = filePath
    await expect(pane.getByText(file).first()).toBeVisible({ timeout: 30_000 })
    const ms = Math.round(performance.now() - start)
    report(ms > 5000 ? 'write to pane ms WARN' : 'write to pane ms', ms)
  })

  test('pane focus stays under 1 s during a 10k-file checkout', async () => {
    await paneFor(page, largeName)
      .locator('.workspace-pane-header__title')
      .click()
    const checkout = run('git', ['checkout', 'storm'], { cwd: target, env })
    try {
      const start = performance.now()
      await paneFor(page, 'small-repository')
        .locator('.workspace-pane-header__title')
        .click()
      await expect(paneFor(page, 'small-repository')).toHaveClass(activePane, {
        timeout: 1000,
      })
      const ms = Math.round(performance.now() - start)
      expect(checkout.child.exitCode).toBeNull()
      report('focus during storm ms', ms)
      expect(ms).toBeLessThanOrEqual(1000)
    } finally {
      await checkout
      await run('git', ['checkout', 'main'], { cwd: target, env })
    }
  })
})
