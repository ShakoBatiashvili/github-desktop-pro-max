import { removeRepository, replaceRepository } from './workspace-reducers'
import { IWorkspaceState } from './workspace-state'

/**
 * Brings a workspace in line with the repositories that exist. Drops the tabs
 * whose repository is not in `knownRepositoryIds`, with the `closeTab` rules,
 * one tab at a time in strip order.
 *
 * Exception: a tab of a repository that is in `cloneTabPaths` (a clone's id to
 * the path it was cloned to) whose path is in `repositoryIdByPath` (matched
 * exactly, so both maps must spell paths alike) with a known repository is
 * replaced in place by that repository (`replaceRepository`): the clone has
 * finished and its tab becomes the tab of the repository that was added. When
 * that repository already has a tab, the clone's tab closes instead.
 *
 * A repository that is known keeps its tab, so a clone that is still in
 * progress (a cloning repository is known while it clones) is never touched.
 * Returns `s` (the same object) when every tab is known.
 */
export function pruneWorkspaceRepositories(
  s: IWorkspaceState,
  knownRepositoryIds: ReadonlySet<number>,
  cloneTabPaths: ReadonlyMap<number, string>,
  repositoryIdByPath: ReadonlyMap<string, number>
): IWorkspaceState {
  let next = s

  // Walks the strip as it was. The work for one tab never adds or reorders the
  // other tabs, so each of them is still there when its turn comes.
  for (const tab of s.tabs) {
    if (knownRepositoryIds.has(tab.repositoryId)) {
      continue
    }

    const path = cloneTabPaths.get(tab.repositoryId)
    const target = path === undefined ? undefined : repositoryIdByPath.get(path)

    next =
      target !== undefined && knownRepositoryIds.has(target)
        ? replaceRepository(next, tab.repositoryId, target)
        : removeRepository(next, tab.repositoryId)
  }

  return next
}
