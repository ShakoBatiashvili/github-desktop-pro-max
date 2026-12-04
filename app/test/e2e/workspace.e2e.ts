/* eslint-disable no-sync */

/**
 * Phase 2 end-to-end tests: tabs and split panes in the running app.
 *
 * One serial session on its own profile (WorkspaceUserDataDir), relaunched on
 * that profile where a scenario needs it. The repositories are temporary,
 * local and created here; nothing signs in and nothing is pushed anywhere but
 * a bare repository in the same temporary directory.
 *
 * Measured times are printed with the prefix `[workspace-e2e]`.
 */

import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  test,
  expect,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test'
import { launchIsolatedApp } from './e2e-fixtures'
import {
  WorkspaceUserDataDir,
  addLinkedWorktree,
  addLocalRepository,
  closeApp,
  commitCount,
  completeWelcomeFlow,
  createAheadRepository,
  createTempRepository,
  emitMenuEvent,
  ensureContainerWidth,
  paneFor,
  savedWorkspace,
  setWindowCssWidth,
  tabFor,
  waitForRelaunchedApp,
} from './workspace-helpers'

const ActivePane = /(^|\s)workspace-pane--active(\s|$)/
const InactivePane = /(^|\s)workspace-pane--inactive(\s|$)/

let app: ElectronApplication | undefined
let page: Page
let root: string
const repositories = new Map<string, string>()

function log(message: string) {
  console.log(`[workspace-e2e] ${message}`)
}

function repositoryPath(name: string): string {
  const repositoryPath = repositories.get(name)
  if (repositoryPath === undefined) {
    throw new Error(`No repository named ${name}`)
  }
  return repositoryPath
}

async function launch(freshUserData: boolean) {
  const launched = await launchIsolatedApp({
    userDataDir: WorkspaceUserDataDir,
    freshUserData,
  })
  app = launched.app
  page = launched.window
}

function currentApp(): ElectronApplication {
  if (app === undefined) {
    throw new Error('The app is not running')
  }
  return app
}

/**
 * Quits the app and launches it again on the same profile, then dismisses the
 * "Move to Applications" dialog and makes the window at least 1500 CSS px
 * wide. Logs the window bounds the profile saved and the ones it got.
 */
async function relaunch() {
  await closeApp(currentApp())
  app = undefined

  const windowStateFile = path.join(WorkspaceUserDataDir, 'window-state.json')
  const savedBounds = fs.existsSync(windowStateFile)
    ? fs.readFileSync(windowStateFile, 'utf8')
    : '(none)'
  log(`window state saved at quit: ${savedBounds}`)

  await launch(false)
  await waitForRelaunchedApp(page)
  const bounds = await (
    await currentApp().browserWindow(page)
  ).evaluate(w => w.getBounds())
  const innerWidth = await page.evaluate(() => window.innerWidth)
  log(
    `relaunched window ${bounds.width}x${bounds.height} points, ${innerWidth} CSS px`
  )

  await ensureContainerWidth(currentApp(), page, 1500)
}

/** The names of the panes, left to right. */
function paneNames(): Promise<ReadonlyArray<string | null>> {
  return page
    .locator('.workspace-pane')
    .evaluateAll(panes =>
      panes.map(pane => pane.getAttribute('data-repository-name'))
    )
}

/** The commit summary of the pane (scope from app-launch.e2e.ts). */
function summaryInput(name: string): Locator {
  return paneFor(page, name).locator(
    '[aria-label="Create commit"] .summary-field input'
  )
}

/**
 * Clicks the pane's header title and measures, in the renderer, the time from
 * the mousedown to the pane carrying `.workspace-pane--active` (R3).
 */
