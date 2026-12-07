import './enforce-isolation'
import '../lib/logging/main/install'

import {
  app,
  Menu,
  BrowserWindow,
  clipboard,
  dialog,
  shell,
  session,
  systemPreferences,
  nativeTheme,
  screen,
  WebContents,
} from 'electron'
import * as Fs from 'fs'
import * as Path from 'path'

import { AppWindow } from './app-window'
import { buildDefaultMenu, getAllMenuItems } from './menu'
import { shellNeedsPatching, updateEnvironmentForProcess } from '../lib/shell'
import { parseAppURL } from '../lib/parse-app-url'
import { AllProtocols, shouldRegisterProtocols } from '../lib/pro-max/protocols'
import { withProductToken } from '../lib/pro-max/user-agent'
import { fatalError } from '../lib/fatal-error'

import { log as writeLog } from './log'
import { UNSAFE_openDirectory } from './shell'
import { reportError } from './exception-reporting'
import {
  enableSourceMaps,
  withSourceMappedStack,
} from '../lib/source-map-support'
import { now } from './now'
import { showUncaughtException } from './show-uncaught-exception'
import { buildContextMenu } from './menu/build-context-menu'
import { OrderedWebRequest } from './ordered-webrequest'
import { installAuthenticatedImageFilter } from './authenticated-image-filter'
import { createAuthenticatedImageTokenResolver } from './authenticated-image-token-resolver'
import { createTabMoveCoordinator } from './tab-move-coordinator'
import { installAliveOriginFilter } from './alive-origin-filter'
import { installSameOriginFilter } from './same-origin-filter'
import * as ipcMain from './ipc-main'
import * as ipcWebContents from './ipc-webcontents'
import { getArchitecture } from '../lib/get-architecture'
import { buildSpellCheckMenu } from './menu/build-spell-check-menu'
import { getMainGUID, saveGUIDFile } from '../lib/get-main-guid'
import {
  readMainProcessConfig,
  updateMainProcessConfig,
} from '../lib/main-process-config'
import {
  getNotificationsPermission,
  requestNotificationsPermission,
  showNotification,
} from 'desktop-notifications'
import {
  initializeDesktopNotifications,
  terminateDesktopNotifications,
  associateNotificationWithWindow,
} from './notifications'
import parseCommandLineArgs from 'minimist'
import { CLIAction } from '../lib/cli-action'
import { MaxWorkspaceSlot } from '../lib/workspace/window-slot'
import { isSharedStateKind } from '../lib/workspace/shared-state-sync'
import {
  parseWindowWorkspaceSummary,
  pickWindowForRepositoryPath,
} from '../lib/workspace/window-routing'
import {
  emptyWindowSession,
  IWindowSession,
  planWindowRestore,
  withFocusedSlot,
  withWindowClosed,
  withWindowOpened,
} from '../lib/workspace/window-session'
import { IRect, placeNewWindow } from '../lib/workspace/window-placement'
import { TabDropTarget, tabDropTarget } from '../lib/workspace/tab-move'
import {
  ICreateWindowOptions,
  nextWindowSlot,
  restoreWindows,
} from './window-restore'
import { readWindowSession, writeWindowSession } from './window-session-file'
import {
  freezeWindowSession,
  isWindowSessionFrozen,
  unfreezeWindowSession,
} from './window-session-freeze'
import {
  acknowledgeImportStateResetDone,
  importRepositoriesAtStartup,
  isImportStateResetPending,
} from './profile-import-glue'

app.setAppLogsPath()
enableSourceMaps()

// On Linux, enterprise/self-signed root CAs installed system-wide aren't honored
// and trigger the "Untrusted server" dialog. Make Chromium also consult the system trust
// store, aligning it with Git (expands the trust set, doesn't replace it).
if (__LINUX__) {
  app.commandLine.appendSwitch('use-system-ca')
}

// Every request names this app, in line with getUserAgent() in lib/http.ts.
// Electron's default token comes from the app name, so it is
// `GitHubDesktopProMax-dev` in a development build and missing altogether when
// the app runs unpackaged (as the first isolated launch showed); set it.
app.userAgentFallback = withProductToken(app.userAgentFallback, __APP_VERSION__)

const windows = new Map<number, AppWindow>()
let lastFocusedWindowId: number | null = null

/**
 * The ids of the windows that have had the focus, the most recently focused
 * first: 'browser-window-focus' moves an id to the front and a closed window's
 * id is removed. A window that never had the focus is not in it (see
 * windowsByFocus).
 */
const focusOrder = new Array<number>()

// The slots of the open windows, saved for the next launch to open again (see
// window-session.ts). Declared before anything can call handleUncaughtException.
let windowSession: IWindowSession = emptyWindowSession

/** Slots of the last session whose windows are not created yet (see restoreWindows). */
const reservedSlots = new Set<number>()

/**
 * Saves the window session, unless it is frozen (see window-session-freeze.ts:
 * set by before-quit, handleUncaughtException, restart-app and the import's
 * relaunch; cleared by cancel-quitting) or nothing changed.
 */
function saveWindowSession(next: IWindowSession): void {
  if (isWindowSessionFrozen() || next === windowSession) {
    return
  }
  windowSession = next
  writeWindowSession(app.getPath('userData'), next)
}

/** Saves which window had the focus last, for the next launch to focus it. */
function saveFocusedWindowSlot(): void {
  const focusedWindow =
    lastFocusedWindowId === null ? undefined : windows.get(lastFocusedWindowId)
  saveWindowSession(
    withFocusedSlot(windowSession, focusedWindow?.workspaceSlot ?? null)
  )
}

const launchTime = now()

let preventQuit = false
let readyTime: number | null = null

type OnDidLoadFn = (window: AppWindow) => void
const pendingOnDidLoadFns = new Array<OnDidLoadFn>()

