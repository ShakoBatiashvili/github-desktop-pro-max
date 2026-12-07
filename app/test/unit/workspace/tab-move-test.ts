import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  AdoptTabResult,
  IDropWindow,
  IMoveTabTargetWindow,
  MaxMoveTabPathLength,
  MoveTabResult,
  canMoveTab,
  canMoveTabToNewWindow,
  isAdoptTabResult,
  isMoveTabRequest,
  moveTabFailureMessage,
  moveTargetForDrop,
  moveTargetLabels,
  shouldReleaseSourceTab,
  tabDropTarget,
} from '../../../src/lib/workspace/tab-move'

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

const AllResults: ReadonlyArray<MoveTabResult> = [
  'opened',
  'focused',
  'failed',
  'target-gone',
  'timed-out',
]

describe('shouldReleaseSourceTab', () => {
  it('only opened and focused release the source tab', () => {
    assert.strictEqual(shouldReleaseSourceTab('opened'), true)
    assert.strictEqual(shouldReleaseSourceTab('focused'), true)
    assert.strictEqual(shouldReleaseSourceTab('failed'), false)
    assert.strictEqual(shouldReleaseSourceTab('target-gone'), false)
    assert.strictEqual(shouldReleaseSourceTab('timed-out'), false)
  })
})

describe('moveTabFailureMessage', () => {
  it('failure messages', () => {
    assert.strictEqual(moveTabFailureMessage('opened'), null)
    assert.strictEqual(moveTabFailureMessage('focused'), null)
    assert.strictEqual(
      moveTabFailureMessage('target-gone'),
      'The other window closed before it could take the tab. The tab stays here.'
    )
    assert.strictEqual(
      moveTabFailureMessage('timed-out'),
      'The other window did not respond. The tab stays here.'
    )
    assert.strictEqual(
      moveTabFailureMessage('failed'),
      'The tab could not be moved. It stays here.'
    )
  })

  it('a result has a message exactly when it keeps the tab in the source window', () => {
    for (const result of AllResults) {
      assert.strictEqual(
        moveTabFailureMessage(result) === null,
        shouldReleaseSourceTab(result),
        result
      )
    }
  })
})

describe('isAdoptTabResult', () => {
  it('isAdoptTabResult accepts only the three results', () => {
    const adopt: ReadonlyArray<AdoptTabResult> = ['opened', 'focused', 'failed']
    for (const value of adopt) {
      assert.strictEqual(isAdoptTabResult(value), true, value)
    }
    for (const value of ['timed-out', 'target-gone', 1, null]) {
      assert.strictEqual(isAdoptTabResult(value), false, String(value))
    }
  })

  it('rejects other values, including look-alikes', () => {
    for (const value of [
      undefined,
      '',
      'Opened',
      'opened ',
      true,
      {},
      [],
      ['opened'],
      { toString: () => 'opened' },
    ]) {
      assert.strictEqual(isAdoptTabResult(value), false, String(value))
    }
  })
})

describe('isMoveTabRequest', () => {
  const valid = {
    repositoryId: 7,
    path: '/r/a',
    target: { kind: 'window', windowId: 3 },
  }

  it('accepts a request for an open window or a new one', () => {
    assert.strictEqual(isMoveTabRequest(valid), true)
    assert.strictEqual(
      isMoveTabRequest({ ...valid, target: { kind: 'new-window', at: null } }),
      true
    )
    assert.strictEqual(
      isMoveTabRequest({
        ...valid,
        target: { kind: 'new-window', at: { x: -12.5, y: 40 } },
      }),
      true
    )
    assert.strictEqual(
      isMoveTabRequest({ ...valid, path: 'p'.repeat(MaxMoveTabPathLength) }),
      true
    )
  })

  it('rejects what is not a request object', () => {
    for (const value of [undefined, null, 7, '/r/a', true, [], [valid]]) {
      assert.strictEqual(isMoveTabRequest(value), false, String(value))
    }
  })

  it('rejects a repository id that is not an integer', () => {
    for (const repositoryId of [1.5, NaN, Infinity, -Infinity, '7', null]) {
      assert.strictEqual(
        isMoveTabRequest({ ...valid, repositoryId }),
        false,
        String(repositoryId)
      )
    }
    const withoutId: Record<string, unknown> = { ...valid }
    delete withoutId.repositoryId
    assert.strictEqual(isMoveTabRequest(withoutId), false)
  })

  it('rejects a path that is not a string of a sane length', () => {
    for (const path of [
      '',
      'p'.repeat(MaxMoveTabPathLength + 1),
      7,
      null,
      ['/r/a'],
    ]) {
      assert.strictEqual(
        isMoveTabRequest({ ...valid, path }),
        false,
        String(path).slice(0, 20)
      )
    }
  })

  it('rejects a target of another shape', () => {
    for (const target of [
      undefined,
      null,
      'window',
      [],
      { kind: 'window' },
      { kind: 'window', windowId: '3' },
      { kind: 'window', windowId: 3.5 },
      { kind: 'window', windowId: NaN },
      { kind: 'new-window' },
      { kind: 'new-window', at: undefined },
      { kind: 'new-window', at: { x: 1 } },
      { kind: 'new-window', at: { x: 1, y: Infinity } },
      { kind: 'new-window', at: { x: NaN, y: 1 } },
      { kind: 'new-window', at: { x: '1', y: 1 } },
      { kind: 'new-window', at: [1, 2] },
      { kind: 'tab', windowId: 3 },
    ]) {
      assert.strictEqual(
        isMoveTabRequest({ ...valid, target }),
        false,
        JSON.stringify(target)
      )
    }
  })
})

