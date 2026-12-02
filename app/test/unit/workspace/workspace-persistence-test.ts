import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  IWorkspaceState,
  MaxPanes,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import {
  deserializeWorkspace,
  serializeWorkspace,
} from '../../../src/lib/workspace/workspace-persistence'
import {
  closePane,
  closeTab,
  focusPane,
  openRepository,
  reorderTab,
  resizePanes,
} from '../../../src/lib/workspace/workspace-reducers'

/** The invariants of the brief, checked on everything `deserializeWorkspace` returns. */
function assertInvariants(s: IWorkspaceState) {
  const unique = (values: ReadonlyArray<unknown>) =>
    new Set(values).size === values.length

  const tabIds = s.tabs.map(t => t.id)
  assert.ok(unique(tabIds), 'tab ids are unique')
  assert.ok(
    unique(s.tabs.map(t => t.repositoryId)),
    'a repository has at most one tab'
  )
  assert.ok(unique(s.panes.map(p => p.id)), 'pane ids are unique')
  assert.ok(unique(s.panes.map(p => p.tabId)), 'a tab is in at most one pane')
  for (const pane of s.panes) {
    assert.ok(tabIds.includes(pane.tabId), 'a pane shows an existing tab')
  }

  assert.ok(s.panes.length <= MaxPanes, 'at most MaxPanes panes')
  assert.strictEqual(
    s.panes.length === 0,
    s.tabs.length === 0,
    'panes exist exactly when tabs exist'
  )

  assert.strictEqual(s.paneWidths.length, s.panes.length, 'one width per pane')
  for (const width of s.paneWidths) {
    assert.ok(Number.isFinite(width) && width > 0, `width ${width} is positive`)
  }
  if (s.panes.length > 0) {
    const sum = s.paneWidths.reduce((a, b) => a + b, 0)
    assert.ok(Math.abs(sum - 1) <= 1e-9, `widths sum to 1 (got ${sum})`)
  }

  if (s.panes.length === 0) {
    assert.strictEqual(s.activePaneId, null)
  } else {
    assert.ok(
      s.panes.some(p => p.id === s.activePaneId),
      'the active pane is a pane'
    )
  }
}

/**
 * Deserializes the JSON of a version 1 workspace made of the given parts, with
 * the given repository ids valid, and checks the invariants of the result.
 */
function load(
  parts: Record<string, unknown>,
  valid: ReadonlyArray<number> = [1, 2, 3, 4, 5]
): IWorkspaceState {
  const json = JSON.stringify({ version: 1, ...parts })
  const s = deserializeWorkspace(json, new Set(valid))
  assertInvariants(s)
  return s
}

/** A small seeded PRNG (mulberry32), so that a failing case can be replayed. */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A valid workspace made by a random sequence of reducer calls (repositories
 * 1 to 6), mostly with several tabs and panes.
 */
function randomWorkspace(random: () => number): IWorkspaceState {
  const int = (n: number) => Math.floor(random() * n)
  const pick = (values: ReadonlyArray<string>) =>
    values.length === 0 ? 'none' : values[int(values.length)]
  let next = 0
  const newId = () => `id-${++next}`

  let s = emptyWorkspace
  for (let steps = 1 + int(14); steps > 0; steps--) {
    const repositoryId = 1 + int(6)
    switch (int(9)) {
      case 0:
      case 1:
        s = openRepository(s, repositoryId, 'split', newId)
        break
      case 2:
      case 3:
        s = openRepository(s, repositoryId, 'tab', newId)
        break
      case 4:
        s = focusPane(s, pick(s.panes.map(p => p.id)))
        break
      case 5:
        s = closeTab(s, pick(s.tabs.map(t => t.id)))
        break
      case 6:
        s = closePane(s, pick(s.panes.map(p => p.id)))
        break
      case 7:
        s = reorderTab(s, pick(s.tabs.map(t => t.id)), int(6))
        break
      default:
        s = resizePanes(
          s,
          s.paneWidths.map(() => 0.1 + random())
        )
    }
  }
  return s
}

/** The parts of a saved workspace, as plain JSON that a test can damage. */
interface ISavedDocument {
  version: unknown
  tabs: unknown
  panes: unknown
  activePaneId: unknown
  paneWidths: unknown
}