function handleUncaughtException(error: Error) {
  preventQuit = true

  // The windows are destroyed below, not closed by the user: the next launch
  // opens them all again.
  freezeWindowSession()

  // If we haven't got a window we'll assume it's because
  // we've just launched and haven't created it yet.
  // It could also be because we're encountering an unhandled
  // exception on shutdown but that's less likely and since
  // this only affects the presentation of the crash dialog
  // it's a safe assumption to make.
  const isLaunchError = windows.size === 0

  for (const window of windows.values()) {
    window.destroy()
  }
  windows.clear()

  showUncaughtException(isLaunchError, error)
}

/**
 * Calculates the number of seconds the app has been running
 */
function getUptimeInSeconds() {
  return (now() - launchTime) / 1000
}

function getExtraErrorContext(): Record<string, string> {
  return {
    uptime: getUptimeInSeconds().toFixed(3),
    time: new Date().toString(),
  }
}

/** Extra argument for the protocol launcher on Windows */
const protocolLauncherArg = '--protocol-launcher'

// The only URL schemes this app registers, for development and production
// builds alike. They differ from GitHub Desktop's own so both apps can be
// installed side by side; never register (or unregister) any other scheme.
const possibleProtocols = new Set<string>(AllProtocols)

// On Windows, in order to get notifications properly working for dev builds,
// we'll want to set the right App User Model ID from production builds.
if (__WIN32__ && __DEV__) {
  app.setAppUserModelId('com.squirrel.GitHubDesktopProMax.GitHubDesktopProMax')
}

app.on('window-all-closed', () => {
  // If we don't subscribe to this event and all windows are closed, the default
  // behavior is to quit the app. We don't want that though, we control that
  // behavior through the window onClose event such that on macOS we only
  // hide the main window when a user attempts to close it.
  //
  // If we don't subscribe to this and change the default behavior we break
  // the crash process window which is shown after the main window is closed.
})

process.on('uncaughtException', (error: Error) => {
  error = withSourceMappedStack(error)
  reportError(error, getExtraErrorContext())
  handleUncaughtException(error)
})

handleCommandLineArguments(process.argv)

initializeDesktopNotifications()
app.on('before-quit', () => terminateDesktopNotifications())

function getAppWindows() {
  return [...windows.values()]
}

function getAppWindowFromBrowserWindow(
  browserWindow: BrowserWindow | null | undefined
) {
  return browserWindow ? windows.get(browserWindow.id) ?? null : null
}

function getAppWindowFromWebContents(webContents: WebContents) {
  return getAppWindowFromBrowserWindow(
    BrowserWindow.fromWebContents(webContents) ?? null
  )
}

function getTargetWindow() {
  const focusedWindow = BrowserWindow.getFocusedWindow()
  const focusedAppWindow = getAppWindowFromBrowserWindow(focusedWindow)

  if (focusedAppWindow !== null) {
    return focusedAppWindow
  }

  return getAppWindows().at(0) ?? null
}

function normalizeRepositoryPath(path: string) {
  // Strip trailing separator
  const normalized = Path.normalize(path).replace(/[\\/]+$/, '')
  // Windows paths are case-insensitive
  return __WIN32__ ? normalized.toLowerCase() : normalized
}

/**
 * The loaded windows that are not destroyed: those that have had the focus
 * first, the most recently focused first, then the others in creation order.
 */
function windowsByFocus(): ReadonlyArray<AppWindow> {
  const loaded = getAppWindows().filter(w => !w.isDestroyed() && w.isLoaded)

  const focused = new Array<AppWindow>()
  for (const id of focusOrder) {
    const window = loaded.find(w => w.id === id)
    if (window !== undefined) {
      focused.push(window)
    }
  }

  return [...focused, ...loaded.filter(w => !focusOrder.includes(w.id))]
}

/**
 * The window that has the repository at (or containing) the path: as its
 * focused repository, or else in a tab. The most recently focused window wins
 * a tie (see pickWindowForRepositoryPath). Null when none has it, then the
 * caller falls back to getLoadedTargetWindow().
 */
function findWindowForRepositoryPath(rawTargetPath: string): AppWindow | null {
  const windowId = pickWindowForRepositoryPath(
    windowsByFocus().map(window => ({
      windowId: window.id,
      activePath: window.selectedRepositoryPath,
      tabPaths: window.workspaceSummary.tabRepositoryPaths,
    })),
    rawTargetPath,
    normalizeRepositoryPath,
    Path.sep
  )

  return windowId === null ? null : windows.get(windowId) ?? null
}

/** Tells a loaded window how many windows are open. */
function sendWindowCount(window: AppWindow): void {
  if (window.isLoaded && !window.isDestroyed()) {
    ipcWebContents.send(
      window.webContents,
      'window-count-changed',
      windows.size
    )
  }
}

/**
 * Tells every loaded window how many windows are open. Called when a window has
 * loaded and when one has closed (which has left `windows` by then).
 */
function broadcastWindowCount(): void {
  for (const window of getAppWindows()) {
    sendWindowCount(window)
  }
}

function getLoadedTargetWindow() {
  const targetWindow = getTargetWindow()

  if (targetWindow !== null && targetWindow.isLoaded) {
    return targetWindow
  }

  return getAppWindows().find(window => window.isLoaded) ?? null
}

function shouldHandleMenuUpdate(webContents: WebContents) {
  const sourceWindow = getAppWindowFromWebContents(webContents)
  if (sourceWindow === null) {
    return false
  }

  const ownerWindowId = getMenuOwnerWindowId()
  return ownerWindowId === sourceWindow.id
}

function getMenuOwnerWindowId(): number | null {
  const windowIds = [...windows.keys()]
  const focusedWindowId = BrowserWindow.getFocusedWindow()?.id ?? null
  for (const id of [focusedWindowId, lastFocusedWindowId]) {
    if (id !== null && windowIds.includes(id)) {
      return id
    }
  }
  return windowIds.at(0) ?? null
}