describe('moveTargetLabels', () => {
  it('labels name the window, its repository and the other tabs', () => {
    const targets: ReadonlyArray<IMoveTabTargetWindow> = [
      { windowId: 7, slot: 1, activeRepositoryName: 'repo-a', tabCount: 3 },
      { windowId: 4, slot: 0, activeRepositoryName: 'repo-b', tabCount: 1 },
      { windowId: 9, slot: 2, activeRepositoryName: null, tabCount: 0 },
    ]
    assert.deepStrictEqual(moveTargetLabels(targets), [
      { windowId: 4, label: 'Window 1: repo-b' },
      { windowId: 7, label: 'Window 2: repo-a and 2 more' },
      { windowId: 9, label: 'Window 3' },
    ])
  })

  it('sorts by slot as a number and leaves the input alone', () => {
    const targets: ReadonlyArray<IMoveTabTargetWindow> = [
      { windowId: 1, slot: 10, activeRepositoryName: 'k', tabCount: 1 },
      { windowId: 2, slot: 2, activeRepositoryName: 'c', tabCount: 1 },
    ]
    assert.deepStrictEqual(moveTargetLabels(targets), [
      { windowId: 2, label: 'Window 3: c' },
      { windowId: 1, label: 'Window 11: k' },
    ])
    assert.deepStrictEqual(
      targets.map(t => t.windowId),
      [1, 2]
    )
  })

  it('names a window without a repository by its number alone', () => {
    assert.deepStrictEqual(
      moveTargetLabels([
        { windowId: 3, slot: 4, activeRepositoryName: null, tabCount: 5 },
      ]),
      [{ windowId: 3, label: 'Window 5' }]
    )
  })

  it('says "and 1 more" for two tabs and nothing for one', () => {
    assert.deepStrictEqual(
      moveTargetLabels([
        { windowId: 1, slot: 0, activeRepositoryName: 'x', tabCount: 2 },
        { windowId: 2, slot: 1, activeRepositoryName: 'y', tabCount: 1 },
      ]),
      [
        { windowId: 1, label: 'Window 1: x and 1 more' },
        { windowId: 2, label: 'Window 2: y' },
      ]
    )
  })

  it('gives no labels for no windows', () => {
    assert.deepStrictEqual(moveTargetLabels([]), [])
  })
})

describe('tabDropTarget', () => {
  const source: IDropWindow = {
    windowId: 1,
    bounds: { x: 0, y: 0, width: 800, height: 600 },
    isVisible: true,
  }
  const other: IDropWindow = {
    windowId: 2,
    bounds: { x: 700, y: 0, width: 800, height: 600 },
    isVisible: true,
  }

  it('the drop goes to the first visible window under the cursor', () => {
    const cursor = { x: 750, y: 10 }
    assert.deepStrictEqual(tabDropTarget(cursor, 1, [source, other]), {
      kind: 'source',
    })
    assert.deepStrictEqual(tabDropTarget(cursor, 1, [other, source]), {
      kind: 'window',
      windowId: 2,
    })
  })

  it('a hidden window does not take the drop', () => {
    assert.deepStrictEqual(
      tabDropTarget({ x: 1000, y: 10 }, 1, [
        source,
        { ...other, isVisible: false },
      ]),
      { kind: 'outside', x: 1000, y: 10 }
    )
    // A hidden window in front does not hide the visible one behind it.
    assert.deepStrictEqual(
      tabDropTarget({ x: 750, y: 10 }, 1, [
        { ...other, isVisible: false },
        source,
      ]),
      { kind: 'source' }
    )
  })

  it('the right and bottom edges are outside', () => {
    assert.deepStrictEqual(tabDropTarget({ x: 800, y: 600 }, 1, [source]), {
      kind: 'outside',
      x: 800,
      y: 600,
    })
    assert.deepStrictEqual(tabDropTarget({ x: 800, y: 300 }, 1, [source]), {
      kind: 'outside',
      x: 800,
      y: 300,
    })
    assert.deepStrictEqual(tabDropTarget({ x: 400, y: 600 }, 1, [source]), {
      kind: 'outside',
      x: 400,
      y: 600,
    })
  })

  it('the left and top edges are inside', () => {
    assert.deepStrictEqual(tabDropTarget({ x: 0, y: 0 }, 1, [source]), {
      kind: 'source',
    })
    assert.deepStrictEqual(tabDropTarget({ x: 799, y: 599 }, 1, [source]), {
      kind: 'source',
    })
    assert.deepStrictEqual(tabDropTarget({ x: 700, y: 0 }, 1, [other]), {
      kind: 'window',
      windowId: 2,
    })
  })

  it('a cursor above or left of every window is outside', () => {
    assert.deepStrictEqual(tabDropTarget({ x: -1, y: 10 }, 1, [source]), {
      kind: 'outside',
      x: -1,
      y: 10,
    })
    assert.deepStrictEqual(tabDropTarget({ x: 10, y: -1 }, 1, [source]), {
      kind: 'outside',
      x: 10,
      y: -1,
    })
  })

  it('no windows at all is outside', () => {
    assert.deepStrictEqual(tabDropTarget({ x: 5, y: 6 }, 1, []), {
      kind: 'outside',
      x: 5,
      y: 6,
    })
  })

  it('agrees with a brute-force check on random windows', () => {
    for (let run = 0; run < 500; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)

      const windows: IDropWindow[] = Array.from(
        { length: int(5) },
        (_, i): IDropWindow => ({
          windowId: i + 1,
          bounds: {
            x: int(1000) - 200,
            y: int(800) - 100,
            width: 100 + int(600),
            height: 100 + int(500),
          },
          isVisible: random() < 0.75,
        })
      )
      const sourceWindowId = 1 + int(5)
      const cursor = { x: int(1200) - 200, y: int(900) - 100 }

      const hit = windows.find(
        w =>
          w.isVisible &&
          cursor.x >= w.bounds.x &&
          cursor.x < w.bounds.x + w.bounds.width &&
          cursor.y >= w.bounds.y &&
          cursor.y < w.bounds.y + w.bounds.height
      )
      const expected =
        hit === undefined
          ? { kind: 'outside', x: cursor.x, y: cursor.y }
          : hit.windowId === sourceWindowId
          ? { kind: 'source' }
          : { kind: 'window', windowId: hit.windowId }

      assert.deepStrictEqual(
        tabDropTarget(cursor, sourceWindowId, windows),
        expected,
        `seed ${seed}: cursor ${JSON.stringify(
          cursor
        )} source ${sourceWindowId} windows ${JSON.stringify(windows)}`
      )
    }
  })
})

