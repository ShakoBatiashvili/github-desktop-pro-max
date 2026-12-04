import assert from 'node:assert'
import { afterEach, describe, it, mock } from 'node:test'
import * as React from 'react'

import { WorkspaceTabStrip } from '../../../src/ui/workspace/workspace-tab-strip'
import { Workspace } from '../../../src/ui/workspace/workspace'
import { Dispatcher } from '../../../src/ui/dispatcher'
import { IWorkspaceTabView } from '../../../src/ui/workspace/workspace-view'
import { TabId } from '../../../src/lib/workspace/workspace-state'
import { fireEvent, render, screen } from '../../helpers/ui/render'
import {
  advanceTimersBy,
  enableTestTimers,
  resetTestTimers,
} from '../../helpers/ui/timers'

function tabView(
  tabId: string,
  title: string,
  overrides: Partial<IWorkspaceTabView> = {}
): IWorkspaceTabView {
  return {
    tabId,
    repositoryId: Number(tabId.replace(/\D/g, '')),
    title,
    isActive: false,
    isVisible: false,
    changedFiles: 0,
    ahead: 0,
    behind: 0,
    isCloning: false,
    isMissing: false,
    liveMode: null,
    ...overrides,
  }
}

const views: ReadonlyArray<IWorkspaceTabView> = [
  tabView('t1', 'desktop', { isVisible: true }),
  tabView('t2', 'api', { isActive: true, isVisible: true, changedFiles: 3 }),
  tabView('t3', 'docs', { ahead: 2, behind: 1 }),
]

function renderStrip(
  props: Partial<React.ComponentProps<typeof WorkspaceTabStrip>> = {}
) {
  const onActivate = mock.fn((tabId: TabId) => {})
  const onSplit = mock.fn((tabId: TabId) => {})
  const onClose = mock.fn((tabId: TabId) => {})
  const view = render(
    <WorkspaceTabStrip
      tabs={views}
      canSplit={true}
      onActivate={onActivate}
      onSplit={onSplit}
      onClose={onClose}
      {...props}
    />
  )
  return { view, onActivate, onSplit, onClose }
}

const callArgs = (fn: { mock: { calls: ReadonlyArray<{ arguments: any }> } }) =>
  fn.mock.calls.map(call => call.arguments[0])

/**
 * How many elements match. Tests compare counts and indexes, not nodes: a
 * failing comparison of a DOM node prints the whole node and stalls the runner.
 */
const countOf = (root: ParentNode, selector: string) =>
  root.querySelectorAll(selector).length

/** The index of the focused tab among `tabs`, -1 when focus is elsewhere. */
const focusedIndex = (tabs: ReadonlyArray<HTMLElement>) =>
  tabs.findIndex(tab => tab === document.activeElement)

