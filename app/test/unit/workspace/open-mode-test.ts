import { describe, it } from 'node:test'
import assert from 'node:assert'
import { openModeFromClick } from '../../../src/ui/workspace/open-mode'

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
