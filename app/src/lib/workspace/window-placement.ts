// Where a new window opens. Pure arithmetic on rectangles, so that the main
// process can use it and tests need no screen. All numbers are in the same
// coordinate space (Electron's DIPs); the caller picks the display's work area.

/** A rectangle: top-left corner and size. */
export interface IRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** How far a new window is moved right and down from the window that opened it. */
export const CascadeOffsetPx = 28

/**
 * Where a dropped tab's window has its top-left corner, relative to the drop
 * point: the cursor ends up over the new window's tab strip.
 */
const DropOffsetX = 120
const DropOffsetY = 12

/**
 * Bounds for a new window, with the opener's size. With `at` (a drop point)
 * the top-left is at (at.x - 120, at.y - 12), which puts the tab strip under
 * the cursor; without it the opener is moved by CascadeOffsetPx right and down.
 * Then the window is moved back inside `workArea`; one that is larger than the
 * work area goes to the work area's top-left (on that axis).
 */
export function placeNewWindow(
  opener: IRect,
  at: { readonly x: number; readonly y: number } | null,
  workArea: IRect
): IRect {
  const wantedX = at === null ? opener.x + CascadeOffsetPx : at.x - DropOffsetX
  const wantedY = at === null ? opener.y + CascadeOffsetPx : at.y - DropOffsetY

  return {
    x: keepInside(wantedX, opener.width, workArea.x, workArea.width),
    y: keepInside(wantedY, opener.height, workArea.y, workArea.height),
    width: opener.width,
    height: opener.height,
  }
}

/**
 * `start`, moved so that `size` fits between `areaStart` and its end. When it
 * does not fit at all it goes to `areaStart`.
 */
function keepInside(
  start: number,
  size: number,
  areaStart: number,
  areaSize: number
): number {
  return Math.max(areaStart, Math.min(start, areaStart + areaSize - size))
}
