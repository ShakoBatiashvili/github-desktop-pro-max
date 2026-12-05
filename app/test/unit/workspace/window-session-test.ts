import { describe, it } from 'node:test'
import assert from 'node:assert'
import { MaxWorkspaceSlot } from '../../../src/lib/workspace/window-slot'
import {
  IWindowSession,
  emptyWindowSession,
  parseWindowSession,
  planWindowRestore,
  serializeWindowSession,
  withFocusedSlot,
  withWindowClosed,
  withWindowOpened,
} from '../../../src/lib/workspace/window-session'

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

function session(
  openSlots: ReadonlyArray<number>,
  focusedSlot: number | null
): IWindowSession {
  return { openSlots, focusedSlot }
}

/** What every session returned by this module must satisfy. */
function assertWellFormed(s: IWindowSession, message: string) {
  for (let i = 0; i < s.openSlots.length; i++) {
    const slot = s.openSlots[i]
    assert.ok(
      Number.isInteger(slot) && slot >= 0 && slot <= MaxWorkspaceSlot,
      `${message}: slot ${slot} is not an integer in 0..${MaxWorkspaceSlot}`
    )
    if (i > 0) {
      assert.ok(
        s.openSlots[i - 1] < slot,
        `${message}: openSlots ${JSON.stringify(
          s.openSlots
        )} are not ascending and unique`
      )
    }
  }
  assert.ok(
    s.focusedSlot === null || s.openSlots.includes(s.focusedSlot),
    `${message}: focusedSlot ${s.focusedSlot} is not open (${JSON.stringify(
      s.openSlots
    )})`
  )
}

describe('emptyWindowSession', () => {
  it('has no windows and no focus, and is frozen', () => {
    assert.deepStrictEqual(emptyWindowSession, {
      openSlots: [],
      focusedSlot: null,
    })
    assert.ok(Object.isFrozen(emptyWindowSession))
    assert.ok(Object.isFrozen(emptyWindowSession.openSlots))
  })
})

describe('parseWindowSession', () => {
  it('parse returns the empty session for null, malformed JSON, another version or a wrong shape', () => {
    for (const json of [
      null,
      '{',
      '{"version":2,"openSlots":[0]}',
      '{"version":1,"openSlots":"0"}',
    ]) {
      assert.deepStrictEqual(
        parseWindowSession(json),
        emptyWindowSession,
        String(json)
      )
    }
  })

  it('returns the empty session for JSON that is not an object', () => {
    for (const json of [
      '',
      'null',
      '[]',
      '[0]',
      '1',
      '"x"',
      'true',
      '{}',
      '{"openSlots":[0]}',
      '{"version":"1","openSlots":[0]}',
      '{"version":1}',
      '{"version":1,"openSlots":{"0":0}}',
      '{"version":1,"openSlots":null}',
      '{"version":1,"openSlots":[0],"focusedSlot":"0"}',
      '{"version":1,"openSlots":[0],"focusedSlot":{}}',
    ]) {
      assert.deepStrictEqual(parseWindowSession(json), emptyWindowSession, json)
    }
  })

  it('parse drops invalid slots and duplicates and sorts', () => {
    assert.deepStrictEqual(
      parseWindowSession(
        '{"version":1,"openSlots":[3,1,1,-1,100,2.5,"4"],"focusedSlot":3}'
      ),
      { openSlots: [1, 3], focusedSlot: 3 }
    )
  })

  it('sorts by number, not as text', () => {
    assert.deepStrictEqual(
      parseWindowSession('{"version":1,"openSlots":[10,2,99,0]}'),
      { openSlots: [0, 2, 10, 99], focusedSlot: null }
    )
  })

  it('parse drops a focused slot that is not open', () => {
    assert.strictEqual(
      parseWindowSession('{"version":1,"openSlots":[0],"focusedSlot":5}')
        .focusedSlot,
      null
    )
    // A slot that is listed but invalid is not open either.
    assert.strictEqual(
      parseWindowSession('{"version":1,"openSlots":[0,100],"focusedSlot":100}')
        .focusedSlot,
      null
    )
  })

  it('reads a missing or null focusedSlot as no focus', () => {
    assert.deepStrictEqual(
      parseWindowSession('{"version":1,"openSlots":[0,1]}'),
      { openSlots: [0, 1], focusedSlot: null }
    )
    assert.deepStrictEqual(
      parseWindowSession('{"version":1,"openSlots":[0,1],"focusedSlot":null}'),
      { openSlots: [0, 1], focusedSlot: null }
    )
  })

  it('returns the shared empty session when no valid slot is left', () => {
    assert.strictEqual(
      parseWindowSession('{"version":1,"openSlots":[-1,100,"0"]}'),
      emptyWindowSession
    )
    assert.strictEqual(
      parseWindowSession('{"version":1,"openSlots":[]}'),
      emptyWindowSession
    )
  })

  it('ignores extra fields', () => {
    assert.deepStrictEqual(
      parseWindowSession(
        '{"version":1,"openSlots":[1],"focusedSlot":1,"bounds":[1,2]}'
      ),
      { openSlots: [1], focusedSlot: 1 }
    )
  })

  it('never throws and always returns a well-formed session, for random JSON', () => {
    const slotLike = [
      () => -1,
      () => 100,
      () => 2.5,
      () => '4',
      () => null,
      () => true,
      () => [1],
      () => ({}),
    ]
    for (let run = 0; run < 400; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)

      const openSlots: unknown[] = []
      for (let i = 0, n = int(10); i < n; i++) {
        openSlots.push(
          random() < 0.25
            ? slotLike[int(slotLike.length)]()
            : int(MaxWorkspaceSlot + 1)
        )
      }
      const focusedSlot =
        random() < 0.3 ? null : random() < 0.8 ? int(MaxWorkspaceSlot + 1) : 150

      const json = JSON.stringify({ version: 1, openSlots, focusedSlot })
      const parsed = parseWindowSession(json)

      assertWellFormed(parsed, `seed ${seed} ${json}`)

      // Every valid slot that was listed is kept, and nothing else.
      const expected = [
        ...new Set(
          openSlots.filter(
            (v): v is number =>
              typeof v === 'number' &&
              Number.isInteger(v) &&
              v >= 0 &&
              v <= MaxWorkspaceSlot
          )
        ),
      ].sort((a, b) => a - b)
      assert.deepStrictEqual(parsed.openSlots, expected, `seed ${seed} ${json}`)
    }
  })

  it('never throws on random text', () => {
    const pieces = ['{', '}', '[', ']', '"', ':', ',', '1', 'null', 'version']
    for (let run = 0; run < 200; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      let text = ''
      for (let i = 0, n = Math.floor(random() * 20); i < n; i++) {
        text += pieces[Math.floor(random() * pieces.length)]
      }
      assert.doesNotThrow(
        () => parseWindowSession(text),
        `seed ${seed}: ${text}`
      )
    }
  })
})

