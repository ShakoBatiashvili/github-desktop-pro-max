/* eslint-disable no-sync */

/**
 * Phase 3 end-to-end tests: several windows in the running app. Opening a
 * repository in a new window, moving tabs between windows, the repository list
 * shared by every window, routing a repository to the window that has it, and
 * restoring the windows at the next launch.
 *
 * One serial session on its own profile (WindowsUserDataDir), relaunched on
 * that profile where a scenario needs it. The repositories are temporary,
 * local and created here; nothing signs in and nothing is pushed.
 *
 * Windows are told apart by their workspace slot (`ws=` in the URL hash), never
 * by the order in which they opened. w1 is slot 0. What the main process is
 * asked to do that no click can (a native context menu, a second instance's
 * arguments) goes through the helpers in windows-helpers.ts.
 *
 * Measured times are printed with the prefix `[windows-e2e]`.
 */

import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { launchIsolatedApp } from './e2e-fixtures'
import {
  addLocalRepository,
  closeApp,
  completeWelcomeFlow,
  createTempRepository,
  emitMenuEvent,
  savedWorkspace,
  tabFor,
  waitForRelaunchedApp,
} from './workspace-helpers'
import {
  WindowsUserDataDir,
  chooseNextContextMenuItem,
  contextMenuChoice,
  emitSecondInstance,
  focusWindow,
  focusedWindowSlot,
  logWindowErrors,
  nextWindow,
  pageForSlot,
  sharedStateSends,
  startRecordingSharedStateSends,
  stopRecordingSharedStateSends,
  tabNames,
  waitForWindowCount,
  windowSlotOf,
  workspaceKeys,
} from './windows-helpers'

/** The main process's window session file (window-session-file.ts). */
const WindowSessionFile = path.join(
  WindowsUserDataDir,
  '.promax-window-session.json'
)

let app: ElectronApplication | undefined
/** Slot 0. */
let w1: Page
/** Slot 1. */
let w2: Page
/** Slot 2, while it is open (scenarios 2 and 3). */
let w3: Page
let root: string
const repositories = new Map<string, string>()

function log(message: string) {
  console.log(`[windows-e2e] ${message}`)
}

function currentApp(): ElectronApplication {
  if (app === undefined) {
    throw new Error('The app is not running')
  }
  return app
}

function repositoryPath(name: string): string {
  const repositoryPath = repositories.get(name)
  if (repositoryPath === undefined) {
    throw new Error(`No repository named ${name}`)
  }
  return repositoryPath
}

/** The open window of `slot`; fails the test when there is none. */
function windowOfSlot(slot: number): Page {
  const page = pageForSlot(currentApp(), slot)
  if (page === undefined) {
    throw new Error(`No window has slot ${slot}`)
  }
  return page
}

/** The window session the main process saved, as text, for the log. */
function savedWindowSession(): string {
  return fs.existsSync(WindowSessionFile)
    ? fs.readFileSync(WindowSessionFile, 'utf8').trim()
    : '(none)'
}

/** Waits up to `timeoutMs` for a window of `slot` to have opened. */
async function waitForSlotPage(slot: number, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const page = pageForSlot(currentApp(), slot)
    if (page !== undefined) {
      return page
    }
    if (Date.now() > deadline) {
      throw new Error(`No window of slot ${slot} after ${timeoutMs} ms`)
    }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
}

/**
 * Clicks the tab, then waits until it is the selected one and the toolbar
 * names its repository: the menu events act on the selection, and some of
 * them do nothing while it is still changing.
 */
async function selectTab(page: Page, name: string) {
  await tabFor(page, name).click()
  await expect(tabFor(page, name)).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('#desktop-app-toolbar')).toContainText(name)
}

/**
 * Opens the repository named `name` from the repository list (File > Choose
 * Repository, the filter, Enter). The filter text reaches the list through the
 * app store; Enter before the list has it is ignored (upstream), so it waits
 * for the one filtered row first.
 */
async function openFromRepositoryList(page: Page, name: string) {
  await emitMenuEvent(page, 'choose-repository')
  const list = page.locator('.repository-list')
  const filter = list.locator('.filter-list-filter-field input')
  await filter.waitFor({ state: 'visible', timeout: 10000 })
  await filter.fill(name)
  const rows = list.locator('.repository-list-item')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(name)
  await filter.press('Enter')
  await expect(list).toHaveCount(0)
}

