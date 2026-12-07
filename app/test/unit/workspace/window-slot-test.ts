import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  IWindowLaunchOptions,
  MaxWorkspaceSlot,
  WorkspaceRestoreMode,
  WorkspaceStorageKeyPrefix,
  lowestFreeSlot,
  parseWindowLaunchOptions,
  parseWorkspaceSlot,
  staleWorkspaceKeys,
  windowLaunchHashParameters,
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

const Modes: ReadonlyArray<WorkspaceRestoreMode> = [
  'launch',
  'restore',
  'empty',
]

describe('MaxWorkspaceSlot', () => {
  it('MaxWorkspaceSlot is the largest slot parseWorkspaceSlot reads', () => {
    assert.strictEqual(MaxWorkspaceSlot, 99)
    assert.strictEqual(parseWorkspaceSlot(`#ws=${MaxWorkspaceSlot}`), 99)
    assert.strictEqual(parseWorkspaceSlot(`#ws=${MaxWorkspaceSlot + 1}`), 0)
  })
})

describe('windowLaunchHashParameters', () => {
  it('windowLaunchHashParameters writes the slot, the mode and the kept slots', () => {
    assert.strictEqual(
      windowLaunchHashParameters({
        slot: 0,
        mode: 'launch',
        keepSlots: [2, 0, 2],
      }),
      'ws=0&wsmode=launch&keep=0.2'
    )
    assert.strictEqual(
      windowLaunchHashParameters({ slot: 3, mode: 'empty', keepSlots: null }),
      'ws=3&wsmode=empty'
    )
  })

  it('sorts the kept slots by number, not as text, and leaves the input alone', () => {
    const keepSlots = [10, 2, 99, 2, 0]
    assert.strictEqual(
      windowLaunchHashParameters({ slot: 0, mode: 'launch', keepSlots }),
      'ws=0&wsmode=launch&keep=0.2.10.99'
    )
    assert.deepStrictEqual(keepSlots, [10, 2, 99, 2, 0])
  })

  it('writes keep whenever keepSlots is not null, whatever the mode', () => {
    // Only the launch window reads it (see parseWindowLaunchOptions), but the
    // writer follows keepSlots alone.
    assert.strictEqual(
      windowLaunchHashParameters({
        slot: 2,
        mode: 'restore',
        keepSlots: [0, 1],
      }),
      'ws=2&wsmode=restore&keep=0.1'
    )
  })

  it('writes no leading # or &', () => {
    for (const mode of Modes) {
      const written = windowLaunchHashParameters({
        slot: 1,
        mode,
        keepSlots: null,
      })
      assert.ok(written.startsWith('ws=1&wsmode='), written)
    }
  })
})

