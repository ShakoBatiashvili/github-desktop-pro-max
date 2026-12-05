import { IMenuItemState } from './menu-update'
import { MenuIDs } from '../models/menu-ids'
import { ISerializableMenuItem } from './menu-item'
import { MenuLabelsEvent } from '../models/menu-labels'
import { MenuEvent } from '../main-process/menu'
import { LogLevel } from './logging/log-level'
import { ICrashDetails } from '../crash/shared'
import { WindowState } from './window-state'
import { IMenu } from '../models/app-menu'
import { ILaunchStats } from './stats'
import { URLActionType } from './parse-app-url'
import { Architecture } from './get-architecture'
import { EndpointToken } from './endpoint-token'
import { PathType } from '../ui/lib/app-proxy'
import { ThemeSource } from '../ui/lib/theme-source'
import { DesktopNotificationPermission } from 'desktop-notifications'
import { NotificationCallback } from 'desktop-notifications'
import { DesktopAliveEvent } from './stores/alive-store'
import { CLIAction } from './cli-action'
import { MainProcessConfig } from './main-process-config'
import { SharedStateKind } from './workspace/shared-state-sync'
import { IWindowWorkspaceSummary } from './workspace/window-routing'
import {
  AdoptTabResult,
  IMoveTabRequest,
  IMoveTabTargetWindow,
  MoveTabResult,
  TabDropTarget,
} from './workspace/tab-move'

/**
 * Defines the simplex IPC channel names we use from the renderer
 * process along with their signatures. This type is used from both
 * the renderer and the main process to ensure a common contract between
 * the two over the untyped IPC framework.
 */
export type RequestChannels = {
  'select-all-window-contents': () => void
  'dialog-did-open': () => void
  'update-menu-state': (
    state: Array<{ id: MenuIDs; state: IMenuItemState }>
  ) => void
  'renderer-ready': (time: number) => void
  'execute-menu-item-by-id': (id: string) => void
  'show-certificate-trust-dialog': (
    certificate: Electron.Certificate,
    message: string
  ) => void
  'get-app-menu': () => void
  'update-preferred-app-menu-item-labels': (labels: MenuLabelsEvent) => void
  'uncaught-exception': (error: Error) => void
  'send-error-report': (
    error: Error,
    extra: Record<string, string>,
    nonFatal: boolean
  ) => void
  'unsafe-open-directory': (path: string) => void
  'menu-event': (name: MenuEvent) => void
  log: (level: LogLevel, message: string) => void
  'will-quit': () => void
  'will-quit-even-if-updating': () => void
  'cancel-quitting': () => void
  /**
   * Sent synchronously at renderer startup. The main process answers (as the
   * synchronous return value) whether a repository import replaced the
   * repositories database, so the repository-keyed Local Storage state must be
   * reset before any store reads it.
   */
  'is-import-state-reset-pending': () => void
  /** The renderer has reset that state; the main process may forget it. */
  'acknowledge-import-state-reset': () => void
  'crash-ready': () => void
  'crash-quit': () => void
  'window-state-changed': (windowState: WindowState) => void
  error: (crashDetails: ICrashDetails) => void
  'zoom-factor-changed': (zoomFactor: number) => void
  'app-menu': (menu: IMenu) => void
  'launch-timing-stats': (stats: ILaunchStats) => void
  'url-action': (action: URLActionType) => void
  'cli-action': (action: CLIAction) => void
  'certificate-error': (
    certificate: Electron.Certificate,
    error: string,
    url: string
  ) => void
  focus: () => void
  blur: () => void
  'update-accounts': (accounts: ReadonlyArray<EndpointToken>) => void
  'resolve-image-token': (
    requestId: number,
    endpoint: string,
    token: string
  ) => void
  'resolved-image-token': (requestId: number, token: string | null) => void
  'restart-app': () => void
  'quit-app': () => void
  'open-repository-in-new-window': (path: string) => void
  'set-window-title': (title: string) => void
  'set-window-selected-repository': (path: string | null) => void
  'minimize-window': () => void
  'maximize-window': () => void
  'unmaximize-window': () => void
  'close-window': () => void
  'set-title-bar-overlay-height': (height: number) => void
  'native-theme-updated': () => void
  'set-native-theme-source': (themeName: ThemeSource) => void
  'update-window-background-color': (color: string) => void
  'focus-window': () => void
  'notification-event': NotificationCallback<DesktopAliveEvent>
  'set-window-zoom-factor': (zoomFactor: number) => void
  /**
   * This window changed shared state (see SharedStateKind). It carries the
   * kind only, never data. The main process answers with `shared-state-changed`
   * to every other window.
   */
  'notify-shared-state-changed': (kind: SharedStateKind) => void
  /** Another window changed shared state: read it again. */
  'shared-state-changed': (kind: SharedStateKind) => void
  /**
   * This window's tabs: the repository paths in strip order and the focused
   * repository's name. The main process routes "open repository" with it and
   * lists the window in the "Move to Window" menu of the others.
   */
  'set-window-workspace-summary': (summary: IWindowWorkspaceSummary) => void
  /**
   * How many windows are open, sent by the main process to every loaded window
   * when a window has loaded or closed.
   */
  'window-count-changed': (count: number) => void
  /**
   * The main process asks this window to take a tab of another window: open
   * the repository with the id (in a tab of its active pane) if it knows it at
   * that path. It answers with `adopted-tab` and the same request id.
   */
  'adopt-tab': (requestId: number, repositoryId: number, path: string) => void
  /** This window's answer to `adopt-tab`. */
  'adopted-tab': (requestId: number, result: AdoptTabResult) => void
}

