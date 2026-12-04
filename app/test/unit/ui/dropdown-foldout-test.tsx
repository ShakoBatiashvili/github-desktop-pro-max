import assert from 'node:assert'
import { describe, it, TestContext } from 'node:test'
import * as React from 'react'

import { ToolbarDropdown } from '../../../src/ui/toolbar/dropdown'
import {
  PushPullButton,
  PushPullFoldoutMinWidth,
} from '../../../src/ui/toolbar/push-pull-button'
import { Dispatcher } from '../../../src/ui/dispatcher'
import { Repository } from '../../../src/models/repository'
import { TipState } from '../../../src/models/tip'
import { ForcePushBranchState } from '../../../src/lib/rebase'
import { render } from '../../helpers/ui/render'

// The foldout clamp of DESIGN 4.2: a header foldout stays 8px inside the
// window's right edge, and a foldout that fits is placed as upstream places it.

/**
 * Returns a setter of the window width for one test; the width is restored
 * when the test ends.
 */
function windowWidthSetter(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(window, 'innerWidth')
  t.after(() => {
    if (previous === undefined) {
      delete (window as { innerWidth?: number }).innerWidth
    } else {
      Object.defineProperty(window, 'innerWidth', previous)
    }
  })
  return (width: number) =>
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width,
    })
}

/**
 * Gives every `.toolbar-dropdown` the rect of a button at `left`, `width`
 * wide, in a pane header. jsdom has no layout; the other elements keep
 * jsdom's empty rect.
 */
function stubDropdownRect(t: TestContext, left: number, width: number) {
  const top = 54
  const height = 38
  const rect = {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  }
  const original = Element.prototype.getBoundingClientRect
  t.mock.method(
    Element.prototype,
    'getBoundingClientRect',
    function (this: Element) {
      return this.classList.contains('toolbar-dropdown')
        ? rect
        : original.call(this)
    }
  )
}

/** The value of a pixel length, `undefined` when it is not set. */
function px(value: string): number | undefined {
  return value === '' ? undefined : parseFloat(value)
}

/** The foldout's inline style; it is open, so it exists. */
function foldoutStyle(container: HTMLElement) {
  const foldout = container.querySelector<HTMLElement>('.foldout')
  assert.ok(foldout !== null, 'the foldout is open')
  return foldout.style
}

/**
 * The foldout's used width by the CSS rule: its width capped by max-width,
 * then raised to min-width.
 */
function usedWidth(style: CSSStyleDeclaration): number {
  const width = px(style.width)
  assert.ok(width !== undefined, 'the foldout has a width')
  return Math.max(
    px(style.minWidth) ?? 0,
    Math.min(width, px(style.maxWidth) ?? Infinity)
  )
}

/** Where the foldout's right edge lands in the window. */
function rightEdge(style: CSSStyleDeclaration): number {
  const marginLeft = px(style.marginLeft)
  assert.ok(marginLeft !== undefined, 'the foldout has a left margin')
  return marginLeft + usedWidth(style)
}

/**
 * A branch- or worktree-style dropdown: the overrides of `branch-dropdown.tsx`
 * and `worktree-dropdown.tsx`, with the dropdown width set to 300 so that the
 * 365px minimum applies.
 */
function renderListDropdown(width: number = 300) {
  return render(
    <ToolbarDropdown
      title="main"
      dropdownState="open"
      onDropdownStateChanged={() => {}}
      dropdownContentRenderer={() => <div className="list">branches</div>}
      enableFocusTrap={false}
      foldoutStyleOverrides={{ width, maxWidth: 1000, minWidth: 365 }}
    />
  )
}

/** Push origin (the branch is ahead): a MultiOption dropdown, open. */
function renderPushPull() {
  return render(
    <PushPullButton
      aheadBehind={{ ahead: 3, behind: 0 }}
      remoteName="origin"
      networkActionInProgress={false}
      lastFetched={null}
      progress={null}
      dispatcher={{} as Dispatcher}
      repository={new Repository('/repos/api', 1, null, false)}
      tipState={TipState.Valid}
      pullWithRebase={false}
      rebaseInProgress={false}
      forcePushBranchState={ForcePushBranchState.NotAvailable}
      shouldNudge={false}
      numTagsToPush={0}
      isDropdownOpen={true}
      askForConfirmationOnForcePush={false}
      enableFocusTrap={false}
      pushPullButtonWidth={{ value: 94, min: 70, max: 160 }}
      onDropdownStateChanged={() => {}}
    />
  )
}