describe('serializeWindowSession', () => {
  it('serialize round-trips', () => {
    const s = session([0, 2], 2)
    assert.deepStrictEqual(parseWindowSession(serializeWindowSession(s)), s)
  })

  it('writes the version, the slots and the focus', () => {
    assert.strictEqual(
      serializeWindowSession(session([0, 2], 2)),
      '{"version":1,"openSlots":[0,2],"focusedSlot":2}'
    )
    assert.strictEqual(
      serializeWindowSession(emptyWindowSession),
      '{"version":1,"openSlots":[],"focusedSlot":null}'
    )
  })

  it('round-trips random sessions', () => {
    for (let run = 0; run < 300; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)

      let s: IWindowSession = emptyWindowSession
      for (let i = 0, n = int(12); i < n; i++) {
        s = withWindowOpened(s, int(MaxWorkspaceSlot + 1))
      }
      if (s.openSlots.length > 0 && random() < 0.7) {
        s = withFocusedSlot(s, s.openSlots[int(s.openSlots.length)])
      }

      assert.deepStrictEqual(
        parseWindowSession(serializeWindowSession(s)),
        s,
        `seed ${seed}: ${serializeWindowSession(s)}`
      )
    }
  })
})

describe('withWindowOpened', () => {
  it('withWindowOpened adds a slot once and keeps the order', () => {
    const s = session([0, 2], null)
    assert.deepStrictEqual(withWindowOpened(s, 1).openSlots, [0, 1, 2])
    assert.strictEqual(withWindowOpened(s, 2), s)
  })

  it('sorts a new slot by number and keeps the focus', () => {
    assert.deepStrictEqual(
      withWindowOpened(session([2, 9], 9), 10),
      session([2, 9, 10], 9)
    )
    assert.deepStrictEqual(
      withWindowOpened(session([2, 10], 2), 9),
      session([2, 9, 10], 2)
    )
  })

  it('does not change its input and can start from the frozen empty session', () => {
    const s = session([4], 4)
    withWindowOpened(s, 1)
    assert.deepStrictEqual(s, session([4], 4))

    assert.deepStrictEqual(
      withWindowOpened(emptyWindowSession, 3),
      session([3], null)
    )
    assert.deepStrictEqual(emptyWindowSession, session([], null))
  })

  it('does not add a slot outside 0..99', () => {
    const s = session([0], 0)
    for (const slot of [-1, 100, 1.5, Number.NaN]) {
      assert.strictEqual(withWindowOpened(s, slot), s, String(slot))
    }
    assert.deepStrictEqual(withWindowOpened(s, 99).openSlots, [0, 99])
  })
})