const tab = (id: string, repositoryId: number) => ({ id, repositoryId })
const pane = (id: string, tabId: string) => ({ id, tabId })

const threePaneState: IWorkspaceState = {
  tabs: [tab('a', 1), tab('b', 2), tab('c', 3), tab('d', 4)],
  panes: [pane('p1', 'a'), pane('p2', 'c'), pane('p3', 'b')],
  activePaneId: 'p2',
  paneWidths: [0.5, 0.3, 0.2],
}

describe('serializeWorkspace', () => {
  it('writes version 1 with tabs, panes, activePaneId and paneWidths', () => {
    assert.deepStrictEqual(JSON.parse(serializeWorkspace(threePaneState)), {
      version: 1,
      tabs: threePaneState.tabs,
      panes: threePaneState.panes,
      activePaneId: 'p2',
      paneWidths: [0.5, 0.3, 0.2],
    })
  })

  it('writes the empty workspace', () => {
    assert.deepStrictEqual(JSON.parse(serializeWorkspace(emptyWorkspace)), {
      version: 1,
      tabs: [],
      panes: [],
      activePaneId: null,
      paneWidths: [],
    })
  })

  it('returns a string', () => {
    assert.strictEqual(typeof serializeWorkspace(threePaneState), 'string')
  })
})