app.on('browser-window-focus', (_, browserWindow) => {
  if (windows.has(browserWindow.id)) {
    lastFocusedWindowId = browserWindow.id

    // This window is now the most recently focused.
    const index = focusOrder.indexOf(browserWindow.id)
    if (index !== -1) {
      focusOrder.splice(index, 1)
    }
    focusOrder.unshift(browserWindow.id)
  }
})

// A quit closes every window, which must not be saved as the user closing
// them: record which one had the focus, then freeze the session.
app.on('before-quit', () => {
  saveFocusedWindowSlot()
  freezeWindowSession()
})

function sendAppMenuToAllWindows() {
  for (const window of getAppWindows()) {
    window.sendAppMenu()
  }
}

function handleAppURL(url: string) {
  log.info('Processing protocol url')
  const action = parseAppURL(url)
  onDidLoad(window => {
    // This manual focus call _shouldn't_ be necessary, but is for Chrome on
    // macOS. See https://github.com/desktop/desktop/issues/973.
    window.focus()
    if (action.name === 'oauth') {
      broadcastOAuthAction(action)
    } else {
      window.sendURLAction(action)
    }
  })
}

function broadcastOAuthAction(action: ReturnType<typeof parseAppURL>) {
  // Broadcasting the OAuth callback is required since we now support multiple windows,
  // and any of them could be the one that initiated the OAuth flow. It's simpler to just
  // broadcast the callback and let the renderer decide if it's relevant to it or not.
  for (const window of getAppWindows()) {
    window.sendURLAction(action)
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
const isDuplicateInstance = !gotSingleInstanceLock

// The one-time, restricted import of the repository list from GitHub Desktop.
// It must run before any window opens the database, and never in a duplicate
// instance, whose database may be in use by the instance that owns the lock.
if (!isDuplicateInstance) {
  importRepositoriesAtStartup()
}

app.on('second-instance', async (event, args, workingDirectory) => {
  const handledAction = await handleCommandLineArguments(args)
  if (handledAction) {
    return
  }
  const mainWindow = getTargetWindow()
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    }

    if (!mainWindow.isVisible()) {
      mainWindow.show()
    }

    mainWindow.focus()
  }
})

if (isDuplicateInstance) {
  app.quit()
}

if (shellNeedsPatching(process)) {
  updateEnvironmentForProcess()
}

app.on('will-finish-launching', () => {
  // macOS only
  app.on('open-url', (event, url) => {
    event.preventDefault()
    handleAppURL(url)
  })
})

if (__DARWIN__) {
  app.on('open-file', async (event, path) => {
    event.preventDefault()

    log.info(`[main] a path to ${path} was triggered`)

    Fs.stat(path, (err, stats) => {
      if (err) {
        log.error(`Unable to open path '${path}' in Desktop`, err)
        return
      }

      if (stats.isFile()) {
        log.warn(
          `A file at ${path} was dropped onto Desktop, but it can only handle folders. Ignoring this action.`
        )
        return
      }

      // Yeah this isn't technically a CLI action we use it here to indicate
      // that it's more trusted than a URL action.
      handleCLIAction({ kind: 'open-repository', path })
    })
  })
}

async function handleCommandLineArguments(argv: string[]): Promise<boolean> {
  const args = parseCommandLineArgs(argv, {
    boolean: ['protocol-launcher', 'cli-new-window'],
  })

  // Desktop registers it's protocol handler callback on Windows as
  // `[executable path] --protocol-launcher "%1"`. Note that extra command
  // line arguments might be added by Chromium
  // (https://electronjs.org/docs/api/app#event-second-instance).
  const isWindowsProtocolLaunch =
    __WIN32__ && args['protocol-launcher'] === true

  // On Linux the protocol handler is registered through a .desktop file
  // (`Exec=... %u`), so the URL is passed as a plain argument without
  // --protocol-launcher. macOS receives URLs through the `open-url` event
  // instead, which Electron doesn't emit on Linux.
  const prefixes = Array.from(possibleProtocols, p => `${p}://`)
  const isLinuxProtocolLaunch =
    __LINUX__ && argv.some(arg => prefixes.some(p => arg.startsWith(p)))

  if (isWindowsProtocolLaunch || isLinuxProtocolLaunch) {
    // On Windows we'll end up getting called with something like
    // `--protocol-launcher --allow-file-access-from-files x-github-desktop-pro-max-client://..`
    // which minimist naturally interprets as
    // `--allow-file-access-from-files=x:/github-desktop-pro-max-client`. This is due to
    // Chromium's hot take on parsing command line arguments, see:
    // https://github.com/electron/electron/issues/20322#issuecomment-534137321
    // So while we could add '--allow-file...' as a boolean we can't know for
    // sure that Chromium won't add more switches later on which is why we have
    // to resort to looking through all arguments looking for something that
    // appears to be an app url.
    const matchingUrl = argv.find(arg => {
      if (prefixes.some(p => arg.startsWith(p))) {
        try {
          new URL(arg)
          return true
        } catch {
          log.error(`Unable to parse argument as URL: ${arg}`)
        }
      }
      return false
    })

    if (matchingUrl) {
      handleAppURL(matchingUrl)
      return true
    } else if (__WIN32__) {
      log.error(`Encountered --protocol-launcher without app url`)
      return false
    }
    // If --protocol-launcher is present we always want to bail and not
    // risk a smuggled cli switch
  }

  const forceNewWindow = args['cli-new-window'] === true

  if (typeof args['cli-open'] === 'string') {
    handleCLIAction(
      { kind: 'open-repository', path: args['cli-open'] },
      forceNewWindow
    )
    return true
  } else if (typeof args['cli-clone'] === 'string') {
    handleCLIAction(
      {
        kind: 'clone-url',
        url: args['cli-clone'],
        branch:
          typeof args['cli-branch'] === 'string'
            ? args['cli-branch']
            : undefined,
      },
      forceNewWindow
    )
    return true
  }

  return false
}

