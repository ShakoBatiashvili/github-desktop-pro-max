import assert from 'node:assert'
import { describe, it, TestContext } from 'node:test'
import { ipcRenderer } from 'electron'

import { MockIPC } from '../../helpers/mock-ipc'
import { updateMenuState } from '../../../src/lib/menu-update'
import { IAppState } from '../../../src/lib/app-state'
import {
  IWorkspaceState,
  TabId,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import { PopupType } from '../../../src/models/popup'

const workspaceMenuIds = [
  'close-tab',
  'split-tab-right',
  'show-next-tab',
  'show-previous-tab',
] as const

/** Tabs `tabIds`, one pane per entry of `shown` (the first active). */
function ws(
  tabIds: ReadonlyArray<TabId>,
  shown: ReadonlyArray<TabId>
): IWorkspaceState {
  const panes = shown.map((tabId, i) => ({ id: `p${i + 1}`, tabId }))
  return {
    tabs: tabIds.map((id, i) => ({ id, repositoryId: i + 1 })),
    panes,
    activePaneId: panes[0]?.id ?? null,
    paneWidths: panes.map(() => 1 / panes.length),
  }
}

/**
 * The enabled state that updateMenuState sends to the main process for the
 * workspace items, in a window `innerWidth` pixels wide. Only the fields the
 * menu builders read are set.
 */
function workspaceMenu(
  t: TestContext,
  workspace: IWorkspaceState,
  innerWidth: number,
  overrides: Partial<IAppState> = {}
) {
  const previousWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth')
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: innerWidth,
  })
  t.after(() => {
    if (previousWidth === undefined) {
      delete (window as { innerWidth?: number }).innerWidth
    } else {
      Object.defineProperty(window, 'innerWidth', previousWidth)
    }
  })

  // The test environment's electron mock has no `send`: put the recorder in
  // its place for the call.
  const ipc = new MockIPC()
  const previousSend = ipcRenderer.send
  ipcRenderer.send = ipc.send.bind(ipc) as typeof ipcRenderer.send
  try {
    updateMenuState(
      {
        currentPopup: null,
        selectedState: null,
        windowState: 'normal',
        showWelcomeFlow: false,
        resizablePaneActive: false,
        repositories: [],
        workspace,
        ...overrides,
      } as unknown as IAppState,
      null
    )
  } finally {
    ipcRenderer.send = previousSend
  }

  const updates = ipc.sends.find(call => call.channel === 'update-menu-state')
    ?.args[0] as ReadonlyArray<{
    readonly id: string
    readonly state: { readonly enabled?: boolean }
  }>
  assert.ok(Array.isArray(updates))
  const enabled = new Map(updates.map(u => [u.id, u.state.enabled]))
  return Object.fromEntries(workspaceMenuIds.map(id => [id, enabled.get(id)]))
}

describe('updateMenuState for the workspace items', () => {
  it('enables all four with three tabs and one pane', t => {
    assert.deepStrictEqual(workspaceMenu(t, ws(['A', 'B', 'C'], ['A']), 1440), {
      'close-tab': true,
      'split-tab-right': true,
      'show-next-tab': true,
      'show-previous-tab': true,
    })
  })

  it('a popup disables all four', t => {
    assert.deepStrictEqual(
      workspaceMenu(t, ws(['A', 'B', 'C'], ['A']), 1440, {
        currentPopup: { type: PopupType.About, id: 'popup' },
      } as unknown as Partial<IAppState>),
      {
        'close-tab': false,
        'split-tab-right': false,
        'show-next-tab': false,
        'show-previous-tab': false,
      }
    )
  })

  it('an empty workspace leaves only Close Tab enabled', t => {
    assert.deepStrictEqual(workspaceMenu(t, emptyWorkspace, 1440), {
      'close-tab': true,
      'split-tab-right': false,
      'show-next-tab': false,
      'show-previous-tab': false,
    })
  })

  it('Split Tab Right follows the split rule with the window width', t => {
    const twoPanes = ws(['A', 'B', 'C'], ['A', 'B'])

    // floor(1280 / 480) = 2 < 2 + 1
    assert.strictEqual(
      workspaceMenu(t, twoPanes, 1280)['split-tab-right'],
      false
    )
    assert.strictEqual(
      workspaceMenu(t, twoPanes, 1440)['split-tab-right'],
      true
    )
  })
})