describe('deserializeWorkspace', () => {
  it('round-trips a valid state', () => {
    const ids = new Set([1, 2, 3, 4])
    for (const s of [emptyWorkspace, threePaneState]) {
      const back = deserializeWorkspace(serializeWorkspace(s), ids)
      assert.deepStrictEqual(back, s)
      assertInvariants(back)
    }
  })

  it('round-trips widths that do not add up to exactly 1 in floating point', () => {
    const s: IWorkspaceState = {
      tabs: [tab('a', 1), tab('b', 2), tab('c', 3)],
      panes: [pane('p1', 'a'), pane('p2', 'b'), pane('p3', 'c')],
      activePaneId: 'p3',
      paneWidths: [0.1, 0.2, 0.7],
    }
    assert.deepStrictEqual(
      deserializeWorkspace(serializeWorkspace(s), new Set([1, 2, 3])),
      s
    )
  })

  it('round-trips states built by the reducers', () => {
    let n = 0
    const newId = () => `id-${++n}`
    let s = emptyWorkspace
    s = openRepository(s, 5, 'tab', newId)
    s = openRepository(s, 3, 'split', newId)
    s = openRepository(s, 1, 'split', newId)
    s = openRepository(s, 2, 'tab', newId)
    const back = deserializeWorkspace(
      serializeWorkspace(s),
      new Set([1, 2, 3, 5])
    )
    assert.deepStrictEqual(back, s)
  })

  it('deserialize drops unknown repository ids', () => {
    const s = load(
      {
        tabs: [tab('a', 1), tab('b', 2), tab('c', 3)],
        panes: [pane('p1', 'a'), pane('p2', 'b'), pane('p3', 'c')],
        activePaneId: 'p2',
        paneWidths: [0.5, 0.3, 0.2],
      },
      [1, 3]
    )
    assert.deepStrictEqual(s.tabs, [tab('a', 1), tab('c', 3)])
    // The pane that showed the dropped tab goes with it.
    assert.deepStrictEqual(s.panes, [pane('p1', 'a'), pane('p3', 'c')])
    // Its width no longer lines up with the panes: equal fractions.
    assert.deepStrictEqual(s.paneWidths, [0.5, 0.5])
    // The active pane was dropped: the first pane takes over.
    assert.strictEqual(s.activePaneId, 'p1')
  })

  it('deserialize drops every tab when no repository id is valid', () => {
    const s = load(
      {
        tabs: [tab('a', 1), tab('b', 2)],
        panes: [pane('p1', 'a')],
        activePaneId: 'p1',
        paneWidths: [1],
      },
      []
    )
    assert.deepStrictEqual(s, emptyWorkspace)
  })

  it('deserialize drops duplicate repositories', () => {
    const s = load({
      tabs: [tab('a', 1), tab('b', 2), tab('c', 1), tab('d', 3)],
      panes: [pane('p1', 'a'), pane('p2', 'c'), pane('p3', 'd')],
      activePaneId: 'p3',
      paneWidths: [0.5, 0.25, 0.25],
    })
    // The first tab of a repository wins.
    assert.deepStrictEqual(s.tabs, [tab('a', 1), tab('b', 2), tab('d', 3)])
    // The pane that pointed at the dropped duplicate goes too.
    assert.deepStrictEqual(s.panes, [pane('p1', 'a'), pane('p3', 'd')])
    assert.strictEqual(s.activePaneId, 'p3')
  })

  it('deserialize drops duplicate tab ids and duplicate pane ids', () => {
    const s = load({
      tabs: [tab('a', 1), tab('a', 2), tab('b', 3)],
      panes: [pane('p1', 'a'), pane('p1', 'b'), pane('p2', 'b')],
      activePaneId: 'p2',
      paneWidths: [0.5, 0.25, 0.25],
    })
    assert.deepStrictEqual(s.tabs, [tab('a', 1), tab('b', 3)])
    assert.deepStrictEqual(s.panes, [pane('p1', 'a'), pane('p2', 'b')])
    assert.strictEqual(s.activePaneId, 'p2')
  })

  it('deserialize drops panes that repeat a tab or point at an unknown tab', () => {
    const s = load({
      tabs: [tab('a', 1), tab('b', 2)],
      panes: [pane('p1', 'a'), pane('p2', 'a'), pane('p3', 'ghost')],
      activePaneId: 'p2',
      paneWidths: [0.4, 0.3, 0.3],
    })
    assert.deepStrictEqual(s.panes, [pane('p1', 'a')])
    assert.deepStrictEqual(s.paneWidths, [1])
    assert.strictEqual(s.activePaneId, 'p1')
    // The tab that no pane shows stays in the strip.
    assert.deepStrictEqual(s.tabs, [tab('a', 1), tab('b', 2)])
  })

  it('deserialize clamps to 3 panes and repairs widths', () => {
    const tabs = [tab('a', 1), tab('b', 2), tab('c', 3), tab('d', 4)]
    const panes = [
      pane('p1', 'a'),
      pane('p2', 'b'),
      pane('p3', 'c'),
      pane('p4', 'd'),
    ]

    // Four panes: the first three stay. Four widths do not fit three panes.
    const clamped = load({
      tabs,
      panes,
      activePaneId: 'p4',
      paneWidths: [0.4, 0.3, 0.2, 0.1],
    })
    assert.deepStrictEqual(clamped.panes, panes.slice(0, 3))
    assert.deepStrictEqual(clamped.tabs, tabs)
    assert.strictEqual(clamped.paneWidths.length, 3)
    for (const width of clamped.paneWidths) {
      assert.ok(Math.abs(width - 1 / 3) <= 1e-9)
    }
    // The active pane was clamped away: the first pane takes over.
    assert.strictEqual(clamped.activePaneId, 'p1')

    const threePanes = panes.slice(0, 3)
    const withWidths = (paneWidths: unknown) =>
      load({ tabs, panes: threePanes, activePaneId: 'p2', paneWidths })

    // Widths that sum to something else are normalized.
    const normalized = withWidths([2, 1, 1]).paneWidths
    assert.deepStrictEqual(normalized, [0.5, 0.25, 0.25])

    // Missing or invalid widths become equal fractions.
    for (const bad of [
      undefined,
      null,
      'wide',
      {},
      [],
      [0.5, 0.5],
      [0.25, 0.25, 0.25, 0.25],
      [0.5, null, 0.5],
      [0.5, '0.5', 0.5],
      [0.5, -0.1, 0.6],
      [0, 0, 0],
    ]) {
      const widths = withWidths(bad).paneWidths
      assert.strictEqual(widths.length, 3, JSON.stringify(bad))
      for (const width of widths) {
        assert.ok(Math.abs(width - 1 / 3) <= 1e-9, JSON.stringify(bad))
      }
    }
  })

  it('deserialize falls back to equal fractions when normalizing underflows a width to 0', () => {
    // 1e-320 / 1e300 is 0 in floating point: a pane of width 0 is not valid.
    const s = load({
      tabs: [tab('a', 1), tab('b', 2)],
      panes: [pane('p1', 'a'), pane('p2', 'b')],
      activePaneId: 'p1',
      paneWidths: [1e-320, 1e300],
    })
    assert.deepStrictEqual(s.paneWidths, [0.5, 0.5])
    assert.strictEqual(s.panes.length, 2)
  })

  it('deserialize repairs the active pane', () => {
    const base = {
      tabs: [tab('a', 1), tab('b', 2)],
      panes: [pane('p1', 'a'), pane('p2', 'b')],
      paneWidths: [0.5, 0.5],
    }
    assert.strictEqual(load({ ...base, activePaneId: 'p2' }).activePaneId, 'p2')
    for (const bad of [undefined, null, 'ghost', 7, {}, '']) {
      assert.strictEqual(
        load({ ...base, activePaneId: bad }).activePaneId,
        'p1',
        JSON.stringify(bad)
      )
    }
  })

  it('deserialize gives a pane to a tab strip whose panes were all lost', () => {
    const s = load({
      tabs: [tab('a', 1), tab('b', 2)],
      panes: [],
      activePaneId: null,
      paneWidths: [],
    })
    assert.deepStrictEqual(s.tabs, [tab('a', 1), tab('b', 2)])
    assert.strictEqual(s.panes.length, 1)
    assert.strictEqual(s.panes[0].tabId, 'a')
    assert.deepStrictEqual(s.paneWidths, [1])
    assert.strictEqual(s.activePaneId, s.panes[0].id)
  })

  it('deserialize drops malformed tab and pane entries but keeps the rest', () => {
    const s = load({
      tabs: [
        tab('a', 1),
        null,
        'b',
        { id: 'c' },
        { repositoryId: 3 },
        { id: 7, repositoryId: 3 },
        { id: 'd', repositoryId: '4' },
        tab('e', 5),
      ],
      panes: [
        pane('p1', 'a'),
        null,
        { id: 'p2' },
        { tabId: 'e' },
        { id: 'p3', tabId: 5 },
        pane('p4', 'e'),
      ],
      activePaneId: 'p4',
      paneWidths: [0.5, 0.5],
    })
    assert.deepStrictEqual(s.tabs, [tab('a', 1), tab('e', 5)])
    assert.deepStrictEqual(s.panes, [pane('p1', 'a'), pane('p4', 'e')])
    assert.strictEqual(s.activePaneId, 'p4')
  })

  it('deserialize returns the empty workspace for malformed JSON or null', () => {
    const ids = new Set([1, 2, 3])
    assert.deepStrictEqual(deserializeWorkspace(null, ids), emptyWorkspace)
    assert.deepStrictEqual(deserializeWorkspace('', ids), emptyWorkspace)
    assert.deepStrictEqual(deserializeWorkspace('{', ids), emptyWorkspace)
    assert.deepStrictEqual(
      deserializeWorkspace('not json', ids),
      emptyWorkspace
    )
    assert.deepStrictEqual(
      deserializeWorkspace('{"version":1,"tabs":[', ids),
      emptyWorkspace
    )
  })

  it('returns the empty workspace for something that is not a string', () => {
    const ids = new Set([1, 2, 3])
    for (const value of [undefined, 1, true, {}, [], () => 'x']) {
      const s = deserializeWorkspace(value as unknown as string | null, ids)
      assert.deepStrictEqual(s, emptyWorkspace)
    }
  })

  it('returns the empty workspace for the wrong version or the wrong shape', () => {
    const ids = new Set([1, 2, 3])
    const good = {
      tabs: [tab('a', 1)],
      panes: [pane('p1', 'a')],
      activePaneId: 'p1',
      paneWidths: [1],
    }
    const bad: ReadonlyArray<unknown> = [
      null,
      1,
      'x',
      true,
      [],
      [good],
      {},
      { ...good },
      { ...good, version: 0 },
      { ...good, version: 2 },
      { ...good, version: '1' },
      { ...good, version: null },
      { version: 1, tabs: 'a', panes: [], activePaneId: null, paneWidths: [] },
      { version: 1, tabs: {}, panes: [], activePaneId: null, paneWidths: [] },
      { ...good, version: 1, panes: undefined },
      { ...good, version: 1, panes: {} },
      { ...good, version: 1, tabs: undefined },
    ]
    for (const value of bad) {
      assert.deepStrictEqual(
        deserializeWorkspace(JSON.stringify(value), ids),
        emptyWorkspace,
        JSON.stringify(value)
      )
    }
    // The same state with the right version loads.
    assert.strictEqual(load(good, [1]).tabs.length, 1)
  })

  it('never throws and keeps the invariants for damaged saved workspaces (1000 cases)', t => {
    const random = mulberry32(2024)
    const int = (n: number) => Math.floor(random() * n)
    const pick = <T>(values: ReadonlyArray<T>): T => values[int(values.length)]
    const entries = (value: unknown): Array<Record<string, unknown>> =>
      Array.isArray(value) ? value : []
    const widthsOfLength = (
      count: number,
      width: (i: number) => unknown
    ): unknown => Array.from({ length: count }, (_, i) => width(i))
    const hostileValues: ReadonlyArray<unknown> = [
      null,
      0,
      -1,
      1.5,
      1e308,
      '1',
      'a',
      true,
      [],
      {},
      [1],
    ]

    // Each damages a saved document in one way. They find their targets in the
    // document itself, because earlier damage may have changed it.
    const damages: ReadonlyArray<(doc: ISavedDocument) => void> = [
      // Repeat a tab entry: same id, same repository.
      doc => {
        const tabs = entries(doc.tabs)
        if (tabs.length > 0) {
          tabs.push({ ...pick(tabs) })
        }
      },
      // Same repository under another tab id.
      doc => {
        const tabs = entries(doc.tabs)
        if (tabs.length > 0) {
          tabs.push({ ...pick(tabs), id: `dup-${int(1000)}` })
        }
      },
      // Drop a tab entry or a pane entry.
      doc => {
        entries(doc.tabs).splice(int(3), 1)
      },
      doc => {
        entries(doc.panes).splice(int(3), 1)
      },
      // Repeat a pane entry: same id, same tab.
      doc => {
        const panes = entries(doc.panes)
        if (panes.length > 0) {
          panes.push({ ...pick(panes) })
        }
      },
      // A second pane for a tab that is already shown.
      doc => {
        const panes = entries(doc.panes)
        if (panes.length > 0) {
          panes.push({ ...pick(panes), id: `extra-${int(1000)}` })
        }
      },
      // More panes than MaxPanes, for tabs that may or may not be shown.
      doc => {
        const tabs = entries(doc.tabs)
        for (let i = int(4); i >= 0 && tabs.length > 0; i--) {
          entries(doc.panes).push({
            id: `extra-${int(1000)}`,
            tabId: pick(tabs).id,
          })
        }
      },
      // Point a pane at another tab, or at a tab that is not there.
      doc => {
        const panes = entries(doc.panes)
        const tabs = entries(doc.tabs)
        if (panes.length > 0) {
          pick(panes).tabId =
            random() < 0.3 || tabs.length === 0 ? 'ghost' : pick(tabs).id
        }
      },
      // Give a tab a repository that is not valid.
      doc => {
        const tabs = entries(doc.tabs)
        if (tabs.length > 0) {
          pick(tabs).repositoryId = 99
        }
      },
      // Retype a field of a tab or a pane.
      doc => {
        const all = [...entries(doc.tabs), ...entries(doc.panes)]
        if (all.length > 0) {
          const entry = pick(all)
          entry[pick(Object.keys(entry))] = pick(hostileValues)
        }
      },
      // Make the active pane something else.
      doc => {
        doc.activePaneId = pick([
          pick([...entries(doc.panes), { id: 'none' }]).id,
          'ghost',
          null,
          7,
          {},
        ])
      },
      // Hostile widths: wrong length, overflow, underflow, zero, negative,
      // NaN (which JSON turns into null), numbers as strings, sums that are not 1.
      doc => {
        const count = entries(doc.panes).length
        doc.paneWidths = pick([
          [],
          null,
          'wide',
          {},
          [0.5],
          widthsOfLength(count, () => 1e308),
          widthsOfLength(count, i => (i === 0 ? 1e-320 : 1e300)),
          widthsOfLength(count, () => 0),
          widthsOfLength(count, i => (i === 0 ? -1 : 1)),
          widthsOfLength(count, i => (i === 0 ? Number.NaN : 1)),
          widthsOfLength(count, i => (i === 0 ? '0.5' : 0.5)),
          widthsOfLength(count, () => 0.37 * (1 + int(5))),
          widthsOfLength(count + 1, () => 1 / (count + 1)),
        ])
      },
      // The occasional broken shape or version.
      doc => {
        const broken = pick(['version', 'tabs', 'panes'] as const)
        doc[broken] = pick([2, '1', null, {}, 'x'])
      },
    ]

    const allIds = new Set([1, 2, 3, 4, 5, 6])
    const total = 1000
    let nonEmpty = 0
    let damagedCases = 0
    let damagedNonEmpty = 0

    for (let i = 0; i < total; i++) {
      const original = randomWorkspace(random)
      const doc: ISavedDocument = JSON.parse(serializeWorkspace(original))
      const applied: number[] = []
      for (let damage = int(4); damage > 0; damage--) {
        const which = int(damages.length)
        applied.push(which)
        damages[which](doc)
      }

      // Mostly every repository is valid; sometimes some are gone.
      const valid =
        random() < 0.75
          ? allIds
          : new Set([...allIds].filter(() => random() < 0.7))
      const json = JSON.stringify(doc)

      let result: IWorkspaceState
      try {
        result = deserializeWorkspace(json, valid)
        assertInvariants(result)
        for (const { repositoryId } of result.tabs) {
          assert.ok(valid.has(repositoryId), 'only valid repositories are kept')
        }
        if (applied.length === 0 && valid === allIds) {
          assert.deepStrictEqual(result, original, 'an undamaged save loads')
        }
      } catch (e) {
        assert.fail(
          `case ${i} (damage ${JSON.stringify(applied)}) of ${json}: ${
            (e as Error).message
          }`
        )
      }

      if (applied.length > 0) {
        damagedCases++
      }
      if (result.tabs.length > 0) {
        nonEmpty++
        if (applied.length > 0) {
          damagedNonEmpty++
        }
      }
    }

    t.diagnostic(
      `${nonEmpty} of ${total} results are not the empty workspace, ` +
        `${damagedNonEmpty} of ${damagedCases} damaged ones`
    )
    // Guards against a generator that only makes documents that load as empty.
    assert.ok(nonEmpty >= total * 0.3, `only ${nonEmpty} of ${total} loaded`)
    assert.ok(
      damagedNonEmpty >= damagedCases * 0.3,
      `only ${damagedNonEmpty} of ${damagedCases} damaged documents loaded`
    )
  })

  it('never throws and keeps the invariants for random JSON values (500 values)', () => {
    // Random JSON almost never has the shape of a workspace, so this only
    // checks that anything at all is read without throwing.
    let seed = 12345
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const int = (n: number) => Math.floor(random() * n)
    const keys = ['version', 'tabs', 'panes', 'activePaneId', 'paneWidths']
    const ids = ['a', 'b', 'c', 'p1', 'p2', 'p3', 'p4']

    function randomValue(depth: number): unknown {
      switch (int(depth > 2 ? 6 : 9)) {
        case 0:
          return null
        case 1:
          return int(6) - 1
        case 2:
          return random() * 2 - 0.5
        case 3:
          return ids[int(ids.length)]
        case 4:
          return random() < 0.5
        case 5:
          return int(5) === 0 ? 1e308 : 0.25
        case 6:
          return Array.from({ length: int(5) }, () => randomValue(depth + 1))
        case 7:
          return { id: ids[int(ids.length)], repositoryId: int(7) - 1 }
        default:
          return { id: ids[int(ids.length)], tabId: ids[int(ids.length)] }
      }
    }

    for (let i = 0; i < 500; i++) {
      const value: Record<string, unknown> = { version: 1 }
      for (const key of keys) {
        if (random() < 0.9) {
          value[key] = randomValue(0)
        }
      }
      const json = JSON.stringify(value)
      try {
        assertInvariants(deserializeWorkspace(json, new Set([1, 2, 3, 4])))
      } catch (e) {
        assert.fail(`${json}: ${(e as Error).message}`)
      }
    }
  })
})