function handleCLIAction(action: CLIAction, forceNewWindow = false) {
  // Before the app is ready we can't create windows, but we don't need to
  // either: the window created by the app's normal startup path picks the
  // action up from the pending queue, so creating another one here would just
  // leave a redundant blank window behind.
  if (forceNewWindow && app.isReady()) {
    createWindow({ mode: 'empty' }, window => {
      window.focus()
      window.sendCLIAction(action)
    })
    return
  }

  if (action.kind === 'open-repository') {
    const existingWindow = findWindowForRepositoryPath(action.path)
    if (existingWindow !== null) {
      existingWindow.revealAndFocus()
      existingWindow.sendCLIAction(action)
      return
    }
  }

  onDidLoad(window => {
    // This manual focus call _shouldn't_ be necessary, but is for Chrome on
    // macOS. See https://github.com/desktop/desktop/issues/973.
    window.focus()
    window.sendCLIAction(action)
  })
}

/**
 * Wrapper around app.setAsDefaultProtocolClient that adds our
 * custom prefix command line switches on Windows.
 */
function setAsDefaultProtocolClient(protocol: string) {
  if (__WIN32__) {
    app.setAsDefaultProtocolClient(protocol, process.execPath, [
      protocolLauncherArg,
    ])
  } else {
    app.setAsDefaultProtocolClient(protocol)
  }
}

if (process.env.GITHUB_DESKTOP_DISABLE_HARDWARE_ACCELERATION) {
  log.info(
    `GITHUB_DESKTOP_DISABLE_HARDWARE_ACCELERATION environment variable set, disabling hardware acceleration`
  )
  app.disableHardwareAcceleration()
}

