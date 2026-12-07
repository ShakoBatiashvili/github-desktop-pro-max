/* eslint-disable no-sync */

import fs from 'fs'
import { once } from 'events'
import { createServer } from 'http'
import os from 'os'
import path from 'path'
import {
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from '@playwright/test'
import { launchIsolatedApp } from './e2e-fixtures'
import {
  addLinkedWorktree,
  addLocalRepository,
  closeApp,
  completeWelcomeFlow,
  createAheadRepository,
  createTempRepository,
  emitMenuEvent,
  paneFor,
  tabFor,
} from './workspace-helpers'

type Theme = 'light' | 'dark'

const captures = process.env.PROMAX_CAPTURE_WORKSPACE === '1'
const output = path.resolve(__dirname, '../../../docs/pro-max/screenshots')

async function size(
  app: ElectronApplication,
  page: Page,
  width: number,
  height: number
) {
  const browserWindow = await app.browserWindow(page)
  await app.evaluate(
    ({ screen }, { window, width, height }) => {
      const area = screen.getDisplayMatching(window.getBounds()).workArea
      const zoom =
        Math.floor(
          Math.min(1, area.width / width, area.height / height) * 100
        ) / 100
      window.webContents.setZoomFactor(zoom)
      window.setContentBounds({
        x: area.x,
        y: area.y,
        width: Math.round(width * zoom),
        height: Math.round(height * zoom),
      })
    },
    { window: browserWindow, width, height }
  )
  await expect
    .poll(async () =>
      Math.abs((await page.evaluate(() => window.innerWidth)) - width)
    )
    .toBeLessThanOrEqual(1)
}

async function setTheme(page: Page, theme: Theme) {
  await emitMenuEvent(page, 'show-preferences')
  await page.getByText('Appearance', { exact: true }).click()
  await page
    .locator('.theme-selector')
    .getByText(theme === 'light' ? 'Light' : 'Dark', { exact: true })
    .click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + theme))
  await expect(page.locator('body')).not.toHaveClass(/theme-switching/)
}

async function dragTab(
  page: Page,
  source: Locator,
  target: Locator,
  capture: () => Promise<void>,
  canDrop = true
) {
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer())
  await source.dispatchEvent('dragstart', { dataTransfer })
  try {
    const box = await target.boundingBox()
    if (box === null) {
      throw new Error('Workspace drop target was not rendered')
    }
    const point = {
      dataTransfer,
      clientX: box.x + box.width / 2,
      clientY: box.y + box.height / 2,
    }
    await target.dispatchEvent('dragenter', point)
    await target.dispatchEvent('dragover', point)
    await expect(page.locator('.workspace--dragging-tab')).toHaveCount(1)
    await capture()
    if (canDrop) {
      await target.dispatchEvent('drop', point)
    }
  } finally {
    await source.dispatchEvent('dragend', { dataTransfer })
    await dataTransfer.dispose()
  }
}

