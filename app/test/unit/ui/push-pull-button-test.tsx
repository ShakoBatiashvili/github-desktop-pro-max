import assert from 'node:assert'
import { afterEach, beforeEach, describe, it } from 'node:test'
import * as React from 'react'

import {
  PushPullButton,
  PushPullFoldoutMinWidth,
} from '../../../src/ui/toolbar/push-pull-button'
import { Dispatcher } from '../../../src/ui/dispatcher'
import { Repository } from '../../../src/models/repository'
import { TipState } from '../../../src/models/tip'
import { IAheadBehind } from '../../../src/models/branch'
import { ForcePushBranchState } from '../../../src/lib/rebase'
import { fireEvent, render, screen } from '../../helpers/ui/render'
import {
  advanceTimersBy,
  enableTestTimers,
  resetTestTimers,
} from '../../helpers/ui/timers'

interface IButtonState {
  readonly title: string
  readonly isDropdown: boolean
  readonly props: Partial<React.ComponentProps<typeof PushPullButton>>
}

/** Every state whose main button gets the "Last fetched" tooltip. */
const states: ReadonlyArray<IButtonState> = [
  {
    title: 'Pull origin',
    isDropdown: true,
    props: { aheadBehind: { ahead: 0, behind: 2 } },
  },
  {
    title: 'Push origin',
    isDropdown: true,
    props: { aheadBehind: { ahead: 3, behind: 0 } },
  },
  {
    title: 'Force push origin',
    isDropdown: true,
    props: {
      aheadBehind: { ahead: 1, behind: 1 },
      forcePushBranchState: ForcePushBranchState.Recommended,
    },
  },
  {
    title: 'Publish branch',
    isDropdown: true,
    props: { aheadBehind: null },
  },
  {
    title: 'Fetch origin',
    isDropdown: false,
    props: { aheadBehind: { ahead: 0, behind: 0 } },
  },
]

const twoMinutesAgo = () => new Date(Date.now() - 2 * 60 * 1000)

function renderButton(
  props: Partial<React.ComponentProps<typeof PushPullButton>> = {}
) {
  const aheadBehind: IAheadBehind | null = { ahead: 0, behind: 0 }
  return render(
    <PushPullButton
      aheadBehind={aheadBehind}
      remoteName="origin"
      networkActionInProgress={false}
      lastFetched={twoMinutesAgo()}
      progress={null}
      dispatcher={{} as Dispatcher}
      repository={new Repository('/repos/api', 1, null, false)}
      tipState={TipState.Valid}
      pullWithRebase={false}
      rebaseInProgress={false}
      forcePushBranchState={ForcePushBranchState.NotAvailable}
      shouldNudge={false}
      numTagsToPush={0}
      isDropdownOpen={false}
      askForConfirmationOnForcePush={false}
      enableFocusTrap={false}
      pushPullButtonWidth={{ value: 230, min: 230, max: 600 }}
      onDropdownStateChanged={() => {}}
      {...props}
    />
  )
}

/** The main button's wrapper, which is the tooltip's target. */
function mainButtonWrapper(container: HTMLElement) {
  const wrapper = container.querySelector<HTMLElement>(
    '.toolbar-button.push-pull-button'
  )
  assert.ok(wrapper !== null)
  return wrapper
}

function hoverTooltip(container: HTMLElement): string | null {
  fireEvent.mouseEnter(mainButtonWrapper(container), {
    clientX: 20,
    clientY: 20,
  })
  advanceTimersBy(400)
  return screen.queryByRole('tooltip', { hidden: true })?.textContent ?? null
}

describe('PushPullButton', () => {
  beforeEach(() => enableTestTimers(['setTimeout']))
  afterEach(() => resetTestTimers())

  it('the pull, push, force-push, publish-branch and fetch buttons show "<title> · Last fetched <relative time>"', () => {
    for (const state of states) {
      const view = renderButton(state.props)

      assert.match(
        mainButtonWrapper(view.container).textContent ?? '',
        new RegExp(state.title)
      )
      assert.strictEqual(
        hoverTooltip(view.container),
        `${state.title} · Last fetched 2 minutes ago`,
        state.title
      )
      view.unmount()
    }
  })

  it('the tooltip reads "<title> · Never fetched" when there was no fetch', () => {
    for (const state of states) {
      const view = renderButton({ ...state.props, lastFetched: null })

      assert.strictEqual(
        hoverTooltip(view.container),
        `${state.title} · Never fetched`,
        state.title
      )
      view.unmount()
    }
  })

  it('there is no tooltip while the foldout is open', () => {
    for (const state of states.filter(s => s.isDropdown)) {
      const view = renderButton({ ...state.props, isDropdownOpen: true })

      assert.ok(view.container.querySelector('.foldout') !== null, state.title)
      assert.strictEqual(hoverTooltip(view.container), null, state.title)
      view.unmount()
    }
  })

  it('no main button has an ariaLabel', () => {
    for (const state of states) {
      const view = renderButton(state.props)

      const main = mainButtonWrapper(view.container).querySelector('button')
      assert.ok(main !== null)
      assert.strictEqual(main.getAttribute('aria-label'), null, state.title)

      // The MultiOption arrow keeps upstream's label.
      if (state.isDropdown) {
        assert.strictEqual(
          view.container
            .querySelector('.toolbar-dropdown-arrow-button > button')
            ?.getAttribute('aria-label'),
          'Push, pull, fetch options'
        )
      }
      view.unmount()
    }
  })

  it('the dropdown buttons set foldoutStyleOverrides.minWidth to PushPullFoldoutMinWidth (230)', () => {
    assert.strictEqual(PushPullFoldoutMinWidth, 230)

    for (const state of states.filter(s => s.isDropdown)) {
      const view = renderButton({ ...state.props, isDropdownOpen: true })

      const foldout = view.container.querySelector<HTMLElement>('.foldout')
      assert.ok(foldout !== null, state.title)
      assert.strictEqual(foldout.style.minWidth, '230px', state.title)
      view.unmount()
    }
  })
})