app.on('ready', () => {
  if (isDuplicateInstance) {
    return
  }

  readyTime = now() - launchTime

  if (
    shouldRegisterProtocols({
      hasUserDataDirSwitch: app.commandLine.hasSwitch('user-data-dir'),
    })
  ) {
    possibleProtocols.forEach(protocol => setAsDefaultProtocolClient(protocol))
  } else {
    log.info('Not registering the URL schemes in a --user-data-dir launch')
  }

  // Open the windows of the last session: the launch window now, the others
  // once it has loaded. The plan is saved first, so that a crash before they
  // have all opened still leaves them in the session.
  // Not `session`: that is Electron's, used below.
  const lastSession = readWindowSession(app.getPath('userData'))
  const plan = planWindowRestore(lastSession, {
    importPending: isImportStateResetPending(),
  })
  saveWindowSession({ openSlots: plan.slots, focusedSlot: null })
  restoreWindows(plan, { createWindow: o => createWindow(o), reservedSlots })

  const orderedWebRequest = new OrderedWebRequest(
    session.defaultSession.webRequest
  )

  // Ensures auth-related headers won't traverse http redirects to hosts
  // on different origins than the originating request.
  installSameOriginFilter(orderedWebRequest)

  // Ensures Alive websocket sessions are initiated with an acceptable Origin
  installAliveOriginFilter(orderedWebRequest)

  // Adds an authorization header for requests of avatars on GHES and private
  // repo assets
  // Every window has its own account store; let the oldest one resolve tokens.
  const imageTokenResolver = createAuthenticatedImageTokenResolver(
    () => getAppWindows().at(0)?.webContents
  )
  const updateAccounts = installAuthenticatedImageFilter(
    orderedWebRequest,
    imageTokenResolver.resolveToken
  )

  Menu.setApplicationMenu(
    buildDefaultMenu({
      selectedShell: null,
      selectedExternalEditor: null,
      askForConfirmationOnRepositoryRemoval: false,
      askForConfirmationOnForcePush: false,
      gitHubRepositoryType: null,
      gitHubRepositoryEndpoint: null,
    })
  )

  ipcMain.on('update-accounts', (event, accounts) => {
    if (getAppWindowFromWebContents(event.sender) === null) {
      return
    }
    imageTokenResolver.updateAccounts(accounts)
    updateAccounts(accounts)
  })
  ipcMain.on('resolved-image-token', (event, requestId, token) => {
    imageTokenResolver.acceptResponse(event.sender, requestId, token)
  })

  // A window changed shared state: tell every other window which kind it was
  // (never the data), so that it reads the database again.
  ipcMain.on('notify-shared-state-changed', (event, kind) => {
    const sender = getAppWindowFromWebContents(event.sender)
    // The kind comes from a renderer: pass on nothing but a known one.
    if (sender === null || !isSharedStateKind(kind)) {
      return
    }

    for (const window of getAppWindows()) {
      if (window.id !== sender.id && !window.webContents.isDestroyed()) {
        ipcWebContents.send(window.webContents, 'shared-state-changed', kind)
      }
    }
  })

  ipcMain.on('update-preferred-app-menu-item-labels', (event, labels) => {
    if (!shouldHandleMenuUpdate(event.sender)) {
      return
    }

    // The current application menu is mutable and we frequently
    // change whether particular items are enabled or not through
    // the update-menu-state IPC event. This menu that we're creating
    // now will have all the items enabled so we need to merge the
    // current state with the new in order to not get a temporary
    // race conditions where menu items which shouldn't be enabled
    // are.
    const newMenu = buildDefaultMenu(labels)

    const currentMenu = Menu.getApplicationMenu()

    // This shouldn't happen but whenever one says that it does
    // so here's the escape hatch when we can't merge the current
    // menu with the new one; we just use the new one.
    if (currentMenu === null) {
      // https://github.com/electron/electron/issues/2717
      Menu.setApplicationMenu(newMenu)
      sendAppMenuToAllWindows()

      return
    }

    // It's possible that after rebuilding the menu we'll end up
    // with the exact same structural menu as we had before so we
    // keep track of whether anything has actually changed in order
    // to avoid updating the global menu and telling the renderer
    // about it.
    let menuHasChanged = false

    for (const newItem of getAllMenuItems(newMenu)) {
      // Our menu items always have ids and Electron.MenuItem takes on whatever
      // properties was defined on the MenuItemOptions template used to create it
      // but doesn't surface those in the type declaration.
      const id = (newItem as any).id

      if (!id) {
        continue
      }

      const currentItem = currentMenu.getMenuItemById(id)

      // Unfortunately the type information for getMenuItemById
      // doesn't specify if it'll return null or undefined when
      // the item doesn't exist so we'll do a falsy check here.
      if (!currentItem) {
        menuHasChanged = true
      } else {
        if (currentItem.label !== newItem.label) {
          menuHasChanged = true
        }

        // Copy the enabled property from the existing menu
        // item since it'll be the most recent reflection of
        // what the renderer wants.
        if (currentItem.enabled !== newItem.enabled) {
          newItem.enabled = currentItem.enabled
          menuHasChanged = true
        }
      }
    }

    if (menuHasChanged) {
      // https://github.com/electron/electron/issues/2717
      Menu.setApplicationMenu(newMenu)
      sendAppMenuToAllWindows()
    }
  })

  /**
   * An event sent by the renderer asking that the menu item with the given id
   * is executed (ie clicked).
   */
  ipcMain.on('execute-menu-item-by-id', (event, id) => {
    const currentMenu = Menu.getApplicationMenu()

    if (currentMenu === null) {
      return
    }

    const menuItem = currentMenu.getMenuItemById(id)
    if (menuItem) {
      const window = BrowserWindow.fromWebContents(event.sender) || undefined
      const fakeEvent = { preventDefault: () => {}, sender: event.sender }
      menuItem.click(fakeEvent, window, event.sender)
    }
  })

  ipcMain.on('update-menu-state', (event, items) => {
    if (!shouldHandleMenuUpdate(event.sender)) {
      return
    }

    let sendMenuChangedEvent = false

    const currentMenu = Menu.getApplicationMenu()

    if (currentMenu === null) {
      log.debug(`unable to get current menu, bailing out...`)
      return
    }

    for (const item of items) {
      const { id, state } = item

      const menuItem = currentMenu.getMenuItemById(id)

      if (menuItem) {
        // Only send the updated app menu when the state actually changes
        // or we might end up introducing a never ending loop between
        // the renderer and the main process
        if (state.enabled !== undefined && menuItem.enabled !== state.enabled) {
          menuItem.enabled = state.enabled
          sendMenuChangedEvent = true
        }
      } else {
        fatalError(`Unknown menu id: ${id}`)
      }
    }

    if (sendMenuChangedEvent) {
      Menu.setApplicationMenu(currentMenu)
      sendAppMenuToAllWindows()
    }
  })

  /**
   * Handle the action to show a contextual menu.
   *
   * It responds an array of indices that maps to the path to reach
   * the menu (or submenu) item that was clicked or null if the menu was closed
   * without clicking on any item or the item click was handled by the main
   * process as opposed to the renderer.
   */
  ipcMain.handle('show-contextual-menu', (event, items, addSpellCheckMenu) => {
    return new Promise(async resolve => {
      const window = BrowserWindow.fromWebContents(event.sender) || undefined

      const spellCheckMenuItems = addSpellCheckMenu
        ? await buildSpellCheckMenu(window)
        : undefined

      const menu = buildContextMenu(
        items,
        indices => resolve(indices),
        spellCheckMenuItems
      )

      menu.popup({ window, callback: () => resolve(null) })
    })
  })

  ipcMain.handle('write-clipboard-text', async (_, text) =>
    clipboard.writeText(text)
  )

  ipcMain.on('restart-app', () => {
    // app.exit() closes the windows without before-quit: record the focus
    // and keep them in the session, so that the relaunch opens them again.
    saveFocusedWindowSlot()
    freezeWindowSession()
    app.relaunch()
    app.exit()
  })

  ipcMain.on('quit-app', () => app.quit())

  ipcMain.on('open-repository-in-new-window', (_, path: string) => {
    createWindow({ mode: 'empty' }, window => {
      window.sendCLIAction({
        kind: 'open-repository',
        path,
        persistSelection: false,
      })
    })
  })

  ipcMain.on('set-window-title', (event, title: string) =>
    getAppWindowFromWebContents(event.sender)?.setTitle(title)
  )

  ipcMain.on('set-window-selected-repository', (event, path: string | null) =>
    getAppWindowFromWebContents(event.sender)?.setSelectedRepositoryPath(path)
  )

  // The tabs of a window, for routing `open-repository` actions and for the
  // "Move to Window" menu of the other windows.
  ipcMain.on('set-window-workspace-summary', (event, summary) => {
    // The summary comes from a renderer: store nothing but a well-formed one.
    const parsed = parseWindowWorkspaceSummary(summary)
    if (parsed === null) {
      log.warn('Ignored a malformed window workspace summary')
      return
    }

    getAppWindowFromWebContents(event.sender)?.setWorkspaceSummary(parsed)
  })

  // The other loaded, visible windows, by ascending slot.
  ipcMain.handle('get-move-tab-targets', async event => {
    const askingWindow = getAppWindowFromWebContents(event.sender)
    if (askingWindow === null) {
      return []
    }

    return windowsByFocus()
      .filter(
        // A minimized window is still open and can take a tab.
        w => w.id !== askingWindow.id && (w.isVisible() || w.isMinimized())
      )
      .map(w => ({
        windowId: w.id,
        slot: w.workspaceSlot,
        activeRepositoryName: w.workspaceSummary.activeRepositoryName,
        tabCount: w.workspaceSummary.tabRepositoryPaths.length,
      }))
      .sort((a, b) => a.slot - b.slot)
  })

  // Where the drag of a tab that has just ended was released, from the cursor:
  // a dragend carries no usable position once the drag leaves the window. The
  // window may have closed while the drag ended, and nothing here may reject
  // into the renderer: 'source' asks for no move.
  ipcMain.handle('resolve-tab-drop', async (event): Promise<TabDropTarget> => {
    try {
      const source = getAppWindowFromWebContents(event.sender)
      if (source === null || source.isDestroyed()) {
        return { kind: 'source' }
      }

      return tabDropTarget(
        screen.getCursorScreenPoint(),
        source.id,
        windowsByFocus().map(w => ({
          windowId: w.id,
          bounds: w.getBounds(),
          isVisible: w.isVisible() && !w.isMinimized(),
        }))
      )
    } catch (e) {
      log.error('Could not find where a tab was dropped', e)
      return { kind: 'source' }
    }
  })

  // Moving a tab to another window (see tab-move-coordinator.ts): the target
  // takes it first; the source closes its tab only once the target has.
  const tabMoveCoordinator = createTabMoveCoordinator({
    findWindow: id => {
      const window = windows.get(id)
      return window !== undefined && window.isLoaded && !window.isDestroyed()
        ? window
        : null
    },
    openWindow: (source, at, signal) =>
      new Promise(resolve => {
        // With every slot in use createWindow hands back an open window (see
        // reuseWindowAtSlotLimit), maybe the source itself: open none.
        const slot = nextWindowSlot([
          ...getAppWindows().map(w => w.workspaceSlot),
          ...reservedSlots,
        ])
        if (slot === null || signal.aborted) {
          resolve(null)
          return
        }

        const window = createWindow({
          mode: 'empty',
          slot,
          placement: tabWindowPlacement(source, at),
        })
        // The move gave up on the window before it loaded: close it.
        const onAbort = () => {
          if (!window.isDestroyed()) {
            window.closeWindow()
          }
          resolve(null)
        }
        signal.addEventListener('abort', onAbort, { once: true })
        window.onDidLoad(() => {
          signal.removeEventListener('abort', onAbort)
          resolve(window)
        })
        window.onClosed(() => {
          signal.removeEventListener('abort', onAbort)
          resolve(null)
        })
      }),
    closeWindow: w => {
      const window = windows.get(w.id)
      if (window !== undefined && !window.isDestroyed()) {
        window.closeWindow()
      }
    },
    // The user sees where the tab went.
    revealWindow: w => {
      const window = windows.get(w.id)
      if (window !== undefined && !window.isDestroyed()) {
        window.revealAndFocus()
      }
    },
  })

  // The request comes from a renderer: the coordinator checks its shape.
  ipcMain.handle('move-tab-to-window', async (event, request) =>
    getAppWindowFromWebContents(event.sender) === null
      ? 'failed'
      : tabMoveCoordinator.move(event.sender, request)
  )

  ipcMain.on('adopted-tab', (event, requestId, result) =>
    tabMoveCoordinator.acceptAdoptResult(event.sender, requestId, result)
  )

  ipcMain.on('minimize-window', event =>
    getAppWindowFromWebContents(event.sender)?.minimizeWindow()
  )

  ipcMain.on('maximize-window', event =>
    getAppWindowFromWebContents(event.sender)?.maximizeWindow()
  )

  ipcMain.on('unmaximize-window', event =>
    getAppWindowFromWebContents(event.sender)?.unmaximizeWindow()
  )

  ipcMain.on('close-window', event =>
    getAppWindowFromWebContents(event.sender)?.closeWindow()
  )

  ipcMain.on('set-title-bar-overlay-height', (event, height: number) =>
    getAppWindowFromWebContents(event.sender)?.setTitleBarOverlayHeight(height)
  )

  ipcMain.handle(
    'is-window-maximized',
    async event =>
      getAppWindowFromWebContents(event.sender)?.isMaximized() ?? false
  )

  ipcMain.handle('get-apple-action-on-double-click', async () =>
    systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string')
  )

  ipcMain.handle('get-current-window-state', async event =>
    getAppWindowFromWebContents(event.sender)?.getCurrentWindowState()
  )

  ipcMain.handle('get-current-window-zoom-factor', async event =>
    getAppWindowFromWebContents(event.sender)?.getCurrentWindowZoomFactor()
  )

  ipcMain.on('set-window-zoom-factor', (event, zoomFactor: number) =>
    getAppWindowFromWebContents(event.sender)?.setWindowZoomFactor(zoomFactor)
  )

  /**
   * An event sent by the renderer asking for a copy of the current
   * application menu.
   */
  ipcMain.on('get-app-menu', event =>
    getAppWindowFromWebContents(event.sender)?.sendAppMenu()
  )

  ipcMain.on('show-certificate-trust-dialog', (event, certificate, message) => {
    // This API is only implemented for macOS and Windows right now.
    if (__DARWIN__ || __WIN32__) {
      const targetWindow = getAppWindowFromWebContents(event.sender)
      if (targetWindow !== null) {
        targetWindow.showCertificateTrustDialog(certificate, message)
      } else {
        onDidLoad(window => {
          window.showCertificateTrustDialog(certificate, message)
        })
      }
    }
  })

  ipcMain.on('log', (_, level, message) => writeLog(level, message))

  ipcMain.on('uncaught-exception', (_, error) => handleUncaughtException(error))

  ipcMain.on('send-error-report', (_, error, extra, nonFatal) => {
    reportError(error, { ...getExtraErrorContext(), ...extra }, nonFatal)
  })

  ipcMain.handle('open-external', async (_, path: string) => {
    const pathLowerCase = path.toLowerCase()
    if (
      pathLowerCase.startsWith('http://') ||
      pathLowerCase.startsWith('https://')
    ) {
      log.info(`opening in browser: ${path}`)
    }

    try {
      await shell.openExternal(path)
      return true
    } catch (e) {
      log.error(`Call to openExternal failed: '${e}'`)
      return false
    }
  })

  /**
   * An event sent by the renderer asking for the app's architecture
   */
  ipcMain.handle('get-path', async (_, path) => app.getPath(path))

  /**
   * An event sent by the renderer asking for the app's architecture
   */
  ipcMain.handle('get-app-architecture', async () => getArchitecture(app))

  /**
   * An event sent by the renderer asking for the app's path
   */
  ipcMain.handle('get-app-path', async () => app.getAppPath())

  /**
   * An event sent by the renderer asking for the executable path
   */
  ipcMain.handle('get-exec-path', async () => process.execPath)

  /**
   * An event sent by the renderer asking to move the app to the application
   * folder
   */
  ipcMain.handle('move-to-applications-folder', async () => {
    app.moveToApplicationsFolder?.()
  })

  ipcMain.handle('move-to-trash', (_, path) => shell.trashItem(path))
  ipcMain.handle('show-item-in-folder', async (_, path) =>
    shell.showItemInFolder(path)
  )
  ipcMain.handle('confirm-reveal-directory', async event => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options: Electron.MessageBoxOptions = {
      type: 'warning',
      title: 'Reveal Repository in Finder?',
      message: 'This repository might be an application.',
      detail:
        'Opening it directly could run software. You can reveal and select it in Finder without opening it.',
      buttons: ['Reveal in Finder', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }
    const result =
      window === null
        ? await dialog.showMessageBox(options)
        : await dialog.showMessageBox(window, options)

    return result.response === 0
  })

  ipcMain.on('unsafe-open-directory', async (_, path) =>
    UNSAFE_openDirectory(path)
  )

  /** An event sent by the renderer asking to select all of the window's contents */
  ipcMain.on('select-all-window-contents', event =>
    getAppWindowFromWebContents(event.sender)?.selectAllWindowContents()
  )

  /** An event sent by the renderer indicating a modal dialog is opened */
  ipcMain.on('dialog-did-open', event =>
    getAppWindowFromWebContents(event.sender)?.dialogDidOpen()
  )

  /**
   * An event sent by the renderer asking whether the Desktop is in the
   * applications folder
   *
   * Note: This will return null when not running on Darwin
   */
  ipcMain.handle('is-in-application-folder', async () => {
    // Contrary to what the types tell you the `isInApplicationsFolder` will be undefined
    // when not on macOS
    return app.isInApplicationsFolder?.() ?? null
  })

  /**
   * Handle action to resolve proxy
   */
  ipcMain.handle('resolve-proxy', async (_, url: string) => {
    return session.defaultSession.resolveProxy(url)
  })

  /**
   * An event sent by the renderer asking to show the save dialog
   *
   * Returns null if filepath is undefined or if dialog is canceled.
   */
  ipcMain.handle(
    'show-save-dialog',
    async (event, options) =>
      getAppWindowFromWebContents(event.sender)?.showSaveDialog(options) ?? null
  )

  /**
   * An event sent by the renderer asking to show the open dialog
   */
  ipcMain.handle(
    'show-open-dialog',
    async (event, options) =>
      getAppWindowFromWebContents(event.sender)?.showOpenDialog(options) ?? null
  )

  /**
   * An event sent by the renderer asking obtain whether the window is focused
   */
  ipcMain.handle(
    'is-window-focused',
    async event =>
      getAppWindowFromWebContents(event.sender)?.isFocused() ?? false
  )

  /** An event sent by the renderer asking to focus the main window. */
  ipcMain.on('focus-window', event => {
    getAppWindowFromWebContents(event.sender)?.revealAndFocus()
  })

  ipcMain.on('set-native-theme-source', (_, themeName) => {
    nativeTheme.themeSource = themeName
  })

  ipcMain.handle(
    'should-use-dark-colors',
    async () => nativeTheme.shouldUseDarkColors
  )

  ipcMain.handle('get-guid', () => getMainGUID())

  ipcMain.handle('save-guid', (_, guid) => saveGUIDFile(guid))

  ipcMain.handle('get-main-process-config', async () => readMainProcessConfig())

  ipcMain.handle(
    'update-main-process-config',
    async (_, configDiff) => await updateMainProcessConfig(configDiff)
  )

  ipcMain.handle('show-notification', async (event, title, body, userInfo) => {
    const notificationId = await showNotification(title, body, userInfo)
    const sourceWindow = BrowserWindow.fromWebContents(event.sender)

    if (notificationId !== null && sourceWindow !== null) {
      associateNotificationWithWindow(notificationId, sourceWindow)
    }

    return notificationId
  })

  ipcMain.handle('get-notifications-permission', async () =>
    getNotificationsPermission()
  )
  ipcMain.handle('request-notifications-permission', async () =>
    requestNotificationsPermission()
  )

  ipcMain.on('will-quit', event => {
    for (const window of getAppWindows()) {
      window.markWillQuit()
    }
    event.returnValue = true
  })

  ipcMain.on('will-quit-even-if-updating', event => {
    for (const window of getAppWindows()) {
      window.markWillQuitEvenIfUpdating()
    }
    event.returnValue = true
  })

  ipcMain.on('cancel-quitting', event => {
    unfreezeWindowSession()
    for (const window of getAppWindows()) {
      window.cancelQuitting()
    }
    event.returnValue = true
  })

  ipcMain.on('is-import-state-reset-pending', event => {
    event.returnValue = isImportStateResetPending()
  })

  ipcMain.on('acknowledge-import-state-reset', () =>
    acknowledgeImportStateResetDone()
  )
})

