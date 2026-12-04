import assert from 'node:assert'
import { describe, it } from 'node:test'
import * as React from 'react'

import {
  ActivePaneClassName,
  InactivePaneClassName,
  PaneClassName,
  getElementByIdInPane,
  isInsideInactivePane,
  queryInActivePane,
} from '../../../src/ui/workspace/pane-activity'
import { render } from '../../helpers/ui/render'

describe('pane-activity', () => {
  it('uses the pane class names of the DOM contract', () => {
    assert.strictEqual(PaneClassName, 'workspace-pane')
    assert.strictEqual(ActivePaneClassName, 'workspace-pane--active')
    assert.strictEqual(InactivePaneClassName, 'workspace-pane--inactive')
  })

  it('isInsideInactivePane is true only inside an inactive pane', () => {
    const view = render(
      <div>
        <div className="workspace-pane workspace-pane--active">
          <span className="in-active">a</span>
        </div>
        <div className="workspace-pane workspace-pane--inactive">
          <div>
            <span className="in-inactive">b</span>
          </div>
        </div>
        <span className="outside">c</span>
      </div>
    )
    const find = (selector: string) =>
      view.container.querySelector(selector) as Element

    assert.strictEqual(isInsideInactivePane(find('.in-inactive')), true)
    assert.strictEqual(
      isInsideInactivePane(find('.workspace-pane--inactive')),
      true
    )
    assert.strictEqual(isInsideInactivePane(find('.in-active')), false)
    assert.strictEqual(isInsideInactivePane(find('.outside')), false)
    assert.strictEqual(isInsideInactivePane(null), false)
  })

  it('queryInActivePane prefers the active pane and falls back to the document', () => {
    const view = render(
      <div>
        <div className="workspace-pane workspace-pane--inactive">
          <button className="commit-button">first</button>
        </div>
        <div className="workspace-pane workspace-pane--active">
          <button className="commit-button">second</button>
        </div>
      </div>
    )

    assert.strictEqual(
      queryInActivePane<HTMLButtonElement>('button.commit-button')?.textContent,
      'second'
    )

    view.unmount()
    render(
      <div>
        <button className="commit-button">only</button>
      </div>
    )

    assert.strictEqual(
      queryInActivePane<HTMLButtonElement>('button.commit-button')?.textContent,
      'only'
    )
    // Not strictEqual: a failing comparison of a DOM node stalls the runner.
    assert.ok(queryInActivePane('.does-not-exist') === null)
  })

  it('queryInActivePane finds nothing when panes are rendered and the active pane has no match', () => {
    // Two panes; the active one shows History, so it has no commit button.
    render(
      <div>
        <div className="workspace-pane workspace-pane--inactive">
          <button className="commit-button">first</button>
        </div>
        <div className="workspace-pane workspace-pane--active">
          <button className="history-tab">history</button>
        </div>
      </div>
    )

    // Not the first pane's button: focusing it would activate that pane.
    assert.strictEqual(
      document.querySelectorAll('button.commit-button').length,
      1,
      'another pane has a match'
    )
    assert.ok(
      queryInActivePane<HTMLButtonElement>('button.commit-button') === null
    )
  })

  it('getElementByIdInPane finds the id in its own pane when two panes repeat it', () => {
    const view = render(
      <div>
        <div className="workspace-pane workspace-pane--inactive">
          <div id="line-numbers-3-1">first</div>
          <span className="from-first">a</span>
        </div>
        <div className="workspace-pane workspace-pane--active">
          <div>
            <div id="line-numbers-3-1">second</div>
          </div>
          <span className="from-second">b</span>
          <div id="only-in-second">x</div>
        </div>
      </div>
    )
    const find = (selector: string) =>
      view.container.querySelector(selector) as Element
    const textOf = (from: Element | null, id: string) =>
      getElementByIdInPane(from, id)?.textContent ?? null

    assert.strictEqual(textOf(find('.from-first'), 'line-numbers-3-1'), 'first')
    assert.strictEqual(
      textOf(find('.from-second'), 'line-numbers-3-1'),
      'second'
    )
    // The pane root itself is "in" its pane.
    assert.strictEqual(
      textOf(find('.workspace-pane--active'), 'line-numbers-3-1'),
      'second'
    )
    // Inside a pane only that pane is searched, never the document.
    assert.strictEqual(textOf(find('.from-first'), 'only-in-second'), null)

    view.unmount()
    const single = render(
      <div>
        <div id="line-numbers-3-1">only</div>
        <span className="no-pane">c</span>
      </div>
    )

    // No pane (one pane, or `from` is null): the document.
    assert.strictEqual(
      textOf(
        single.container.querySelector('.no-pane') as Element,
        'line-numbers-3-1'
      ),
      'only'
    )
    assert.strictEqual(textOf(null, 'line-numbers-3-1'), 'only')
    assert.strictEqual(textOf(null, 'does-not-exist'), null)
  })
})
