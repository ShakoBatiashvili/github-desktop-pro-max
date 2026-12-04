import assert from 'node:assert'
import { describe, it, mock } from 'node:test'
import * as React from 'react'

import { PaneHeader } from '../../../src/ui/workspace/pane-header'
import { Pane } from '../../../src/ui/workspace/pane'
import { PaneHeaderCompactWidthPx } from '../../../src/lib/workspace/pane-layout'
import { PaneId } from '../../../src/lib/workspace/workspace-state'
import { fireEvent, render } from '../../helpers/ui/render'

function renderHeader(
  props: Partial<React.ComponentProps<typeof PaneHeader>> = {}
) {
  const onFocus = mock.fn((paneId: PaneId) => {})
  const onClose = mock.fn((paneId: PaneId) => {})
  const view = render(
    <PaneHeader
      paneId="p2"
      title="api"
      branchName="main"
      ahead={0}
      behind={0}
      liveMode={null}
      isActive={true}
      canClose={true}
      controls={<button className="test-control">Branch</button>}
      onFocus={onFocus}
      onClose={onClose}
      changedFiles={0}
      isMissing={false}
      isCloning={false}
      isCompact={false}
      {...props}
    />
  )
  const header = view.container.querySelector(
    '.workspace-pane-header'
  ) as HTMLElement
  assert.ok(header !== null)
  return { view, header, onFocus, onClose }
}

/**
 * How many elements match. Tests compare counts, not nodes: a failing
 * comparison of a DOM node prints the whole node and stalls the runner.
 */
const countOf = (root: ParentNode, selector: string) =>
  root.querySelectorAll(selector).length

