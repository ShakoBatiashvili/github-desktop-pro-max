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
 *
 * `launchIsolatedApp` launches the app the same way for specs that manage
 * their own profile (the workspace spec relaunches on it).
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
import {
  e2eProcessEnv,
  ensureSmokeTestRepository,
  smokeRepoPath,
} from './test-helpers'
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

/**
 * The executable and arguments of a launch into `userDataDir`, which is always
 * passed: under `script/pro-max/run-isolated.sh` (PROMAX_ISOLATED=1) the app
 * refuses to start without it. `cliOpen` adds `--cli-open=<path>`.
 */
function getE2ELaunchOptions(userDataDir: string, cliOpen: string | undefined) {
  if (userDataDir === '' || !path.isAbsolute(userDataDir)) {
    throw new Error(
      `The e2e user data directory must be an absolute path: "${userDataDir}"`
    )
  }

  const args = [
    `--user-data-dir=${userDataDir}`,
    ...(cliOpen === undefined ? [] : [`--cli-open=${cliOpen}`]),
    ...netLogArgs,
  ]

  if (installedAppExecutablePath !== undefined) {
    return {
      executablePath: installedAppExecutablePath,
      args,
      missingPath: installedAppExecutablePath,
    }
  }

  if (e2eAppMode === 'unpackaged') {
    return {
      args: [unpackagedAppEntryPoint, ...args],
      missingPath: unpackagedAppEntryPoint,
    }
  }

  return {
    executablePath: e2eAppExecutablePath,
    args,
    missingPath: e2eAppExecutablePath,
  }
}

/** The environment of a launched app: a fake Git home and an empty import. */
function getE2EEnv(): NodeJS.ProcessEnv {
  return {
    ...e2eProcessEnv,
    // After the spread, so that a PROMAX_IMPORT_SOURCE in the environment
    // that started the tests cannot point the app anywhere else.
    PROMAX_IMPORT_SOURCE: importSourceDir,
    GIT_CONFIG_GLOBAL: path.join(fakeHomeDir, '.gitconfig'),
    GIT_CONFIG_SYSTEM: path.join(fakeHomeDir, '.gitconfig-system'),
    XDG_CONFIG_HOME: path.join(fakeHomeDir, '.config'),
    SSH_AUTH_SOCK: '',
    GIT_SSH_COMMAND: 'false',
  }
}

/** The environment without its unset variables, as `electron.launch` takes it. */
function definedEnv(env: NodeJS.ProcessEnv): { [key: string]: string } {
  const defined: { [key: string]: string } = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) {
      defined[key] = value
    }
  }
  return defined
}

// Opt-in (PROMAX_E2E_VIDEO=1): with recordVideo, Playwright 1.65 and Electron
// 44 get a first window without a URL and tracing.start in the mainWindow
// fixture never returns, so no test runs.
const recordVideoOptions = recordVideo
  ? {
      recordVideo: {
        dir: path.join(projectRoot, 'playwright-videos'),
        size: { width: 1280, height: 800 },
      },
    }
  : {}

/**
 * Throws unless the directory is inside the system's temporary directory and
 * is not itself a symbolic link (which could lead the profile anywhere).
 */
function assertInsideTempDir(directory: string) {
  const leaf = fs.lstatSync(directory, { throwIfNoEntry: false })
  if (leaf?.isSymbolicLink() === true) {
    throw new Error(
      `The e2e user data directory (${directory}) must not be a symbolic link.`
    )
  }

  const relative = path.relative(
    fs.realpathSync(os.tmpdir()),
    path.resolve(
      fs.realpathSync(path.dirname(directory)),
      path.basename(directory)
    )
  )
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `The e2e user data directory (${directory}) must be inside ${os.tmpdir()}.`
    )
  }
}

/** Empties the import source, so that the app imports nothing. */
function resetImportSource(userDataDir: string) {
  assertSeparateDirectories(userDataDir, importSourceDir)
  fs.rmSync(importSourceDir, { recursive: true, force: true })
  fs.mkdirSync(importSourceDir, { recursive: true })
}

/** Logs the renderer's errors to the test output, as the fixture does. */
function logPageErrors(page: Page) {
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
}

/**
 * Launches the app into its own temporary profile, for specs that need more
 * than the shared fixture (another profile, a relaunch on the same profile).
 *
 * `freshUserData` empties `userDataDir` and the fake home first; without it
 * the previous launch's profile is reused. The directory must be inside the
 * system's temporary directory and must not overlap the import source. The
 * launch always passes `--user-data-dir`. Resolves with the first window, once
 * the "Move to Applications" dialog is dismissed.
 */
export async function launchIsolatedApp(options: {
  readonly userDataDir: string
  readonly cliOpen?: string
  readonly freshUserData: boolean
}): Promise<{ readonly app: ElectronApplication; readonly window: Page }> {
  const { userDataDir, cliOpen, freshUserData } = options
  const launchOptions = getE2ELaunchOptions(userDataDir, cliOpen)

  if (!fs.existsSync(launchOptions.missingPath)) {
    throw new Error(
      `E2E app not found at ${launchOptions.missingPath}. Run the matching E2E build step first.`
    )
  }

  assertInsideTempDir(userDataDir)
  assertSeparateDirectories(userDataDir, importSourceDir)

  if (freshUserData) {
    fs.rmSync(userDataDir, { recursive: true, force: true })
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.rmSync(fakeHomeDir, { recursive: true, force: true })
    fs.mkdirSync(fakeHomeDir, { recursive: true })
  } else {
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.mkdirSync(fakeHomeDir, { recursive: true })
  }

  resetImportSource(userDataDir)

  const app = await electron.launch({
    ...launchOptions,
    env: definedEnv(getE2EEnv()),
    ...recordVideoOptions,
    timeout: 30000,
  })

  try {
    const window = await app.firstWindow()
    logPageErrors(window)
    await dismissMoveToApplicationsDialog(window)

    return { app, window }
  } catch (e) {
    // The caller never gets the app to close: do not leave it running.
    await app.close().catch(() => {})
    throw e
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

      const launchOptions = getE2ELaunchOptions(userDataDir, smokeRepoPath)

      if (!fs.existsSync(launchOptions.missingPath)) {
        throw new Error(
          `E2E app not found at ${launchOptions.missingPath}. Run the matching E2E build step first.`
        )
      }

      fs.rmSync(userDataDir, { recursive: true, force: true })
      fs.mkdirSync(userDataDir, { recursive: true })
      fs.rmSync(fakeHomeDir, { recursive: true, force: true })
      fs.mkdirSync(fakeHomeDir, { recursive: true })

      resetImportSource(userDataDir)

      const app = await electron.launch({
        ...launchOptions,
        env: definedEnv(getE2EEnv()),
        ...recordVideoOptions,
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
      logPageErrors(page)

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