describe('WorkspaceTabStrip', () => {
  afterEach(() => resetTestTimers())

  it('renders one tab per view with role tab and aria-selected on the active one', () => {
    const { view } = renderStrip()

    const strip = view.container.querySelector('.workspace-tab-strip')
    assert.ok(strip !== null)
    assert.strictEqual(strip.getAttribute('role'), null)

    const tablist = screen.getByRole('tablist')
    assert.ok(tablist.classList.contains('workspace-tab-strip__tabs'))
    assert.ok(tablist.parentElement === strip, 'the tablist is in the strip')
    assert.strictEqual(tablist.getAttribute('aria-label'), 'Open repositories')
    assert.strictEqual(tablist.getAttribute('aria-orientation'), 'horizontal')

    const tabs = screen.getAllByRole('tab')
    assert.strictEqual(tabs.length, 3)
    assert.deepStrictEqual(
      tabs.map(tab => tab.getAttribute('aria-selected')),
      ['false', 'true', 'false']
    )
    assert.deepStrictEqual(
      tabs.map(tab => tab.getAttribute('data-repository-name')),
      ['desktop', 'api', 'docs']
    )
    assert.deepStrictEqual(
      tabs.map(
        tab => tab.querySelector('.workspace-tab__title')?.textContent ?? null
      ),
      ['desktop', 'api', 'docs']
    )
    assert.ok(tabs[1].classList.contains('workspace-tab--active'))
    assert.ok(tabs[0].classList.contains('workspace-tab--visible'))
    assert.ok(!tabs[2].classList.contains('workspace-tab--visible'))
    // Roving tabindex: only the active tab is in the Tab order.
    assert.deepStrictEqual(
      tabs.map(tab => tab.getAttribute('tabindex')),
      ['-1', '0', '-1']
    )
    // Ahead/behind renders only when there is something to show.
    assert.equal(countOf(tabs[0], '.workspace-tab__ahead-behind'), 0)
    assert.match(
      tabs[2].querySelector('.workspace-tab__ahead-behind')?.textContent ?? '',
      /2.*1/
    )
  })

  it('marks cloning and missing tabs', () => {
    renderStrip({
      tabs: [
        tabView('t1', 'new', { isCloning: true }),
        tabView('t2', 'old', { isMissing: true }),
      ],
    })

    const tabs = screen.getAllByRole('tab')
    assert.ok(tabs[0].classList.contains('workspace-tab--cloning'))
    assert.ok(tabs[1].classList.contains('workspace-tab--missing'))
  })

  it('click activates', () => {
    const { onActivate, onSplit } = renderStrip()

    fireEvent.click(screen.getAllByRole('tab')[2])

    assert.deepStrictEqual(callArgs(onActivate), ['t3'])
    assert.strictEqual(onSplit.mock.callCount(), 0)
  })

  it('Cmd+click splits when canSplit', () => {
    const { onActivate, onSplit } = renderStrip()

    fireEvent.click(screen.getAllByRole('tab')[2], { metaKey: true })

    assert.deepStrictEqual(callArgs(onSplit), ['t3'])
    assert.strictEqual(onActivate.mock.callCount(), 0)
  })

  it('Cmd+click activates when canSplit is false', () => {
    const { onActivate, onSplit } = renderStrip({ canSplit: false })

    fireEvent.click(screen.getAllByRole('tab')[2], { metaKey: true })

    assert.deepStrictEqual(callArgs(onActivate), ['t3'])
    assert.strictEqual(onSplit.mock.callCount(), 0)
  })

  it('the close button closes without activating', () => {
    enableTestTimers(['setTimeout'])
    const { view, onActivate, onClose } = renderStrip()

    const close = view.container.querySelector<HTMLButtonElement>(
      '[aria-label="Close docs"]'
    )
    assert.ok(close !== null)
    assert.ok(close.classList.contains('workspace-tab__close'))
    assert.strictEqual(close.getAttribute('aria-hidden'), 'true')
    assert.strictEqual(close.getAttribute('tabindex'), '-1')

    fireEvent.click(close)

    // The pointer close waits for the 120ms fade (DESIGN 10.4 item 6).
    assert.strictEqual(onClose.mock.callCount(), 0)
    assert.ok(
      screen.getAllByRole('tab')[2].classList.contains('workspace-tab--closing')
    )

    // A second click during the fade does nothing.
    fireEvent.click(close)

    // Exactly 120ms: not a moment earlier.
    advanceTimersBy(119)
    assert.strictEqual(onClose.mock.callCount(), 0)
    advanceTimersBy(1)

    assert.deepStrictEqual(callArgs(onClose), ['t3'])
    assert.strictEqual(onActivate.mock.callCount(), 0)
  })

  it('a pending close is dropped when the tab goes away', () => {
    enableTestTimers(['setTimeout'])
    const onClose = mock.fn((tabId: TabId) => {})
    const props = {
      canSplit: true,
      onActivate: () => {},
      onSplit: () => {},
      onClose,
    }
    const view = render(<WorkspaceTabStrip tabs={views} {...props} />)

    fireEvent.click(
      view.container.querySelector('[aria-label="Close docs"]') as Element
    )
    view.rerender(<WorkspaceTabStrip tabs={views.slice(0, 2)} {...props} />)
    advanceTimersBy(120)

    assert.strictEqual(onClose.mock.callCount(), 0)
  })

  it('the badge shows the changed count and is absent at 0', () => {
    renderStrip()

    const tabs = screen.getAllByRole('tab')
    assert.strictEqual(
      tabs[1].querySelector('.workspace-tab__badge')?.textContent,
      '3'
    )
    assert.equal(countOf(tabs[0], '.workspace-tab__badge'), 0)
    assert.equal(countOf(tabs[2], '.workspace-tab__badge'), 0)
  })

  it('arrow keys move focus between tabs and Enter activates', () => {
    const { onActivate } = renderStrip()
    const tabs = screen.getAllByRole('tab')

    tabs[1].focus()
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' })
    assert.strictEqual(focusedIndex(tabs), 2)

    // Wraps around both ends.
    fireEvent.keyDown(tabs[2], { key: 'ArrowRight' })
    assert.strictEqual(focusedIndex(tabs), 0)
    fireEvent.keyDown(tabs[0], { key: 'ArrowLeft' })
    assert.strictEqual(focusedIndex(tabs), 2)

    // Moving focus does not activate (manual activation).
    assert.strictEqual(onActivate.mock.callCount(), 0)
    // The focused tab carries the roving tab stop.
    assert.strictEqual(tabs[2].getAttribute('tabindex'), '0')
    assert.strictEqual(tabs[1].getAttribute('tabindex'), '-1')

    fireEvent.keyDown(tabs[2], { key: 'Enter' })
    assert.deepStrictEqual(callArgs(onActivate), ['t3'])

    fireEvent.keyDown(tabs[2], { key: 'ArrowLeft' })
    fireEvent.keyDown(tabs[1], { key: ' ' })
    assert.deepStrictEqual(callArgs(onActivate), ['t3', 't2'])
  })
})

describe('Workspace', () => {
  afterEach(() => resetTestTimers())

  it('routes the strip to the dispatcher and holds its children in the body', () => {
    enableTestTimers(['setTimeout'])
    const calls = new Array<string>()
    const dispatcher = {
      activateTab: async (tabId: TabId) => {
        calls.push(`activate ${tabId}`)
      },
      splitTab: async (tabId: TabId) => {
        calls.push(`split ${tabId}`)
      },
      closeTab: async (tabId: TabId) => {
        calls.push(`close ${tabId}`)
      },
    } as unknown as Dispatcher

    const view = render(
      <Workspace
        tabs={views}
        showTabStrip={true}
        canSplit={true}
        dispatcher={dispatcher}
      >
        <div className="test-child" />
      </Workspace>
    )

    assert.ok(
      view.container.querySelector(
        '.workspace > .workspace-tab-strip + .workspace__body > .test-child'
      ) !== null
    )

    const tabs = screen.getAllByRole('tab')
    fireEvent.click(tabs[0])
    fireEvent.click(tabs[2], { metaKey: true })
    fireEvent.click(
      view.container.querySelector('[aria-label="Close api"]') as Element
    )
    advanceTimersBy(120)

    assert.deepStrictEqual(calls, ['activate t1', 'split t3', 'close t2'])

    view.rerender(
      <Workspace
        tabs={views}
        showTabStrip={false}
        canSplit={true}
        dispatcher={dispatcher}
      >
        <div className="test-child" />
      </Workspace>
    )
    assert.equal(countOf(view.container, '.workspace-tab-strip'), 0)
    assert.ok(view.container.querySelector('.workspace__body > .test-child'))
  })
})