app.on('activate', () => {
  if (windows.size === 0) {
    // No keepSlots: no saved workspace is removed.
    createWindow({ mode: 'launch' })
    return
  }

  getTargetWindow()?.show()
})

app.on('web-contents-created', (event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    log.warn(`Prevented new window to: ${url}`)
    return { action: 'deny' }
  })

  // prevent link navigation within our windows
  // see https://www.electronjs.org/docs/tutorial/security#12-disable-or-limit-navigation
  contents.on('will-navigate', (event, url) => {
    event.preventDefault()
    log.warn(`Prevented navigation to: ${url}`)
  })
})

app.on(
  'certificate-error',
  (event, webContents, url, error, certificate, callback) => {
    callback(false)

    onDidLoad(window => {
      window.sendCertificateError(certificate, error, url)
    })
  }
)

function createWindow(
  options: ICreateWindowOptions,
  onWindowDidLoad?: OnDidLoadFn
): AppWindow {
  // Each open window has its own workspace slot: by default the lowest one
  // that no open window uses and no window of the last session still waits for.
  const slot =
    options.slot ??
    nextWindowSlot([
      ...getAppWindows().map(w => w.workspaceSlot),
      ...reservedSlots,
    ])
  if (slot === null) {
    return reuseWindowAtSlotLimit(onWindowDidLoad)
  }

  const window = new AppWindow(
    { slot, mode: options.mode, keepSlots: options.keepSlots ?? null },
    options.placement ?? cascadedPlacement(options)
  )
  windows.set(window.id, window)
  saveWindowSession(withWindowOpened(windowSession, slot))

  if (__DEV__) {
    const {
      default: installExtension,
      REACT_DEVELOPER_TOOLS,
    } = require('electron-devtools-installer')

    const axeDevTools = {
      id: 'lhdoppojpmngadmnindnejefpokejbdd',
    }

    const extensions = [REACT_DEVELOPER_TOOLS, axeDevTools]

    try {
      installExtension(extensions, {
        loadExtensionOptions: { allowFileAccess: true },
      })
      console.log('Added Extensions: "React Developer Tools", "axe DevTools"')
    } catch (e) {
      console.log('An error occurred while loading extensions: ', e)
    }
  }

  window.onClosed(() => {
    windows.delete(window.id)
    const focusIndex = focusOrder.indexOf(window.id)
    if (focusIndex !== -1) {
      focusOrder.splice(focusIndex, 1)
    }
    saveWindowSession(withWindowClosed(windowSession, slot))
    // The closed window is out of `windows` now: the others learn the new count.
    broadcastWindowCount()
    if (!__DARWIN__ && windows.size === 0 && !preventQuit) {
      app.quit()
    }
  })

  window.onDidLoad(() => {
    window.show()
    window.sendLaunchTimingStats({
      mainReadyTime: readyTime!,
      loadTime: window.loadTime!,
      rendererReadyTime: window.rendererReadyTime!,
    })
    // This window and every loaded one learn how many windows are open.
    broadcastWindowCount()

    const fns = pendingOnDidLoadFns.splice(0, pendingOnDidLoadFns.length)
    for (const fn of fns) {
      fn(window)
    }
  })

  if (onWindowDidLoad !== undefined) {
    window.onDidLoad(() => onWindowDidLoad(window))
  }

  // `onDidLoad` fires for the first load only. A renderer that reloads starts
  // over with one window, and would keep that until a window opened or closed:
  // tell this window the count again. The first load is skipped (the window is
  // not loaded yet, and the broadcast above tells it).
  window.webContents.on('did-finish-load', () => sendWindowCount(window))

  window.load()

  return window
}

