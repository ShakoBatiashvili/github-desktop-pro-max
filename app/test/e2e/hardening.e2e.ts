/* eslint-disable no-sync */

import fs from 'fs'
import os from 'os'
import path from 'path'
import { pathToFileURL } from 'url'
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import type { IWorkspaceState } from '../../src/lib/workspace/workspace-state'
import { launchIsolatedApp } from './e2e-fixtures'
import {
  addLocalRepository,
  cloneBareRepository,
  closeApp,
  completeWelcomeFlow,
  createTempRepository,
  emitMenuEvent,
  HardeningUserDataDir,
  paneFor,
  savedWorkspace,
  setCssContainerWidth,
  tabFor,
  visiblePaneBoxes,
  waitForRelaunchedApp,
} from './workspace-helpers'

const ActivePane = /(^|\s)workspace-pane--active(\s|$)/
const RepositoryNames = ['repo-a', 'repo-b', 'repo-c'] as const
const WorkspaceKey = 'promax.workspace.0'
const MinPaneWidth = 480

let app: ElectronApplication | undefined
let page: Page
let root: string

type PersistedWorkspace = IWorkspaceState & { readonly version: number }

function runningApp(): ElectronApplication {
  if (app === undefined) {
    throw new Error('The isolated app is not running')
  }
  return app
}

async function launch(freshUserData: boolean) {
  const launched = await launchIsolatedApp({
    userDataDir: HardeningUserDataDir,
    freshUserData,
  })
  app = launched.app
  page = launched.window
}

async function relaunch() {
  await closeApp(runningApp())
  app = undefined
  await launch(false)
  await waitForRelaunchedApp(page)
  await setCssContainerWidth(runningApp(), page, 1600)
}

function panes() {
  return page.locator('.workspace-pane')
}

function log(message: string) {
  console.log('[workspace-hardening] ' + message)
}

async function chooseRepository(name: string) {
  await emitMenuEvent(page, 'choose-repository')
  const list = page.locator('.repository-list')
  const filter = list.locator('.filter-list-filter-field input')
  await filter.fill(name)
  const rows = list.locator('.repository-list-item')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText(name)
  await filter.press('Enter')
  await expect(list).toHaveCount(0)
}

async function openPanes(count: 2 | 3) {
  await setCssContainerWidth(runningApp(), page, 1600)
  let prior = await panes().count()
  while (prior > 1) {
    await panes().last().locator('.workspace-pane-header__close').click()
    await expect(panes()).not.toHaveCount(prior)
    prior = await panes().count()
  }

  for (const name of RepositoryNames) {
    await chooseRepository(name)
  }
  await tabFor(page, RepositoryNames[0]).click()
  for (const name of RepositoryNames.slice(1, count)) {
    await tabFor(page, name).click({ modifiers: ['Meta'] })
  }
  await expect(panes()).toHaveCount(count)
}

async function writeWorkspace(value: string) {
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: WorkspaceKey,
    value,
  })
  // The fixture must survive until quit. A debounced save in the current
  // renderer would exercise ordinary reload instead of invalid data.
  await page.waitForTimeout(2000)
  expect(
    await page.evaluate(key => localStorage.getItem(key), WorkspaceKey)
  ).toBe(value)
}

async function workspace(): Promise<PersistedWorkspace> {
  const saved = await savedWorkspace(page)
  expect(saved).toMatchObject({
    tabs: expect.any(Array),
    panes: expect.any(Array),
    paneWidths: expect.any(Array),
  })
  return saved as PersistedWorkspace
}

function assertPaneGeometry(
  layout: Awaited<ReturnType<typeof visiblePaneBoxes>>
) {
  let previousRight = 0
  for (const pane of layout.panes) {
    expect(pane.x).toBeGreaterThanOrEqual(previousRight - 1)
    expect(pane.width).toBeGreaterThanOrEqual(MinPaneWidth - 1)
    previousRight = pane.x + pane.width
  }
  expect(previousRight).toBeLessThanOrEqual(layout.containerWidth + 1)
}

