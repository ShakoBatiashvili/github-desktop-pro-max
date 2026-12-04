import { describe, it } from 'node:test'
import assert from 'node:assert'
import { workspaceShortcutFor } from '../../../src/ui/workspace/workspace-shortcuts'

type Keys = Parameters<typeof workspaceShortcutFor>[0]

function keys(overrides: Partial<Keys>): Keys {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...overrides,
  }
}

const ctrlTab = keys({ key: 'Tab', code: 'Tab', ctrlKey: true })

/** Cmd+Opt+<digit> on a US layout: Option changes `key` (3 gives '£'). */
const cmdOptDigit = (digit: number, key: string) =>
  keys({ key, code: `Digit${digit}`, metaKey: true, altKey: true })

describe('workspaceShortcutFor', () => {
  it('Ctrl+Tab cycles forward with two tabs', () => {
    assert.deepStrictEqual(workspaceShortcutFor(ctrlTab, 2), {
      kind: 'cycle',
      direction: 1,
    })
    assert.deepStrictEqual(workspaceShortcutFor(ctrlTab, 5), {
      kind: 'cycle',
      direction: 1,
    })
  })

  it('Ctrl+Shift+Tab cycles backward', () => {
    assert.deepStrictEqual(
      workspaceShortcutFor({ ...ctrlTab, shiftKey: true }, 3),
      { kind: 'cycle', direction: -1 }
    )
  })

  it('Ctrl+Tab with one tab is not a workspace shortcut', () => {
    // Upstream's Changes/History toggle keeps it.
    assert.strictEqual(workspaceShortcutFor(ctrlTab, 1), null)
    assert.strictEqual(workspaceShortcutFor(ctrlTab, 0), null)
    // Ctrl+Tab with Cmd or Option is not the shortcut either.
    assert.strictEqual(
      workspaceShortcutFor({ ...ctrlTab, metaKey: true }, 3),
      null
    )
    assert.strictEqual(
      workspaceShortcutFor({ ...ctrlTab, altKey: true }, 3),
      null
    )
    // Tab without Control.
    assert.strictEqual(
      workspaceShortcutFor(keys({ key: 'Tab', code: 'Tab' }), 3),
      null
    )
  })

  it('Cmd+Opt+Digit3 selects tab 3', () => {
    assert.deepStrictEqual(workspaceShortcutFor(cmdOptDigit(3, '£'), 4), {
      kind: 'tab-index',
      digit: 3,
    })
    assert.deepStrictEqual(workspaceShortcutFor(cmdOptDigit(1, '¡'), 4), {
      kind: 'tab-index',
      digit: 1,
    })
    assert.deepStrictEqual(workspaceShortcutFor(cmdOptDigit(9, 'ª'), 4), {
      kind: 'tab-index',
      digit: 9,
    })
  })

  it('Cmd+3 is left to the View menu', () => {
    assert.strictEqual(
      workspaceShortcutFor(
        keys({ key: '3', code: 'Digit3', metaKey: true }),
        4
      ),
      null
    )
    // Option alone, or with Control or Shift added, is not the shortcut.
    assert.strictEqual(
      workspaceShortcutFor(keys({ key: '£', code: 'Digit3', altKey: true }), 4),
      null
    )
    assert.strictEqual(
      workspaceShortcutFor({ ...cmdOptDigit(3, '£'), ctrlKey: true }, 4),
      null
    )
    assert.strictEqual(
      workspaceShortcutFor({ ...cmdOptDigit(3, '£'), shiftKey: true }, 4),
      null
    )
  })

  it('Cmd+Opt+Digit0 is not a shortcut', () => {
    assert.strictEqual(workspaceShortcutFor(cmdOptDigit(0, 'º'), 4), null)
    assert.strictEqual(
      workspaceShortcutFor(
        keys({ key: '3', code: 'Numpad3', metaKey: true, altKey: true }),
        4
      ),
      null
    )
  })
})
