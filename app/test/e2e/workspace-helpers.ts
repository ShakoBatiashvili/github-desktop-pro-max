/* eslint-disable no-sync */

/**
 * Helpers for the workspace end-to-end spec (`workspace.e2e.ts`): temporary
 * repositories, the welcome flow, menu events and lookups by repository name.
 *
 * Every repository is local temporary data with a fake identity: Git runs
 * without the user's global or system configuration and nothing is pushed
 * anywhere but a bare repository next to it.
 */

import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test'
import { dismissMoveToApplicationsDialog } from './e2e-fixtures'
import { e2eProcessEnv } from './test-helpers'

/** The workspace spec's profile: not the shared fixture's directory. */
export const WorkspaceUserDataDir = path.join(
  os.tmpdir(),
  'github-desktop-pw-e2e-workspace'
)

/** The profile reserved for the serial workspace hardening spec. */
export const HardeningUserDataDir = path.join(
  os.tmpdir(),
  'github-desktop-pw-e2e-hardening'
)

/** The identity of every commit the helpers make (never a real address). */
const gitIdentity = [
  '-c',
  'user.name=Pro Max E2E',
  '-c',
  'user.email=e2e@example.invalid',
  '-c',
  'commit.gpgsign=false',
]

/** Git without the caller's repository environment or configuration. */
const gitEnv: NodeJS.ProcessEnv = {
  ...e2eProcessEnv,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
}

