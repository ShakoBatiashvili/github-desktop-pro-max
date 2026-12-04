// The workspace's keyboard shortcuts that are not menu items (DESIGN 9.2).
// Pure: App's window `keydown` listener asks this and acts on the answer.

/** What a key press asks the workspace to do. */
export type WorkspaceShortcut =
  /** Show the next (1) or previous (-1) tab, wrapping (Ctrl+Tab). */
  | { readonly kind: 'cycle'; readonly direction: 1 | -1 }
  /** Show tab `digit` (1 to 8), or the last tab for 9 (Cmd+Opt+digit). */
  | { readonly kind: 'tab-index'; readonly digit: number }

/**
 * The shortcut of a key press, `null` when it is not one:
 *
 * - Ctrl+Tab and Ctrl+Shift+Tab (without Cmd or Option) cycle through the
 *   tabs, but only with two tabs or more: with one tab they stay upstream's
 *   Changes/History toggle.
 * - Cmd+Opt+1 ... Cmd+Opt+9 select a tab. The digit comes from `code`, because
 *   Option changes `key` (Option+3 types '£' on a US layout). Cmd+digit alone
 *   stays with the View menu.
 */
export function workspaceShortcutFor(
  event: Pick<
    KeyboardEvent,
    'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'
  >,
  tabCount: number
): WorkspaceShortcut | null {
  if (
    event.key === 'Tab' &&
    event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    tabCount >= 2
  ) {
    return { kind: 'cycle', direction: event.shiftKey ? -1 : 1 }
  }

  if (event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey) {
    const match = /^Digit([1-9])$/.exec(event.code)
    if (match !== null) {
      return { kind: 'tab-index', digit: Number(match[1]) }
    }
  }

  return null
}
