// Moves a tab from one window to another, in two phases: the target window
// takes the tab first (`adopt-tab`), and the source window closes its tab only
// when the target answered 'opened' or 'focused' (see `shouldReleaseSourceTab`).
// Every other way a move can end leaves the tab where it was, and a window
// opened for the move is closed again.
//
// Only a type import from electron (as authenticated-image-token-resolver.ts):
// the main process passes its windows in, and tests drive this with fakes.

import type { WebContents } from 'electron'
import * as ipcWebContents from './ipc-webcontents'
import {
  IMoveTabRequest,
  isAdoptTabResult,
  isMoveTabRequest,
  MoveTabResult,
  shouldReleaseSourceTab,
} from '../lib/workspace/tab-move'

/**
 * How long a move waits for a new window to load, and then for the target
 * window's answer.
 */
export const AdoptTabTimeoutMs = 15_000

export interface ITabMoveWindow {
  readonly id: number
  readonly webContents: WebContents
}

export interface ITabMoveCoordinatorDeps {
  /** How long to wait for a new window to load and for the answer. Default AdoptTabTimeoutMs. */
  readonly timeoutMs?: number

  /** A loaded window by id, or null. */
  findWindow(windowId: number): ITabMoveWindow | null

  /**
   * Creates an 'empty' window (placed at `at` when given, next to the source
   * otherwise) and resolves once it has loaded; null if it closed first or no
   * window can open. Never resolves an existing window. When `signal` aborts
   * the move has given up on the window: one that has not loaded yet is closed
   * and the promise resolves null.
   */
  openWindow(
    source: WebContents,
    at: { readonly x: number; readonly y: number } | null,
    signal: AbortSignal
  ): Promise<ITabMoveWindow | null>

  /** Closes a window the coordinator opened for a move that did not succeed. */
  closeWindow(window: ITabMoveWindow): void

  /**
   * Shows the window that took the tab: restores it when minimized, shows and
   * focuses it. Called once per move, for 'opened' and 'focused' only.
   */
  revealWindow?(window: ITabMoveWindow): void
}

interface IPendingAdopt {
  /** The web contents asked to adopt the tab: only it may answer. */
  readonly target: WebContents
  readonly answer: (result: MoveTabResult) => void
}

export function createTabMoveCoordinator(deps: ITabMoveCoordinatorDeps) {
  const timeoutMs = deps.timeoutMs ?? AdoptTabTimeoutMs
  let nextRequestId = 0
  const pending = new Map<number, IPendingAdopt>()

  const reveal = (window: ITabMoveWindow) => {
    try {
      deps.revealWindow?.(window)
    } catch (e) {
      log.error('Could not reveal the window that took a tab', e)
    }
  }

  const close = (window: ITabMoveWindow) => {
    try {
      deps.closeWindow(window)
    } catch (e) {
      log.error('Could not close the window opened for a tab', e)
    }
  }

  function runMove(
    source: WebContents,
    request: IMoveTabRequest,
    resolve: (result: MoveTabResult) => void
  ) {
    // Only the fields that were checked, copied.
    const { repositoryId, path, target } = request
    const abort = new AbortController()
    const cleanups = new Array<() => void>()
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    /** The window opened for this move: closed unless it takes the tab. */
    let opened: ITabMoveWindow | null = null
    /** The window asked to adopt the tab. */
    let asked: ITabMoveWindow | null = null

    /** Ends the move once: no timer, listener or pending request is left. */
    const finish = (result: MoveTabResult) => {
      if (settled) {
        return
      }
      settled = true
      if (timer !== null) {
        clearTimeout(timer)
      }
      for (const cleanup of cleanups.splice(0)) {
        cleanup()
      }
      abort.abort()

      if (shouldReleaseSourceTab(result)) {
        if (asked !== null) {
          reveal(asked)
        }
      } else if (opened !== null) {
        close(opened)
      }
      resolve(result)
    }

    const startTimer = (result: MoveTabResult) => {
      if (timer !== null) {
        clearTimeout(timer)
      }
      timer = setTimeout(() => finish(result), timeoutMs)
    }

    /** The web contents closing or crashing ends the move: 'target-gone'. */
    const watch = (webContents: WebContents) => {
      const onGone = () => finish('target-gone')
      webContents.on('destroyed', onGone)
      webContents.on('render-process-gone', onGone)
      cleanups.push(() => {
        webContents.removeListener('destroyed', onGone)
        webContents.removeListener('render-process-gone', onGone)
      })
    }

    const ask = (window: ITabMoveWindow) => {
      const { webContents } = window
      if (webContents.isDestroyed()) {
        finish('target-gone')
        return
      }

      asked = window
      watch(webContents)
      const requestId = nextRequestId++
      pending.set(requestId, { target: webContents, answer: finish })
      cleanups.push(() => pending.delete(requestId))
      startTimer('timed-out')

      try {
        ipcWebContents.send(
          webContents,
          'adopt-tab',
          requestId,
          repositoryId,
          path
        )
      } catch (e) {
        log.error('Could not ask a window to take a tab', e)
        finish('target-gone')
      }
    }

    try {
      // Without the source nobody gets the answer, and a window opened for
      // the move would stay open with nothing in it.
      watch(source)

      if (target.kind === 'window') {
        const window = deps.findWindow(target.windowId)
        if (window === null) {
          finish('target-gone')
        } else if (window.webContents === source) {
          finish('failed')
        } else {
          ask(window)
        }
        return
      }

      // The new window has the same time to load as the target to answer.
      startTimer('target-gone')
      const at = target.at === null ? null : { x: target.at.x, y: target.at.y }
      deps.openWindow(source, at, abort.signal).then(
        window => {
          if (window === null) {
            finish('target-gone')
          } else if (window.webContents === source) {
            // Never ask the source to take its own tab, and never close it.
            finish('failed')
          } else if (settled) {
            // It loaded after the move gave up on it.
            close(window)
          } else {
            opened = window
            ask(window)
          }
        },
        e => {
          log.error('Could not open a window for a tab', e)
          finish('failed')
        }
      )
    } catch (e) {
      log.error('Could not move a tab to another window', e)
      finish('failed')
    }
  }

  return {
    /**
     * Never rejects. A request that is not an IMoveTabRequest (it comes from
     * a renderer) -> 'failed', touching no window. Window target equal to the
     * source -> 'failed'. Unknown window, or a new one that closed (or did not
     * load within timeoutMs) -> 'target-gone'. Sends 'adopt-tab'(requestId,
     * repositoryId, path) to the target. Target or source destroyed or crashed
     * before the answer -> 'target-gone'; no answer within timeoutMs ->
     * 'timed-out'. A window opened for the move is closed unless the result is
     * 'opened' or 'focused'; on those the target is revealed.
     */
    move(
      source: WebContents,
      request: IMoveTabRequest
    ): Promise<MoveTabResult> {
      if (!isMoveTabRequest(request) || source.isDestroyed()) {
        return Promise.resolve('failed')
      }
      return new Promise(resolve => runMove(source, request, resolve))
    },

    /**
     * The target's answer. Ignored unless it comes from the window that was
     * asked, for a pending request. A value that fails isAdoptTabResult counts
     * as 'failed'.
     */
    acceptAdoptResult(
      sender: WebContents,
      requestId: number,
      result: unknown
    ): void {
      const request = pending.get(requestId)
      if (request === undefined || request.target !== sender) {
        return
      }
      request.answer(isAdoptTabResult(result) ? result : 'failed')
    },
  }
}
