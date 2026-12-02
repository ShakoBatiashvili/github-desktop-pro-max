import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  WorkspaceStorageKeyPrefix,
  lowestFreeSlot,
  parseWorkspaceSlot,
  workspaceStorageKey,
} from '../../../src/lib/workspace/window-slot'

describe('workspaceStorageKey', () => {
  it('workspaceStorageKey(0) is promax.workspace.0', () => {
    assert.strictEqual(WorkspaceStorageKeyPrefix, 'promax.workspace.')
    assert.strictEqual(workspaceStorageKey(0), 'promax.workspace.0')
    assert.strictEqual(workspaceStorageKey(12), 'promax.workspace.12')
  })
})

describe('parseWorkspaceSlot', () => {
  it('parseWorkspaceSlot reads ws from the hash', () => {
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=2'), 2)
    assert.strictEqual(parseWorkspaceSlot('#ws=1&lc=US'), 1)
    assert.strictEqual(parseWorkspaceSlot('#lc=US'), 0)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=-1'), 0)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=abc'), 0)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=100'), 0)
    assert.strictEqual(parseWorkspaceSlot(''), 0)
  })

  it('accepts one or two digits, the largest slot being 99', () => {
    assert.strictEqual(parseWorkspaceSlot('#ws=0'), 0)
    assert.strictEqual(parseWorkspaceSlot('#ws=7'), 7)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=10'), 10)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=99'), 99)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=099'), 0)
  })

  it('reads ws between other parameters and ignores a look-alike parameter', () => {
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=3&other=1'), 3)
    assert.strictEqual(parseWorkspaceSlot('#a=1&ws=4&lc=US'), 4)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&xws=3'), 0)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws='), 0)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=2x'), 0)
    assert.strictEqual(parseWorkspaceSlot('#lc=US&ws=1.5'), 0)
  })

  it('takes the first ws when it is given twice', () => {
    assert.strictEqual(parseWorkspaceSlot('#ws=1&ws=2'), 1)
  })

  it('the locale regex still reads lc when ws follows it', () => {
    // models/formatting-preferences.ts reads the locale from the same hash
    // with this expression; adding `ws=` to the hash must not break it.
    assert.strictEqual('#lc=US&ws=1'.match(/lc=([A-Z]{2})/)?.[1], 'US')
    assert.strictEqual('#ws=1&lc=US'.match(/lc=([A-Z]{2})/)?.[1], 'US')
  })
})

describe('lowestFreeSlot', () => {
  it('lowestFreeSlot picks the smallest unused slot', () => {
    assert.strictEqual(lowestFreeSlot([]), 0)
    assert.strictEqual(lowestFreeSlot([0, 1, 3]), 2)
    assert.strictEqual(lowestFreeSlot([1]), 0)
  })

  it('does not depend on the order, repeats or the kind of iterable', () => {
    assert.strictEqual(lowestFreeSlot([3, 1, 0, 1, 0]), 2)
    assert.strictEqual(lowestFreeSlot(new Set([0, 1, 2])), 3)
    assert.strictEqual(
      lowestFreeSlot(
        (function* () {
          yield 0
          yield 2
        })()
      ),
      1
    )
  })

  it('ignores values that are not non-negative integers', () => {
    assert.strictEqual(lowestFreeSlot([-1, 0.5, Number.NaN]), 0)
    assert.strictEqual(lowestFreeSlot([0, -1, 1.5]), 1)
  })
})
