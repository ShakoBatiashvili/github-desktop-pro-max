import assert from 'node:assert'
import { describe, it } from 'node:test'
import * as React from 'react'
import { act } from 'react-dom/test-utils'

import { SideBySideDiff } from '../../../src/ui/diff/side-by-side-diff'
import {
  DiffSelection,
  DiffSelectionType,
  DiffType,
  ITextDiff,
} from '../../../src/models/diff'
import {
  AppFileStatusKind,
  WorkingDirectoryFileChange,
} from '../../../src/models/status'
import { fireEvent, render } from '../../helpers/ui/render'

const diff: ITextDiff = {
  kind: DiffType.Text,
  text: '',
  hunks: [],
  maxLineNumber: 0,
  hasHiddenBidiChars: false,
}

function renderDiff(paneClassName: string | null) {
  return (
    <div className={paneClassName ?? 'no-pane'}>
      <SideBySideDiff
        file={
          new WorkingDirectoryFileChange(
            'a.txt',
            { kind: AppFileStatusKind.Modified },
            DiffSelection.fromInitialSelection(DiffSelectionType.All)
          )
        }
        diff={diff}
        fileContents={null}
        hideWhitespaceInDiff={false}
        showSideBySideDiff={true}
        showDiffMinimap={false}
        wrapDiffLines={false}
        showDiffCheckMarks={true}
        onHideWhitespaceInDiffChanged={() => {}}
      />
    </div>
  )
}

/** Cmd+F (Ctrl+F off macOS) on the window; true when nobody prevented it. */
const pressFind = () =>
  fireEvent.keyDown(window, {
    key: 'f',
    metaKey: __DARWIN__,
    ctrlKey: !__DARWIN__,
  })

const searchIn = (root: Element, selector: string) =>
  root.querySelector(`${selector} .diff-search`) !== null

describe('SideBySideDiff in split panes', () => {
  it('opens its search on Cmd+F without panes', () => {
    const view = render(renderDiff(null))

    assert.strictEqual(pressFind(), false, 'the shortcut is handled')
    assert.ok(searchIn(view.container, '.no-pane'))
  })

  it('Cmd+F searches in the active pane, and the inactive diff mounted first does not take it', () => {
    // The inactive pane's diff listens first: it must neither search nor
    // prevent the event, or the active pane's diff would never see it.
    const view = render(
      <div>
        {renderDiff('workspace-pane workspace-pane--inactive')}
        {renderDiff('workspace-pane workspace-pane--active')}
      </div>
    )

    assert.strictEqual(pressFind(), false, 'the active diff handles it')
    assert.ok(!searchIn(view.container, '.workspace-pane--inactive'))
    assert.ok(searchIn(view.container, '.workspace-pane--active'))
  })

  it('find-text opens the search only in the active pane', () => {
    // find-text reaches every diff, in mount order. A search box closes when
    // it loses focus and a new one takes the focus, so the diff mounted last
    // would win either way: mount the inactive one last, so that only the
    // gate keeps its search closed.
    const view = render(
      <div>
        {renderDiff('workspace-pane workspace-pane--active')}
        {renderDiff('workspace-pane workspace-pane--inactive')}
      </div>
    )

    act(() => {
      document.dispatchEvent(new CustomEvent('find-text'))
    })

    assert.ok(!searchIn(view.container, '.workspace-pane--inactive'))
    assert.ok(searchIn(view.container, '.workspace-pane--active'))
  })
})
