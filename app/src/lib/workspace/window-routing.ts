// Which window handles "open the repository at this path". Pure, so that the
// main process can use it and tests need no window.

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
