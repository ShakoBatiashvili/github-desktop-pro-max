import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  MinPaneWidth,
  computePaneLayout,
} from '../../../src/lib/workspace/pane-layout'

const thirds = [1 / 3, 1 / 3, 1 / 3]

const total = (values: ReadonlyArray<number>) =>
  values.reduce((sum, value) => sum + value, 0)

describe('MinPaneWidth', () => {
  it('is 480 pixels', () => {
    assert.strictEqual(MinPaneWidth, 480)
  })
})

describe('computePaneLayout', () => {
  describe('how many panes are shown', () => {
    it('shows all 3 when wide enough', () => {
      const layout = computePaneLayout(1440, thirds)
      assert.strictEqual(layout.visibleCount, 3)
      assert.deepStrictEqual(layout.widthsPx, [480, 480, 480])

      const wider = computePaneLayout(2560, thirds)
      assert.strictEqual(wider.visibleCount, 3)
      assert.strictEqual(wider.widthsPx.length, 3)
    })

    it('shows 2 at 1000px with 3 panes', () => {
      const layout = computePaneLayout(1000, thirds)
      assert.strictEqual(layout.visibleCount, 2)
      assert.deepStrictEqual(layout.widthsPx, [500, 500])

      // 1439 is just short of three panes, 960 is exactly two.
      assert.strictEqual(computePaneLayout(1439, thirds).visibleCount, 2)
      assert.deepStrictEqual(
        computePaneLayout(960, thirds).widthsPx,
        [480, 480]
      )
    })

    it('shows 1 below 960px', () => {
      const layout = computePaneLayout(959, thirds)
      assert.strictEqual(layout.visibleCount, 1)
      assert.deepStrictEqual(layout.widthsPx, [959])

      assert.deepStrictEqual(computePaneLayout(480, thirds).widthsPx, [480])
      assert.deepStrictEqual(computePaneLayout(479, thirds).widthsPx, [479])
      assert.strictEqual(computePaneLayout(959, [0.5, 0.5]).visibleCount, 1)
    })

    it('never shows more panes than it is given', () => {
      assert.strictEqual(computePaneLayout(5000, [0.5, 0.5]).visibleCount, 2)
      assert.strictEqual(computePaneLayout(5000, [1]).visibleCount, 1)
    })

    it('hides panes from the right and keeps the left ones', () => {
      const layout = computePaneLayout(1000, [0.5, 0.3, 0.2])
      assert.strictEqual(layout.visibleCount, 2)
      // The two visible fractions are 0.5 and 0.3, renormalized to 5/8 and 3/8
      // of 1000 px: 375 would be too narrow, so it is pinned to 480.
      assert.deepStrictEqual(layout.widthsPx, [520, 480])
    })
  })

  describe('widths', () => {
    it('never returns a pane below MinPaneWidth', () => {
      const widthSets: ReadonlyArray<ReadonlyArray<number>> = [
        thirds,
        [0.05, 0.05, 0.9],
        [0.9, 0.05, 0.05],
        [0.02, 0.49, 0.49],
        [0.15, 0.15, 0.7],
        [0.5, 0.5],
        [0.1, 0.9],
        [1],
      ]

      for (const widths of widthSets) {
        for (let container = 480; container <= 2600; container += 7) {
          const { visibleCount, widthsPx } = computePaneLayout(
            container,
            widths
          )
          for (const width of widthsPx) {
            assert.ok(
              width >= MinPaneWidth,
              `${width}px is below the minimum (container ${container}, widths ${widths})`
            )
          }
          assert.strictEqual(widthsPx.length, visibleCount)
          assert.ok(visibleCount >= 1, `no pane at container ${container}`)
        }
      }
    })

    it('widths sum to the container width (within 1px)', () => {
      const containers = [480, 959, 960, 1000.7, 1440, 1440.2, 1599.99, 2560.5]

      for (const container of containers) {
        for (const widths of [thirds, [0.5, 0.3, 0.2], [0.6, 0.4], [1]]) {
          const { widthsPx } = computePaneLayout(container, widths)
          const sum = total(widthsPx)
          assert.ok(
            Math.abs(sum - container) < 1,
            `${sum} is not within 1px of ${container} (widths ${widths})`
          )
          // The layout is exact: the whole pixel width of the container.
          assert.strictEqual(sum, Math.floor(container))
        }
      }
    })

    it('returns whole pixels', () => {
      const { widthsPx } = computePaneLayout(1601.4, [0.37, 0.33, 0.3])
      assert.strictEqual(widthsPx.length, 3)
      for (const width of widthsPx) {
        assert.ok(Number.isInteger(width), `${width} is not an integer`)
      }
    })

    it('splits in proportion to the fractions when none is pinned', () => {
      assert.deepStrictEqual(
        computePaneLayout(2500, [0.2, 0.3, 0.5]).widthsPx,
        [500, 750, 1250]
      )
      assert.deepStrictEqual(
        computePaneLayout(1500, [0.4, 0.6]).widthsPx,
        [600, 900]
      )
    })

    it('renormalizes fractions that do not sum to 1', () => {
      assert.deepStrictEqual(
        computePaneLayout(1500, [2, 3]).widthsPx,
        [600, 900]
      )
      assert.deepStrictEqual(
        computePaneLayout(1100, [0.3, 0.3, 0.4]).widthsPx,
        [550, 550]
      )
    })

    it('pins a skewed split to the minimum', () => {
      assert.deepStrictEqual(
        computePaneLayout(1500, [0.1, 0.1, 0.8]).widthsPx,
        [480, 480, 540]
      )
      assert.deepStrictEqual(
        computePaneLayout(1440, [0.05, 0.05, 0.9]).widthsPx,
        [480, 480, 480]
      )
    })

    it('pins repeatedly until every pane is at or above the minimum', () => {
      // At first only the left pane is under 480 (300 px). Once it is pinned,
      // the middle pane's share drops from 495 to 420.75, so it is pinned too.
      assert.deepStrictEqual(
        computePaneLayout(1500, [0.2, 0.33, 0.47]).widthsPx,
        [480, 480, 540]
      )
    })

    it('gives the rounding remainder to the widest pane', () => {
      // 2001 px: 480 for the pinned pane, then 1521 split 5:3 gives 950.625 and
      // 570.375. The 1 px that is left over goes to the widest pane.
      assert.deepStrictEqual(
        computePaneLayout(2001, [0.5, 0.3, 0.2]).widthsPx,
        [951, 570, 480]
      )
    })

    it('gives the remainder to the leftmost of equally wide panes', () => {
      assert.deepStrictEqual(
        computePaneLayout(1600, thirds).widthsPx,
        [534, 533, 533]
      )
    })

    it('lets the pane that is left take the pixels the pinned ones do not use', () => {
      const { widthsPx } = computePaneLayout(1441, [0.1, 0.1, 0.8])
      assert.deepStrictEqual(widthsPx, [480, 480, 481])
    })
  })

  describe('edge cases', () => {
    it('returns nothing for no panes', () => {
      assert.deepStrictEqual(computePaneLayout(1440, []), {
        visibleCount: 0,
        widthsPx: [],
      })
      assert.deepStrictEqual(computePaneLayout(0, []), {
        visibleCount: 0,
        widthsPx: [],
      })
      assert.deepStrictEqual(computePaneLayout(NaN, []), {
        visibleCount: 0,
        widthsPx: [],
      })
    })

    it('gives a single pane the whole container', () => {
      assert.deepStrictEqual(computePaneLayout(1440, [1]), {
        visibleCount: 1,
        widthsPx: [1440],
      })
      assert.deepStrictEqual(computePaneLayout(800, [1]).widthsPx, [800])
      // Below the minimum the pane cannot honor it and takes what there is.
      assert.deepStrictEqual(computePaneLayout(300, [1]).widthsPx, [300])
      // Its own fraction does not matter, even a broken one.
      assert.deepStrictEqual(computePaneLayout(800, [0.3]).widthsPx, [800])
      assert.deepStrictEqual(computePaneLayout(800, [NaN]).widthsPx, [800])
      assert.deepStrictEqual(computePaneLayout(800, [0]).widthsPx, [800])
    })

    it('splits equally when a visible fraction is not finite', () => {
      assert.deepStrictEqual(
        computePaneLayout(1000, [NaN, 0.5]).widthsPx,
        [500, 500]
      )
      assert.deepStrictEqual(
        computePaneLayout(1000, [Infinity, 1]).widthsPx,
        [500, 500]
      )
      assert.deepStrictEqual(
        computePaneLayout(1000, [0.7, -Infinity]).widthsPx,
        [500, 500]
      )
      assert.deepStrictEqual(
        computePaneLayout(1440, [NaN, NaN, NaN]).widthsPx,
        [480, 480, 480]
      )
    })

    it('splits equally when the visible fractions do not add up to a positive number', () => {
      assert.deepStrictEqual(
        computePaneLayout(1000, [0, 0]).widthsPx,
        [500, 500]
      )
      assert.deepStrictEqual(
        computePaneLayout(1000, [-1, -2]).widthsPx,
        [500, 500]
      )
    })

    it('counts a negative fraction as 0', () => {
      assert.deepStrictEqual(
        computePaneLayout(1000, [-1, 1]).widthsPx,
        [480, 520]
      )
    })

    it('treats a container that is NaN, negative or infinite as 0', () => {
      for (const container of [NaN, -5, -Infinity, Infinity, 0]) {
        assert.deepStrictEqual(
          computePaneLayout(container, thirds),
          { visibleCount: 1, widthsPx: [0] },
          `container ${container}`
        )
      }
    })

    it('ignores the hidden panes when it renormalizes', () => {
      // A hidden pane's fraction, however broken, changes nothing.
      assert.deepStrictEqual(
        computePaneLayout(1400, [0.6, 0.4, NaN]).widthsPx,
        [840, 560]
      )
      assert.deepStrictEqual(
        computePaneLayout(1000, [0.5, 0.5, 1000]).widthsPx,
        [500, 500]
      )
      assert.deepStrictEqual(
        computePaneLayout(1000, [0.5, 0.5, -Infinity]).widthsPx,
        [500, 500]
      )
      assert.deepStrictEqual(
        computePaneLayout(1100, [0.3, 0.3, 0.4]).widthsPx,
        [550, 550]
      )
    })

    it('does not mutate its input', () => {
      const widths = [0.1, 0.1, 0.8]
      const frozen = Object.freeze([...widths])

      const layout = computePaneLayout(1500, frozen)

      assert.deepStrictEqual([...frozen], widths)
      assert.notStrictEqual(layout.widthsPx, frozen)

      // Same call again gives the same answer: nothing was changed behind it.
      assert.deepStrictEqual(computePaneLayout(1500, frozen), layout)
    })

    it('does not mutate a single-pane input either', () => {
      const frozen = Object.freeze([1])
      const layout = computePaneLayout(300, frozen)
      assert.deepStrictEqual([...frozen], [1])
      assert.notStrictEqual(layout.widthsPx, frozen)
    })
  })

  describe('random inputs', () => {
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

    it('always returns whole pixels that fill the container', () => {
      for (let run = 0; run < 500; run++) {
        const random = mulberry32(run + 1)
        const int = (n: number) => Math.floor(random() * n)

        // Mostly the interesting containers: multiples of the minimum width,
        // and a little either side of them.
        const container = (() => {
          switch (int(6)) {
            case 0:
              return random() * 3000
            case 1:
              return int(7) * MinPaneWidth
            case 2:
              return int(7) * MinPaneWidth + 1
            case 3:
              return int(7) * MinPaneWidth - 1
            case 4:
              return int(7) * MinPaneWidth + random()
            default:
              return int(7) * MinPaneWidth - 0.001
          }
        })()

        const widths = Array.from({ length: int(4) }, () => {
          switch (int(9)) {
            case 0:
              return 0
            case 1:
              return 1e-12
            case 2:
              return -random()
            case 3:
              return NaN
            case 4:
              return Infinity
            case 5:
              return 1
            default:
              return random()
          }
        })
        const input = Object.freeze([...widths])
        const where = `run ${run}: container ${container}, widths ${widths}`

        const { visibleCount, widthsPx } = computePaneLayout(container, input)

        const pixels = container >= 0 ? Math.floor(container) : 0
        const expectedVisible =
          widths.length === 0
            ? 0
            : Math.min(
                widths.length,
                Math.max(1, Math.floor(pixels / MinPaneWidth))
              )

        assert.strictEqual(visibleCount, expectedVisible, where)
        assert.strictEqual(widthsPx.length, visibleCount, where)
        for (const width of widthsPx) {
          assert.ok(Number.isInteger(width), `${width} is whole: ${where}`)
          assert.ok(width >= 0, `${width} is not negative: ${where}`)
        }
        if (visibleCount > 0) {
          assert.strictEqual(total(widthsPx), pixels, where)
        }
        if (pixels >= visibleCount * MinPaneWidth) {
          for (const width of widthsPx) {
            assert.ok(
              width >= MinPaneWidth,
              `${width} is at least 480: ${where}`
            )
          }
        }
        assert.deepStrictEqual([...input], widths, where)
      }
    })
  })
})