/**
 * Where an 'empty' window without explicit bounds opens: next to the window it
 * was opened from, inside that window's display. Other windows, and an 'empty'
 * one with no window to open it from, use their slot's saved bounds (null).
 */
function cascadedPlacement(options: ICreateWindowOptions): IRect | null {
  const opener = options.mode === 'empty' ? getTargetWindow() : null
  if (opener === null) {
    return null
  }

  const openerBounds = opener.getBounds()
  return placeNewWindow(
    openerBounds,
    null,
    screen.getDisplayMatching(openerBounds).workArea
  )
}

/**
 * Where the window for a moved tab opens: with its tab strip under the drop
 * point `at` (inside the display nearest to it), or else next to the source
 * window. Undefined when the source window is gone: createWindow then places
 * it next to the focused window.
 */
function tabWindowPlacement(
  source: WebContents,
  at: { readonly x: number; readonly y: number } | null
): IRect | undefined {
  const sourceWindow = getAppWindowFromWebContents(source)
  if (sourceWindow === null || sourceWindow.isDestroyed()) {
    return undefined
  }

  const bounds = sourceWindow.getBounds()
  if (at === null) {
    return placeNewWindow(
      bounds,
      null,
      screen.getDisplayMatching(bounds).workArea
    )
  }

  // Window bounds are whole pixels.
  const point = { x: Math.round(at.x), y: Math.round(at.y) }
  return placeNewWindow(
    bounds,
    point,
    screen.getDisplayNearestPoint(point).workArea
  )
}

