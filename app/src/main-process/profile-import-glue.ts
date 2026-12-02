import { app, dialog, BrowserWindow } from 'electron'
import {
  IImportLogger,
  listRunningProcessNames,
  resolveImportSource,
  runStartupImport,
  scheduleImportOnNextLaunch,
} from './profile-import'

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
 * Whether the real GitHub Desktop profile (`<appData>/GitHub Desktop`) may be
 * used when `PROMAX_IMPORT_SOURCE` is not set. Only the packaged app, outside
 * of tests and outside of launches with their own `--user-data-dir`, may touch
 * it; every other launch imports only from a `PROMAX_IMPORT_SOURCE` that
 * explicitly points somewhere else (such as a fixture profile).
 *
 * `process.env.TEST_ENV` is substituted at build time, so `app.isPackaged` and
 * the command line are the checks that hold at run time.
 */
function isDefaultLocationAllowed(): boolean {
  return (
    app.isPackaged &&
    !process.env.TEST_ENV &&
    !app.commandLine.hasSwitch('user-data-dir')
  )
}

function getImportContext() {
  return {
    userDataDir: app.getPath('userData'),
    appDataDir: app.getPath('appData'),
    env: process.env,
    allowDefaultLocation: isDefaultLocationAllowed(),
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
    runStartupImport({ ...getImportContext(), logger })
  } catch (e) {
    log.error('Importing repositories from GitHub Desktop failed', e)
  }
}

/**
 * File > Import Repositories from GitHub Desktop…
 *
 * Confirms with the user and, if GitHub Desktop is closed, leaves a marker and
 * relaunches: the import itself runs on the next startup, before any window
 * has opened the repositories database.
 */
export async function importRepositoriesFromMenu(
  window: BrowserWindow | undefined
) {
  const show = (options: Electron.MessageBoxOptions) =>
    window === undefined
      ? dialog.showMessageBox(options)
      : dialog.showMessageBox(window, options)

  try {
    await confirmAndScheduleImport(show)
  } catch (e) {
    log.error('Could not schedule the repository import', e)
    await show({
      type: 'error',
      title: 'Import Repositories from GitHub Desktop',
      message: 'The import could not be started.',
      detail: 'Nothing has been changed.',
      buttons: ['OK'],
      noLink: true,
    })
  }
}

async function confirmAndScheduleImport(
  show: (
    options: Electron.MessageBoxOptions
  ) => Promise<Electron.MessageBoxReturnValue>
) {
  const context = getImportContext()

  const title = __DARWIN__
    ? 'Import Repositories from GitHub Desktop'
    : 'Import repositories from GitHub Desktop'

  if (
    resolveImportSource(
      context.env,
      context.appDataDir,
      context.allowDefaultLocation
    ) === null
  ) {
    await show({
      type: 'info',
      title,
      message: 'There is no GitHub Desktop data to import from.',
      detail:
        'GitHub Desktop Pro Max could not find a GitHub Desktop profile on ' +
        'this Mac. Importing from the default location is only available in ' +
        'the installed app.',
      buttons: ['OK'],
      noLink: true,
    })
    return
  }

  const confirmation = await show({
    type: 'question',
    title,
    message: 'Replace the repository list with the one from GitHub Desktop?',
    detail:
      'This replaces the repositories in GitHub Desktop Pro Max with the ' +
      'ones in GitHub Desktop. The current list is backed up first, inside ' +
      'this app’s own data folder. GitHub Desktop’s data is only read and ' +
      'is never changed, and accounts, sign-ins and settings are not ' +
      'imported.\n\n' +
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

  switch (scheduleImportOnNextLaunch(context)) {
    case 'scheduled':
      app.relaunch()
      app.exit(0)
      return
    case 'source-app-running':
      await show({
        type: 'warning',
        title,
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
        title,
        message: 'There is no GitHub Desktop data to import from.',
        buttons: ['OK'],
        noLink: true,
      })
      return
  }
}
