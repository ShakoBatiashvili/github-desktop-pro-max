import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  IWorkspaceState,
  PaneId,
  TabId,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import {
  activeRepositoryId,
  closePane,
  closeTab,
  focusPane,
  openRepository,
  removeRepository,
  visibleRepositoryIds,
} from '../../../src/lib/workspace/workspace-reducers'
import { pruneWorkspaceRepositories } from '../../../src/lib/workspace/workspace-sync'
import { assertInvariants } from '../../helpers/workspace-invariants'

/** The repository id of a cloning repository (ids from 1_000_000 on). */
const CloneA = 1_000_001
const CloneB = 1_000_002

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
  }
  return value
}

/** Checks a state and freezes it, so that a reducer that mutates it throws. */
function ok(s: IWorkspaceState): IWorkspaceState {
  assertInvariants(s)
  return deepFreeze(s)
}

/**
 * Builds a state from `[tabId, repositoryId]` pairs, `[paneId, tabId]` pairs,
 * the active pane (default: the first) and equal widths.
 */
function ws(
  tabs: ReadonlyArray<readonly [TabId, number]>,
  panes: ReadonlyArray<readonly [PaneId, TabId]>,
  active?: PaneId
): IWorkspaceState {
  return ok({
    tabs: tabs.map(([id, repositoryId]) => ({ id, repositoryId })),
    panes: panes.map(([id, tabId]) => ({ id, tabId })),
    activePaneId: active ?? panes[0]?.[0] ?? null,
    paneWidths: panes.map(() => 1 / panes.length),
  })
}

const noClones: ReadonlyMap<number, string> = new Map()
const noPaths: ReadonlyMap<string, number> = new Map()

const tabIdsOf = (s: IWorkspaceState) => s.tabs.map(t => t.id)
const paneTabIdsOf = (s: IWorkspaceState) => s.panes.map(p => p.tabId)

