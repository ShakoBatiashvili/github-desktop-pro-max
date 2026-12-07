// Pixel arithmetic for the dividers between panes. Pure: the pane area calls
// it while a divider is dragged or moved with the keyboard, and turns the
// result back into the fractions that the workspace state keeps.

/** How far one arrow key press moves a divider, in pixels. */
export const KeyboardResizeStepPx = 16

const sum = (values: ReadonlyArray<number>) =>
  values.reduce((total, value) => total + value, 0)

/**
 * Moves divider `dividerIndex` (between pane i and i+1) by deltaPx; only those
 * two change; both stay >= minPx; sum unchanged.
 *
 * When the two panes together are narrower than `2 * minPx` the divider cannot
 * move, and an index without a pane on both sides changes nothing. Returns a
 * new array in every case.
 */
export function resizeAtDivider(
  widthsPx: ReadonlyArray<number>,
  dividerIndex: number,
  deltaPx: number,
  minPx: number
): ReadonlyArray<number> {
  const widths = [...widthsPx]
  const left = widths[dividerIndex]
  const right = widths[dividerIndex + 1]

  if (
    !Number.isInteger(dividerIndex) ||
    left === undefined ||
    right === undefined ||
    !Number.isFinite(deltaPx)
  ) {
    return widths
  }

  const total = left + right
  if (total < 2 * minPx) {
    return widths
  }

  const newLeft = Math.min(Math.max(left + deltaPx, minPx), total - minPx)
  widths[dividerIndex] = newLeft
  widths[dividerIndex + 1] = total - newLeft
  return widths
}

/**
 * Fractions for the full pane list: the first widthsPx.length panes share their
 * current total fraction in proportion to widthsPx; layout-hidden panes keep
 * theirs.
 *
 * `fractions` are the `paneWidths` of the workspace state, one per pane. When
 * the pixel widths add up to nothing the fractions are returned unchanged.
 */
export function pixelsToFractions(
  widthsPx: ReadonlyArray<number>,
  fractions: ReadonlyArray<number>
): ReadonlyArray<number> {
  const visibleCount = Math.min(widthsPx.length, fractions.length)
  const visiblePx = sum(widthsPx.slice(0, visibleCount))
  const visibleFraction = sum(fractions.slice(0, visibleCount))

  if (!(visiblePx > 0)) {
    return [...fractions]
  }

  return fractions.map((fraction, i) =>
    i < visibleCount ? (visibleFraction * widthsPx[i]) / visiblePx : fraction
  )
}

/** The left edges of panes 1..n-1 (where the dividers sit), in pixels. */
export function dividerOffsetsPx(
  widthsPx: ReadonlyArray<number>
): ReadonlyArray<number> {
  const offsets = new Array<number>()
  let edge = 0
  for (let i = 0; i < widthsPx.length - 1; i++) {
    edge += widthsPx[i]
    offsets.push(edge)
  }
  return offsets
}
