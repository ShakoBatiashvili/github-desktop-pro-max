import { describe, it } from 'node:test'
import assert from 'node:assert'

import {
  KeyboardResizeStepPx,
  dividerOffsetsPx,
  pixelsToFractions,
  resizeAtDivider,
} from '../../../src/ui/workspace/pane-resize'

const sum = (values: ReadonlyArray<number>) =>
  values.reduce((total, value) => total + value, 0)

describe('pane-resize', () => {
  it('the keyboard step is 16px', () => {
    assert.strictEqual(KeyboardResizeStepPx, 16)
  })

  it('resizeAtDivider moves only the two neighbours', () => {
    assert.deepStrictEqual(
      resizeAtDivider([600, 600, 600], 1, 50, 480),
      [600, 650, 550]
    )
    assert.deepStrictEqual(
      resizeAtDivider([600, 600, 600], 0, -40, 480),
      [560, 640, 600]
    )
  })

  it('resizeAtDivider clamps both neighbours at the minimum', () => {
    assert.deepStrictEqual(resizeAtDivider([600, 600], 0, 500, 480), [720, 480])
    assert.deepStrictEqual(
      resizeAtDivider([600, 600], 0, -500, 480),
      [480, 720]
    )
    // No room to move at all: nothing changes.
    assert.deepStrictEqual(resizeAtDivider([500, 400], 0, 30, 480), [500, 400])
    // An unknown divider changes nothing.
    assert.deepStrictEqual(resizeAtDivider([600, 600], 1, 30, 480), [600, 600])
  })

  it('resizeAtDivider keeps the total', () => {
    const widths = [700, 520, 900]
    for (const delta of [-1000, -61, -1, 0, 1, 17, 333, 1000]) {
      for (const divider of [0, 1]) {
        const result = resizeAtDivider(widths, divider, delta, 480)
        assert.strictEqual(sum(result), sum(widths))
        assert.ok(result.every(width => width >= 480))
      }
    }
  })

  it("pixelsToFractions keeps hidden panes' fractions and sums to 1", () => {
    const fractions = [0.4, 0.3, 0.3]
    const result = pixelsToFractions([600, 400], fractions)

    assert.strictEqual(result.length, 3)
    assert.ok(Math.abs(result[0] - 0.42) < 1e-9)
    assert.ok(Math.abs(result[1] - 0.28) < 1e-9)
    assert.strictEqual(result[2], 0.3)
    assert.ok(Math.abs(sum(result) - 1) < 1e-9)

    const allVisible = pixelsToFractions([300, 900], [0.5, 0.5])
    assert.ok(Math.abs(allVisible[0] - 0.25) < 1e-9)
    assert.ok(Math.abs(allVisible[1] - 0.75) < 1e-9)
  })

  it('dividerOffsetsPx returns the cumulative edges', () => {
    assert.deepStrictEqual(dividerOffsetsPx([500, 600, 700]), [500, 1100])
    assert.deepStrictEqual(dividerOffsetsPx([1200]), [])
    assert.deepStrictEqual(dividerOffsetsPx([]), [])
  })
})
