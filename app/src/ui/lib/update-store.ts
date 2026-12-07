import { Emitter, Disposable } from 'event-kit'

import { ReleaseSummary } from '../../models/release-notes'

/** The states the (removed) auto updater used to be able to report. */
export enum UpdateStatus {
  /** The auto updater is checking for updates. */
  CheckingForUpdates,

  /** An update is available and will begin downloading. */
  UpdateAvailable,

  /** No update is available. */
  UpdateNotAvailable,

  /** An update has been downloaded and is ready to be installed. */
  UpdateReady,

  /** We have not checked for an update yet. */
  UpdateNotChecked,
}

export interface IUpdateState {
  status: UpdateStatus
  lastSuccessfulCheck: Date | null
  isX64ToARM64ImmediateAutoUpdate: boolean
  newReleases: ReadonlyArray<ReleaseSummary> | null
  prioritizeUpdate: boolean
  prioritizeUpdateInfoUrl: string | undefined
}

/**
 * GitHub Desktop Pro Max has no auto-updater and no update server, so this
 * store never talks to anything: the state stays `UpdateNotChecked` forever and
 * no update banner or dialog can ever be shown. It only exists so the code that
 * reads the update state keeps compiling and upstream merges stay small.
 */
class UpdateStore {
  private emitter = new Emitter()

  /** Register a function to call when the update state changes. */
  public onDidChange(fn: (state: IUpdateState) => void): Disposable {
    return this.emitter.on('did-change', fn)
  }

  /** The current update state. It never changes. */
  public get state(): IUpdateState {
    return {
      status: UpdateStatus.UpdateNotChecked,
      lastSuccessfulCheck: null,
      newReleases: null,
      isX64ToARM64ImmediateAutoUpdate: false,
      prioritizeUpdate: false,
      prioritizeUpdateInfoUrl: undefined,
    }
  }

  /**
   * Check for updates. This does nothing: there is no update server to ask, so
   * it makes no network request and never talks to an updater.
   */
  public async checkForUpdates(
    _inBackground: boolean,
    _skipGuidCheck: boolean
  ): Promise<void> {}
}

/** The store which contains the (always idle) state of the updater. */
export const updateStore = new UpdateStore()
