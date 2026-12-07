import { CloningRepository } from '../../models/cloning-repository'
import { Repository } from '../../models/repository'

/** The product name, which ends every window title. */
const ProductName = 'GitHub Desktop Pro Max'

/**
 * The window title for the focused repository (the active pane's): its alias
 * when it has one, else its name, then the product name. Without a repository
 * the title is the product name.
 */
export function windowTitleFor(
  repository: Repository | CloningRepository | null | undefined
): string {
  if (repository === null || repository === undefined) {
    return ProductName
  }

  const title =
    repository instanceof Repository
      ? repository.alias ?? repository.name
      : repository.name

  return `${title} - ${ProductName}`
}