/**
 * The window's saved workspace once it has stopped changing (two reads 500 ms
 * apart are equal).
 */
async function settledWorkspace(page: Page, slot: number): Promise<unknown> {
  let previous = JSON.stringify(await savedWorkspace(page, slot))
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(500)
    const current = JSON.stringify(await savedWorkspace(page, slot))
    if (current === previous) {
      return JSON.parse(current)
    }
    previous = current
  }
  throw new Error(`The saved workspace of slot ${slot} kept changing`)
}

/** Fails when the app shows its error dialog in the window. */
async function expectNoAppError(page: Page) {
  await expect(page.locator('dialog#app-error')).toHaveCount(0)
}

/** The window's bounds, for the log. */
async function windowBounds(page: Page) {
  const window = await currentApp().browserWindow(page)
  return window.evaluate(w => w.getBounds())
}

/** Quits the app (waiting for its process to exit) and logs the session it saved. */
async function quit() {
  await closeApp(currentApp())
  app = undefined
  log(`window session saved at quit: ${savedWindowSession()}`)
}

/**
 * Launches the app again on the same profile; resolves with the time of the
 * launch call.
 */
async function relaunch(): Promise<number> {
  const started = Date.now()
  const launched = await launchIsolatedApp({
    userDataDir: WindowsUserDataDir,
    freshUserData: false,
  })
  app = launched.app
  w1 = launched.window
  log(`relaunch: launch call returned after ${Date.now() - started} ms`)
  return started
}

