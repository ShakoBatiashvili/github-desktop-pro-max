import { app, dialog, BrowserWindow } from 'electron'
import { assertNever } from '../lib/fatal-error'
import {
  acknowledgeStateReset,
  hasPendingStateReset,
  IImportLogger,
  isDefaultLocationAllowed,
  listRunningProcessNames,
  noticeForStartupOutcome,
  resolveImportSource,
  runStartupImport,
  scheduleImportOnNextLaunch,
  StartupNotice,
} from './profile-import'
import { freezeWindowSession } from './window-session-freeze'

// The Electron-facing half of the GitHub Desktop repository import. All of the
// logic is in profile-import.ts (which is unit tested); this only supplies the
// app paths and launch mode, shows the dialogs and relaunches.

const logger: IImportLogger = {
  info: message => log.info(message),
  warn: message => log.warn(message),
  error: (message, error) =>
    log.error(message, error instanceof Error ? error : undefined),
}

/**
 * The real launch mode. `__RELEASE_CHANNEL__` and `process.env.TEST_ENV` are
 * substituted at build time, so `app.isPackaged` and the command line are the
 * checks that hold at run time.
 */
function allowDefaultLocation(): boolean {
  return isDefaultLocationAllowed({
    releaseChannel: __RELEASE_CHANNEL__,
    isPackaged: app.isPackaged,
    testEnv: process.env.TEST_ENV,
    hasUserDataDirSwitch: app.commandLine.hasSwitch('user-data-dir'),
  })
}

function getImportContext() {
  return {
    userDataDir: app.getPath('userData'),
    appDataDir: app.getPath('appData'),
    env: process.env,
    allowDefaultLocation: allowDefaultLocation(),
    listProcesses: () => listRunningProcessNames(),
  }
}

/**
 * Runs the one-time import at startup. Call it before any window is created,
 * and only from the instance that owns the single-instance lock, so that no
 * window has the repositories database open while it is replaced.
 */
export function importRepositoriesAtStartup(): void {
  try {
    const notice = noticeForStartupOutcome(
      runStartupImport({ ...getImportContext(), logger })
    )

    // Only the packaged production app on the default location, or a request
    // through the menu, or a failure, ever gets here. Don't wait for the
    // message: it must not hold up the windows.
    if (notice !== null) {
      void app
        .whenReady()
        .then(() => dialog.showMessageBox(startupNotices[notice]))
        .catch(e => log.error('Could not show the import notice', e))
    }
  } catch (e) {
    log.error('Importing repositories from GitHub Desktop failed', e)
  }
}

const menuItemTitle = __DARWIN__
  ? 'Import Repositories from GitHub Desktop'
  : 'Import repositories from GitHub Desktop'

const startupNotices: Record<StartupNotice, Electron.MessageBoxOptions> = {
  // The first launch, with GitHub Desktop open. Shown once: the done marker
  // is on disk before this is asked for.
  deferred: {
    type: 'info',
    title: menuItemTitle,
    message: 'The repositories from GitHub Desktop were not imported.',
    detail:
      'GitHub Desktop was open, so GitHub Desktop Pro Max could not import ' +
      'its repository list. To import it, quit GitHub Desktop and choose ' +
      'File > Import Repositories from GitHub Desktop…\n\n' +
      'This message is only shown once.',
    buttons: ['OK'],
    noLink: true,
  },

  // The user asked for the import in the menu, and GitHub Desktop was running
  // again at the relaunch. The request is gone, so this is not about a "first
  // launch" and it cannot repeat.
  cancelled: {
    type: 'warning',
    title: menuItemTitle,
    message: 'The import from GitHub Desktop was cancelled.',
    detail:
      'GitHub Desktop is still running; the import was cancelled and nothing ' +
      'was changed. Close GitHub Desktop and choose File > Import ' +
      'Repositories from GitHub Desktop… again.',
    buttons: ['OK'],
    noLink: true,
  },

  // The import was tried (the first launch, or a request) and did not work.
  failed: {
    type: 'warning',
    title: menuItemTitle,
    message: 'The repositories from GitHub Desktop could not be imported.',
    detail:
      'Nothing was imported. To try again, choose File > Import ' +
      'Repositories from GitHub Desktop… The details are in the application ' +
      'log.',
    buttons: ['OK'],
    noLink: true,
  },
}

