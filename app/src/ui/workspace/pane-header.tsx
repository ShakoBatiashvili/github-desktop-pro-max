import * as React from 'react'
import classNames from 'classnames'

import { LiveRefreshMode } from '../../lib/stores/helpers/repository-live-refresher'
import { PaneId } from '../../lib/workspace/workspace-state'
import { Octicon, syncClockwise } from '../octicons'
import * as octicons from '../octicons/octicons.generated'

interface IPaneHeaderProps {
  readonly paneId: PaneId

  /** The repository's alias or name. */
  readonly title: string

  /** The checked out branch, `null` when unknown (detached, unborn). */
  readonly branchName: string | null

  readonly ahead: number
  readonly behind: number

  /** How the repository is kept fresh, `null` when it is not tracked. */
  readonly liveMode: LiveRefreshMode | null

  readonly isActive: boolean

  /** Whether the pane may be closed (not the last one). */
  readonly canClose: boolean

  /** The toolbar buttons of the active pane (worktree, branch, push/pull). */
  readonly controls: React.ReactNode | null

  readonly onFocus: (paneId: PaneId) => void
  readonly onClose: (paneId: PaneId) => void

  /** For `.workspace-pane-header__badge` (10.4 item 8). */
  readonly changedFiles: number

  /**
   * An active header of a missing or cloning repository shows the summary
   * instead of `controls` (10.4 item 8).
   */
  readonly isMissing: boolean
  readonly isCloning: boolean

  /** widthPx < PaneHeaderCompactWidthPx (10.4 item 7). */
  readonly isCompact: boolean
}

/** The title and `aria-label` of the live indicator, by mode. */
const liveModeLabels: Partial<Record<LiveRefreshMode, string>> = {
  live: 'Live',
  polling: 'Checking every 10 seconds',
}

/**
 * The bar at the top of a pane. The active pane's header holds the controls;
 * the others show a summary and focus their pane when clicked.
 */
export class PaneHeader extends React.Component<IPaneHeaderProps> {
  private onClick = () => {
    if (!this.props.isActive) {
      this.props.onFocus(this.props.paneId)
    }
  }

  private onCloseMouseDown = (event: React.MouseEvent<HTMLButtonElement>) => {
    // Closing an inactive pane must not focus it first: no focus on the
    // button, and the pane does not see the mousedown. Otherwise the closed
    // pane would be the active one, and focus would move to its neighbour
    // instead of staying where it was.
    event.preventDefault()
    event.stopPropagation()
  }

  private onClose = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    this.props.onClose(this.props.paneId)
  }

  private renderLiveIndicator() {
    const { liveMode } = this.props
    const label = liveMode === null ? undefined : liveModeLabels[liveMode]
    if (liveMode === null || label === undefined) {
      return null
    }

    return (
      // The pointer hint of DESIGN 4.4; `role` and `aria-label` carry the name.
      // eslint-disable-next-line github/a11y-no-title-attribute
      <span
        className="workspace-pane-header__live"
        data-mode={liveMode}
        role="img"
        aria-label={label}
        title={label}
      />
    )
  }

  private renderSummary() {
    const { isMissing, isCloning, branchName, ahead, behind, changedFiles } =
      this.props

    if (isMissing) {
      return (
        <span className="workspace-pane-header__summary">
          <Octicon symbol={octicons.alert} />
          <span>Missing</span>
        </span>
      )
    }

    if (isCloning) {
      return (
        <span className="workspace-pane-header__summary">
          <Octicon symbol={syncClockwise} className="spin" />
          <span>Cloning</span>
        </span>
      )
    }

    return (
      <span className="workspace-pane-header__summary">
        {branchName !== null ? (
          <span>
            <Octicon symbol={octicons.gitBranch} />
            <span>{branchName}</span>
          </span>
        ) : null}
        {ahead > 0 || behind > 0 ? (
          <span>
            {ahead > 0 ? (
              <span>
                <Octicon symbol={octicons.arrowUp} />
                {ahead}
              </span>
            ) : null}
            {behind > 0 ? (
              <span>
                <Octicon symbol={octicons.arrowDown} />
                {behind}
              </span>
            ) : null}
          </span>
        ) : null}
        {changedFiles > 0 ? (
          <span
            className="workspace-pane-header__badge"
            role="img"
            aria-label={`${changedFiles} changed ${
              changedFiles === 1 ? 'file' : 'files'
            }`}
          >
            {changedFiles}
          </span>
        ) : null}
      </span>
    )
  }

  public render() {
    const { isActive, isMissing, isCloning, isCompact } = this.props
    const showControls = isActive && !isMissing && !isCloning
    const className = classNames(
      'workspace-pane-header',
      isActive
        ? 'workspace-pane-header--active'
        : 'workspace-pane-header--inactive',
      { 'workspace-pane-header--compact': isCompact }
    )

    // A click on an inactive header focuses its pane; keyboard users focus
    // the pane by tabbing into it (Pane's onFocus).
    return (
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div className={className} onClick={this.onClick}>
        {this.renderLiveIndicator()}
        <span className="workspace-pane-header__glyph" aria-hidden="true" />
        <span className="workspace-pane-header__title">{this.props.title}</span>
        {showControls ? (
          <div className="workspace-pane-header__controls">
            {this.props.controls}
          </div>
        ) : (
          this.renderSummary()
        )}
        {this.props.canClose ? (
          <button
            className="workspace-pane-header__close"
            aria-label="Close pane"
            onMouseDown={this.onCloseMouseDown}
            onClick={this.onClose}
          >
            <Octicon symbol={octicons.x} />
          </button>
        ) : null}
      </div>
    )
  }
}
