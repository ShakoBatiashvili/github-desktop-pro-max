/**
 * Helpers for the windows end-to-end spec (`windows.e2e.ts`): telling the
 * app's windows apart, waiting for them, and reaching the main process for what
 * a test cannot click (a native context menu, a second instance's arguments,
 * the messages sent to each window).
 *
 * Windows are told apart by their workspace slot (`ws=` in the URL hash),
 * never by the order of Playwright's 'window' events. Whatever these helpers
 * change in the main process (Menu.prototype.popup, a window's
 * webContents.send) is test code only, and is put back.
 */

import os from 'os'
import path from 'path'
import { expect, type ElectronApplication, type Page } from '@playwright/test'
import {
  WorkspaceStorageKeyPrefix,
  parseWorkspaceSlot,
} from '../../src/lib/workspace/window-slot'

/** The windows spec's profile: not the fixture's directory, nor Task 18's. */
export const WindowsUserDataDir = path.join(
  os.tmpdir(),
  'github-desktop-pw-e2e-windows'
)

/**
 * A `ws=` parameter in a hash. parseWorkspaceSlot reads a hash without one as
 * slot 0, which a page that has not navigated yet would wrongly pass for.
 */
const SlotParameter = /(?:^#|&)ws=\d{1,2}(?:&|$)/

/** The page's hash when it names a workspace slot, else null. */
function slotHash(page: Page): string | null {
  let hash: string
  try {
    hash = new URL(page.url()).hash
  } catch {
    return null
  }
  return SlotParameter.test(hash) ? hash : null
}

/**
 * parseWorkspaceSlot(new URL(page.url()).hash). Throws for a page whose URL
 * names no slot yet (one that has not navigated to the app).
 */
export function windowSlotOf(page: Page): number {
  const hash = slotHash(page)
  if (hash === null) {
    throw new Error('The window has no workspace slot in its URL yet')
  }
  return parseWorkspaceSlot(hash)
}

/** The open window of `slot`, if any. */
export function pageForSlot(
  app: ElectronApplication,
  slot: number
): Page | undefined {
  return app
    .windows()
    .find(page => slotHash(page) !== null && windowSlotOf(page) === slot)
}

/** The number of BrowserWindows the main process says are visible. */
function visibleBrowserWindowCount(app: ElectronApplication): Promise<number> {
  return app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().filter(
        w => !w.isDestroyed() && w.isVisible()
      ).length
  )
}

/**
 * Polls app.windows() until `count` pages are open, and app.evaluate counts as
 * many visible BrowserWindows; fails after timeoutMs. (A minimized window is
 * not visible on macOS: do not wait for a count while one is minimized.)
 */
export async function waitForWindowCount(
  app: ElectronApplication,
  count: number,
  timeoutMs: number = 30_000
): Promise<void> {
  await expect
    .poll(
      async () =>
        `${app.windows().length} pages, ${await visibleBrowserWindowCount(
          app
        )} visible windows`,
      { timeout: timeoutMs, message: `waiting for ${count} windows` }
    )
    .toBe(`${count} pages, ${count} visible windows`)
}

/**
 * Logs the page's errors to the test output, as the fixture does for the
 * first window (its helper is not exported).
 */
export function logWindowErrors(page: Page): void {
  page.on('console', message => {
    const text = message.text()
    if (message.type() === 'error' || text.includes('Uncaught exception')) {
      console.log(`[e2e:console:${message.type()}] ${text}`)
    }
  })
  page.on('pageerror', error => {
    console.log(`[e2e:pageerror] ${error.stack ?? error.message}`)
  })
}

/**
 * Runs `action` and resolves with the window it opens, once that window's URL
 * names its slot and `.workspace-tab` or `#desktop-app-container` content is
 * visible. The new window is the page that was not open before the action.
 */
export async function nextWindow(
  app: ElectronApplication,
  action: () => Promise<void>
): Promise<Page> {
  const before = new Set(app.windows())
  await action()

  let opened: Page | undefined
  await expect
    .poll(
      () => {
        opened = app.windows().find(page => !before.has(page))
        return opened !== undefined
      },
      { timeout: 30_000, message: 'waiting for a new window' }
    )
    .toBe(true)

  const page = opened!
  logWindowErrors(page)

  await expect
    .poll(() => slotHash(page) !== null, {
      timeout: 30_000,
      message: 'waiting for the new window to load the app',
    })
    .toBe(true)
  await page
    .locator('.workspace-tab')
    .or(page.locator('#desktop-app-container > *'))
    .first()
    .waitFor({ state: 'visible', timeout: 30_000 })

  return page
}

