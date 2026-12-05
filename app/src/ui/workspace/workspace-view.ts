import * as Path from 'path'

import { IConstrainedValue } from '../../lib/app-state'
import { createCommitURL } from '../../lib/commit-url'
import { LiveRefreshMode } from '../../lib/stores/helpers/repository-live-refresher'
import { activeTabId } from '../../lib/workspace/workspace-selectors'
import { IWorkspaceState, TabId } from '../../lib/workspace/workspace-state'
import { CloningRepository } from '../../models/cloning-repository'
import { ILocalRepositoryState, Repository } from '../../models/repository'
import { TutorialStep } from '../../models/tutorial-step'

// The view model of the tab strip and the panes, and the props that App hands
// to each pane. Pure: no React, no store, no DOM.

/** What the tab strip and a pane header show for one tab. */
export interface IWorkspaceTabView {
  readonly tabId: TabId
  readonly repositoryId: number

  /** The repository's alias when it has one, else its name. */
  readonly title: string

  /** Shown in the active pane. */
  readonly isActive: boolean

  /** Shown in some pane. */
  readonly isVisible: boolean

  /** Uncommitted changes, 0 when unknown. */
  readonly changedFiles: number

  /** Commits ahead of the upstream branch, 0 when unknown. */
  readonly ahead: number

  /** Commits behind the upstream branch, 0 when unknown. */
  readonly behind: number

  readonly isCloning: boolean
  readonly isMissing: boolean

  /** How the repository is kept fresh, `null` when it is not tracked. */
  readonly liveMode: LiveRefreshMode | null
}

/**
 * One view per tab, in strip order. Tabs whose repository is not in
 * `repositories` are skipped.
 */
export function buildTabViews(
  workspace: IWorkspaceState,
  repositories: ReadonlyArray<Repository | CloningRepository>,
  lookup: ReadonlyMap<number, ILocalRepositoryState>,
  liveModes: ReadonlyMap<number, LiveRefreshMode>
): ReadonlyArray<IWorkspaceTabView> {
  const byId = new Map(repositories.map(r => [r.id, r]))
  const active = activeTabId(workspace)
  const shown = new Set(workspace.panes.map(pane => pane.tabId))
  const views = new Array<IWorkspaceTabView>()

  for (const tab of workspace.tabs) {
    const repository = byId.get(tab.repositoryId)
    if (repository === undefined) {
      continue
    }

    const local = lookup.get(tab.repositoryId)
    const isRepository = repository instanceof Repository

    views.push({
      tabId: tab.id,
      repositoryId: tab.repositoryId,
      title: isRepository
        ? repository.alias ?? repository.name
        : repository.name,
      isActive: tab.id === active,
      isVisible: shown.has(tab.id),
      changedFiles: local?.changedFilesCount ?? 0,
      ahead: local?.aheadBehind?.ahead ?? 0,
      behind: local?.aheadBehind?.behind ?? 0,
      isCloning: repository instanceof CloningRepository,
      isMissing: isRepository && repository.missing,
      liveMode: liveModes.get(tab.repositoryId) ?? null,
    })
  }

  return views
}

/**
 * The tab strip shows from two tabs (Decision 4), and from one tab while two or
 * more windows are open (Decision 6): a window's only tab is then a card that
 * can be dragged to another window, and its close button closes the window.
 */
export function shouldShowTabStrip(
  workspace: IWorkspaceState,
  windowCount: number
): boolean {
  const { length } = workspace.tabs
  return length >= 2 || (length >= 1 && windowCount >= 2)
}

/** Panes (with headers and dividers) render from two panes. */
export function isMultiPane(workspace: IWorkspaceState): boolean {
  return workspace.panes.length >= 2
}

/** The values the store keeps once per window that a pane's view receives. */
export interface IPaneRepositoryViewGlobals {
  readonly focusCommitMessage: boolean
  readonly currentTutorialStep: TutorialStep
  readonly sidebarWidth: IConstrainedValue
}

/**
 * The window-wide values above, scoped to one pane:
 *
 * - `focusCommitMessage` only in the active pane. Every mounted commit message
 *   box focuses itself when the flag is set, so the last pane would win.
 * - the tutorial step only in the active pane, and only when it shows the
 *   tutorial repository. The step follows focus, and a pane of another
 *   repository would otherwise render the tutorial panel. With one pane this is
 *   the store's value: it holds a step only while the tutorial repository is
 *   selected.
 * - the sidebar at most half the pane wide (never below its minimum). Without a
 *   pane width (one pane), the window value as it is.
 */
export function paneRepositoryViewProps(
  repository: Repository,
  isActivePane: boolean,
  paneWidthPx: number | null,
  globals: IPaneRepositoryViewGlobals
): IPaneRepositoryViewGlobals {
  const { sidebarWidth } = globals

  return {
    focusCommitMessage: globals.focusCommitMessage && isActivePane,
    currentTutorialStep:
      isActivePane && repository.isTutorialRepository
        ? globals.currentTutorialStep
        : TutorialStep.NotApplicable,
    sidebarWidth:
      paneWidthPx === null
        ? sidebarWidth
        : {
            ...sidebarWidth,
            max: Math.max(sidebarWidth.min, Math.floor(paneWidthPx / 2)),
          },
  }
}

/** The callbacks of a pane's view that act on its repository. */
export interface IPaneRepositoryActions {
  readonly onOpenInExternalEditor: (path: string) => void
  readonly onViewCommitOnGitHub: (SHA: string, filePath?: string) => void
}

/** The part of the dispatcher that the pane callbacks use. */
export interface IPaneActionDispatcher {
  readonly openInExternalEditor: (
    repository: Repository | null,
    fullPath: string
  ) => unknown
  readonly openInBrowser: (url: string) => unknown
}

/**
 * Callbacks bound to the pane's own repository. App used to resolve the
 * repository from the active selection, so an unfocused pane opened or linked
 * the focused repository's file.
 */
export function bindPaneRepositoryActions(
  repository: Repository | CloningRepository,
  dispatcher: IPaneActionDispatcher
): IPaneRepositoryActions {
  return {
    onOpenInExternalEditor: (path: string) => {
      const fullPath = Path.join(repository.path, path)
      dispatcher.openInExternalEditor(
        repository instanceof CloningRepository ? null : repository,
        fullPath
      )
    },
    onViewCommitOnGitHub: (SHA: string, filePath?: string) => {
      if (
        repository instanceof CloningRepository ||
        repository.gitHubRepository === null
      ) {
        return
      }

      const commitURL = createCommitURL(
        repository.gitHubRepository,
        SHA,
        filePath
      )
      if (commitURL !== null) {
        dispatcher.openInBrowser(commitURL)
      }
    },
  }
}
