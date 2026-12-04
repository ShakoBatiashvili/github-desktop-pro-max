import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  canSplitNow,
  openModeFromClick,
  openRowInSplit,
} from '../../../src/ui/workspace/open-mode'

describe('openModeFromClick', () => {
  it('meta click splits when allowed', () => {
    assert.strictEqual(openModeFromClick({ metaKey: true }, true), 'split')
  })

  it('meta click is a tab at three panes', () => {
    assert.strictEqual(openModeFromClick({ metaKey: true }, false), 'tab')
  })

  it('plain click and keyboard without meta are tabs', () => {
    assert.strictEqual(openModeFromClick({ metaKey: false }, true), 'tab')
    assert.strictEqual(openModeFromClick({ metaKey: false }, false), 'tab')
    // A selection without an event (a programmatic one) opens a tab.
    assert.strictEqual(openModeFromClick(null, true), 'tab')
    assert.strictEqual(openModeFromClick(undefined, true), 'tab')
  })
})

describe('canSplitNow', () => {
  it('needs fewer than three panes and room for the new one', () => {
    assert.strictEqual(canSplitNow(1, 960), true)
    assert.strictEqual(canSplitNow(1, 959), false)
    assert.strictEqual(canSplitNow(2, 1440), true)
    assert.strictEqual(canSplitNow(2, 1280), false)
    assert.strictEqual(canSplitNow(3, 4000), false)
    // Not measured: only the pane count refuses.
    assert.strictEqual(canSplitNow(2, null), true)
    assert.strictEqual(canSplitNow(3, null), false)
  })
})

describe('openRowInSplit', () => {
  function open(paneCount: number, width: number | null) {
    const calls = new Array<string>()
    const mode = openRowInSplit('repo', paneCount, width, {
      openInSplit: r => calls.push(`split ${r}`),
      select: r => calls.push(`select ${r}`),
    })
    return { mode, calls }
  }

  it('opens the row in a split when the window still has room at click time', () => {
    assert.deepStrictEqual(open(2, 1440), {
      mode: 'split',
      calls: ['split repo'],
    })
    assert.deepStrictEqual(open(1, 960), {
      mode: 'split',
      calls: ['split repo'],
    })
  })

  it('selects the row instead when the window became too narrow or three panes are open', () => {
    assert.deepStrictEqual(open(2, 1280), {
      mode: 'tab',
      calls: ['select repo'],
    })
    assert.deepStrictEqual(open(3, 4000), {
      mode: 'tab',
      calls: ['select repo'],
    })
  })
})