describe('parseWindowLaunchOptions', () => {
  it('parseWindowLaunchOptions reads what windowLaunchHashParameters writes', () => {
    const options: ReadonlyArray<IWindowLaunchOptions> = [
      { slot: 0, mode: 'launch', keepSlots: [0, 2] },
      { slot: 1, mode: 'restore', keepSlots: null },
      { slot: 3, mode: 'empty', keepSlots: null },
    ]
    for (const o of options) {
      assert.deepStrictEqual(
        parseWindowLaunchOptions('#lc=US&' + windowLaunchHashParameters(o)),
        o
      )
    }

    // A non-launch mode never carries keepSlots, whatever the writer was given.
    for (const mode of ['restore', 'empty'] as const) {
      const o = { slot: 2, mode, keepSlots: [0, 1] }
      assert.deepStrictEqual(
        parseWindowLaunchOptions('#lc=US&' + windowLaunchHashParameters(o)),
        { slot: 2, mode, keepSlots: null }
      )
    }
  })

  it('parseWindowLaunchOptions keeps the Phase 2 behaviour without wsmode', () => {
    assert.deepStrictEqual(parseWindowLaunchOptions('#lc=US&ws=0'), {
      slot: 0,
      mode: 'launch',
      keepSlots: null,
    })
    assert.deepStrictEqual(parseWindowLaunchOptions('#lc=US&ws=2'), {
      slot: 2,
      mode: 'empty',
      keepSlots: null,
    })
    assert.deepStrictEqual(parseWindowLaunchOptions('#ws=1&wsmode=bogus'), {
      slot: 1,
      mode: 'empty',
      keepSlots: null,
    })
  })

  it('reads the defaults from a hash with no workspace parameters', () => {
    for (const hash of ['', '#', '#lc=US']) {
      assert.deepStrictEqual(parseWindowLaunchOptions(hash), {
        slot: 0,
        mode: 'launch',
        keepSlots: null,
      })
    }
  })

  it('reads wsmode anywhere in the hash and ignores look-alike parameters', () => {
    assert.strictEqual(
      parseWindowLaunchOptions('#wsmode=restore&ws=2&lc=US').mode,
      'restore'
    )
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=2&xwsmode=restore').mode,
      'empty'
    )
    assert.strictEqual(parseWindowLaunchOptions('#ws=2&wsmode=').mode, 'empty')
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=2&wsmode=restored').mode,
      'empty'
    )
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=2&wsmode=Restore').mode,
      'empty'
    )
  })

  it('takes the first wsmode when it is given twice', () => {
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=2&wsmode=restore&wsmode=launch').mode,
      'restore'
    )
  })

  it('a launch window may hold a slot other than 0', () => {
    assert.deepStrictEqual(
      parseWindowLaunchOptions('#ws=1&wsmode=launch&keep=1.3'),
      { slot: 1, mode: 'launch', keepSlots: [1, 3] }
    )
  })

  it('keep is read only for the launch window', () => {
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=1&wsmode=restore&keep=0.1').keepSlots,
      null
    )
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=1&wsmode=empty&keep=0.1').keepSlots,
      null
    )
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=1&keep=0.1').keepSlots,
      null
    )
    assert.deepStrictEqual(
      parseWindowLaunchOptions('#ws=0&wsmode=launch&keep=0.1').keepSlots,
      [0, 1]
    )
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=0&wsmode=launch&keep=0.x').keepSlots,
      null
    )
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=0&wsmode=launch&keep=100').keepSlots,
      null
    )
  })

  it('rejects a keep list that is empty, has a bad item or a look-alike name', () => {
    for (const keep of ['keep=', 'keep=1.', 'keep=.1', 'keep=1..2', 'keep=a']) {
      assert.strictEqual(
        parseWindowLaunchOptions(`#ws=0&wsmode=launch&${keep}`).keepSlots,
        null,
        keep
      )
    }
    assert.strictEqual(
      parseWindowLaunchOptions('#ws=0&wsmode=launch&xkeep=1').keepSlots,
      null
    )
  })

  it('reads keep as sorted unique numbers, wherever it is in the hash', () => {
    assert.deepStrictEqual(
      parseWindowLaunchOptions('#keep=10.2.2.0&ws=0&wsmode=launch').keepSlots,
      [0, 2, 10]
    )
    assert.deepStrictEqual(
      parseWindowLaunchOptions('#ws=0&wsmode=launch&keep=99&lc=US').keepSlots,
      [99]
    )
  })

  it('the locale regex still reads lc with the new parameters', () => {
    assert.strictEqual(
      '#lc=US&ws=1&wsmode=restore&keep=0.1'.match(/lc=([A-Z]{2})/)?.[1],
      'US'
    )
    assert.strictEqual(
      `#lc=US&${windowLaunchHashParameters({
        slot: 0,
        mode: 'launch',
        keepSlots: [0, 1],
      })}`.match(/lc=([A-Z]{2})/)?.[1],
      'US'
    )
  })

  it('round-trips random launch options', () => {
    for (let run = 0; run < 300; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)

      const mode = Modes[int(Modes.length)]
      const slot = int(MaxWorkspaceSlot + 1)
      const count = 1 + int(8)
      const kept = Array.from({ length: count }, () =>
        int(MaxWorkspaceSlot + 1)
      )
      const expectedKeep = [...new Set(kept)].sort((a, b) => a - b)
      const options: IWindowLaunchOptions = {
        slot,
        mode,
        keepSlots: mode === 'launch' ? kept : null,
      }

      const written = windowLaunchHashParameters(options)
      const parsed = parseWindowLaunchOptions(`#lc=US&${written}`)

      assert.deepStrictEqual(
        parsed,
        {
          slot,
          mode,
          keepSlots: mode === 'launch' ? expectedKeep : null,
        },
        `seed ${seed}: ${written}`
      )
    }
  })
})