/** What the last chooseNextContextMenuItem did, as the main process recorded it. */
export interface IContextMenuChoice {
  /**
   * `pending` (no menu popped up yet), `clicked`, `no-match` (no item had the
   * label) or `disabled` (the item was there but disabled): in the last two
   * cases the menu was dismissed instead.
   */
  readonly outcome: 'pending' | 'clicked' | 'no-match' | 'disabled'

  /** For each level searched, the labels of its items, joined with ' | '. */
  readonly labelsSeen: ReadonlyArray<string>
}

/**
 * One-shot patch of Menu.prototype.popup in the main process (test code only):
 * the next popup clicks the item reached through `labels` (exact label, or
 * starts-with for the last one) and restores the original popup. With no
 * match, or a disabled item (a user could not click it), it calls the popup's
 * callback, as a dismissed menu does. See contextMenuChoice for the outcome.
 */
export async function chooseNextContextMenuItem(
  app: ElectronApplication,
  labels: ReadonlyArray<string>
): Promise<void> {
  await app.evaluate(({ Menu }, path) => {
    const state = globalThis as unknown as {
      promaxOriginalPopup?: typeof Menu.prototype.popup
      promaxContextMenuChoice?: unknown
    }
    const prototype = Menu.prototype
    // A patch whose menu never popped up is replaced, not stacked.
    const original = state.promaxOriginalPopup ?? prototype.popup
    state.promaxOriginalPopup = original
    state.promaxContextMenuChoice = { outcome: 'pending', labelsSeen: [] }

    prototype.popup = function (
      this: Electron.Menu,
      options?: Electron.PopupOptions
    ) {
      prototype.popup = original
      delete state.promaxOriginalPopup

      const labelsSeen = new Array<string>()
      let items: ReadonlyArray<Electron.MenuItem> = this.items
      let item: Electron.MenuItem | undefined
      for (const [index, label] of path.entries()) {
        labelsSeen.push(items.map(i => i.label).join(' | '))
        const isLast = index === path.length - 1
        item = items.find(i =>
          isLast ? i.label.startsWith(label) : i.label === label
        )
        if (item === undefined) {
          break
        }
        items = item.submenu?.items ?? []
      }

      if (item === undefined || !item.enabled) {
        state.promaxContextMenuChoice = {
          outcome: item === undefined ? 'no-match' : 'disabled',
          labelsSeen,
        }
        options?.callback?.()
        return
      }

      state.promaxContextMenuChoice = { outcome: 'clicked', labelsSeen }
      const window = options?.window as Electron.BrowserWindow | undefined
      item.click({}, window, window?.webContents)
    }
  }, labels)
}

/**
 * The outcome of the last chooseNextContextMenuItem. A patch still waiting for
 * its menu is removed when `restorePending` is set.
 */
export async function contextMenuChoice(
  app: ElectronApplication,
  restorePending: boolean = false
): Promise<IContextMenuChoice> {
  return app.evaluate(({ Menu }, restore) => {
    const state = globalThis as unknown as {
      promaxOriginalPopup?: typeof Menu.prototype.popup
      promaxContextMenuChoice?: IContextMenuChoice
    }
    if (restore && state.promaxOriginalPopup !== undefined) {
      Menu.prototype.popup = state.promaxOriginalPopup
      delete state.promaxOriginalPopup
    }
    return (
      state.promaxContextMenuChoice ?? {
        outcome: 'pending' as const,
        labelsSeen: [],
      }
    )
  }, restorePending)
}

/** The `data-repository-name` of each `.workspace-tab`, in DOM order. */
export async function tabNames(page: Page): Promise<ReadonlyArray<string>> {
  return page
    .locator('.workspace-tab[data-repository-name]')
    .evaluateAll(tabs =>
      tabs.map(tab => tab.getAttribute('data-repository-name') ?? '')
    )
}

/**
 * app.evaluate(({ app }, argv) => app.emit('second-instance', {}, argv,
 * process.cwd()), ['electron', ...args]): the app's real handler, without
 * starting a second process.
 */
