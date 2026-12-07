import assert from 'node:assert'
import { describe, it, TestContext } from 'node:test'
import { ipcRenderer } from 'electron'

import { MockIPC } from '../../helpers/mock-ipc'
import { TestStatsStore } from '../../helpers/test-stats-store'
import { updateMenuState } from '../../../src/lib/menu-update'
import { IAppState, SelectionType } from '../../../src/lib/app-state'
import { RepositoryStateCache } from '../../../src/lib/stores/repository-state-cache'
import {
  IWorkspaceState,
  TabId,
  emptyWorkspace,
} from '../../../src/lib/workspace/workspace-state'
import { CloningRepository } from '../../../src/models/cloning-repository'
import { PopupType } from '../../../src/models/popup'
import { Repository } from '../../../src/models/repository'

const workspaceMenuIds = [
  'close-tab',
  'split-tab-right',
  'show-next-tab',
  'show-previous-tab',
  'move-tab-to-new-window',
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

/** What the window shows for a repository that is there: the selected state. */
function selectedRepository(): Partial<IAppState> {
  const repository = new Repository('/some/path', 1, null, false)
  return {
    selectedState: {
      type: SelectionType.Repository,
      repository,
      state: new RepositoryStateCache(new TestStatsStore()).get(repository),
    },
  }
}

/** What the window shows for a repository that is missing on disk. */
function selectedMissingRepository(): Partial<IAppState> {
  return {
    selectedState: {
      type: SelectionType.MissingRepository,
      repository: new Repository('/missing/path', 1, null, true),
    },
  }
}

/** What the window shows for a repository that is still cloning. */
function selectedCloningRepository(): Partial<IAppState> {
  return {
    selectedState: {
      type: SelectionType.CloningRepository,
      repository: new CloningRepository(
        '/cloning/path',
        'https://example.test/owner/name.git'
      ),
      progress: { kind: 'clone', title: 'Cloning', value: 0 },
    },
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
  it('enables all five with three tabs, one pane and a repository', t => {
    assert.deepStrictEqual(
      workspaceMenu(t, ws(['A', 'B', 'C'], ['A']), 1440, selectedRepository()),
      {
        'close-tab': true,
        'split-tab-right': true,
        'show-next-tab': true,
        'show-previous-tab': true,
        'move-tab-to-new-window': true,
      }
    )
  })

  it('a popup disables all five', t => {
    assert.deepStrictEqual(
      workspaceMenu(t, ws(['A', 'B', 'C'], ['A']), 1440, {
        ...selectedRepository(),
        currentPopup: { type: PopupType.About, id: 'popup' },
      } as unknown as Partial<IAppState>),
      {
        'close-tab': false,
        'split-tab-right': false,
        'show-next-tab': false,
        'show-previous-tab': false,
        'move-tab-to-new-window': false,
      }
    )
  })

  it('an empty workspace leaves only Close Tab enabled', t => {
    assert.deepStrictEqual(workspaceMenu(t, emptyWorkspace, 1440), {
      'close-tab': true,
      'split-tab-right': false,
      'show-next-tab': false,
      'show-previous-tab': false,
      'move-tab-to-new-window': false,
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

  it('Move Tab to New Window needs two tabs and a movable selected repository', t => {
    const move = (
      workspace: IWorkspaceState,
      overrides: Partial<IAppState> = {}
    ) => workspaceMenu(t, workspace, 1440, overrides)['move-tab-to-new-window']

    assert.strictEqual(move(ws(['A', 'B'], ['A']), selectedRepository()), true)
    assert.strictEqual(move(ws(['A'], ['A']), selectedRepository()), false)

    // Nothing selected, or a repository that cannot move.
    assert.strictEqual(move(ws(['A', 'B'], ['A'])), false)
    assert.strictEqual(
      move(ws(['A', 'B'], ['A']), selectedMissingRepository()),
      false
    )
    assert.strictEqual(
      move(ws(['A', 'B'], ['A']), selectedCloningRepository()),
      false
    )
  })
})