async function measurePaneFocus(name: string): Promise<number> {
  await page.evaluate(paneName => {
    const pane = document.querySelector(
      `.workspace-pane[data-repository-name="${paneName}"]`
    )
    const timing = { down: -1, active: -1 }
    Object.assign(window, { promaxPaneFocusTiming: timing })
    window.addEventListener(
      'mousedown',
      () => {
        timing.down = performance.now()
      },
      { capture: true, once: true }
    )
    const observer = new MutationObserver(() => {
      if (pane?.classList.contains('workspace-pane--active')) {
        timing.active = performance.now()
        observer.disconnect()
      }
    })
    if (pane !== null) {
      observer.observe(pane, { attributes: true, attributeFilter: ['class'] })
    }
  }, name)

  const pane = paneFor(page, name)
  await expect(pane).toHaveClass(InactivePane)
  await pane.locator('.workspace-pane-header__title').click()
  await expect(pane).toHaveClass(ActivePane)

  const timing = await page.evaluate(
    () =>
      (
        window as unknown as {
          promaxPaneFocusTiming: { down: number; active: number }
        }
      ).promaxPaneFocusTiming
  )
  expect(timing.down).toBeGreaterThanOrEqual(0)
  expect(timing.active).toBeGreaterThanOrEqual(0)
  return timing.active - timing.down
}

/** The accessible name of an element, as Playwright's ARIA snapshot has it. */
async function accessibleName(locator: Locator): Promise<string | null> {
  if ((await locator.count()) === 0) {
    return null
  }
  const snapshot = await locator.first().ariaSnapshot()
  const match = /^- [\w-]+ "((?:[^"\\]|\\.)*)"/.exec(snapshot)
  return match === null ? `<no name: ${snapshot.split('\n')[0]}>` : match[1]
}

/** The worktree, branch and push/pull buttons' accessible names. */
async function headerButtonNames(scope: Locator) {
  return {
    worktree: await accessibleName(scope.locator('.worktree-button button')),
    branch: await accessibleName(scope.locator('.branch-button button')),
    pushPull: await accessibleName(scope.locator('.push-pull-button > button')),
  }
}

/** The name with its relative time ("just now", "2 minutes ago") replaced. */
function withoutRelativeTime(name: string | null) {
  return name?.replace(/Last fetched .*?(just now|ago)/, 'Last fetched <time>')
}

