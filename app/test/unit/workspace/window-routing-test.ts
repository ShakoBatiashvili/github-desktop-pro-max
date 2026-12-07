import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  IWindowRoutingCandidate,
  IWindowWorkspaceSummary,
  MaxSummaryTabPaths,
  buildWindowWorkspaceSummary,
  emptyWindowWorkspaceSummary,
  isSameWindowWorkspaceSummary,
  parseWindowWorkspaceSummary,
  pickWindowForRepositoryPath,
} from '../../../src/lib/workspace/window-routing'
import {
  IWorkspaceState,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import { CloningRepository } from '../../../src/models/cloning-repository'
import { Repository } from '../../../src/models/repository'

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

const normalize = (p: string) => p.replace(/\/+$/, '')

function pick(
  candidates: ReadonlyArray<IWindowRoutingCandidate>,
  target: string
): number | null {
  return pickWindowForRepositoryPath(candidates, target, normalize, '/')
}

function candidate(
  windowId: number,
  activePath: string | null,
  tabPaths: ReadonlyArray<string>
): IWindowRoutingCandidate {
  return { windowId, activePath, tabPaths }
}

describe('pickWindowForRepositoryPath', () => {
  it('an active path wins over a background tab', () => {
    const w1 = candidate(1, '/r/a', ['/r/a'])
    const w2 = candidate(2, '/r/b', ['/r/b', '/r/a'])

    assert.strictEqual(pick([w1, w2], '/r/a'), 1)
    assert.strictEqual(pick([w2, w1], '/r/a'), 1)
  })

  it('a background tab routes to its window', () => {
    const w1 = candidate(1, '/r/a', ['/r/a'])
    const w2 = candidate(2, '/r/b', ['/r/b', '/r/c'])

    assert.strictEqual(pick([w1, w2], '/r/c'), 2)
    assert.strictEqual(pick([w2, w1], '/r/c'), 2)
  })

  it('a folder inside a repository routes to that repository', () => {
    const w1 = candidate(1, '/r/a', ['/r/a'])
    const w2 = candidate(2, '/r/b', ['/r/b', '/r/c'])

    assert.strictEqual(pick([w1, w2], '/r/c/src'), 2)
    assert.strictEqual(pick([w1, w2], '/r/a/src/deep/file.ts'), 1)
  })

  it('the most specific repository wins', () => {
    const w1 = candidate(1, null, ['/r'])
    const w2 = candidate(2, null, ['/r/nested'])

    assert.strictEqual(pick([w1, w2], '/r/nested/x'), 2)
    assert.strictEqual(pick([w2, w1], '/r/nested/x'), 2)
    assert.strictEqual(pick([w1, w2], '/r/other'), 1)
  })

  it('the first candidate wins a tie', () => {
    const w1 = candidate(1, null, ['/r/a'])
    const w2 = candidate(2, null, ['/r/a'])
    assert.strictEqual(pick([w1, w2], '/r/a'), 1)
    assert.strictEqual(pick([w2, w1], '/r/a'), 2)

    const a1 = candidate(1, '/r/a', ['/r/a'])
    const a2 = candidate(2, '/r/a', ['/r/a'])
    assert.strictEqual(pick([a2, a1], '/r/a/x'), 2)
  })

  it('a path that only shares a prefix does not match', () => {
    const w = candidate(1, '/r/a', ['/r/a'])
    assert.strictEqual(pick([w], '/r/ab'), null)
    assert.strictEqual(pick([w], '/r/ab/c'), null)
    assert.strictEqual(pick([w], '/r'), null)
  })

  it('no candidates or no match gives null', () => {
    assert.strictEqual(pick([], '/r/a'), null)
    assert.strictEqual(pick([candidate(1, null, [])], '/r/a'), null)
    assert.strictEqual(
      pick([candidate(1, '/r/b', ['/r/b', '/r/c'])], '/r/a'),
      null
    )
  })

  it('normalizes the target and the candidate paths before it compares', () => {
    const w1 = candidate(1, '/r/a/', ['/r/a/'])
    const w2 = candidate(2, null, ['/r/b//'])

    assert.strictEqual(pick([w1, w2], '/r/a'), 1)
    assert.strictEqual(pick([w1, w2], '/r/a//'), 1)
    assert.strictEqual(pick([w1, w2], '/r/b/'), 2)
    assert.strictEqual(pick([w1, w2], '/r/b/src/'), 2)
  })

  it('normalizes the target with the same function as the candidate paths', () => {
    // A normalize that does more than strip trailing separators (here: fold the
    // case, as on a case-insensitive file system). The target and the
    // candidates must both go through it, whichever side is written in capitals.
    const fold = (p: string) => p.toLowerCase().replace(/\/+$/, '')

    assert.strictEqual(
      pickWindowForRepositoryPath(
        [candidate(1, null, ['/r/a'])],
        '/R/A/src',
        fold,
        '/'
      ),
      1
    )
    assert.strictEqual(
      pickWindowForRepositoryPath(
        [candidate(2, '/R/Nested', ['/R/Nested'])],
        '/r/nested/x',
        fold,
        '/'
      ),
      2
    )
    // The prefix rule still holds after folding.
    assert.strictEqual(
      pickWindowForRepositoryPath(
        [candidate(1, null, ['/r/a'])],
        '/R/AB',
        fold,
        '/'
      ),
      null
    )
  })

  it('uses the separator it is given', () => {
    const backslash = (p: string) => p.replace(/\\+$/, '')
    const w = candidate(7, null, ['C:\\repos\\a'])

    assert.strictEqual(
      pickWindowForRepositoryPath([w], 'C:\\repos\\a\\src', backslash, '\\'),
      7
    )
    assert.strictEqual(
      pickWindowForRepositoryPath([w], 'C:\\repos\\ab', backslash, '\\'),
      null
    )
    // With the wrong separator the folder is not inside the repository.
    assert.strictEqual(
      pickWindowForRepositoryPath([w], 'C:\\repos\\a\\src', backslash, '/'),
      null
    )
  })

  it('treats an active path that is not among the tabs as a match', () => {
    const w = candidate(3, '/r/a', [])
    assert.strictEqual(pick([w], '/r/a/x'), 3)
  })

  it('an active path beats a longer background tab of another window', () => {
    // The rank puts "active" before "longest": the focused repository of w1
    // wins even though w2 holds the more specific repository in a tab.
    const w1 = candidate(1, '/r', ['/r'])
    const w2 = candidate(2, '/other', ['/other', '/r/nested'])
    assert.strictEqual(pick([w2, w1], '/r/nested/x'), 1)
  })

  it('the longest active path wins between active matches', () => {
    const w1 = candidate(1, '/r', ['/r'])
    const w2 = candidate(2, '/r/nested', ['/r/nested'])
    assert.strictEqual(pick([w1, w2], '/r/nested/x'), 2)
    assert.strictEqual(pick([w2, w1], '/r/nested/x'), 2)
  })

  it('does not change the candidates', () => {
    const candidates = [candidate(1, '/r/a', ['/r/a', '/r/b'])]
    const before = JSON.stringify(candidates)
    pick(candidates, '/r/b')
    assert.strictEqual(JSON.stringify(candidates), before)
  })

  describe('random inputs', () => {
    const Names = ['a', 'ab', 'b', 'a/b', 'a/b/c', 'c']

    function randomPath(random: () => number): string {
      const name = Names[Math.floor(random() * Names.length)]
      return `/r/${name}${random() < 0.2 ? '/' : ''}`
    }

    /** The plain definition of the rule, written without the optimisation. */
    function oracle(
      candidates: ReadonlyArray<IWindowRoutingCandidate>,
      target: string
    ): number | null {
      const t = normalize(target)
      const matches = (p: string) => {
        const n = normalize(p)
        return t === n || t.startsWith(n + '/')
      }

      let best: { id: number; active: boolean; length: number } | null = null
      for (const c of candidates) {
        const entries: Array<{ active: boolean; length: number }> = []
        if (c.activePath !== null && matches(c.activePath)) {
          entries.push({
            active: true,
            length: normalize(c.activePath).length,
          })
        }
        for (const p of c.tabPaths) {
          if (matches(p)) {
            entries.push({ active: false, length: normalize(p).length })
          }
        }
        for (const e of entries) {
          const better =
            best === null ||
            (e.active && !best.active) ||
            (e.active === best.active && e.length > best.length)
          if (better) {
            best = { id: c.windowId, ...e }
          }
        }
      }
      return best === null ? null : best.id
    }

    it('agrees with the plain definition of the rule', () => {
      for (let run = 0; run < 500; run++) {
        const seed = run + 1
        const random = mulberry32(seed)
        const int = (n: number) => Math.floor(random() * n)

        const candidates: IWindowRoutingCandidate[] = []
        for (let id = 1, n = int(5); id <= n; id++) {
          const tabPaths = Array.from({ length: int(4) }, () =>
            randomPath(random)
          )
          const activePath =
            random() < 0.3
              ? null
              : tabPaths.length > 0 && random() < 0.7
              ? tabPaths[int(tabPaths.length)]
              : randomPath(random)
          candidates.push({ windowId: id, activePath, tabPaths })
        }
        const target = randomPath(random) + (random() < 0.4 ? '/x/y' : '')

        assert.strictEqual(
          pick(candidates, target),
          oracle(candidates, target),
          `seed ${seed}: target ${target} candidates ${JSON.stringify(
            candidates
          )}`
        )
      }
    })
  })
})

function repo(name: string, id: number, alias: string | null = null) {
  return new Repository(`/repos/${name}`, id, null, false, alias)
}

/** One tab per repository, in the order given; one pane shows the tab at `shownIndex`. */
function workspaceOf(
  repositoryIds: ReadonlyArray<number>,
  shownIndex: number
): IWorkspaceState {
  if (repositoryIds.length === 0) {
    return emptyWorkspace
  }

  const tabs = repositoryIds.map((repositoryId, i) => ({
    id: `t${i + 1}`,
    repositoryId,
  }))
  return {
    tabs,
    panes: [{ id: 'p1', tabId: tabs[shownIndex].id }],
    activePaneId: 'p1',
    paneWidths: [1],
  }
}

describe('buildWindowWorkspaceSummary', () => {
  const a = repo('repo-a', 1)
  const b = repo('repo-b', 2)

  it('the summary lists tab paths in strip order and names the active repository', () => {
    // The repository list is not in strip order, and the pane shows tab B.
    const summary = buildWindowWorkspaceSummary(
      workspaceOf([a.id, b.id], 1),
      [b, a],
      b
    )

    assert.deepStrictEqual(summary, {
      activeRepositoryName: 'repo-b',
      tabRepositoryPaths: [a.path, b.path],
    })
  })

  it('the summary uses the alias as the name', () => {
    const aliased = repo('repo-b', 2, 'My Project')
    const summary = buildWindowWorkspaceSummary(
      workspaceOf([a.id, aliased.id], 1),
      [a, aliased],
      aliased
    )

    assert.strictEqual(summary.activeRepositoryName, 'My Project')
    assert.deepStrictEqual(summary.tabRepositoryPaths, [a.path, aliased.path])
  })

  it('without tabs the summary is the selected repository', () => {
    assert.deepStrictEqual(
      buildWindowWorkspaceSummary(emptyWorkspace, [a], a),
      {
        activeRepositoryName: 'repo-a',
        tabRepositoryPaths: [a.path],
      }
    )

    const aliased = repo('repo-a', 1, 'Alias A')
    assert.deepStrictEqual(
      buildWindowWorkspaceSummary(emptyWorkspace, [aliased], aliased),
      { activeRepositoryName: 'Alias A', tabRepositoryPaths: [aliased.path] }
    )

    assert.strictEqual(
      buildWindowWorkspaceSummary(emptyWorkspace, [a], null),
      emptyWindowWorkspaceSummary
    )
    assert.strictEqual(
      buildWindowWorkspaceSummary(emptyWorkspace, [], null),
      emptyWindowWorkspaceSummary
    )
  })

  it('the summary skips tabs of unknown repositories', () => {
    const summary = buildWindowWorkspaceSummary(
      workspaceOf([a.id, 99, b.id], 2),
      [a, b],
      b
    )

    assert.deepStrictEqual(summary, {
      activeRepositoryName: 'repo-b',
      tabRepositoryPaths: [a.path, b.path],
    })

    // Nothing known and nothing selected: the same as no tabs at all.
    assert.strictEqual(
      buildWindowWorkspaceSummary(workspaceOf([98, 99], 0), [a, b], null),
      emptyWindowWorkspaceSummary
    )
  })

  it('a cloning repository gives its clone path and its name', () => {
    const cloning = new CloningRepository(
      '/clones/new-project',
      'https://example.com/team/new-project.git'
    )

    const summary = buildWindowWorkspaceSummary(
      workspaceOf([a.id, cloning.id], 1),
      [a, cloning],
      cloning
    )
    assert.deepStrictEqual(summary, {
      activeRepositoryName: 'new-project',
      tabRepositoryPaths: [a.path, '/clones/new-project'],
    })

    // The one-repository path takes a cloning repository too.
    assert.deepStrictEqual(
      buildWindowWorkspaceSummary(emptyWorkspace, [cloning], cloning),
      {
        activeRepositoryName: 'new-project',
        tabRepositoryPaths: ['/clones/new-project'],
      }
    )
  })

  it('the name comes from the selected repository, and is null when none is selected', () => {
    const summary = buildWindowWorkspaceSummary(
      workspaceOf([a.id, b.id], 0),
      [a, b],
      null
    )

    assert.deepStrictEqual(summary, {
      activeRepositoryName: null,
      tabRepositoryPaths: [a.path, b.path],
    })
  })

  it('does not change its inputs', () => {
    const workspace = workspaceOf([a.id, b.id], 1)
    const repositories = [b, a]
    const before = JSON.stringify({ workspace, repositories })

    buildWindowWorkspaceSummary(workspace, repositories, b)

    assert.strictEqual(JSON.stringify({ workspace, repositories }), before)
  })
})

describe('emptyWindowWorkspaceSummary', () => {
  it('has no name and no tabs, and cannot be changed', () => {
    assert.deepStrictEqual(emptyWindowWorkspaceSummary, {
      activeRepositoryName: null,
      tabRepositoryPaths: [],
    })
    assert.ok(Object.isFrozen(emptyWindowWorkspaceSummary))
    assert.ok(Object.isFrozen(emptyWindowWorkspaceSummary.tabRepositoryPaths))
  })
})

describe('isSameWindowWorkspaceSummary', () => {
  const summary = (
    activeRepositoryName: string | null,
    tabRepositoryPaths: ReadonlyArray<string>
  ): IWindowWorkspaceSummary => ({ activeRepositoryName, tabRepositoryPaths })

  it('summaries compare by value', () => {
    assert.ok(
      isSameWindowWorkspaceSummary(
        summary('a', ['/r/a', '/r/b']),
        summary('a', ['/r/a', '/r/b'])
      )
    )
    assert.ok(
      isSameWindowWorkspaceSummary(
        summary(null, []),
        emptyWindowWorkspaceSummary
      )
    )
    assert.ok(
      isSameWindowWorkspaceSummary(
        emptyWindowWorkspaceSummary,
        emptyWindowWorkspaceSummary
      )
    )

    // A different name, order, length or path is a different summary.
    const base = summary('a', ['/r/a', '/r/b'])
    assert.ok(
      !isSameWindowWorkspaceSummary(base, summary('b', base.tabRepositoryPaths))
    )
    assert.ok(
      !isSameWindowWorkspaceSummary(
        base,
        summary(null, base.tabRepositoryPaths)
      )
    )
    assert.ok(
      !isSameWindowWorkspaceSummary(base, summary('a', ['/r/b', '/r/a']))
    )
    assert.ok(!isSameWindowWorkspaceSummary(base, summary('a', ['/r/a'])))
    assert.ok(
      !isSameWindowWorkspaceSummary(
        base,
        summary('a', ['/r/a', '/r/b', '/r/c'])
      )
    )
    assert.ok(
      !isSameWindowWorkspaceSummary(base, summary('a', ['/r/a', '/r/c']))
    )
  })
})

describe('parseWindowWorkspaceSummary', () => {
  it('accepts a summary and returns its two fields', () => {
    assert.deepStrictEqual(
      parseWindowWorkspaceSummary({
        activeRepositoryName: 'repo-a',
        tabRepositoryPaths: ['/r/a', '/r/b'],
      }),
      { activeRepositoryName: 'repo-a', tabRepositoryPaths: ['/r/a', '/r/b'] }
    )
  })

  it('accepts no name and no tabs', () => {
    assert.deepStrictEqual(
      parseWindowWorkspaceSummary({
        activeRepositoryName: null,
        tabRepositoryPaths: [],
      }),
      { activeRepositoryName: null, tabRepositoryPaths: [] }
    )
  })

  it('rejects a value that is not an object with the two fields', () => {
    for (const value of [
      null,
      undefined,
      'summary',
      42,
      true,
      [],
      ['repo-a', ['/r/a']],
      {},
      { activeRepositoryName: null },
      { tabRepositoryPaths: [] },
    ]) {
      assert.strictEqual(
        parseWindowWorkspaceSummary(value),
        null,
        `value ${JSON.stringify(value)}`
      )
    }
  })

  it('rejects a name that is not a string or null', () => {
    for (const activeRepositoryName of [undefined, 5, true, {}, ['a']]) {
      assert.strictEqual(
        parseWindowWorkspaceSummary({
          activeRepositoryName,
          tabRepositoryPaths: ['/r/a'],
        }),
        null,
        `name ${JSON.stringify(activeRepositoryName)}`
      )
    }
  })

  it('rejects tab paths that are not an array of strings', () => {
    // A sparse array has holes that `every` would skip.
    const sparse = new Array<string>(2)

    for (const tabRepositoryPaths of [
      undefined,
      null,
      '/r/a',
      { 0: '/r/a', length: 1 },
      [1],
      ['/r/a', null],
      [['/r/a']],
      [{ path: '/r/a' }],
      sparse,
    ]) {
      assert.strictEqual(
        parseWindowWorkspaceSummary({
          activeRepositoryName: 'repo-a',
          tabRepositoryPaths,
        }),
        null,
        `paths ${JSON.stringify(tabRepositoryPaths)}`
      )
    }
  })

  it('accepts up to the limit of tab paths and rejects more', () => {
    const paths = (count: number) =>
      Array.from({ length: count }, (_, i) => `/r/${i}`)

    assert.strictEqual(MaxSummaryTabPaths, 200)
    assert.deepStrictEqual(
      parseWindowWorkspaceSummary({
        activeRepositoryName: null,
        tabRepositoryPaths: paths(MaxSummaryTabPaths),
      })?.tabRepositoryPaths.length,
      MaxSummaryTabPaths
    )
    assert.strictEqual(
      parseWindowWorkspaceSummary({
        activeRepositoryName: null,
        tabRepositoryPaths: paths(MaxSummaryTabPaths + 1),
      }),
      null
    )
  })

  it('drops fields it does not know and copies the paths', () => {
    const paths = ['/r/a']
    const parsed = parseWindowWorkspaceSummary({
      activeRepositoryName: 'repo-a',
      tabRepositoryPaths: paths,
      extra: 'ignored',
      selectedRepositoryPath: '/r/a',
    })

    assert.ok(parsed !== null)
    assert.deepStrictEqual(Object.keys(parsed).sort(), [
      'activeRepositoryName',
      'tabRepositoryPaths',
    ])
    assert.deepStrictEqual(parsed.tabRepositoryPaths, ['/r/a'])
    assert.notStrictEqual(parsed.tabRepositoryPaths, paths)
  })
})
