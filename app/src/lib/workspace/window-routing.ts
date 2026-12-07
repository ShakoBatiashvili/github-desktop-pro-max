// Which window handles "open the repository at this path", and what each
// window tells the main process about its tabs. Pure, so that the main process
// can use it and tests need no window.
//
// The main process imports this file: keep `Repository` a type-only import (its
// module pulls in much of the model tree) and the other imports free of Electron.

import type { Repository } from '../../models/repository'
import { CloningRepository } from '../../models/cloning-repository'
import type { IWorkspaceState } from './workspace-state'

export interface IWindowRoutingCandidate {
  readonly windowId: number

  /** The focused pane's repository path (the window's selected repository), or null. */
  readonly activePath: string | null

  /** The repository paths of every tab of the window. */
  readonly tabPaths: ReadonlyArray<string>
}

/**
 * The window to handle "open the repository at targetPath", or null when none
 * has it (the caller then keeps the upstream behaviour).
 *
 * A path matches when, after `normalize`, the target equals it or starts with
 * `<path><separator>`, so a folder inside a repository matches that repository
 * and `/r/ab` does not match `/r/a`.
 *
 * Rank: a matching activePath beats a matching tab; then the longest matching
 * path; then candidate order (the caller lists the most recently focused
 * window first).
 */
export function pickWindowForRepositoryPath(
  candidates: ReadonlyArray<IWindowRoutingCandidate>,
  targetPath: string,
  normalize: (path: string) => string,
  separator: string
): number | null {
  const target = normalize(targetPath)

  /** The length of the normalized `path` when it matches the target, else -1. */
  const matchLength = (path: string): number => {
    const normalized = normalize(path)
    return target === normalized || target.startsWith(normalized + separator)
      ? normalized.length
      : -1
  }

  let best: { windowId: number; isActive: boolean; length: number } | null =
    null

  for (const { windowId, activePath, tabPaths } of candidates) {
    const matches = tabPaths.map(path => ({
      isActive: false,
      length: matchLength(path),
    }))
    if (activePath !== null) {
      matches.push({ isActive: true, length: matchLength(activePath) })
    }

    for (const { isActive, length } of matches) {
      if (length < 0) {
        continue
      }

      // Strictly better only: on a tie the earlier candidate stays.
      const isBetter =
        best === null ||
        (isActive && !best.isActive) ||
        (isActive === best.isActive && length > best.length)
      if (isBetter) {
        best = { windowId, isActive, length }
      }
    }
  }

  return best === null ? null : best.windowId
}

/**
 * What a window tells the main process about its tabs: enough to route "open
 * this repository" to the window that has it and to list the window in the
 * "Move to Window" menu of the others.
 */
export interface IWindowWorkspaceSummary {
  /** alias ?? name of the focused pane's repository, or null. */
  readonly activeRepositoryName: string | null

  /**
   * Paths of the repositories of every tab, strip order. Tabs of unknown
   * repositories are skipped; a cloning repository gives its clone path.
   */
  readonly tabRepositoryPaths: ReadonlyArray<string>
}

/**
 * No repository and no tab. It is shared (a window has it until its renderer
 * reports), so it is frozen, array included.
 */
export const emptyWindowWorkspaceSummary: IWindowWorkspaceSummary =
  Object.freeze({
    activeRepositoryName: null,
    tabRepositoryPaths: Object.freeze([]),
  })

/** The most tab paths the main process accepts in one summary. */
export const MaxSummaryTabPaths = 200

/** The repository's alias when it has one, else its name. */
function displayNameOf(repository: Repository | CloningRepository): string {
  return repository instanceof CloningRepository
    ? repository.name
    : repository.alias ?? repository.name
}

/**
 * The summary of a window: the focused repository's name (`selected`, which is
 * the focused pane's repository) and the repository paths of the tabs.
 *
 * Without tabs (the upstream one-repository path) the selected repository
 * alone. Nothing to report gives `emptyWindowWorkspaceSummary` itself.
 */
export function buildWindowWorkspaceSummary(
  workspace: IWorkspaceState,
  repositories: ReadonlyArray<Repository | CloningRepository>,
  selected: Repository | CloningRepository | null
): IWindowWorkspaceSummary {
  const activeRepositoryName =
    selected === null ? null : displayNameOf(selected)

  const tabRepositoryPaths = new Array<string>()
  if (workspace.tabs.length === 0) {
    if (selected !== null) {
      tabRepositoryPaths.push(selected.path)
    }
  } else {
    // A few tabs against a long repository list: look each one up.
    for (const { repositoryId } of workspace.tabs) {
      const repository = repositories.find(r => r.id === repositoryId)
      if (repository !== undefined) {
        tabRepositoryPaths.push(repository.path)
      }
    }
  }

  return activeRepositoryName === null && tabRepositoryPaths.length === 0
    ? emptyWindowWorkspaceSummary
    : { activeRepositoryName, tabRepositoryPaths }
}

/** Whether two summaries say the same thing (compared by value, not identity). */
export function isSameWindowWorkspaceSummary(
  a: IWindowWorkspaceSummary,
  b: IWindowWorkspaceSummary
): boolean {
  return (
    a.activeRepositoryName === b.activeRepositoryName &&
    a.tabRepositoryPaths.length === b.tabRepositoryPaths.length &&
    a.tabRepositoryPaths.every((path, i) => path === b.tabRepositoryPaths[i])
  )
}

/**
 * The summary a renderer sent, or null when it is not one: the main process
 * does not trust the shape of what a renderer sends. Keeps only the two known
 * fields (as a fresh object with a fresh array) and accepts at most
 * `MaxSummaryTabPaths` paths.
 */
export function parseWindowWorkspaceSummary(
  value: unknown
): IWindowWorkspaceSummary | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }

  const { activeRepositoryName, tabRepositoryPaths } = value as Record<
    string,
    unknown
  >

  if (
    activeRepositoryName !== null &&
    typeof activeRepositoryName !== 'string'
  ) {
    return null
  }

  if (
    !Array.isArray(tabRepositoryPaths) ||
    tabRepositoryPaths.length > MaxSummaryTabPaths
  ) {
    return null
  }

  // An index loop, not `every`: that skips the holes of a sparse array.
  const paths = new Array<string>()
  for (let i = 0; i < tabRepositoryPaths.length; i++) {
    const path: unknown = tabRepositoryPaths[i]
    if (typeof path !== 'string') {
      return null
    }
    paths.push(path)
  }

  return { activeRepositoryName, tabRepositoryPaths: paths }
}