describe('moveTargetForDrop', () => {
  it('moveTargetForDrop', () => {
    assert.strictEqual(moveTargetForDrop({ kind: 'source' }, 3), null)
    assert.strictEqual(
      moveTargetForDrop({ kind: 'outside', x: 10, y: 20 }, 1),
      null
    )
    assert.deepStrictEqual(
      moveTargetForDrop({ kind: 'outside', x: 10, y: 20 }, 2),
      { kind: 'new-window', at: { x: 10, y: 20 } }
    )
    assert.deepStrictEqual(
      moveTargetForDrop({ kind: 'window', windowId: 5 }, 1),
      { kind: 'window', windowId: 5 }
    )
  })

  it('a drop on another window moves the tab whatever the tab count', () => {
    for (const tabCount of [0, 1, 2, 9]) {
      assert.deepStrictEqual(
        moveTargetForDrop({ kind: 'window', windowId: 8 }, tabCount),
        { kind: 'window', windowId: 8 },
        String(tabCount)
      )
    }
  })

  it('a drop outside needs at least two tabs', () => {
    assert.strictEqual(
      moveTargetForDrop({ kind: 'outside', x: 1, y: 2 }, 0),
      null
    )
    assert.deepStrictEqual(
      moveTargetForDrop({ kind: 'outside', x: 1, y: 2 }, 3),
      { kind: 'new-window', at: { x: 1, y: 2 } }
    )
  })

  it('does not hand the drop object back as the drop point', () => {
    const drop = { kind: 'outside', x: 4, y: 5 } as const
    const target = moveTargetForDrop(drop, 2)
    assert.ok(target !== null && target.kind === 'new-window')
    assert.notStrictEqual(target.at, drop)
  })
})

describe('canMoveTab', () => {
  it('a tab whose repository is cloning or missing cannot move', () => {
    assert.strictEqual(canMoveTab({ isCloning: false, isMissing: false }), true)
    assert.strictEqual(canMoveTab({ isCloning: true, isMissing: false }), false)
    assert.strictEqual(canMoveTab({ isCloning: false, isMissing: true }), false)
    assert.strictEqual(canMoveTab({ isCloning: true, isMissing: true }), false)
  })
})

describe('canMoveTabToNewWindow', () => {
  it('canMoveTabToNewWindow needs two tabs and a movable repository', () => {
    const fine = { isCloning: false, isMissing: false }
    assert.strictEqual(canMoveTabToNewWindow(2, fine), true)
    assert.strictEqual(canMoveTabToNewWindow(5, fine), true)
    assert.strictEqual(canMoveTabToNewWindow(1, fine), false)
    assert.strictEqual(canMoveTabToNewWindow(0, fine), false)
    assert.strictEqual(
      canMoveTabToNewWindow(3, { isCloning: true, isMissing: false }),
      false
    )
    assert.strictEqual(
      canMoveTabToNewWindow(3, { isCloning: false, isMissing: true }),
      false
    )
  })
})