describe('PaneHeader', () => {
  it('the active header renders the controls', () => {
    const { header } = renderHeader()

    assert.ok(header.classList.contains('workspace-pane-header--active'))
    assert.ok(!header.classList.contains('workspace-pane-header--inactive'))
    assert.strictEqual(
      header.querySelector('.workspace-pane-header__title')?.textContent,
      'api'
    )
    const controls = header.querySelector('.workspace-pane-header__controls')
    assert.ok(controls !== null)
    assert.ok(controls.querySelector('.test-control') !== null)
    assert.equal(countOf(header, '.workspace-pane-header__summary'), 0)
  })

  it('an inactive header renders the summary and focuses on click', () => {
    const { header, onFocus } = renderHeader({
      isActive: false,
      controls: null,
      ahead: 2,
      behind: 1,
    })

    assert.ok(header.classList.contains('workspace-pane-header--inactive'))
    assert.equal(countOf(header, '.workspace-pane-header__controls'), 0)
    const summary = header.querySelector('.workspace-pane-header__summary')
    assert.ok(summary !== null)
    assert.match(summary.textContent ?? '', /main/)
    assert.match(summary.textContent ?? '', /2.*1/)

    fireEvent.click(header)
    assert.deepStrictEqual(
      onFocus.mock.calls.map(call => call.arguments[0]),
      ['p2']
    )
  })

  it('the live indicator shows the mode', () => {
    const live = renderHeader({ liveMode: 'live' }).header.querySelector(
      '.workspace-pane-header__live'
    )
    assert.ok(live !== null)
    assert.strictEqual(live.getAttribute('data-mode'), 'live')
    assert.strictEqual(live.getAttribute('title'), 'Live')
    assert.strictEqual(live.getAttribute('aria-label'), 'Live')

    const polling = renderHeader({ liveMode: 'polling' }).header.querySelector(
      '.workspace-pane-header__live'
    )
    assert.ok(polling !== null)
    assert.strictEqual(polling.getAttribute('data-mode'), 'polling')
    assert.strictEqual(
      polling.getAttribute('title'),
      'Checking every 10 seconds'
    )

    assert.equal(
      countOf(
        renderHeader({ liveMode: null }).header,
        '.workspace-pane-header__live'
      ),
      0
    )
  })

  it('the close button is absent when canClose is false', () => {
    assert.equal(
      countOf(
        renderHeader({ canClose: false }).header,
        '.workspace-pane-header__close'
      ),
      0
    )

    const { header, onClose, onFocus } = renderHeader({ isActive: false })
    const close = header.querySelector('.workspace-pane-header__close')
    assert.ok(close !== null)
    assert.strictEqual(close.getAttribute('aria-label'), 'Close pane')

    fireEvent.click(close)
    assert.deepStrictEqual(
      onClose.mock.calls.map(call => call.arguments[0]),
      ['p2']
    )
    // Closing an inactive pane does not focus it first.
    assert.strictEqual(onFocus.mock.callCount(), 0)
  })

  it('a pointer in an inactive pane focuses it, but its close button does not', () => {
    const onPaneFocus = mock.fn((paneId: PaneId) => {})
    const onClose = mock.fn((paneId: PaneId) => {})
    const view = render(
      <Pane
        paneId="p2"
        repositoryName="api"
        isActive={false}
        widthPx={600}
        onFocus={onPaneFocus}
        header={
          <PaneHeader
            paneId="p2"
            title="api"
            branchName={null}
            ahead={0}
            behind={0}
            liveMode={null}
            isActive={false}
            canClose={true}
            controls={null}
            onFocus={onPaneFocus}
            onClose={onClose}
            changedFiles={0}
            isMissing={false}
            isCloning={false}
            isCompact={true}
          />
        }
      >
        <div className="test-body">body</div>
      </Pane>
    )

    const close = view.container.querySelector(
      '.workspace-pane-header__close'
    ) as HTMLElement
    fireEvent.mouseDown(close)
    fireEvent.click(close)
    assert.strictEqual(onPaneFocus.mock.callCount(), 0)
    assert.strictEqual(onClose.mock.callCount(), 1)

    fireEvent.mouseDown(view.container.querySelector('.test-body') as Element)
    assert.deepStrictEqual(
      onPaneFocus.mock.calls.map(call => call.arguments[0]),
      ['p2']
    )
  })

  it('the header is compact below 704px and not at 704px', () => {
    assert.strictEqual(PaneHeaderCompactWidthPx, 704)

    const below = renderHeader({ isCompact: 703 < PaneHeaderCompactWidthPx })
    assert.ok(below.header.classList.contains('workspace-pane-header--compact'))

    const at = renderHeader({ isCompact: 704 < PaneHeaderCompactWidthPx })
    assert.ok(!at.header.classList.contains('workspace-pane-header--compact'))
  })

  it('an active header of a missing or cloning repository shows the summary instead of the controls', () => {
    for (const state of [{ isMissing: true }, { isCloning: true }]) {
      const { header } = renderHeader(state)

      assert.ok(header.classList.contains('workspace-pane-header--active'))
      assert.equal(countOf(header, '.workspace-pane-header__controls'), 0)
      assert.equal(countOf(header, '.test-control'), 0)
      const summary = header.querySelector('.workspace-pane-header__summary')
      assert.ok(summary !== null)
      assert.match(
        summary.textContent ?? '',
        state.isMissing === true ? /Missing/ : /Cloning/
      )
    }
  })

  it('the header has the glyph container and a changed-files badge that is absent at 0', () => {
    const { header } = renderHeader({ isActive: false, changedFiles: 3 })

    const glyph = header.querySelector('.workspace-pane-header__glyph')
    assert.ok(glyph !== null)
    assert.strictEqual(glyph.getAttribute('aria-hidden'), 'true')
    assert.strictEqual(glyph.childElementCount, 0)

    const badge = header.querySelector('.workspace-pane-header__badge')
    assert.ok(badge !== null)
    assert.strictEqual(badge.getAttribute('role'), 'img')
    assert.strictEqual(badge.getAttribute('aria-label'), '3 changed files')
    assert.strictEqual(badge.textContent, '3')

    const one = renderHeader({ isActive: false, changedFiles: 1 })
    assert.strictEqual(
      one.header
        .querySelector('.workspace-pane-header__badge')
        ?.getAttribute('aria-label'),
      '1 changed file'
    )

    const none = renderHeader({ isActive: false, changedFiles: 0 })
    assert.equal(countOf(none.header, '.workspace-pane-header__badge'), 0)
    assert.ok(
      none.header.querySelector('.workspace-pane-header__glyph') !== null
    )
  })
})
