/** The narrowest a visible pane may be, in pixels. */
export const MinPaneWidth = 480

/**
 * A pane narrower than this (in pixels) gets a compact header: the worktree and
 * push/pull buttons show only their icons. Not 600: with per-control flex and
 * the glyph, 600px leaves the branch button 4px of text (DESIGN 4.2).
 */
export const PaneHeaderCompactWidthPx = 704

// Pane widths are fractions in the workspace state (see workspace-state.ts).
// This file turns them into the pixels that are drawn. It is pure, takes the
// window's width as a plain number and imports nothing, so the UI can call it
// on every resize.

/**
 * Pixel sizes are rounded down after this much slack, so that a share that is
 * 699.9999999999999 only because of floating point still comes out as 700.
 * Rounding down can then add up to more than the container only if
 * `panes * RoundingSlack` reached 1, which it is far from.
 */
const RoundingSlack = 1e-9

const sum = (values: ReadonlyArray<number>) =>
  values.reduce((total, value) => total + value, 0)

/**
 * The fractions of the visible panes, scaled to sum to 1. A negative fraction
 * counts as 0. Equal fractions when one is not finite or the total is not a
 * positive number.
 */
function visibleFractions(
  widths: ReadonlyArray<number>
): ReadonlyArray<number> {
  const equal = () => widths.map(() => 1 / widths.length)

  if (!widths.every(Number.isFinite)) {
    return equal()
  }

  const clamped = widths.map(width => Math.max(width, 0))
  const total = sum(clamped)

  return Number.isFinite(total) && total > 0
    ? clamped.map(width => width / total)
    : equal()
}

/**
 * Splits `total` whole pixels between panes in proportion to `fractions` while
 * keeping every pane at or above `MinPaneWidth`: a pane that would fall below
 * it is pinned at the minimum and the other panes share what is left in
 * proportion to their fractions. That can push another pane under the minimum,
 * so it repeats until nothing changes. It needs
 * `total >= fractions.length * MinPaneWidth`, which makes that possible.
 *
 * Returns whole pixels that add up to `total`.
 */
function splitPixels(
  total: number,
  fractions: ReadonlyArray<number>
): ReadonlyArray<number> {
  const pinned = fractions.map(() => false)
  let pixels: ReadonlyArray<number>

  for (;;) {
    const freeFractions = fractions.filter((_, i) => !pinned[i])
    const freeTotal = sum(freeFractions)
    const pinnedCount = fractions.length - freeFractions.length
    const freePixels = total - MinPaneWidth * pinnedCount

    pixels = fractions.map((fraction, i) => {
      if (pinned[i]) {
        return MinPaneWidth
      }
      return freeTotal > 0
        ? (freePixels * fraction) / freeTotal
        : freePixels / freeFractions.length
    })

    // Pinning a pane lowers the share of every pane that is left, so a pane
    // that is under the minimum now stays under it and all of them can be
    // pinned together.
    let pinnedMore = false
    pixels.forEach((width, i) => {
      if (!pinned[i] && width < MinPaneWidth) {
        pinned[i] = true
        pinnedMore = true
      }
    })

    if (!pinnedMore || pinned.every(isPinned => isPinned)) {
      break
    }
  }

  // Whole pixels. Every free pane is at least the minimum, which is whole, so
  // rounding down keeps it there. What is left over (less than a pixel per
  // pane) goes to the widest pane, the leftmost one when several are equally
  // wide.
  const whole = pixels.map((width, i) =>
    pinned[i] ? MinPaneWidth : Math.floor(width + RoundingSlack)
  )
  const widest = whole.indexOf(Math.max(...whole))
  whole[widest] += total - sum(whole)

  return whole
}

/**
 * Works out what is drawn for a window `containerWidth` pixels wide and panes
 * whose widths are the fractions `widths` (the `paneWidths` of the workspace
 * state, left to right).
 *
 * Panes that do not fit at `MinPaneWidth` are hidden from the right: the
 * layout only decides how many are visible, the workspace keeps all of them.
 * Always at least one pane is visible (unless there are none). The fractions
 * of the visible panes are scaled to sum to 1 first, so the hidden ones take
 * no space, and then turned into whole pixels: every visible pane is at least
 * `MinPaneWidth` wide whenever the container allows it, and the widths add up
 * to `Math.floor(containerWidth)`. A single pane gets the whole container even
 * when that is less than `MinPaneWidth`.
 *
 * A container that is negative or not finite counts as 0 pixels wide. Does not
 * change `widths`.
 */
export function computePaneLayout(
  containerWidth: number,
  widths: ReadonlyArray<number>
): { visibleCount: number; widthsPx: ReadonlyArray<number> } {
  if (widths.length === 0) {
    return { visibleCount: 0, widthsPx: [] }
  }

  const container =
    Number.isFinite(containerWidth) && containerWidth > 0
      ? Math.floor(containerWidth)
      : 0

  const fits = Math.floor(container / MinPaneWidth)
  const visibleCount = Math.min(Math.max(fits, 1), widths.length)

  // Only one pane fits, or less than that: it takes the whole container.
  if (visibleCount === 1) {
    return { visibleCount, widthsPx: [container] }
  }

  const fractions = visibleFractions(widths.slice(0, visibleCount))

  return { visibleCount, widthsPx: splitPixels(container, fractions) }
}