/**
 * Every window slot is in use (see nextWindowSlot), so no window can open.
 * Reveals and focuses the window that had the focus last and gives it what was
 * meant for the new window, so that no action is lost.
 */
function reuseWindowAtSlotLimit(onWindowDidLoad?: OnDidLoadFn): AppWindow {
  log.warn(
    `All ${MaxWorkspaceSlot + 1} window slots are in use: not opening a window`
  )

  const window =
    (lastFocusedWindowId === null
      ? undefined
      : windows.get(lastFocusedWindowId)) ?? getTargetWindow()
  if (window === null) {
    // Cannot happen: a launch reserves at most MaxWorkspaceSlot slots, so
    // when every slot is in use at least one window is open.
    throw new Error('Every window slot is in use, but no window is open')
  }

  window.revealAndFocus()
  if (onWindowDidLoad !== undefined) {
    // `did-load` is emitted once, so a window that has loaded runs it now.
    if (window.isLoaded) {
      onWindowDidLoad(window)
    } else {
      window.onDidLoad(() => onWindowDidLoad(window))
    }
  }
  return window
}

/**
 * Register a function to be called once the window has been loaded. If the
 * window has already been loaded, the function will be called immediately.
 */
function onDidLoad(fn: OnDidLoadFn) {
  const loadedWindow = getLoadedTargetWindow()
  if (loadedWindow !== null) {
    fn(loadedWindow)
    return
  }

  pendingOnDidLoadFns.push(fn)
}