export async function emitSecondInstance(
  app: ElectronApplication,
  args: ReadonlyArray<string>
): Promise<void> {
  await app.evaluate(
    ({ app: electronApp }, argv) => {
      electronApp.emit('second-instance', {}, argv, process.cwd())
    },
    ['electron', ...args]
  )
}

/** The Local Storage keys that start with 'promax.workspace.', sorted. */
export async function workspaceKeys(
  page: Page
): Promise<ReadonlyArray<string>> {
  return page.evaluate(
    prefix =>
      Object.keys(localStorage)
        .filter(key => key.startsWith(prefix))
        .sort(),
    WorkspaceStorageKeyPrefix
  )
}

/**
 * Focuses the page's window from the main process, and returns the slot of the
 * window that has the focus afterwards (see focusedWindowSlot).
 */
export async function focusWindow(
  app: ElectronApplication,
  page: Page
): Promise<number | null> {
  const window = await app.browserWindow(page)
  await window.evaluate(w => w.focus())
  return focusedWindowSlot(app)
}

/**
 * The slot of the window that has the focus, or null when none has (macOS may
 * not let an app in the background take the focus).
 */
export async function focusedWindowSlot(
  app: ElectronApplication
): Promise<number | null> {
  return app.evaluate(({ BrowserWindow }) => {
    const focused = BrowserWindow.getFocusedWindow()
    if (focused === null) {
      return null
    }
    const match = /(?:^#|&)ws=(\d{1,2})(?:&|$)/.exec(
      new URL(focused.webContents.getURL()).hash
    )
    return match === null ? null : Number(match[1])
  })
}

/** One 'shared-state-changed' message the main process sent to a window. */
export interface ISharedStateSend {
  readonly slot: number
  readonly kind: unknown
  /** Date.now() in the main process when it was sent. */
  readonly at: number
}

/**
 * Starts recording the 'shared-state-changed' messages sent to every open
 * window, by wrapping each window's webContents.send in the main process (test
 * code only). Undo with stopRecordingSharedStateSends.
 */
export async function startRecordingSharedStateSends(
  app: ElectronApplication
): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => {
    const state = globalThis as unknown as {
      promaxSharedStateSends?: Array<ISharedStateSend>
      promaxRestoreSends?: Array<() => void>
    }
    if (state.promaxRestoreSends !== undefined) {
      throw new Error('Already recording shared-state-changed messages')
    }

    const sends = new Array<ISharedStateSend>()
    const restores = new Array<() => void>()
    state.promaxSharedStateSends = sends
    state.promaxRestoreSends = restores

    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed()) {
        continue
      }
      const contents = window.webContents
      const match = /(?:^#|&)ws=(\d{1,2})(?:&|$)/.exec(
        new URL(contents.getURL()).hash
      )
      const slot = match === null ? -1 : Number(match[1])
      const hadOwnSend = Object.prototype.hasOwnProperty.call(contents, 'send')
      const original = contents.send

      contents.send = function (
        this: Electron.WebContents,
        channel: string,
        ...args: Array<any>
      ) {
        if (channel === 'shared-state-changed') {
          sends.push({ slot, kind: args[0], at: Date.now() })
        }
        return original.call(this, channel, ...args)
      }

      restores.push(() => {
        if (hadOwnSend) {
          contents.send = original
        } else {
          delete (contents as { send?: unknown }).send
        }
      })
    }
  })
}

/** The messages recorded since startRecordingSharedStateSends, oldest first. */
export async function sharedStateSends(
  app: ElectronApplication
): Promise<ReadonlyArray<ISharedStateSend>> {
  return app.evaluate(() => {
    const state = globalThis as unknown as {
      promaxSharedStateSends?: Array<ISharedStateSend>
    }
    return [...(state.promaxSharedStateSends ?? [])]
  })
}

/** Puts every wrapped webContents.send back. */
export async function stopRecordingSharedStateSends(
  app: ElectronApplication
): Promise<void> {
  await app.evaluate(() => {
    const state = globalThis as unknown as {
      promaxSharedStateSends?: Array<ISharedStateSend>
      promaxRestoreSends?: Array<() => void>
    }
    for (const restore of state.promaxRestoreSends ?? []) {
      restore()
    }
    delete state.promaxRestoreSends
    delete state.promaxSharedStateSends
  })
}