describe('staleWorkspaceKeys', () => {
  it('staleWorkspaceKeys keeps listed slots and ignores other keys', () => {
    const keys = [
      'promax.workspace.0',
      'promax.workspace.1',
      'promax.workspace.7',
      'promax.workspace.x',
      'promax.workspace.100',
      'pinned-repositories',
    ]
    assert.deepStrictEqual(staleWorkspaceKeys(keys, [0, 7]), [
      'promax.workspace.1',
    ])
  })

  it('returns every workspace key when nothing is kept, in the order given', () => {
    assert.deepStrictEqual(
      staleWorkspaceKeys(
        [
          'promax.workspace.9',
          'a',
          'promax.workspace.10',
          'promax.workspace.2',
        ],
        []
      ),
      ['promax.workspace.9', 'promax.workspace.10', 'promax.workspace.2']
    )
  })

  it('returns nothing when every workspace key is kept or there are no keys', () => {
    assert.deepStrictEqual(staleWorkspaceKeys([], [0]), [])
    assert.deepStrictEqual(
      staleWorkspaceKeys(['promax.workspace.4', 'promax.workspace.5'], [5, 4]),
      []
    )
  })

  it('does not return keys that only look like a workspace key', () => {
    const lookAlikes = [
      'promax.workspace.',
      'promax.workspace.-1',
      'promax.workspace.1.5',
      'promax.workspace.1x',
      'promax.workspace.123',
      'promax.workspace.99.',
      'xpromax.workspace.1',
      ' promax.workspace.1',
      'promax.workspace.1 ',
      'promax.workspaces.1',
      'PROMAX.WORKSPACE.1',
    ]
    assert.deepStrictEqual(staleWorkspaceKeys(lookAlikes, []), [])
  })

  it('accepts any iterable of keys', () => {
    const keys = new Set(['promax.workspace.3', 'promax.workspace.4'])
    assert.deepStrictEqual(staleWorkspaceKeys(keys, [3]), [
      'promax.workspace.4',
    ])
    assert.deepStrictEqual(
      staleWorkspaceKeys(
        (function* () {
          yield 'promax.workspace.8'
        })(),
        []
      ),
      ['promax.workspace.8']
    )
  })

  it('agrees with a brute-force check on random keys', () => {
    const noise = [
      'promax.workspace.',
      'promax.workspace.x',
      'promax.workspace.1x',
      'pinned-repositories',
      'repositories',
      'xpromax.workspace.3',
    ]
    for (let run = 0; run < 300; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)

      const keys: string[] = []
      for (let i = 0, n = int(40); i < n; i++) {
        keys.push(
          random() < 0.2
            ? noise[int(noise.length)]
            : workspaceStorageKey(int(125) - 5) // -5..119: out of range on both sides
        )
      }
      const keep = Array.from({ length: int(12) }, () =>
        int(MaxWorkspaceSlot + 1)
      )

      const stale = new Set<string>()
      for (let slot = 0; slot <= MaxWorkspaceSlot; slot++) {
        if (!keep.includes(slot)) {
          stale.add(workspaceStorageKey(slot))
        }
      }

      assert.deepStrictEqual(
        staleWorkspaceKeys(keys, keep),
        keys.filter(k => stale.has(k)),
        `seed ${seed}: keys ${JSON.stringify(keys)} keep ${JSON.stringify(
          keep
        )}`
      )
    }
  })
})