test.describe.serial('Windows: several windows of one app', () => {
  test.beforeAll(async () => {
    // The real path: /var is a symlink to /private/var on macOS, and routing
    // compares paths. Beside the profile, not inside it (a fresh launch
    // empties the profile).
    root = fs.mkdtempSync(
      path.join(
        fs.realpathSync(os.tmpdir()),
        'github-desktop-pw-e2e-windows-repos-'
      )
    )
    for (const name of ['repo-a', 'repo-b', 'repo-c', 'repo-d']) {
      repositories.set(name, createTempRepository(root, name))
    }

    const launched = await launchIsolatedApp({
      userDataDir: WindowsUserDataDir,
      freshUserData: true,
    })
    app = launched.app
    w1 = launched.window

    const display = await currentApp().evaluate(({ screen }) => {
      const { workAreaSize, scaleFactor } = screen.getPrimaryDisplay()
      return { ...workAreaSize, scaleFactor }
    })
    log(
      `primary display work area ${display.width}x${display.height} points, scale ${display.scaleFactor}`
    )
  })

  test.afterEach(async ({}, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus || app === undefined) {
      return
    }
    for (const page of app.windows()) {
      let name = 'window'
      try {
        name = `slot-${windowSlotOf(page)}`
      } catch {}
      const file = testInfo.outputPath(`failure-${name}.png`)
      await page.screenshot({ path: file }).catch(() => {})
      log(`failure screenshot: ${file}`)
    }
    const choice = await contextMenuChoice(app, true).catch(() => null)
    log(`last context menu choice: ${JSON.stringify(choice)}`)
  })

  test.afterAll(async () => {
    try {
      if (app !== undefined) {
        await closeApp(app)
      }
    } finally {
      app = undefined
      if (root !== undefined) {
        fs.rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test('Open in New Window opens a window with only that repository', async () => {
    await completeWelcomeFlow(w1)
    expect(windowSlotOf(w1)).toBe(0)

    for (const name of ['repo-a', 'repo-b', 'repo-c']) {
      await addLocalRepository(w1, repositoryPath(name))
      await expect(w1.locator('#desktop-app-toolbar')).toContainText(name)
    }
    await expect
      .poll(() => tabNames(w1))
      .toEqual(['repo-a', 'repo-b', 'repo-c'])
    await selectTab(w1, 'repo-a')

    const started = Date.now()
    w2 = await nextWindow(currentApp(), () =>
      emitMenuEvent(w1, 'open-new-window')
    )
    expect(windowSlotOf(w2)).toBe(1)
    await expect
      .poll(() => tabNames(w2), { timeout: 15000 })
      .toEqual(['repo-a'])
    log(
      `Open in New Window: repo-a's tab in slot 1 after ${
        Date.now() - started
      } ms`
    )
    // One tab, but two windows: the strip shows (Decision 6).
    await expect(w2.locator('.workspace-tab-strip')).toBeVisible()
    await expect(tabFor(w2, 'repo-a')).toBeVisible()

    expect(await tabNames(w1)).toEqual(['repo-a', 'repo-b', 'repo-c'])

    // The "Move to Applications" dialog is the launch window's only (19b).
    const notNowShown = await w2
      .locator('button:has-text("Not Now")')
      .waitFor({ state: 'visible', timeout: 3000 })
      .then(
        () => true,
        () => false
      )
    expect(notNowShown).toBe(false)
  })

  test('Move Tab to New Window moves the tab', async () => {
    await selectTab(w1, 'repo-b')

    const started = Date.now()
    w3 = await nextWindow(currentApp(), () =>
      emitMenuEvent(w1, 'move-tab-to-new-window')
    )
    expect(windowSlotOf(w3)).toBe(2)
    await expect
      .poll(() => tabNames(w3), { timeout: 15000 })
      .toEqual(['repo-b'])
    await expect
      .poll(() => tabNames(w1), { timeout: 5000 })
      .toEqual(['repo-a', 'repo-c'])
    log(`Move Tab to New Window: done after ${Date.now() - started} ms`)
    await expectNoAppError(w1)
  })

  test('moving the only tab back closes the emptied window', async () => {
    await chooseNextContextMenuItem(currentApp(), [
      'Move to Window',
      'Window 1',
    ])
    const closed = w3.waitForEvent('close', { timeout: 10000 }).then(
      () => true,
      () => false
    )

    const started = Date.now()
    await tabFor(w3, 'repo-b').click({ button: 'right' })

    await expect
      .poll(async () => (await contextMenuChoice(currentApp())).outcome, {
        timeout: 10000,
      })
      .not.toBe('pending')
    const choice = await contextMenuChoice(currentApp(), true)
    log(`context menu: ${JSON.stringify(choice)}`)
    expect(choice.outcome).toBe('clicked')

    expect(await closed).toBe(true)
    log(
      `Move to Window > Window 1: slot 2 closed after ${
        Date.now() - started
      } ms`
    )
    await expect.poll(() => tabNames(w1), { timeout: 5000 }).toContain('repo-b')
    await waitForWindowCount(currentApp(), 2)
    log(`slot 0 tabs: ${JSON.stringify(await tabNames(w1))}`)
    await expectNoAppError(w1)
  })

  test('a repository added in one window appears in the other', async () => {
    await addLocalRepository(w2, repositoryPath('repo-d'))
    const added = Date.now()
    await expect.poll(() => tabNames(w2)).toEqual(['repo-a', 'repo-d'])

    await emitMenuEvent(w1, 'choose-repository')
    await expect(
      w1.locator('.repository-list-item').filter({ hasText: 'repo-d' })
    ).toBeVisible({ timeout: 5000 })
    log(`repo-d listed in slot 0: ${Date.now() - added} ms after the add`)
    await w1.keyboard.press('Escape')
    await expect(w1.locator('.repository-list')).toHaveCount(0)
  })

  test('removing a repository in one window closes its tab in the other', async () => {
    await expect.poll(() => tabNames(w1)).toContain('repo-c')

    await openFromRepositoryList(w2, 'repo-c')
    await expect(tabFor(w2, 'repo-c')).toHaveAttribute('aria-selected', 'true')
    await expect(w2.locator('#desktop-app-toolbar')).toContainText('repo-c')

    await emitMenuEvent(w2, 'remove-repository')
    const dialog = w2.locator('dialog#confirm-remove-repository')
    await dialog.waitFor({ state: 'visible', timeout: 10000 })
    // The right repository, and its folder stays (the Trash box is left off).
    await expect(dialog).toContainText('"repo-c"')
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click()
    const removed = Date.now()
    await dialog.waitFor({ state: 'hidden', timeout: 15000 })

    await expect
      .poll(() => tabNames(w1), { timeout: 5000 })
      .not.toContain('repo-c')
    log(
      `repo-c's tab gone from slot 0: ${Date.now() - removed} ms after Remove`
    )
    await expect.poll(() => tabNames(w2)).toEqual(['repo-a', 'repo-d'])
    log(`slot 0 tabs: ${JSON.stringify(await tabNames(w1))}`)
    expect(fs.existsSync(repositoryPath('repo-c'))).toBe(true)
  })

  test('a repository open in another window is routed there', async () => {
    await selectTab(w1, 'repo-a')
    await expect(tabFor(w1, 'repo-b')).toHaveAttribute('aria-selected', 'false')
    const namesInW2 = await tabNames(w2)

    await w2.bringToFront()
    const focusedBefore = await focusWindow(currentApp(), w2)
    log(`focused window before routing: slot ${focusedBefore}`)

    const started = Date.now()
    await emitSecondInstance(currentApp(), [
      `--cli-open=${repositoryPath('repo-b')}`,
    ])
    await expect(tabFor(w1, 'repo-b')).toHaveAttribute(
      'aria-selected',
      'true',
      {
        timeout: 5000,
      }
    )
    log(`routed to slot 0: repo-b selected after ${Date.now() - started} ms`)
    log(
      `focused window after routing: slot ${await focusedWindowSlot(
        currentApp()
      )}`
    )

    // Nothing reached slot 1 meanwhile.
    await w2.waitForTimeout(1000)
    expect(await tabNames(w2)).toEqual(namesInW2)
    await waitForWindowCount(currentApp(), 2)
  })

  test('relaunch restores every window with its tabs, panes and widths', async () => {
    test.setTimeout(240_000)

    const recorded = new Map<
      number,
      { readonly workspace: unknown; readonly names: ReadonlyArray<string> }
    >()
    for (const slot of [0, 1]) {
      const page = windowOfSlot(slot)
      const workspace = await settledWorkspace(page, slot)
      expect(workspace).not.toBeNull()
      const names = await tabNames(page)
      recorded.set(slot, { workspace, names })
      log(
        `slot ${slot} before quit: tabs ${JSON.stringify(
          names
        )}, bounds ${JSON.stringify(
          await windowBounds(page)
        )}, saved ${JSON.stringify(workspace)}`
      )
    }

    await quit()
    const started = await relaunch()

    // R8: from the launch call to both windows showing their tabs.
    const shown = await Promise.all(
      [0, 1].map(async slot => {
        const page = await waitForSlotPage(slot, 60_000)
        await page
          .locator('.workspace-tab')
          .first()
          .waitFor({ state: 'visible', timeout: 60_000 })
        return Date.now() - started
      })
    )
    log(
      `R8 restore: slot 0 tabs shown after ${shown[0]} ms, slot 1 after ${
        shown[1]
      } ms (both: ${Math.max(...shown)} ms from the launch call)`
    )
    await waitForWindowCount(currentApp(), 2)

    w1 = windowOfSlot(0)
    w2 = windowOfSlot(1)
    logWindowErrors(w2)
    for (const [slot, page] of [
      [0, w1],
      [1, w2],
    ] as const) {
      const { workspace, names } = recorded.get(slot)!
      await expect.poll(() => tabNames(page), { timeout: 15000 }).toEqual(names)
      await expect
        .poll(() => savedWorkspace(page, slot), { timeout: 10000 })
        .toEqual(workspace)
      log(
        `slot ${slot} after relaunch: bounds ${JSON.stringify(
          await windowBounds(page)
        )}`
      )
    }
    // Recorded, not asserted: the session saved slot 0 as the focused one.
    log(
      `focused window after relaunch: slot ${await focusedWindowSlot(
        currentApp()
      )}`
    )

    // The "Move to Applications" dialog shows once the launch window is idle.
    await waitForRelaunchedApp(w1)
  })

  test('a window closed before quitting is not restored and its saved workspace is removed', async () => {
    test.setTimeout(240_000)

    expect(await workspaceKeys(w1)).toEqual([
      'promax.workspace.0',
      'promax.workspace.1',
    ])

    const closedOne = await currentApp().evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find(w =>
        w.webContents.getURL().includes('ws=1&')
      )
      window?.close()
      return window !== undefined
    })
    expect(closedOne).toBe(true)
    await waitForWindowCount(currentApp(), 1)

    await quit()
    await relaunch()

    await w1
      .locator('.workspace-tab')
      .first()
      .waitFor({ state: 'visible', timeout: 60_000 })
    // The other windows of a session open once the launch window has loaded:
    // give one that should not come back the time to show up.
    await w1.waitForTimeout(3000)

    expect(currentApp().windows()).toHaveLength(1)
    expect(
      await currentApp().evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows().length
      )
    ).toBe(1)
    expect(windowSlotOf(w1)).toBe(0)
    expect(await workspaceKeys(w1)).toEqual(['promax.workspace.0'])
    log(`slot 0 tabs after relaunch: ${JSON.stringify(await tabNames(w1))}`)

    await waitForRelaunchedApp(w1)
  })

  // Beyond the plan's eight: checks of 19h, 19d and 19g in the real app.

  test('a reloaded launch window keeps its tab strip and preserves the other saved workspace', async () => {
    // Two windows with one tab each. The window that reloads is the launch
    // window: it restores its slot on load, whereas a window opened for a
    // repository starts empty again (its strip would go for that reason).
    await expect.poll(() => tabNames(w1)).toEqual(['repo-a', 'repo-b'])
    await selectTab(w1, 'repo-b')
    w2 = await nextWindow(currentApp(), () =>
      emitMenuEvent(w1, 'move-tab-to-new-window')
    )
    expect(windowSlotOf(w2)).toBe(1)
    await expect
      .poll(() => tabNames(w2), { timeout: 15000 })
      .toEqual(['repo-b'])
    await expect.poll(() => tabNames(w1)).toEqual(['repo-a'])
    await settledWorkspace(w1, 0)
    const otherWorkspace = await settledWorkspace(w2, 1)
    expect(otherWorkspace).not.toBeNull()
    log(
      `workspace keys before the reload: ${JSON.stringify(
        await workspaceKeys(w1)
      )}`
    )

    // A marker that the reload removes: what is checked next is the new page.
    await w1.evaluate(() => {
      Object.assign(window, { promaxBeforeReload: true })
    })
    const started = Date.now()
    const browserWindow = await currentApp().browserWindow(w1)
    await browserWindow.evaluate(w => w.webContents.reload())
    await expect
      .poll(
        () =>
          w1
            .evaluate(
              () =>
                !('promaxBeforeReload' in window) &&
                (document.getElementById('desktop-app-container')?.innerHTML
                  .length ?? 0) > 100
            )
            .catch(() => false),
        { timeout: 30_000, message: 'waiting for the reloaded app' }
      )
      .toBe(true)
    const mounted = Date.now() - started

    // Without the count sent again after the reload, the strip would hide.
    await expect(tabFor(w1, 'repo-a')).toBeVisible({ timeout: 5000 })
    log(
      `reload: app mounted after ${mounted} ms, one-tab strip shown after ${
        Date.now() - started
      } ms`
    )
    await w1.waitForTimeout(1000)
    await expect(tabFor(w1, 'repo-a')).toBeVisible()
    expect(await tabNames(w1)).toEqual(['repo-a'])

    expect(await savedWorkspace(w2, 1)).toEqual(otherWorkspace)
    log(
      `workspace keys after the reload: ${JSON.stringify(
        await workspaceKeys(w1)
      )}`
    )
    await waitForRelaunchedApp(w1, 8000)

    const launchWorkspace = await settledWorkspace(w1, 0)
    await w2.reload()
    await expect.poll(() => tabNames(w2)).toEqual(['repo-b'])
    await expect.poll(() => savedWorkspace(w2, 1)).toEqual(otherWorkspace)
    expect(await savedWorkspace(w1, 0)).toEqual(launchWorkspace)
  })

  test('two renderers in one profile share an exclusive credential lock', async () => {
    const lock = 'promax-credential:e2e'
    await w1.evaluate(
      name =>
        new Promise<void>((resolve, reject) => {
          navigator.locks
            .request(
              name,
              () =>
                new Promise<void>(release => {
                  Object.assign(window, { releaseCredentialTestLock: release })
                  resolve()
                })
            )
            .catch(reject)
        }),
      lock
    )

    const canAcquire = () =>
      w2.evaluate(
        name =>
          navigator.locks.request(
            name,
            { ifAvailable: true },
            value => value !== null
          ),
        lock
      )
    try {
      expect(await canAcquire()).toBe(false)
    } finally {
      await w1.evaluate(() =>
        Reflect.get(window, 'releaseCredentialTestLock')()
      )
    }
    await expect.poll(canAcquire).toBe(true)
  })

  test('idle windows send nothing to each other, and an added repository reaches the other window', async () => {
    // Let both windows settle after the reload before listening.
    await w1.waitForTimeout(3000)
    await startRecordingSharedStateSends(currentApp())
    try {
      await w1.waitForTimeout(4000)
      const idle = await sharedStateSends(currentApp())
      log(`shared-state-changed while idle for 4 s: ${JSON.stringify(idle)}`)
      expect(idle).toEqual([])

      const repoE = createTempRepository(root, 'repo-e')
      repositories.set('repo-e', repoE)
      await emitMenuEvent(w1, 'add-local-repository')
      const dialog = w1.locator('dialog#add-existing-repository')
      await dialog.waitFor({ state: 'visible', timeout: 15000 })
      await dialog.locator('input[placeholder="repository path"]').fill(repoE)
      const addButton = dialog.locator(
        'button:has-text("Add Repository"), button:has-text("Add repository")'
      )
      await expect(addButton).toBeEnabled()

      const clickedAt = Date.now()
      await addButton.click()
      await expect
        .poll(
          async () =>
            (await sharedStateSends(currentApp())).some(s => s.slot === 1),
          { timeout: 10000 }
        )
        .toBe(true)
      const first = (await sharedStateSends(currentApp())).find(
        s => s.slot === 1
      )!
      log(
        `shared-state-changed (${first.kind}) reached slot 1 ${
          first.at - clickedAt
        } ms after the click on Add Repository`
      )
      expect(first.kind).toBe('repositories')
      expect(first.at - clickedAt).toBeLessThanOrEqual(1500)
      await dialog.waitFor({ state: 'hidden', timeout: 15000 })

      // No echo back to the window that made the change, and quiet again.
      await w1.waitForTimeout(2000)
      const settled = await sharedStateSends(currentApp())
      log(
        `messages after the add: ${JSON.stringify(
          settled.map(s => ({ ...s, at: s.at - clickedAt }))
        )}`
      )
      expect(settled.filter(s => s.slot !== 1)).toEqual([])
      await w1.waitForTimeout(4000)
      expect(await sharedStateSends(currentApp())).toEqual(settled)
    } finally {
      await stopRecordingSharedStateSends(currentApp())
    }

    await expect.poll(() => tabNames(w1)).toEqual(['repo-a', 'repo-e'])
    await emitMenuEvent(w2, 'choose-repository')
    await expect(
      w2.locator('.repository-list-item').filter({ hasText: 'repo-e' })
    ).toBeVisible({ timeout: 5000 })
    await w2.keyboard.press('Escape')
    await expect(w2.locator('.repository-list')).toHaveCount(0)
  })

  test('a tab moved into a minimized window reveals it', async () => {
    const target = await currentApp().browserWindow(w2)
    await target.evaluate(w => w.minimize())
    await expect
      .poll(() => target.evaluate(w => w.isMinimized()), { timeout: 5000 })
      .toBe(true)

    await chooseNextContextMenuItem(currentApp(), [
      'Move to Window',
      'Window 2',
    ])
    const started = Date.now()
    await tabFor(w1, 'repo-e').click({ button: 'right' })
    await expect
      .poll(async () => (await contextMenuChoice(currentApp())).outcome, {
        timeout: 10000,
      })
      .not.toBe('pending')
    const choice = await contextMenuChoice(currentApp(), true)
    log(`context menu: ${JSON.stringify(choice)}`)
    expect(choice.outcome).toBe('clicked')

    await expect
      .poll(() => target.evaluate(w => w.isMinimized()), { timeout: 5000 })
      .toBe(false)
    log(
      `minimized slot 1 restored ${
        Date.now() - started
      } ms after the right-click`
    )
    await expect.poll(() => tabNames(w2), { timeout: 5000 }).toContain('repo-e')
    await expect.poll(() => tabNames(w1), { timeout: 5000 }).toEqual(['repo-a'])
    await expectNoAppError(w1)
    await expectNoAppError(w2)
  })
})