describe('pruneWorkspaceRepositories', () => {
  it('prune returns the same state when every repository is known', () => {
    const s = ws(
      [
        ['A', 1],
        ['B', 2],
        ['C', 3],
      ],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ]
    )

    assert.strictEqual(
      pruneWorkspaceRepositories(s, new Set([1, 2, 3]), noClones, noPaths),
      s
    )
    // Extra known repositories and unused clone entries change nothing.
    assert.strictEqual(
      pruneWorkspaceRepositories(
        s,
        new Set([1, 2, 3, 4, 5]),
        new Map([[CloneA, '/a']]),
        new Map([['/a', 4]])
      ),
      s
    )
    assert.strictEqual(
      pruneWorkspaceRepositories(
        emptyWorkspace,
        new Set([1]),
        noClones,
        noPaths
      ),
      emptyWorkspace
    )
  })

  it('prune removes unknown repositories with the closeTab rules', () => {
    const s = ws(
      [
        ['A', 1],
        ['B', 2],
        ['C', 3],
        ['D', 4],
        ['E', 5],
      ],
      [
        ['p1', 'B'],
        ['p2', 'D'],
        ['p3', 'E'],
      ],
      'p2'
    )
    const known = new Set([1, 3, 5])

    const next = ok(pruneWorkspaceRepositories(s, known, noClones, noPaths))

    // removeRepository applied in tab order: B (2), then D (4).
    const expected = removeRepository(removeRepository(s, 2), 4)
    assert.deepStrictEqual(next, expected)
    assert.ok(next.tabs.every(t => known.has(t.repositoryId)))
    assert.deepStrictEqual(tabIdsOf(next), ['A', 'C', 'E'])
  })

  it('prune removes every tab when no repository is known', () => {
    const s = ws(
      [
        ['A', 1],
        ['B', 2],
      ],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ]
    )

    assert.deepStrictEqual(
      pruneWorkspaceRepositories(s, new Set(), noClones, noPaths),
      emptyWorkspace
    )
  })

  it('prune replaces a finished clone in place by path', () => {
    const s = ws(
      [
        ['A', 1],
        ['B', CloneA],
        ['C', 3],
      ],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      'p2'
    )

    const next = ok(
      pruneWorkspaceRepositories(
        s,
        new Set([1, 3, 7]),
        new Map([[CloneA, '/repos/new']]),
        new Map([['/repos/new', 7]])
      )
    )

    // Same tab id, same position, same pane and focus: only the repository.
    assert.deepStrictEqual(next.tabs, [
      { id: 'A', repositoryId: 1 },
      { id: 'B', repositoryId: 7 },
      { id: 'C', repositoryId: 3 },
    ])
    assert.deepStrictEqual(next.panes, s.panes)
    assert.strictEqual(next.activePaneId, 'p2')
    assert.deepStrictEqual(next.paneWidths, s.paneWidths)
    assert.deepStrictEqual(visibleRepositoryIds(next), [1, 7])
  })

  it('prune removes a finished clone whose path matches no repository', () => {
    const s = ws(
      [
        ['A', 1],
        ['B', CloneA],
      ],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ],
      'p2'
    )
    const known = new Set([1])
    const expected = removeRepository(s, CloneA)

    // The path is recorded but no repository has it.
    assert.deepStrictEqual(
      pruneWorkspaceRepositories(
        s,
        known,
        new Map([[CloneA, '/repos/gone']]),
        new Map([['/repos/other', 1]])
      ),
      expected
    )
    // No path is recorded for the clone.
    assert.deepStrictEqual(
      pruneWorkspaceRepositories(s, known, noClones, new Map([['/x', 1]])),
      expected
    )
    // The path matches a repository that is not known.
    assert.deepStrictEqual(
      pruneWorkspaceRepositories(
        s,
        known,
        new Map([[CloneA, '/repos/new']]),
        new Map([['/repos/new', 7]])
      ),
      expected
    )
    // The path is a different spelling of the same location (exact match only).
    assert.deepStrictEqual(
      pruneWorkspaceRepositories(
        s,
        new Set([1, 7]),
        new Map([[CloneA, '/repos/new']]),
        new Map([['/repos/new/', 7]])
      ),
      expected
    )
  })

  it('prune of a clone whose repository already has a tab closes the clone tab and shows the existing one', () => {
    // The clone is shown in the active pane; the repository it became is a
    // hidden tab.
    const hidden = ws(
      [
        ['A', 1],
        ['B', CloneA],
      ],
      [['p1', 'B']]
    )
    const shown = ok(
      pruneWorkspaceRepositories(
        hidden,
        new Set([1]),
        new Map([[CloneA, '/a']]),
        new Map([['/a', 1]])
      )
    )
    assert.deepStrictEqual(tabIdsOf(shown), ['A'])
    assert.deepStrictEqual(paneTabIdsOf(shown), ['A'])
    assert.strictEqual(activeRepositoryId(shown), 1)

    // The repository it became is visible in another pane: that pane is focused.
    const elsewhere = ws(
      [
        ['A', 1],
        ['B', CloneA],
        ['C', 3],
      ],
      [
        ['p1', 'B'],
        ['p2', 'A'],
      ],
      'p1'
    )
    const focused = ok(
      pruneWorkspaceRepositories(
        elsewhere,
        new Set([1, 3]),
        new Map([[CloneA, '/a']]),
        new Map([['/a', 1]])
      )
    )
    assert.strictEqual(focused.tabs.filter(t => t.repositoryId === 1).length, 1)
    assert.ok(!focused.tabs.some(t => t.repositoryId === CloneA))
    assert.strictEqual(activeRepositoryId(focused), 1)
    assert.strictEqual(focused.activePaneId, 'p2')
  })

  it('prune handles two clones that became the same repository', () => {
    const s = ws(
      [
        ['A', CloneA],
        ['B', CloneB],
        ['C', 3],
      ],
      [
        ['p1', 'A'],
        ['p2', 'C'],
      ]
    )

    const next = ok(
      pruneWorkspaceRepositories(
        s,
        new Set([3, 7]),
        new Map([
          [CloneA, '/same'],
          [CloneB, '/same'],
        ]),
        new Map([['/same', 7]])
      )
    )

    assert.deepStrictEqual(next.tabs.map(t => t.repositoryId).sort(), [3, 7])
    assert.strictEqual(next.tabs.filter(t => t.repositoryId === 7).length, 1)
  })

  it('prune keeps a clone that is still known (in progress)', () => {
    const s = ws(
      [
        ['A', 1],
        ['B', CloneA],
      ],
      [
        ['p1', 'A'],
        ['p2', 'B'],
      ]
    )

    // The cloning repository is a known repository while it clones, so its
    // recorded path is not consulted.
    assert.strictEqual(
      pruneWorkspaceRepositories(
        s,
        new Set([1, CloneA]),
        new Map([[CloneA, '/a']]),
        new Map([['/a', 1]])
      ),
      s
    )
  })

  it('prune is idempotent and leaves its input untouched', () => {
    const s = ws(
      [
        ['A', 1],
        ['B', 2],
        ['C', CloneA],
      ],
      [
        ['p1', 'B'],
        ['p2', 'C'],
      ]
    )
    const before = JSON.stringify(s)
    const known = new Set([1, 7])
    const clones = new Map([[CloneA, '/a']])
    const paths = new Map([['/a', 7]])

    const once = pruneWorkspaceRepositories(s, known, clones, paths)
    assert.strictEqual(JSON.stringify(s), before)
    assert.strictEqual(
      pruneWorkspaceRepositories(once, known, clones, paths),
      once
    )
  })
})