describe('ToolbarDropdown foldout clamp', () => {
  it('a foldout in pane 2 of a 960px window ends at 952', t => {
    windowWidthSetter(t)(960)

    // The worktree button of pane 2 starts at about x 606, its branch button
    // at about x 662. Unclamped they would end at 971 and 1027.
    for (const left of [606, 662]) {
      t.mock.restoreAll()
      stubDropdownRect(t, left, 52)
      const view = renderListDropdown()
      const style = foldoutStyle(view.container)

      assert.strictEqual(px(style.marginLeft), 587, `button at ${left}`)
      assert.strictEqual(usedWidth(style), 365, `button at ${left}`)
      assert.strictEqual(rightEdge(style), 952, `button at ${left}`)
      view.unmount()
    }
  })

  it('a foldout in pane 3 of a 1440px window ends at 1432', t => {
    windowWidthSetter(t)(1440)

    // Unclamped they would end at 1451 and 1507.
    for (const left of [1086, 1142]) {
      t.mock.restoreAll()
      stubDropdownRect(t, left, 52)
      const view = renderListDropdown()
      const style = foldoutStyle(view.container)

      assert.strictEqual(px(style.marginLeft), 1067, `button at ${left}`)
      assert.strictEqual(rightEdge(style), 1432, `button at ${left}`)
      view.unmount()
    }
  })

  it('a foldout wider than its 365px minimum is clamped by its own width', t => {
    windowWidthSetter(t)(960)

    // A dropdown the user widened to 500px: the width, not the minimum, is
    // what has to fit. 960 - 500 - 8 = 452.
    stubDropdownRect(t, 662, 52)
    const view = renderListDropdown(500)
    const style = foldoutStyle(view.container)

    assert.strictEqual(usedWidth(style), 500)
    assert.strictEqual(px(style.marginLeft), 452)
    assert.strictEqual(rightEdge(style), 952)
  })

  it('a foldout wider than the window starts at its left edge', t => {
    windowWidthSetter(t)(300)

    // 300 - 365 - 8 is negative: the left edge never goes below 0.
    stubDropdownRect(t, 120, 52)
    const view = renderListDropdown()

    assert.strictEqual(px(foldoutStyle(view.container).marginLeft), 0)
  })

  it('a foldout that fits keeps marginLeft equal to rect.left', t => {
    windowWidthSetter(t)(1280)

    // The one-pane toolbar: the branch button after the repository button.
    stubDropdownRect(t, 541, 230)
    const branch = renderListDropdown()
    assert.strictEqual(px(foldoutStyle(branch.container).marginLeft), 541)
    branch.unmount()

    // Right at the limit: 1280 - 365 - 8 = 907 still fits.
    t.mock.restoreAll()
    stubDropdownRect(t, 907, 230)
    const atLimit = renderListDropdown()
    assert.strictEqual(px(foldoutStyle(atLimit.container).marginLeft), 907)
    atLimit.unmount()

    // No overrides: the foldout is the button's width, as upstream.
    t.mock.restoreAll()
    stubDropdownRect(t, 0, 250)
    const repositoryList = render(
      <ToolbarDropdown
        title="desktop"
        dropdownState="open"
        onDropdownStateChanged={() => {}}
        dropdownContentRenderer={() => <div>repositories</div>}
        enableFocusTrap={false}
      />
    )
    const style = foldoutStyle(repositoryList.container)
    assert.strictEqual(px(style.marginLeft), 0)
    assert.strictEqual(px(style.minWidth), 250)
  })

  it('the push/pull foldout is 230px wide and ends at 952 and 1432', t => {
    assert.strictEqual(PushPullFoldoutMinWidth, 230)

    // Two panes at 960 with pane 2 active, then three panes at 1440 with pane
    // 3 active. The header button is about 94px wide (70 + the 24px arrow).
    const setWindowWidth = windowWidthSetter(t)
    const cases = [
      { windowWidth: 960, left: 804, marginLeft: 722, end: 952 },
      { windowWidth: 1440, left: 1284, marginLeft: 1202, end: 1432 },
    ]
    for (const { windowWidth, left, marginLeft, end } of cases) {
      t.mock.restoreAll()
      setWindowWidth(windowWidth)
      stubDropdownRect(t, left, 94)
      const view = renderPushPull()
      const style = foldoutStyle(view.container)

      // MultiOption: the button's width, raised to the 230px minimum of 16a.
      assert.strictEqual(px(style.width), 94, `${windowWidth}px`)
      assert.strictEqual(px(style.minWidth), 230, `${windowWidth}px`)
      assert.strictEqual(usedWidth(style), 230, `${windowWidth}px`)
      assert.strictEqual(px(style.marginLeft), marginLeft, `${windowWidth}px`)
      assert.strictEqual(rightEdge(style), end, `${windowWidth}px`)
      view.unmount()
    }
  })
})
