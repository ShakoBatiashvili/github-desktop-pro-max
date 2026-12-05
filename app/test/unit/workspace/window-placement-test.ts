import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  CascadeOffsetPx,
  IRect,
  placeNewWindow,
} from '../../../src/lib/workspace/window-placement'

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

const workArea: IRect = { x: 0, y: 25, width: 2560, height: 1415 }

describe('placeNewWindow', () => {
  it('cascades from the opener', () => {
    assert.strictEqual(CascadeOffsetPx, 28)
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 100, y: 100, width: 1200, height: 800 },
        null,
        workArea
      ),
      { x: 128, y: 128, width: 1200, height: 800 }
    )
  })

  it('places the window under the drop point', () => {
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 100, y: 100, width: 1200, height: 800 },
        { x: 1300, y: 400 },
        workArea
      ),
      { x: 1180, y: 388, width: 1200, height: 800 }
    )
  })

  it('a drop near the right edge keeps the window on screen', () => {
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 100, y: 100, width: 1200, height: 800 },
        { x: 2500, y: 400 },
        workArea
      ),
      { x: 1360, y: 388, width: 1200, height: 800 }
    )
  })

  it('moves the window back into the work area', () => {
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 1400, y: 700, width: 1200, height: 800 },
        null,
        workArea
      ),
      { x: 1360, y: 640, width: 1200, height: 800 }
    )
  })

  it('a window larger than the work area goes to its top-left', () => {
    assert.deepStrictEqual(
      placeNewWindow({ x: 0, y: 0, width: 3000, height: 2000 }, null, workArea),
      { x: 0, y: 25, width: 3000, height: 2000 }
    )
  })

  it('a drop above or left of the work area keeps the window on screen', () => {
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 100, y: 100, width: 1200, height: 800 },
        { x: 10, y: 5 },
        workArea
      ),
      { x: 0, y: 25, width: 1200, height: 800 }
    )
  })

  it('a window that is too wide or too tall is pinned on that side only', () => {
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 300, y: 300, width: 3000, height: 800 },
        null,
        workArea
      ),
      { x: 0, y: 328, width: 3000, height: 800 }
    )
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 300, y: 300, width: 1200, height: 2000 },
        null,
        workArea
      ),
      { x: 328, y: 25, width: 1200, height: 2000 }
    )
  })

  it('a window that fits exactly stays at the work area origin', () => {
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 0, y: 25, width: 2560, height: 1415 },
        { x: 800, y: 600 },
        workArea
      ),
      { x: 0, y: 25, width: 2560, height: 1415 }
    )
  })

  it('works on a work area that does not start at the origin', () => {
    // A second display to the right of and above the first.
    const second: IRect = { x: 2560, y: -300, width: 1920, height: 1080 }
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 2600, y: -250, width: 1000, height: 700 },
        null,
        second
      ),
      { x: 2628, y: -222, width: 1000, height: 700 }
    )
    assert.deepStrictEqual(
      placeNewWindow(
        { x: 2600, y: -250, width: 1000, height: 700 },
        { x: 4400, y: 700 },
        second
      ),
      { x: 3480, y: 80, width: 1000, height: 700 }
    )
  })

  it('does not change its arguments', () => {
    const opener = { x: 100, y: 100, width: 1200, height: 800 }
    const at = { x: 1300, y: 400 }
    const area = { ...workArea }
    placeNewWindow(opener, at, area)
    assert.deepStrictEqual(opener, { x: 100, y: 100, width: 1200, height: 800 })
    assert.deepStrictEqual(at, { x: 1300, y: 400 })
    assert.deepStrictEqual(area, workArea)
  })

  it('keeps the size and stays inside the work area whenever it fits, for random inputs', () => {
    for (let run = 0; run < 500; run++) {
      const seed = run + 1
      const random = mulberry32(seed)
      const int = (n: number) => Math.floor(random() * n)

      const area: IRect = {
        x: int(3000) - 1500,
        y: int(2000) - 1000,
        width: 800 + int(3000),
        height: 600 + int(1800),
      }
      const opener: IRect = {
        x: int(8000) - 4000,
        y: int(6000) - 3000,
        width: 200 + int(3400),
        height: 150 + int(2400),
      }
      const at =
        random() < 0.5 ? null : { x: int(8000) - 4000, y: int(6000) - 3000 }

      const placed = placeNewWindow(opener, at, area)
      const message = `seed ${seed}: opener ${JSON.stringify(
        opener
      )} at ${JSON.stringify(at)} area ${JSON.stringify(
        area
      )} -> ${JSON.stringify(placed)}`

      assert.strictEqual(placed.width, opener.width, message)
      assert.strictEqual(placed.height, opener.height, message)

      // Horizontally: inside when it fits, else at the left edge. Same
      // vertically.
      if (opener.width <= area.width) {
        assert.ok(placed.x >= area.x, message)
        assert.ok(placed.x + placed.width <= area.x + area.width, message)
      } else {
        assert.strictEqual(placed.x, area.x, message)
      }
      if (opener.height <= area.height) {
        assert.ok(placed.y >= area.y, message)
        assert.ok(placed.y + placed.height <= area.y + area.height, message)
      } else {
        assert.strictEqual(placed.y, area.y, message)
      }

      // A position that was already inside the work area is not moved.
      const wantedX = at === null ? opener.x + CascadeOffsetPx : at.x - 120
      const wantedY = at === null ? opener.y + CascadeOffsetPx : at.y - 12
      const insideX =
        wantedX >= area.x && wantedX + opener.width <= area.x + area.width
      const insideY =
        wantedY >= area.y && wantedY + opener.height <= area.y + area.height
      if (insideX) {
        assert.strictEqual(placed.x, wantedX, message)
      }
      if (insideY) {
        assert.strictEqual(placed.y, wantedY, message)
      }
    }
  })
})