/** A small seeded PRNG (mulberry32), so a failing run can be replayed. */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('pruneWorkspaceRepositories with random inputs', () => {
  const pool = [1, 2, 3, 4, 5, 6, CloneA, CloneB, 1_000_003]
  const paths = ['/p/0', '/p/1', '/p/2', '/p/3']

  it('prune keeps the invariants for random inputs', () => {
    let resolved = 0
    let removed = 0

    for (let seed = 1; seed <= 300; seed++) {
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)
      let next = 0
      const newId = () => `s${seed}-${++next}`

      try {
        // A random workspace, built with the reducers.
        let s: IWorkspaceState = emptyWorkspace
        const steps = 1 + int(14)
        for (let i = 0; i < steps; i++) {
          const repository = pool[int(pool.length)]
          switch (int(4)) {
            case 0:
              s = openRepository(s, repository, 'split', newId)
              break
            case 1:
              s = focusPane(s, s.panes[int(s.panes.length + 1)]?.id ?? 'none')
              break
            case 2:
              s = closePane(s, s.panes[int(s.panes.length + 1)]?.id ?? 'none')
              break
            default:
              s = openRepository(s, repository, 'tab', newId)
          }
          if (random() < 0.1 && s.tabs.length > 0) {
            s = closeTab(s, s.tabs[int(s.tabs.length)].id)
          }
        }
        ok(s)

        // Random knowledge: which repositories exist, where clones went.
        const known = new Set(pool.filter(() => random() < 0.6))
        const cloneTabPaths = new Map<number, string>()
        for (const id of pool.filter(r => r >= 1_000_000)) {
          if (random() < 0.7) {
            cloneTabPaths.set(id, paths[int(paths.length)])
          }
        }
        const repositoryIdByPath = new Map<string, number>()
        for (const path of paths) {
          if (random() < 0.6) {
            repositoryIdByPath.set(path, pool[int(pool.length)])
          }
        }

        const before = JSON.stringify(s)
        const result = ok(
          pruneWorkspaceRepositories(
            s,
            known,
            cloneTabPaths,
            repositoryIdByPath
          )
        )
        assert.strictEqual(JSON.stringify(s), before, 'the input is untouched')

        // What each tab should become, independently of the order of the work.
        const expectedRepositories = new Set<number>()
        for (const tab of s.tabs) {
          if (known.has(tab.repositoryId)) {
            expectedRepositories.add(tab.repositoryId)
            continue
          }
          const path = cloneTabPaths.get(tab.repositoryId)
          const target =
            path === undefined ? undefined : repositoryIdByPath.get(path)
          if (target !== undefined && known.has(target)) {
            expectedRepositories.add(target)
            resolved++
          } else {
            removed++
          }
        }
        assert.deepStrictEqual(
          new Set(result.tabs.map(t => t.repositoryId)),
          expectedRepositories
        )

        if (s.tabs.every(t => known.has(t.repositoryId))) {
          assert.strictEqual(result, s, 'nothing to prune returns the input')
        }

        // Tabs of known repositories keep their ids and their order.
        const keptIds = s.tabs
          .filter(t => known.has(t.repositoryId))
          .map(t => t.id)
        assert.deepStrictEqual(
          result.tabs.filter(t => keptIds.includes(t.id)).map(t => t.id),
          keptIds
        )

        // Pruning again changes nothing.
        assert.strictEqual(
          pruneWorkspaceRepositories(
            result,
            known,
            cloneTabPaths,
            repositoryIdByPath
          ),
          result,
          'prune is idempotent'
        )
      } catch (e) {
        throw new Error(`seed ${seed}: ${(e as Error).message}`)
      }
    }

    // Guards against a generator that never exercises the clone paths.
    assert.ok(resolved > 0, `resolved clones: ${resolved}`)
    assert.ok(removed > 0, `removed tabs: ${removed}`)
  })
})