test.describe.serial('Workspace hardening', () => {
  test.beforeAll(async () => {
    root = fs.mkdtempSync(
      path.join(fs.realpathSync(os.tmpdir()), 'promax-hardening-repos-')
    )
    for (const name of RepositoryNames) {
      createTempRepository(root, name)
    }
    await launch(true)
    await completeWelcomeFlow(page)
    for (const name of RepositoryNames) {
      await addLocalRepository(page, path.join(root, name))
    }
  })

  test.afterAll(async () => {
    try {
      if (app !== undefined) {
        await closeApp(app)
      }
    } finally {
      if (root !== undefined) {
        fs.rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test('an unreadable saved workspace starts with one pane', async () => {
    await openPanes(2)
    await writeWorkspace('{not json')
    await relaunch()

    await expect(
      page.locator('[id="repository"]:visible'),
      'the saved workspace was rewritten during quit; the corrupt-restore path was not exercised'
    ).toHaveCount(1)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await chooseRepository('repo-c')
    await expect.poll(workspace).toMatchObject({
      tabs: expect.any(Array),
      panes: expect.any(Array),
    })
  })

  test('a saved workspace with unknown, duplicate and extra entries restores a valid layout', async () => {
    await openPanes(2)
    const saved = await workspace()
    const background = saved.tabs.find(tab =>
      saved.panes.every(pane => pane.tabId !== tab.id)
    )
    assertDefined(background)
    const corrupted = {
      ...saved,
      tabs: [
        ...saved.tabs,
        { id: 'unknown-tab', repositoryId: 999999 },
        saved.tabs[0],
      ],
      panes: [
        ...saved.panes,
        { id: 'extra-pane', tabId: background.id },
        { id: 'invalid-pane', tabId: 'unknown-tab' },
      ],
      paneWidths: [0.9, 0.9, 0.9, 0.9],
    }
    await writeWorkspace(JSON.stringify(corrupted))
    await relaunch()

    await expect(panes().first()).toBeVisible()
    const layout = await visiblePaneBoxes(page)
    const names = layout.panes.map(pane => pane.name)
    expect(names.length).toBeGreaterThanOrEqual(1)
    expect(names.length).toBeLessThanOrEqual(3)
    expect(RepositoryNames).toEqual(expect.arrayContaining(names))
    expect(names).toHaveLength(new Set(names).size)
    assertPaneGeometry(layout)
    await panes().first().locator('.workspace-pane-header__title').click()
    const restored = await workspace()
    expect(restored.tabs.some(tab => tab.repositoryId === 999999)).toBe(false)
    log('restored panes from invalid entries: ' + names.join(', '))
  })

  test('a narrow window shows fewer panes, never overlapping or narrower than 480 px', async () => {
    await openPanes(3)
    const widths = (await workspace()).paneWidths
    for (const requested of [1000, 900, 1600]) {
      const cssWidth = await setCssContainerWidth(runningApp(), page, requested)
      const count = Math.min(
        3,
        Math.max(1, Math.floor(cssWidth / MinPaneWidth))
      )
      await expect(panes()).toHaveCount(count)
      const layout = await visiblePaneBoxes(page)
      expect(layout.panes).toHaveLength(count)
      assertPaneGeometry(layout)
      log(
        cssWidth +
          ' CSS px, pane widths ' +
          layout.panes.map(pane => pane.width).join(', ')
      )
    }
    expect((await workspace()).paneWidths).toEqual(widths)
  })

  test('the same repository added through a symlink focuses its existing tab', async () => {
    await paneFor(page, 'repo-b')
      .locator('.workspace-pane-header__title')
      .click()
    await expect(paneFor(page, 'repo-b')).toHaveClass(ActivePane)
    const alias = path.join(root, 'link-a')
    fs.symlinkSync(path.join(root, 'repo-a'), alias)
    await addLocalRepository(page, alias)

    await expect(tabFor(page, 'repo-a')).toHaveCount(1)
    await expect(tabFor(page, 'link-a')).toHaveCount(0)
    await expect(paneFor(page, 'repo-a')).toHaveClass(ActivePane)
  })

  test('a finished clone replaces its tab in place', async () => {
    const remote = path.join(root, 'remote-c.git')
    cloneBareRepository(path.join(root, 'repo-c'), remote)
    const observer = await page.evaluateHandle(() => {
      const indexes = new Map<string, number>()
      const record = () => {
        const tabs = document.querySelectorAll('.workspace-tab')
        tabs.forEach((tab, index) => {
          const name = tab.getAttribute('data-repository-name')
          if (name !== null && !indexes.has(name)) {
            indexes.set(name, index)
          }
        })
      }
      const observer = new MutationObserver(record)
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-repository-name'],
      })
      return { indexes, observer }
    })
    try {
      await emitMenuEvent(page, 'clone-repository')
      await page.getByText('URL', { exact: true }).click()
      const dialog = page.locator('.clone-repository')
      await dialog
        .getByPlaceholder('URL or username/repository')
        .fill(pathToFileURL(remote).href)
      await dialog
        .getByPlaceholder('repository path')
        .fill(path.join(root, 'clone-c'))
      const clone = dialog.getByRole('button', { name: 'Clone', exact: true })
      const error = dialog.locator('.error-component')
      if (await error.isVisible()) {
        test.fixme(
          true,
          'the clone dialog does not accept file:// URLs: ' +
            (await error.innerText())
        )
      }
      await clone.click()
      await expect(tabFor(page, 'clone-c')).toHaveCount(1, { timeout: 60_000 })
      await expect(
        paneFor(page, 'clone-c').locator('[id="repository"]')
      ).toBeVisible()
      const [cloning, completed] = await observer.evaluate(({ indexes }) => [
        indexes.get('remote-c'),
        indexes.get('clone-c'),
      ])
      expect(
        cloning,
        'the clone must render a progress tab before completion'
      ).toBeDefined()
      expect(completed).toBe(cloning)
      expect(
        await tabFor(page, 'clone-c').evaluate(tab =>
          Array.from(tab.parentElement?.children ?? []).indexOf(tab)
        )
      ).toBe(cloning)
      log('clone tab index before and after completion: ' + cloning)
    } finally {
      await observer.evaluate(({ observer }) => observer.disconnect())
      await observer.dispose()
    }
  })
})

function assertDefined<T>(value: T | undefined): asserts value is T {
  if (value === undefined) {
    throw new Error('The three-tab fixture must have a background tab')
  }
}