/**
 * Defines the duplex IPC channel names we use from the renderer
 * process along with their signatures. This type is used from both
 * the renderer and the main process to ensure a common contract between
 * the two over the untyped IPC framework.
 *
 * Return signatures must be promises
 */
export type RequestResponseChannels = {
  'get-path': (path: PathType) => Promise<string>
  'get-app-architecture': () => Promise<Architecture>
  'get-app-path': () => Promise<string>
  'get-exec-path': () => Promise<string>
  'move-to-trash': (path: string) => Promise<void>
  'show-item-in-folder': (path: string) => Promise<void>
  'write-clipboard-text': (text: string) => Promise<void>
  'confirm-reveal-directory': () => Promise<boolean>
  'show-contextual-menu': (
    items: ReadonlyArray<ISerializableMenuItem>,
    addSpellCheckMenu: boolean
  ) => Promise<ReadonlyArray<number> | null>
  'is-window-focused': () => Promise<boolean>
  'open-external': (path: string) => Promise<boolean>
  'is-in-application-folder': () => Promise<boolean | null>
  'move-to-applications-folder': () => Promise<void>
  'get-current-window-state': () => Promise<WindowState | undefined>
  'get-current-window-zoom-factor': () => Promise<number | undefined>
  'resolve-proxy': (url: string) => Promise<string>
  'show-save-dialog': (
    options: Electron.SaveDialogOptions
  ) => Promise<string | null>
  'show-open-dialog': (
    options: Electron.OpenDialogOptions
  ) => Promise<string | null>
  'is-window-maximized': () => Promise<boolean>
  'get-apple-action-on-double-click': () => Promise<Electron.AppleActionOnDoubleClickPref>
  'should-use-dark-colors': () => Promise<boolean>
  'save-guid': (guid: string) => Promise<void>
  'get-guid': () => Promise<string>
  'update-main-process-config': (
    configDiff: Partial<MainProcessConfig>
  ) => Promise<void>
  'get-main-process-config': () => Promise<MainProcessConfig>
  'show-notification': (
    title: string,
    body: string,
    userInfo?: DesktopAliveEvent
  ) => Promise<string | null>
  'get-notifications-permission': () => Promise<DesktopNotificationPermission>
  'request-notifications-permission': () => Promise<boolean>
  /**
   * The other loaded, visible windows, by ascending workspace slot: the
   * targets of "Move to Window".
   */
  'get-move-tab-targets': () => Promise<ReadonlyArray<IMoveTabTargetWindow>>
  /**
   * Move a tab of this window to another window or a new one. The target
   * takes it first; this window closes its tab only on 'opened' or 'focused'.
   */
  'move-tab-to-window': (request: IMoveTabRequest) => Promise<MoveTabResult>
  /**
   * Where the drag of a tab that has just ended was released, from the cursor
   * position: inside this window, over another window, or outside every window.
   * 'source' also stands for a window that is gone.
   */
  'resolve-tab-drop': () => Promise<TabDropTarget>
}