function git(args: ReadonlyArray<string>, cwd: string): string {
  return execFileSync('git', [...gitIdentity, ...args], {
    cwd,
    env: gitEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

/**
 * Creates `<root>/<name>` as a repository on `main` with one commit, and
 * returns its path.
 */
export function createTempRepository(root: string, name: string): string {
  const repositoryPath = path.join(root, name)
  fs.rmSync(repositoryPath, { recursive: true, force: true })
  fs.mkdirSync(repositoryPath, { recursive: true })

  git(['init', '-b', 'main'], repositoryPath)
  fs.writeFileSync(path.join(repositoryPath, 'README.md'), `# ${name}\n`)
  git(['add', 'README.md'], repositoryPath)
  git(['commit', '-m', 'Initial commit'], repositoryPath)

  return repositoryPath
}

/**
 * Creates a repository whose `main` is one commit ahead of its upstream: a
 * bare `<root>/<name>-origin.git` is its `origin`, `main` is pushed there with
 * its upstream set, then one more commit is made locally.
 */
export function createAheadRepository(root: string, name: string): string {
  const repositoryPath = createTempRepository(root, name)
  const originPath = path.join(root, `${name}-origin.git`)
  fs.rmSync(originPath, { recursive: true, force: true })
  fs.mkdirSync(originPath, { recursive: true })

  git(['init', '--bare', '-b', 'main'], originPath)
  git(['remote', 'add', 'origin', originPath], repositoryPath)
  git(['push', '-u', 'origin', 'main'], repositoryPath)

  fs.writeFileSync(path.join(repositoryPath, 'ahead.txt'), 'One ahead.\n')
  git(['add', 'ahead.txt'], repositoryPath)
  git(['commit', '-m', 'One commit ahead'], repositoryPath)

  return repositoryPath
}

/**
 * Adds a linked worktree on a new branch at `worktreePath`. The worktree
 * button only shows for a repository with more than one worktree.
 */
export function addLinkedWorktree(
  repositoryPath: string,
  worktreePath: string,
  branch: string
) {
  git(['worktree', 'add', '-b', branch, worktreePath], repositoryPath)
}

/** The number of commits on HEAD. */
export function commitCount(repositoryPath: string): number {
  return Number(git(['rev-list', '--count', 'HEAD'], repositoryPath))
}

/** A local bare remote for the isolated clone scenarios. */
export function cloneBareRepository(
  repositoryPath: string,
  remotePath: string
) {
  git(['clone', '--bare', '--', repositoryPath, remotePath], repositoryPath)
}

/**
 * Waits for the app to mount, then goes through the welcome flow without
 * signing in (selectors from app-launch.e2e.ts). Always enters the fake
 * identity, even over a value the form was pre-filled with.
 */
export async function completeWelcomeFlow(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      (document.getElementById('desktop-app-container')?.innerHTML.length ??
        0) > 100,
    null,
    { timeout: 30000 }
  )

  const skipButton = page.locator('a.skip-button')
  await skipButton.waitFor({ state: 'visible', timeout: 30000 })
  await skipButton.click()

  const nameInput = page.locator('input[placeholder="Your Name"]')
  await nameInput.waitFor({ state: 'visible', timeout: 15000 })
  await nameInput.fill('Pro Max E2E')

  const emailInput = page.locator('input[placeholder="your-email@example.com"]')
  await emailInput.fill('e2e@example.invalid')
  await expect(nameInput).toHaveValue('Pro Max E2E')
  await expect(emailInput).toHaveValue('e2e@example.invalid')

  await page.locator('button:has-text("Finish")').click()
  await page.waitForSelector('#welcome', { state: 'hidden', timeout: 15000 })

  await dismissMoveToApplicationsDialog(page)
}

/**
 * After a relaunch on an existing profile: waits for the repository view, then
 * for the "Move to Applications" dialog, which the app shows once it is idle
 * after loading (later than `launchIsolatedApp` looks for it), and dismisses
 * it. Waits at most `timeoutMs` for the dialog.
 */
export async function waitForRelaunchedApp(
  page: Page,
  timeoutMs = 10000
): Promise<void> {
  await page
    .locator('#desktop-app-toolbar')
    .waitFor({ state: 'visible', timeout: 30000 })

  const notNow = page.locator(
    'button:has-text("Not Now"), button:has-text("Not now")'
  )
  const shown = await notNow
    .waitFor({ state: 'visible', timeout: timeoutMs })
    .then(() => true)
    .catch(() => false)
  if (shown) {
    await notNow.click()
    await notNow.waitFor({ state: 'hidden', timeout: 10000 })
  }
}

/** Sends a menu event to the renderer, as a click on the menu item does. */
export async function emitMenuEvent(page: Page, name: string): Promise<void> {
  await page.evaluate(eventName => {
    require('electron').ipcRenderer.emit('menu-event', {}, eventName)
  }, name)
}

/**
 * Adds the repository at `repositoryPath` through File > Add Local
 * Repository, and waits for the dialog to close.
 */
export async function addLocalRepository(
  page: Page,
  repositoryPath: string
): Promise<void> {
  await emitMenuEvent(page, 'add-local-repository')

  const dialog = page.locator('dialog#add-existing-repository')
  await dialog.waitFor({ state: 'visible', timeout: 15000 })

  const pathInput = dialog.locator('input[placeholder="repository path"]')
  await pathInput.waitFor({ state: 'visible', timeout: 15000 })
  await pathInput.fill(repositoryPath)

  await dialog
    .locator(
      'button:has-text("Add Repository"), button:has-text("Add repository")'
    )
    .click()
  await dialog.waitFor({ state: 'hidden', timeout: 15000 })
}

/** The width and zoom of the page's window. */
async function windowMetrics(app: ElectronApplication, page: Page) {
  const window = await app.browserWindow(page)
  const { contentWidth, zoomFactor } = await window.evaluate(w => ({
    contentWidth: w.getContentBounds().width,
    zoomFactor: w.webContents.getZoomFactor(),
  }))
  return { contentWidth, zoomFactor }
}

/** Waits until the page's CSS width matches its window's content width. */
async function waitForInnerWidth(app: ElectronApplication, page: Page) {
  await expect
    .poll(
      async () => {
        const { contentWidth, zoomFactor } = await windowMetrics(app, page)
        const innerWidth = await page.evaluate(() => window.innerWidth)
        return Math.abs(innerWidth - contentWidth / zoomFactor) <= 1
      },
      { timeout: 10000 }
    )
    .toBe(true)

  return page.evaluate(() => window.innerWidth)
}

/**
 * Makes the window 1600x1000 points (less on a smaller screen), at the top
 * left of its display's work area. When that is still under `minCssPx` CSS
 * pixels, zooms out until it is not. Then the window must be at least 1440
 * CSS px wide, three 480px panes.
 *
 * The window is moved inside the display because a window that sticks out of
 * it is not restored at the next launch: electron-window-state resets it to
 * the 960x660 default.
 */
export async function ensureContainerWidth(
  app: ElectronApplication,
  page: Page,
  minCssPx: number
): Promise<void> {
  const window = await app.browserWindow(page)
  await app.evaluate(({ screen }, w) => {
    if (w.isFullScreen()) {
      w.setFullScreen(false)
    }
    if (w.isMaximized()) {
      w.unmaximize()
    }
    w.webContents.setZoomFactor(1)
    const { workArea } = screen.getDisplayMatching(w.getBounds())
    w.setBounds({
      x: workArea.x,
      y: workArea.y,
      width: Math.min(1600, workArea.width),
      height: Math.min(1000, workArea.height),
    })
  }, window)

  let innerWidth = await waitForInnerWidth(app, page)
  if (innerWidth < minCssPx) {
    const zoomFactor = Math.floor((innerWidth / minCssPx) * 100) / 100
    await window.evaluate((w, factor) => {
      w.webContents.setZoomFactor(factor)
    }, zoomFactor)
    innerWidth = await waitForInnerWidth(app, page)
  }

  expect(innerWidth).toBeGreaterThanOrEqual(1440)
}

/**
 * Makes the window about `cssPx` CSS pixels wide at its current zoom (the
 * window's minimum width, 960 points, may keep it wider), and returns the
 * width it got.
 */
export async function setWindowCssWidth(
  app: ElectronApplication,
  page: Page,
  cssPx: number
): Promise<number> {
  const window = await app.browserWindow(page)
  await window.evaluate((w, width) => {
    const zoomFactor = w.webContents.getZoomFactor()
    w.setSize(Math.round(width * zoomFactor), w.getSize()[1])
  }, cssPx)
  return waitForInnerWidth(app, page)
}

/** Sizes the window, then applies zoom to obtain the requested CSS width. */
export async function setCssContainerWidth(
  app: ElectronApplication,
  page: Page,
  cssPx: number
): Promise<number> {
  const window = await app.browserWindow(page)
  await app.evaluate(({ screen }, w) => {
    const { workArea } = screen.getDisplayMatching(w.getBounds())
    w.webContents.setZoomFactor(1)
    w.setBounds({
      x: workArea.x,
      y: workArea.y,
      width: Math.min(workArea.width, 1600),
      height: Math.min(workArea.height, 1000),
    })
  }, window)

  const width = await waitForInnerWidth(app, page)
  const zoom = Math.round((width / cssPx) * 100) / 100
  await window.evaluate(
    (w, factor) => w.webContents.setZoomFactor(factor),
    zoom
  )
  await page.evaluate(
    () =>
      new Promise<void>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
  )
  return waitForInnerWidth(app, page)
}

/** The visible panes in DOM order, measured relative to their common parent. */
export async function visiblePaneBoxes(page: Page): Promise<{
  readonly containerWidth: number
  readonly panes: ReadonlyArray<{
    readonly name: string
    readonly x: number
    readonly width: number
  }>
}> {
  return page.locator('.workspace-pane-area').evaluate(area => {
    const container = area.getBoundingClientRect()
    return {
      containerWidth: container.width,
      panes: [...area.querySelectorAll('.workspace-pane')].map(pane => {
        const rect = pane.getBoundingClientRect()
        return {
          name: pane.getAttribute('data-repository-name') ?? '',
          x: rect.left - container.left,
          width: rect.width,
        }
      }),
    }
  })
}

/** The pane that shows the repository named `name`. */
export function paneFor(page: Page, name: string): Locator {
  return page.locator(`.workspace-pane[data-repository-name="${name}"]`)
}

/** The tab of the repository named `name`. */
export function tabFor(page: Page, name: string): Locator {
  return page.locator(`.workspace-tab[data-repository-name="${name}"]`)
}

/**
 * The workspace that window `slot` saved, parsed (`null` without one). Local
 * Storage is shared by every window, so any window's page can read any slot.
 */
export async function savedWorkspace(
  page: Page,
  slot: number = 0
): Promise<unknown> {
  return page.evaluate(key => {
    const saved = localStorage.getItem(key)
    return saved === null ? null : JSON.parse(saved)
  }, `promax.workspace.${slot}`)
}

/**
 * Quits the app and waits for its main process to exit, so that a relaunch on
 * the same profile does not meet the previous instance's lock. A process that
 * has not exited after 15 s is killed, and the call then throws.
 */
export async function closeApp(app: ElectronApplication): Promise<void> {
  const child = app.process()
  const hasExited = () => child.exitCode !== null || child.signalCode !== null
  const exited = hasExited()
    ? Promise.resolve()
    : new Promise<void>(resolve => child.once('exit', () => resolve()))

  let killed = false
  try {
    await app.close().catch(() => {})
    await Promise.race([
      exited,
      new Promise(resolve => setTimeout(resolve, 15000)),
    ])
  } finally {
    if (!hasExited()) {
      killed = child.kill('SIGKILL')
    }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }

  if (killed) {
    throw new Error('The app did not quit within 15 s and was killed')
  }
}