test.describe.serial('Workspace: tabs and split panes', () => {
  test.beforeAll(async () => {
    // The real path: /var is a symlink to /private/var on macOS.
    root = fs.mkdtempSync(
      path.join(
        fs.realpathSync(os.tmpdir()),
        'github-desktop-pw-e2e-workspace-repos-'
      )
    )
    for (const name of ['repo-a', 'repo-b', 'repo-c', 'repo-d']) {
      repositories.set(name, createTempRepository(root, name))
    }

    await launch(true)

    const display = await currentApp().evaluate(({ screen }) => {
      const { workAreaSize, scaleFactor } = screen.getPrimaryDisplay()
      return { ...workAreaSize, scaleFactor }
    })
    log(
      `primary display work area ${display.width}x${display.height} points, scale ${display.scaleFactor}`
    )
  })

  test.afterEach(async ({}, testInfo) => {
    if (testInfo.status !== testInfo.expectedStatus && app !== undefined) {
      const file = testInfo.outputPath('failure.png')
      await page.screenshot({ path: file }).catch(() => {})
      log(`failure screenshot: ${file}`)
    }
  })

  test.afterAll(async () => {
    if (app !== undefined) {
      await closeApp(app)
      app = undefined
    }
    if (root !== undefined) {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  test('opens three repositories in three panes', async () => {
    await completeWelcomeFlow(page)

    // The first one has no strip (one tab): the toolbar names it.
    await addLocalRepository(page, repositoryPath('repo-a'))
    await expect(page.locator('#desktop-app-toolbar')).toContainText('repo-a')

    for (const name of ['repo-b', 'repo-c']) {
      await addLocalRepository(page, repositoryPath(name))
      await expect(tabFor(page, name)).toHaveClass(/workspace-tab--active/)
      await expect(page.locator('#desktop-app-toolbar')).toContainText(name)
    }
    await expect(page.locator('.workspace-tab')).toHaveCount(3)

    await ensureContainerWidth(currentApp(), page, 1500)
    await emitMenuEvent(page, 'split-tab-right')
    await expect(page.locator('.workspace-pane')).toHaveCount(2)
    await emitMenuEvent(page, 'split-tab-right')
    await expect(page.locator('.workspace-pane')).toHaveCount(3)

    expect([...(await paneNames())].sort()).toEqual([
      'repo-a',
      'repo-b',
      'repo-c',
    ])
    await expect(page.locator('.workspace-pane--active')).toHaveCount(1)
    for (const name of ['repo-a', 'repo-b', 'repo-c']) {
      await expect(
        paneFor(page, name).locator('.workspace-pane-header__title')
      ).toHaveText(name)
    }

    // R3: from a click on an inactive pane's header to the pane being active.
    const names = await paneNames()
    for (const name of names) {
      if (name === null) {
        continue
      }
      const isActive = await paneFor(page, name).evaluate(pane =>
        pane.classList.contains('workspace-pane--active')
      )
      if (!isActive) {
        const ms = await measurePaneFocus(name)
        log(
          `pane focus (header click to --active) ${name}: ${ms.toFixed(1)} ms`
        )
      }
    }
    await expect(page.locator('.workspace-pane--active')).toHaveCount(1)
  })

  test('shows terminal edits in the right pane within 1.5 s', async () => {
    const names = ['repo-a', 'repo-b', 'repo-c']
    for (const name of names) {
      const file = `edit-${name}.txt`
      const started = Date.now()
      fs.writeFileSync(
        path.join(repositoryPath(name), file),
        `An edit in ${name}.\n`
      )

      await expect(paneFor(page, name).getByText(file).first()).toBeVisible({
        timeout: 1500,
      })
      log(`edit shown in ${name}: ${Date.now() - started} ms`)

      for (const other of names.filter(n => n !== name)) {
        await expect(paneFor(page, other).getByText(file)).toHaveCount(0)
      }
    }
  })

  test('a commit in pane B leaves A and C untouched', async () => {
    const before = new Map(
      ['repo-a', 'repo-b', 'repo-c'].map(name => [
        name,
        commitCount(repositoryPath(name)),
      ])
    )

    // Drafts in A and C, so that a stray Cmd+Enter there WOULD commit.
    await summaryInput('repo-a').fill('not-a')
    await summaryInput('repo-c').fill('not-c')

    await summaryInput('repo-b').click()
    await summaryInput('repo-b').fill('Commit in pane B')
    await expect(paneFor(page, 'repo-b')).toHaveClass(ActivePane)

    // The drafts are still there and their panes' commit buttons are enabled.
    for (const [name, draft] of [
      ['repo-a', 'not-a'],
      ['repo-c', 'not-c'],
    ]) {
      await expect(summaryInput(name)).toHaveValue(draft)
      await expect(
        paneFor(page, name).locator(
          '[aria-label="Create commit"] .commit-button'
        )
      ).toBeEnabled()
    }

    await page.keyboard.press('Meta+Enter')

    await expect
      .poll(() => commitCount(repositoryPath('repo-b')), { timeout: 15000 })
      .toBe((before.get('repo-b') ?? 0) + 1)

    // Give a stray commit in A or C time to land before checking.
    await page.waitForTimeout(2000)
    expect(commitCount(repositoryPath('repo-a'))).toBe(before.get('repo-a'))
    expect(commitCount(repositoryPath('repo-c'))).toBe(before.get('repo-c'))
    await expect(
      paneFor(page, 'repo-a').getByText('edit-repo-a.txt').first()
    ).toBeVisible()
    await expect(
      paneFor(page, 'repo-c').getByText('edit-repo-c.txt').first()
    ).toBeVisible()
    await expect(summaryInput('repo-a')).toHaveValue('not-a')
    await expect(summaryInput('repo-c')).toHaveValue('not-c')
  })

  test('opening an open repository focuses it instead of adding a tab', async () => {
    const repositoryList = page.locator('.repository-list')
    const filter = repositoryList.locator('.filter-list-filter-field input')

    // The filter text reaches the list through the app store; Enter before
    // the list has it is ignored (upstream), so wait for the filtered rows.
    const filterTo = async (name: string) => {
      await filter.waitFor({ state: 'visible', timeout: 10000 })
      await filter.fill(name)
      const rows = repositoryList.locator('.repository-list-item')
      await expect(rows).toHaveCount(1)
      await expect(rows).toContainText(name)
    }

    await expect(paneFor(page, 'repo-a')).toHaveClass(InactivePane)
    await emitMenuEvent(page, 'choose-repository')
    await filterTo('repo-a')
    await filter.press('Enter')
    await expect(repositoryList).toHaveCount(0)

    await expect(tabFor(page, 'repo-a')).toHaveCount(1)
    await expect(page.locator('.workspace-tab')).toHaveCount(3)
    await expect(page.locator('.workspace-pane')).toHaveCount(3)
    await expect(paneFor(page, 'repo-a')).toHaveClass(ActivePane)

    // Again with Cmd+click on the row, from another pane.
    await paneFor(page, 'repo-b')
      .locator('.workspace-pane-header__title')
      .click()
    await expect(paneFor(page, 'repo-b')).toHaveClass(ActivePane)

    await emitMenuEvent(page, 'choose-repository')
    await filterTo('repo-a')
    await repositoryList
      .locator('.repository-list-item', { hasText: 'repo-a' })
      .first()
      .click({ modifiers: ['Meta'] })
    await expect(repositoryList).toHaveCount(0)

    await expect(tabFor(page, 'repo-a')).toHaveCount(1)
    await expect(page.locator('.workspace-tab')).toHaveCount(3)
    await expect(page.locator('.workspace-pane')).toHaveCount(3)
    await expect(paneFor(page, 'repo-a')).toHaveClass(ActivePane)
  })

  test('a background tab badge updates within 70 s', async () => {
    test.setTimeout(150_000)

    await paneFor(page, 'repo-a')
      .locator('.workspace-pane-header__title')
      .click()
    await expect(paneFor(page, 'repo-a')).toHaveClass(ActivePane)

    await addLocalRepository(page, repositoryPath('repo-d'))
    await expect(paneFor(page, 'repo-d')).toHaveClass(ActivePane)
    await expect(paneFor(page, 'repo-a')).toHaveCount(0)
    await expect(tabFor(page, 'repo-a')).toHaveCount(1)
    await expect(tabFor(page, 'repo-a')).not.toHaveClass(
      /workspace-tab--visible/
    )

    const badge = tabFor(page, 'repo-a').locator('.workspace-tab__badge')
    // repo-a still has its uncommitted edit from scenario 2.
    await badge.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {})
    const n =
      (await badge.count()) === 0 ? 0 : Number(await badge.textContent())
    log(`repo-a background badge before the second edit: ${n}`)

    const started = Date.now()
    fs.writeFileSync(
      path.join(repositoryPath('repo-a'), 'second-edit-repo-a.txt'),
      'A second edit in repo-a.\n'
    )
    await expect(badge).toHaveText(String(n + 1), { timeout: 70_000 })
    log(`background badge updated: ${Date.now() - started} ms`)
  })

  test('relaunch restores tabs, panes and widths', async () => {
    await expect(page.locator('.workspace-pane')).toHaveCount(3)
    // The active pane is not the first one (repo-d replaced repo-a in pane
    // 2), so a restore that fell back to the first pane would show.
    const active = page.locator('.workspace-pane--active')
    await expect(active).toHaveAttribute('data-repository-name', 'repo-d')
    expect((await paneNames()).indexOf('repo-d')).toBeGreaterThan(0)

    const initial = (await savedWorkspace(page)) as {
      readonly paneWidths: ReadonlyArray<number>
    }

    await page.locator('.workspace-pane-divider').first().focus()
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('ArrowRight')
    }

    await expect
      .poll(async () => {
        const saved = (await savedWorkspace(page)) as {
          readonly paneWidths: ReadonlyArray<number>
        }
        return JSON.stringify(saved.paneWidths)
      })
      .not.toBe(JSON.stringify(initial.paneWidths))

    const before = (await savedWorkspace(page)) as {
      readonly paneWidths: ReadonlyArray<number>
      readonly activePaneId: string
    }
    const namesBefore = await paneNames()
    log(`saved before relaunch: ${JSON.stringify(before)}`)
    expect(new Set(before.paneWidths).size).toBeGreaterThan(1)

    await relaunch()

    await expect(page.locator('.workspace-pane')).toHaveCount(3, {
      timeout: 30000,
    })
    await expect(page.locator('.workspace-pane-header__title')).toHaveCount(3)
    for (const name of namesBefore) {
      if (name !== null) {
        await expect(
          paneFor(page, name).locator('[aria-label="Create commit"]')
        ).toBeVisible({ timeout: 15000 })
      }
    }
    // A focus during mount would move the active pane late: wait for it.
    await page.waitForTimeout(2000)

    expect(await savedWorkspace(page)).toEqual(before)
    expect(await paneNames()).toEqual(namesBefore)
    await expect(page.locator('.workspace-pane--active')).toHaveAttribute(
      'data-repository-name',
      'repo-d'
    )
  })

  test('a deleted repository folder shows the missing-repository view', async () => {
    test.setTimeout(120_000)

    const started = Date.now()
    fs.rmSync(repositoryPath('repo-c'), { recursive: true })

    await expect(
      paneFor(page, 'repo-c').locator('#missing-repository-view')
    ).toBeVisible({ timeout: 70_000 })
    log(`missing-repository view shown: ${Date.now() - started} ms`)

    // The view stays below the pane header (DESIGN 4.8, checklist 35).
    const { viewTop, headerBottom } = await paneFor(page, 'repo-c').evaluate(
      pane => ({
        viewTop:
          pane
            .querySelector('#missing-repository-view')
            ?.getBoundingClientRect().top ?? Number.NaN,
        headerBottom:
          pane.querySelector('.workspace-pane-header')?.getBoundingClientRect()
            .bottom ?? Number.NaN,
      })
    )
    expect(viewTop).toBeGreaterThanOrEqual(headerBottom)
    await expect(
      paneFor(page, 'repo-c').locator('.workspace-pane-header')
    ).toContainText('Missing')

    for (const name of ['repo-b', 'repo-d']) {
      await expect(
        paneFor(page, name).locator('.workspace-pane-header__title')
      ).toHaveText(name)
    }
  })

  test('the header buttons keep their accessible names in a narrow pane', async () => {
    test.setTimeout(150_000)

    const repoE = createAheadRepository(root, 'repo-e')
    repositories.set('repo-e', repoE)
    // The worktree button shows only with more than one worktree.
    addLinkedWorktree(repoE, path.join(root, 'repo-e-worktree'), 'repo-e-wt')

    await addLocalRepository(page, repoE)
    await expect(paneFor(page, 'repo-e')).toHaveClass(ActivePane)

    // Close the other panes: with one pane the toolbar has the buttons.
    for (;;) {
      const count = await page.locator('.workspace-pane').count()
      if (count < 2) {
        break
      }
      await page
        .locator(
          '.workspace-pane:not([data-repository-name="repo-e"]) .workspace-pane-header__close'
        )
        .first()
        .click()
      await expect(page.locator('.workspace-pane')).not.toHaveCount(count)
    }
    await expect(page.locator('.workspace-pane')).toHaveCount(0)

    const toolbar = page.locator('#desktop-app-toolbar')
    await expect(toolbar).toContainText('repo-e')
    await expect(toolbar.locator('.push-pull-button > button')).toBeVisible()

    await emitMenuEvent(page, 'fetch')
    await expect(
      toolbar.locator('.push-pull-button .description').first()
    ).toContainText('Last fetched', { timeout: 30000 })
    await expect(
      toolbar.locator('.worktree-button button').first()
    ).toBeVisible()
    await expect(toolbar.locator('.branch-button button').first()).toBeVisible()

    const fullWidth = await page.evaluate(() => window.innerWidth)
    const wide = await headerButtonNames(toolbar)
    log(`toolbar names at ${fullWidth} CSS px: ${JSON.stringify(wide)}`)
    expect(wide.worktree).not.toBeNull()
    expect(wide.branch).not.toBeNull()
    expect(wide.pushPull).toContain('Last fetched')

    // repo-a in a split, then a window of about 1000 CSS px: two compact panes.
    await tabFor(page, 'repo-a').click({ modifiers: ['Meta'] })
    await expect(page.locator('.workspace-pane')).toHaveCount(2)
    const narrowWidth = await setWindowCssWidth(currentApp(), page, 1000)
    log(`narrow window: ${narrowWidth} CSS px`)
    expect(narrowWidth).toBeGreaterThanOrEqual(960)
    expect(narrowWidth).toBeLessThan(1408)
    await expect(page.locator('.workspace-pane-header--compact')).toHaveCount(2)

    await paneFor(page, 'repo-e')
      .locator('.workspace-pane-header__title')
      .click()
    await expect(paneFor(page, 'repo-e')).toHaveClass(ActivePane)
    const header = paneFor(page, 'repo-e').locator('.workspace-pane-header')
    await expect(header).toHaveClass(/workspace-pane-header--compact/)
    await expect(header.locator('.push-pull-button > button')).toBeVisible()

    const narrow = await headerButtonNames(header)
    log(`header names at ${narrowWidth} CSS px: ${JSON.stringify(narrow)}`)

    // Not asserted (the header's control sizing is Task 21's, DESIGN 4.2):
    // how much of each button the header's overflow leaves on screen.
    const onScreen = await header.evaluate(element => {
      const box = element.getBoundingClientRect()
      const shown = (selector: string) => {
        const button = element.querySelector(selector)
        if (button === null) {
          return 'absent'
        }
        const r = button.getBoundingClientRect()
        const visible = Math.max(
          0,
          Math.min(r.right, box.right) - Math.max(r.left, box.left)
        )
        return `${Math.round(visible)} of ${Math.round(r.width)} px`
      }
      return {
        header: Math.round(box.width),
        worktree: shown('.worktree-button button'),
        branch: shown('.branch-button button'),
        pushPull: shown('.push-pull-button > button'),
      }
    })
    log(`header buttons on screen: ${JSON.stringify(onScreen)}`)

    const displayNone = await header.evaluate(element =>
      Array.from(element.querySelectorAll('.text, .description'))
        .filter(e => getComputedStyle(e).display === 'none')
        .map(e => e.outerHTML.slice(0, 120))
    )
    expect(displayNone).toEqual([])

    expect(withoutRelativeTime(narrow.worktree)).toBe(
      withoutRelativeTime(wide.worktree)
    )
    expect(withoutRelativeTime(narrow.branch)).toBe(
      withoutRelativeTime(wide.branch)
    )
    expect(withoutRelativeTime(narrow.pushPull)).toBe(
      withoutRelativeTime(wide.pushPull)
    )
  })

  test('activating an inactive pane does not move its body', async () => {
    test.setTimeout(150_000)

    await expect(page.locator('.workspace-pane')).toHaveCount(2)
    const [first, second] = await paneNames()
    if (first === null || second === null) {
      throw new Error('A pane has no repository name')
    }
    await paneFor(page, first).locator('.workspace-pane-header__title').click()
    await expect(paneFor(page, first)).toHaveClass(ActivePane)
    await expect(paneFor(page, second)).toHaveClass(InactivePane)

    const geometry = () =>
      paneFor(page, second).evaluate(pane => ({
        bodyTop:
          pane.querySelector('.workspace-pane__body')?.getBoundingClientRect()
            .top ?? null,
        headerHeight:
          pane.querySelector('.workspace-pane-header')?.getBoundingClientRect()
            .height ?? null,
      }))

    const before = await geometry()
    const body = await paneFor(page, second)
      .locator('.workspace-pane__body')
      .boundingBox()
    if (body === null) {
      throw new Error('The second pane has no body box')
    }

    await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2)
    await page.mouse.down()
    try {
      await expect(paneFor(page, second)).toHaveClass(ActivePane)
      const during = await geometry()
      log(
        `second pane before ${JSON.stringify(before)}, held ${JSON.stringify(
          during
        )}`
      )
      expect(during).toEqual(before)
    } finally {
      await page.mouse.up()
    }

    // Restoring three panes keeps the saved active pane (no mount-time focus
    // moves it): the last of three panes is active when the app quits.
    await ensureContainerWidth(currentApp(), page, 1500)
    await emitMenuEvent(page, 'split-tab-right')
    await expect(page.locator('.workspace-pane')).toHaveCount(3)
    const names = await paneNames()
    const last = names[2]
    if (last === null) {
      throw new Error('The third pane has no repository name')
    }
    await expect(paneFor(page, last)).toHaveClass(ActivePane)
    const lastPaneId = await paneFor(page, last).getAttribute('data-pane-id')
    await expect
      .poll(
        async () =>
          ((await savedWorkspace(page)) as { activePaneId: string })
            .activePaneId
      )
      .toBe(lastPaneId)
    const saved = await savedWorkspace(page)

    await relaunch()

    await expect(page.locator('.workspace-pane')).toHaveCount(3, {
      timeout: 30000,
    })
    // A focus during mount would move the active pane late: wait for it.
    await page.waitForTimeout(2000)

    expect(await paneNames()).toEqual(names)
    await expect(page.locator('.workspace-pane--active')).toHaveAttribute(
      'data-repository-name',
      last
    )
    expect(await savedWorkspace(page)).toEqual(saved)
  })
})