describe('withWindowClosed', () => {
  it('withWindowClosed removes the slot and its focus', () => {
    assert.deepStrictEqual(
      withWindowClosed(session([0, 1], 1), 1),
      session([0], null)
    )
    const s = session([0, 1], 1)
    assert.strictEqual(withWindowClosed(s, 5), s)
  })

  it('keeps the focus when another window closes', () => {
    assert.deepStrictEqual(
      withWindowClosed(session([0, 1, 2], 2), 0),
      session([1, 2], 2)
    )
  })

  it('closing the last window gives an empty session', () => {
    assert.deepStrictEqual(
      withWindowClosed(session([3], 3), 3),
      emptyWindowSession
    )
  })

  it('does not change its input', () => {
    const s = session([0, 1], 1)
    withWindowClosed(s, 1)
    assert.deepStrictEqual(s, session([0, 1], 1))
  })
})

describe('withFocusedSlot', () => {
  it('withFocusedSlot ignores a slot that is not open', () => {
    const none = session([0, 1], null)
    assert.strictEqual(withFocusedSlot(none, 5), none)
    assert.deepStrictEqual(withFocusedSlot(none, 5), none)

    // The focus becomes null: a slot that is not open is never recorded.
    assert.deepStrictEqual(
      withFocusedSlot(session([0, 1], 1), 5),
      session([0, 1], null)
    )
  })

  it('focuses an open slot, moves the focus and clears it with null', () => {
    assert.deepStrictEqual(
      withFocusedSlot(session([0, 1], null), 1),
      session([0, 1], 1)
    )
    assert.deepStrictEqual(
      withFocusedSlot(session([0, 1], 1), 0),
      session([0, 1], 0)
    )
    assert.deepStrictEqual(
      withFocusedSlot(session([0, 1], 1), null),
      session([0, 1], null)
    )
  })

  it('returns the same object when nothing changes', () => {
    const focused = session([0, 1], 1)
    assert.strictEqual(withFocusedSlot(focused, 1), focused)
    const none = session([0, 1], null)
    assert.strictEqual(withFocusedSlot(none, null), none)
  })

  it('does not change its input', () => {
    const s = session([0, 1], 1)
    withFocusedSlot(s, 0)
    assert.deepStrictEqual(s, session([0, 1], 1))
  })
})

describe('window session operations', () => {
  it('keep the session well-formed through random sequences', () => {
    for (let run = 0; run < 300; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)
      const trail: string[] = []

      let s: IWindowSession = emptyWindowSession
      for (let i = 0, n = 5 + int(40); i < n; i++) {
        // Mostly small slots, so that opens and closes collide; sometimes any
        // number, including ones outside 0..99.
        const slot =
          random() < 0.7
            ? int(5)
            : random() < 0.8
            ? int(MaxWorkspaceSlot + 1)
            : int(260) - 80
        const before = JSON.stringify(s)
        const operation = int(4)
        let next: IWindowSession
        if (operation === 0) {
          trail.push(`open(${slot})`)
          next = withWindowOpened(s, slot)
        } else if (operation === 1) {
          trail.push(`close(${slot})`)
          next = withWindowClosed(s, slot)
        } else if (operation === 2) {
          trail.push(`focus(${slot})`)
          next = withFocusedSlot(s, slot)
        } else {
          trail.push('focus(null)')
          next = withFocusedSlot(s, null)
        }

        const message = `seed ${seed}: ${trail.join(' ')}`
        assert.strictEqual(
          JSON.stringify(s),
          before,
          `${message}: input changed`
        )
        assertWellFormed(next, message)

        // The plan is always usable too.
        const plan = planWindowRestore(next, { importPending: false })
        assert.ok(plan.slots.length > 0, `${message}: the plan has no slot`)
        assert.ok(
          plan.focusSlot === null || plan.slots.includes(plan.focusSlot),
          `${message}: the plan focuses a slot it does not open`
        )
        s = next
      }
    }
  })
})

describe('planWindowRestore', () => {
  it('the plan restores every open slot and the saved focus', () => {
    assert.deepStrictEqual(
      planWindowRestore(session([0, 2], 2), { importPending: false }),
      { slots: [0, 2], focusSlot: 2 }
    )
  })

  it('the plan opens slot 0 alone for an empty session', () => {
    assert.deepStrictEqual(
      planWindowRestore(emptyWindowSession, { importPending: false }),
      { slots: [0], focusSlot: null }
    )
  })

  it('the plan opens slot 0 alone after an import', () => {
    assert.deepStrictEqual(
      planWindowRestore(session([1, 2], 2), { importPending: true }),
      { slots: [0], focusSlot: null }
    )
    assert.deepStrictEqual(
      planWindowRestore(emptyWindowSession, { importPending: true }),
      { slots: [0], focusSlot: null }
    )
  })

  it('the plan keeps a session without slot 0', () => {
    assert.deepStrictEqual(
      planWindowRestore(session([1, 3], null), { importPending: false }),
      { slots: [1, 3], focusSlot: null }
    )
  })

  it('the plan can leave the focus empty when the saved session had none', () => {
    assert.deepStrictEqual(
      planWindowRestore(session([0, 1], null), { importPending: false }),
      { slots: [0, 1], focusSlot: null }
    )
  })
})