/** Whether a repository import left state that the renderer must reset. */
export function isImportStateResetPending(): boolean {
  return hasPendingStateReset(app.getPath('userData'))
}

/** The renderer reset that state. */
export function acknowledgeImportStateResetDone(): void {
  acknowledgeStateReset(app.getPath('userData'))
}

/**
 * File > Import Repositories from GitHub Desktop…
 *
 * Confirms with the user and, if GitHub Desktop is closed, leaves a marker and
 * relaunches: the import itself runs on the next startup, before any window
 * has opened the repositories database. Never rejects, so the menu click
 * cannot produce an unhandled rejection.
 */
export async function importRepositoriesFromMenu(
  window: BrowserWindow | undefined
): Promise<void> {
  const show = (options: Electron.MessageBoxOptions) =>
    window === undefined
      ? dialog.showMessageBox(options)
      : dialog.showMessageBox(window, options)

  try {
    await confirmAndScheduleImport(show)
  } catch (e) {
    log.error('Could not schedule the repository import', e)

    try {
      await show({
        type: 'error',
        title: menuItemTitle,
        message: 'The import could not be started.',
        detail: 'Nothing has been changed.',
        buttons: ['OK'],
        noLink: true,
      })
    } catch (dialogError) {
      log.error('Could not show the import error', dialogError)
    }
  }
}

async function confirmAndScheduleImport(
  show: (
    options: Electron.MessageBoxOptions
  ) => Promise<Electron.MessageBoxReturnValue>
) {
  const context = getImportContext()

  if (
    resolveImportSource(
      context.env,
      context.appDataDir,
      context.allowDefaultLocation
    ) === null
  ) {
    await show({
      type: 'info',
      title: menuItemTitle,
      message: 'There is no GitHub Desktop data to import from.',
      detail:
        'GitHub Desktop Pro Max could not find a GitHub Desktop profile on ' +
        'this Mac. Importing from the default location is only available in ' +
        'the installed production app.',
      buttons: ['OK'],
      noLink: true,
    })
    return
  }

  const confirmation = await show({
    type: 'question',
    title: menuItemTitle,
    message: 'Replace the repository list with the one from GitHub Desktop?',
    detail:
      'This replaces the repositories in GitHub Desktop Pro Max with the ' +
      'ones in GitHub Desktop. The pull request, issue and user caches ' +
      'stored in the same database are copied along with the list.\n\n' +
      'Pinned repositories and per-repository settings (such as the commit ' +
      'mode, automatic push after commit and the selected repository) are ' +
      'reset, because they belong to the current list.\n\n' +
      'The current list is backed up first, inside this app’s own data ' +
      'folder. GitHub Desktop’s data is only read and is never changed, ' +
      'and accounts, sign-ins and other settings are not imported.\n\n' +
      'GitHub Desktop must be closed. GitHub Desktop Pro Max will restart ' +
      'to finish the import.',
    buttons: ['Import and Restart', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  })

  if (confirmation.response !== 0) {
    return
  }

  const result = scheduleImportOnNextLaunch(context)

  switch (result) {
    case 'scheduled':
      freezeWindowSession()
      app.relaunch()
      app.exit(0)
      return
    case 'source-app-running':
      await show({
        type: 'warning',
        title: menuItemTitle,
        message: 'GitHub Desktop is running.',
        detail:
          'Quit GitHub Desktop, then choose this menu item again. ' +
          'Nothing has been changed.',
        buttons: ['OK'],
        noLink: true,
      })
      return
    case 'no-source':
      await show({
        type: 'info',
        title: menuItemTitle,
        message: 'There is no GitHub Desktop data to import from.',
        buttons: ['OK'],
        noLink: true,
      })
      return
    default:
      assertNever(result, `Unknown import schedule result: ${result}`)
  }
}