for (const theme of ['light', 'dark'] as const) {
  test('workspace design captures in ' + theme, async () => {
    test.skip(!captures, 'Run with PROMAX_CAPTURE_WORKSPACE=1')
    test.setTimeout(240_000)
    // The missing-repository view prints this path in the public captures.
    const root = fs.mkdtempSync('/tmp/promax-design-')
    const profile = fs.mkdtempSync(
      path.join(os.tmpdir(), 'promax-design-profile-')
    )
    // Hold an actual clone in progress without hitting an external service.
    const cloneServer = createServer(() => {})
    let app: ElectronApplication | null = null
    try {
      const launch = await launchIsolatedApp({
        userDataDir: profile,
        freshUserData: true,
      })
      app = launch.app
      const page = launch.window
      const repos = path.join(root, 'repos')
      const captured = new Set<string>()
      const capture = async (name: string) => {
        await page.screenshot({
          path: path.join(output, name + '-' + theme + '.png'),
          scale: 'css',
          animations: 'disabled',
        })
        captured.add(name)
      }
      const tabs = page.locator('.workspace-tab')
      const panes = page.locator('.workspace-pane')
      const divider = page
        .getByRole('separator')
        .and(page.locator('.workspace-pane-divider'))
      const zone = page.locator('.workspace__split-zone')
      const branch = page
        .locator('.workspace-pane-header--active .branch-button button')
        .first()
      const split = async (name: string, count: number) => {
        await tabFor(page, name).click({ modifiers: ['Meta'] })
        await expect(panes).toHaveCount(count)
      }
      const add = async (name: string, changedFiles = 0) => {
        const repo =
          name === 'api'
            ? createAheadRepository(repos, name)
            : createTempRepository(repos, name)
        for (let i = 0; i < changedFiles; i++) {
          fs.writeFileSync(
            path.join(repo, 'change-' + (i + 1) + '.txt'),
            'Workspace design fixture\n'
          )
        }
        if (name === 'desktop' || name === 'api') {
          addLinkedWorktree(
            repo,
            path.join(repos, name + '-feature'),
            'feature'
          )
        }
        await addLocalRepository(page, repo)
        return repo
      }

      await completeWelcomeFlow(page)
      await setTheme(page, theme)
      await size(app, page, 1280, 800)
      await add('desktop', 3)
      await expect(tabs).toHaveCount(0)
      await expect(page.locator('#desktop-app-toolbar')).toContainText(
        'desktop'
      )
      await capture('01-one-tab')

      await add('api', 100)
      const docs = await add('docs', 1)
      await tabFor(page, 'desktop').click()
      await expect(tabs).toHaveCount(3)
      await expect(
        tabFor(page, 'desktop').locator('.workspace-tab__badge')
      ).toHaveText('3')
      await expect(
        tabFor(page, 'api').locator('.workspace-tab__badge')
      ).toHaveText('99+')
      await expect(page.locator('.workspace-tab-strip')).toHaveCSS(
        'height',
        '36px'
      )
      await expect(tabs.first()).toHaveCSS('height', '28px')
      await expect(tabs.first()).toHaveCSS('width', '220px')
      await expect(tabFor(page, 'desktop')).toHaveCSS(
        'background-color',
        theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(36, 41, 46)'
      )
      await page.mouse.move(680, 300)
      await capture('02-three-tabs-one-pane')

      await dragTab(
        page,
        tabFor(page, 'desktop'),
        tabFor(page, 'docs'),
        async () => {
          await expect(tabFor(page, 'desktop')).toHaveClass(
            /workspace-tab--dragging/
          )
          await capture('10-reorder-drag')
        }
      )
      await tabFor(page, 'desktop').click()

      const session = await page.context().newCDPSession(page)
      const emulate = (name?: string, value?: string) =>
        session.send('Emulation.setEmulatedMedia', {
          features: name === undefined ? [] : [{ name, value: value ?? '' }],
        })

      await dragTab(page, tabFor(page, 'api'), zone, async () => {
        const ghost = page.locator('.workspace__split-ghost')
        await expect(zone).toHaveClass(/workspace__split-zone--over/)
        await expect(ghost).toHaveCSS('left', '640px')
        await capture('11-split-drag-over')

        await emulate('prefers-reduced-transparency', 'reduce')
        await expect(zone).toHaveCSS('backdrop-filter', 'none')
        await capture('17-reduced-transparency')
        await emulate()
      })

      await expect(panes).toHaveCount(2)
      await paneFor(page, 'desktop')
        .locator('.workspace-pane-header__title')
        .click()
      await page.mouse.move(500, 290)
      await capture('05-two-panes')

      const browserWindow = await app.browserWindow(page)
      await browserWindow.evaluate(window => window.blur())
      await expect(page.locator('#desktop-app-chrome')).toHaveClass(/blurred/)
      await capture('04-window-blurred')
      await browserWindow.evaluate(window => window.focus())
      await expect(page.locator('#desktop-app-chrome')).not.toHaveClass(
        /blurred/
      )

      await divider.first().hover()
      await expect(divider.first()).toHaveCSS('cursor', 'col-resize')
      await expect
        .poll(() =>
          divider
            .first()
            .evaluate(element => getComputedStyle(element, '::after').opacity)
        )
        .toBe('1')
      await capture('08-divider-hover')
      await page.mouse.move(500, 290)
      await page.keyboard.press('Tab')
      await divider.first().focus()
      await expect(divider.first()).toHaveAttribute(
        'aria-valuetext',
        'desktop 50%, api 50%'
      )
      await capture('09-divider-keyboard-focus')
      await divider.first().press('Shift+ArrowRight')
      await expect(panes.first()).toHaveCSS('width', '704px')
      await divider.first().press('Home')
      await expect(panes.first()).toHaveCSS('width', '480px')
      await divider.first().press('End')
      await expect(panes.nth(1)).toHaveCSS('width', '480px')
      await divider.first().press('Enter')
      await expect(panes.first()).toHaveCSS('width', '640px')

      await dragTab(
        page,
        tabFor(page, 'docs'),
        zone,
        async () => {
          await expect(zone).toHaveAttribute('data-reason', 'width')
          await expect(page.locator('.workspace__split-ghost')).toHaveCount(0)
          await capture('18-split-too-narrow')
        },
        false
      )

      await size(app, page, 1440, 900)
      await add('web')
      await tabFor(page, 'desktop').click()
      await tabFor(page, 'api').click()
      await split('docs', 3)
      await paneFor(page, 'api')
        .locator('.workspace-pane-header__title')
        .click()
      await page.mouse.move(500, 290)
      await expect(panes.first()).toHaveCSS('width', '480px')
      await capture('06-three-panes')

      await dragTab(
        page,
        tabFor(page, 'web'),
        zone,
        async () => {
          await expect(zone).toHaveAttribute('data-reason', 'panes')
          await expect(page.locator('.workspace__split-ghost')).toHaveCount(0)
          await capture('12-three-pane-drag')
        },
        false
      )

      await tabFor(page, 'docs').click()
      await branch.click()
      const branchFoldout = page.locator('.branch-button .foldout')
      await expect(branchFoldout).toBeVisible()
      await expect
        .poll(() =>
          branchFoldout.evaluate(element =>
            Math.round(element.getBoundingClientRect().right)
          )
        )
        .toBe(1432)
      await capture('15-header-480-branch-open')
      await page.keyboard.press('Escape')

      await size(app, page, 1439, 900)
      await expect(panes).toHaveCount(2)
      const hiddenChip = page.locator('.workspace-pane-header__hidden')
      await expect(hiddenChip).toHaveText('+1')
      await hiddenChip.hover()
      await expect(
        page.locator('.tooltip').filter({ hasText: 'Widen the window' })
      ).toBeInViewport({ ratio: 0.95 })
      await capture('07-narrow-hidden-pane')

      await size(app, page, 1440, 900)
      await expect(panes).toHaveCount(3)
      fs.renameSync(docs, docs + '-missing')
      await expect(
        paneFor(page, 'docs').locator('#missing-repository-view')
      ).toBeVisible({ timeout: 70_000 })
      await page.mouse.move(500, 290)
      await capture('14-missing-in-pane')
      await emulate('prefers-contrast', 'more')
      await capture('16-increased-contrast')
      await emulate()

      for (const name of ['infra', 'release', 'examples']) {
        await add(name)
      }
      await size(app, page, 1439, 800)
      await expect(panes).toHaveCount(2)
      cloneServer.listen(0, '127.0.0.1')
      await once(cloneServer, 'listening')
      const address = cloneServer.address()
      if (address === null || typeof address === 'string') {
        throw new Error('No port for the local clone fixture')
      }
      await emitMenuEvent(page, 'clone-repository')
      await page.getByText('URL', { exact: true }).click()
      await page
        .getByPlaceholder('URL or username/repository')
        .fill('http://127.0.0.1:' + address.port + '/new-repo.git')
      await page
        .getByPlaceholder('repository path')
        .fill(path.join(repos, 'new-repo'))
      await page.getByRole('button', { name: 'Clone', exact: true }).click()
      const cloning = tabFor(page, 'new-repo')
      await expect(
        cloning.locator('.workspace-tab__badge--cloning')
      ).toBeVisible()
      await expect(tabs).toHaveCount(8)
      await tabFor(page, 'api').click()
      await tabFor(page, 'desktop').click()
      await page.keyboard.press('Tab')
      await tabFor(page, 'examples').focus()
      await tabFor(page, 'release').hover()
      await expect(
        tabFor(page, 'release').locator('.workspace-tab__close')
      ).toHaveCSS('visibility', 'visible')
      await expect(
        tabFor(page, 'release').locator('.workspace-tab__glyph')
      ).toHaveCSS('visibility', 'hidden')
      await capture('03-strip-states')
      await cloning.focus()
      await cloning.press('Backspace')
      await expect(cloning).toHaveCount(0)

      for (const name of ['shared', 'tests', 'cli', 'scripts', 'tools']) {
        await add(name, name === 'tools' ? 1 : 0)
      }
      await size(app, page, 1280, 800)
      await expect(tabs).toHaveCount(12)
      const overflow = page.getByRole('button', {
        name: 'All open repositories',
      })
      await expect(overflow).toBeVisible()
      await tabs
        .nth(6)
        .evaluate(tab =>
          tab.scrollIntoView({ inline: 'center', block: 'nearest' })
        )
      await expect(page.locator('.workspace-tab-strip')).toHaveAttribute(
        'data-overflow',
        'both'
      )
      await capture('13-overflow')

      expect(captured.size).toBe(18)
    } finally {
      cloneServer.closeAllConnections()
      cloneServer.close()
      if (app !== null) {
        await closeApp(app)
      }
      fs.rmSync(root, { recursive: true, force: true })
      fs.rmSync(profile, { recursive: true, force: true })
    }
  })
}
