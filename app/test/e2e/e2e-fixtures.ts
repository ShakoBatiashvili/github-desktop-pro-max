/* eslint-disable no-sync */

/**
 * Shared Playwright fixtures for GitHub Desktop e2e tests.
 *
 * Provides:
 *  - `app`  — the ElectronApplication instance
 *  - `mainWindow` — the main BrowserWindow page
 *
 * All fixtures are scoped to the **worker** so the app launches once
 * and all tests in the file share the same session (one Electron
 * session runs all specs sequentially).
 */

import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  test as base,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { _electron as electron } from 'playwright'
import { ensureSmokeTestRepository, smokeRepoPath } from './test-helpers'
import { getDistPath, getExecutableName } from '../../../script/dist-info'
import { getProductName } from '../../package-info'

const projectRoot = path.resolve(__dirname, '..', '..', '..')
const userDataDir = path.join(os.tmpdir(), 'github-desktop-pw-e2e')
const fakeHomeDir = path.join(os.tmpdir(), 'github-desktop-pw-fake-home')
// The app imports the repository list from the directory PROMAX_IMPORT_SOURCE
// names, at the first launch into an empty user data directory, even with
// --user-data-dir. The tests give it an empty directory, so that it never
// resolves the real GitHub Desktop profile and imports nothing. (The fake
// profile in script/pro-max/fixtures holds a placeholder, not a database
// Chromium can open: imported into the e2e profile, it left the window blank.)
// The directory sits next to the user data directory rather than inside it (or
// around it): the importer refuses profiles that overlap in either direction.
const importSourceDir = path.join(
  os.tmpdir(),
  'github-desktop-pw-import-source'
)
const installedAppExecutablePath = process.env.DESKTOP_E2E_APP_PATH
// `packaged` is the default because CI runs the suite against packaged or
// installed production artifacts. `unpackaged` exists for local iteration so
// the same tests can run against the staged app in `out/main.js` without
// requiring packaging or signing.
const e2eAppMode = process.env.DESKTOP_E2E_APP_MODE ?? 'packaged'
const unpackagedAppEntryPoint = path.join(projectRoot, 'out', 'main.js')
// PROMAX_E2E_NET_LOG=<file> makes the launch write a Chromium net-log there, so
// that an isolated launch can be checked for the hosts it contacted and the
// user agent it sent (script/pro-max/verify-coexistence.sh netlog <file>).
const netLogArgs =
  process.env.PROMAX_E2E_NET_LOG !== undefined &&
  process.env.PROMAX_E2E_NET_LOG !== ''
    ? [`--log-net-log=${process.env.PROMAX_E2E_NET_LOG}`]
    : []
// PROMAX_E2E_VIDEO=1 records a video of each test in playwright-videos/.
const recordVideo = process.env.PROMAX_E2E_VIDEO === '1'

function getPackagedAppExecutablePath() {
  const distPath = getDistPath()

  if (process.platform === 'darwin') {
    const productName = getProductName()
    return path.join(
      distPath,
      `${productName}.app`,
      'Contents',
      'MacOS',
      getExecutableName()
    )
  }

  if (process.platform === 'win32') {
    return path.join(distPath, `${getExecutableName()}.exe`)
  }

  return path.join(distPath, getExecutableName())
}

const e2eAppExecutablePath =
  installedAppExecutablePath ?? getPackagedAppExecutablePath()

function getE2ELaunchOptions() {
  if (installedAppExecutablePath !== undefined) {
    return {
      executablePath: installedAppExecutablePath,
      args: [
        `--user-data-dir=${userDataDir}`,
        `--cli-open=${smokeRepoPath}`,
        ...netLogArgs,
      ],
      missingPath: installedAppExecutablePath,
    }
  }

  if (e2eAppMode === 'unpackaged') {
    return {
      args: [
        unpackagedAppEntryPoint,
        `--user-data-dir=${userDataDir}`,
        `--cli-open=${smokeRepoPath}`,
        ...netLogArgs,
      ],
      missingPath: unpackagedAppEntryPoint,
    }
  }

  return {
    executablePath: e2eAppExecutablePath,
    args: [
      `--user-data-dir=${userDataDir}`,
      `--cli-open=${smokeRepoPath}`,
      ...netLogArgs,
    ],
    missingPath: e2eAppExecutablePath,
  }
}

