import assert from 'node:assert'
import { describe, it } from 'node:test'
import * as React from 'react'

import {
  ActivePaneClassName,
  InactivePaneClassName,
  PaneClassName,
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
})