/** Throws if one of the two directories is the other or inside it. */
function assertSeparateDirectories(first: string, second: string) {
  const isInside = (child: string, parent: string) => {
    const relative = path.relative(parent, child)
    return (
      relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative)
    )
  }

  if (isInside(first, second) || isInside(second, first)) {
    throw new Error(
      `The e2e user data directory (${first}) and the import source (${second}) must not overlap.`
    )
  }
}

// ── Helpers exposed to tests ────────────────────────────────────────

export async function dismissMoveToApplicationsDialog(page: Page) {
  if (process.platform !== 'darwin') {
    return
  }

  const btn = page.locator(
    'button:has-text("Not Now"), button:has-text("Not now")'
  )
  if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await btn.click()
    await btn.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {})
  }
}

// ── Fixtures ────────────────────────────────────────────────────────

type E2EFixtures = {
  app: ElectronApplication
  mainWindow: Page
}

export const test = base.extend<{}, E2EFixtures>({
  // Worker-scoped: one Electron app per test file.
  app: [
    async ({}, use) => {
      // Setup directories
      ensureSmokeTestRepository()

      const launchOptions = getE2ELaunchOptions()

      if (!fs.existsSync(launchOptions.missingPath)) {
        throw new Error(
          `E2E app not found at ${launchOptions.missingPath}. Run the matching E2E build step first.`
        )
      }

      fs.rmSync(userDataDir, { recursive: true, force: true })
      fs.mkdirSync(userDataDir, { recursive: true })
      fs.rmSync(fakeHomeDir, { recursive: true, force: true })
      fs.mkdirSync(fakeHomeDir, { recursive: true })

      assertSeparateDirectories(userDataDir, importSourceDir)
      fs.rmSync(importSourceDir, { recursive: true, force: true })
      fs.mkdirSync(importSourceDir, { recursive: true })

      const app = await electron.launch({
        ...launchOptions,
        env: {
          ...process.env,
          // After the spread, so that a PROMAX_IMPORT_SOURCE in the environment
          // that started the tests cannot point the app anywhere else.
          PROMAX_IMPORT_SOURCE: importSourceDir,
          GIT_CONFIG_GLOBAL: path.join(fakeHomeDir, '.gitconfig'),
          GIT_CONFIG_SYSTEM: path.join(fakeHomeDir, '.gitconfig-system'),
          XDG_CONFIG_HOME: path.join(fakeHomeDir, '.config'),
          SSH_AUTH_SOCK: '',
          GIT_SSH_COMMAND: 'false',
        },
        // Opt-in (PROMAX_E2E_VIDEO=1): with recordVideo, Playwright 1.65 and
        // Electron 44 get a first window without a URL and tracing.start in
        // the mainWindow fixture never returns, so no test runs.
        ...(recordVideo
          ? {
              recordVideo: {
                dir: path.join(projectRoot, 'playwright-videos'),
                size: { width: 1280, height: 800 },
              },
            }
          : {}),
        timeout: 30000,
      })

      await use(app)

      await app.close().catch(() => {})
      await new Promise(resolve => setTimeout(resolve, 1000))
    },
    { scope: 'worker' },
  ],

  mainWindow: [
    async ({ app }, use) => {
      const page = await app.firstWindow()

      page.on('console', message => {
        const text = message.text()
        if (message.type() === 'error' || text.includes('Uncaught exception')) {
          console.log(`[e2e:console:${message.type()}] ${text}`)
        }
      })

      page.on('pageerror', error => {
        const details = error.stack ?? error.message
        console.log(`[e2e:pageerror] ${details}`)
      })

      // Start tracing for this worker session
      await page.context().tracing.start({
        screenshots: true,
        snapshots: true,
      })

      await use(page)

      // Save trace on teardown
      const tracePath = path.join(
        projectRoot,
        'playwright-videos',
        `trace-${Date.now()}.zip`
      )
      await page
        .context()
        .tracing.stop({ path: tracePath })
        .catch(() => {})
    },
    { scope: 'worker' },
  ],
})

export { expect } from '@playwright/test'
