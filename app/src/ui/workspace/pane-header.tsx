import * as React from 'react'
import classNames from 'classnames'

import { LiveRefreshMode } from '../../lib/stores/helpers/repository-live-refresher'
import { PaneId } from '../../lib/workspace/workspace-state'
import { CloningRepository } from '../../models/cloning-repository'
import { Repository } from '../../models/repository'
import { showContextualMenu } from '../../lib/menu-item'
import { Octicon, syncClockwise } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { iconForRepository } from '../octicons/repository'
import { getCustomRepositoryIconProps } from '../octicons/repository-icon'
import { createObservableRef } from '../lib/observable-ref'
import { Tooltip, TooltipDirection } from '../lib/tooltip'
import { workspaceCount } from './workspace-view'

interface IPaneHeaderProps {
  readonly paneId: PaneId

  /** The repository's alias or name. */
  readonly title: string
  readonly repository?: Repository | CloningRepository
  readonly hiddenPanes?: ReadonlyArray<{
    readonly id: PaneId
    readonly title: string
  }>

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

interface IPaneHeaderState {
  readonly bump: 'a' | 'b' | null
}

/** The title and `aria-label` of the live indicator, by mode. */
const liveModeLabels: Partial<Record<LiveRefreshMode, string>> = {
  live: 'Live',
  polling: 'Checking every 10 seconds',
  background: 'Checking about every minute',
}

/**
 * The bar at the top of a pane. The active pane's header holds the controls;
 * the others show a summary and focus their pane when clicked.
 */
export class PaneHeader extends React.Component<
  IPaneHeaderProps,
  IPaneHeaderState
> {
  public state: IPaneHeaderState = { bump: null }

  private readonly hiddenChip = createObservableRef<HTMLButtonElement>()

  public componentDidUpdate(prevProps: IPaneHeaderProps) {
    if (
      prevProps.changedFiles !== this.props.changedFiles &&
      !this.props.isActive
    ) {
      this.setState(({ bump }) => ({ bump: bump === 'a' ? 'b' : 'a' }))
    }
  }

  private onShowHiddenPanes = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    showContextualMenu(
      (this.props.hiddenPanes ?? []).map(pane => ({
        label: 'Close ' + pane.title + ' Pane',
        action: () => this.props.onClose(pane.id),
      }))
    ).catch(error => log.error('Could not show the hidden panes menu', error))
  }

  private renderHiddenPanes() {
    const panes = this.props.hiddenPanes ?? []
    if (panes.length === 0) {
      return null
    }
    const noun = panes.length === 1 ? 'pane' : 'panes'
    const titles = panes.map(pane => pane.title).join(', ')
    return (
      <>
        <button
          className="workspace-pane-header__hidden"
          ref={this.hiddenChip}
          aria-label={panes.length + ' more ' + noun + ' hidden: ' + titles}
          aria-haspopup="menu"
          onMouseDown={this.onCloseMouseDown}
          onClick={this.onShowHiddenPanes}
        >
          {'+' + panes.length}
        </button>
        <Tooltip
          accessible={false}
          target={this.hiddenChip}
          direction={TooltipDirection.SOUTH_WEST}
          openOnFocus={true}
        >
          {panes.length +
            ' ' +
            noun +
            ' hidden: ' +
            titles +
            '. Widen the window to show ' +
            (panes.length === 1 ? 'it.' : 'them.')}
        </Tooltip>
      </>
    )
  }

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
    if (
      liveMode === null ||
      label === undefined ||
      this.props.isMissing ||
      this.props.isCloning
    ) {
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
        <span className="workspace-pane-header__summary workspace-pane-header__summary--missing">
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
          <span className="workspace-pane-header__summary-group">
            <Octicon symbol={octicons.gitBranch} />
            <span>{branchName}</span>
          </span>
        ) : null}
        {ahead > 0 || behind > 0 ? (
          <span className="workspace-pane-header__summary-group">
            {ahead > 0 ? (
              <span>
                <Octicon symbol={octicons.arrowUp} />
                {workspaceCount(ahead)}
              </span>
            ) : null}
            {behind > 0 ? (
              <span>
                <Octicon symbol={octicons.arrowDown} />
                {workspaceCount(behind)}
              </span>
            ) : null}
          </span>
        ) : null}
        {changedFiles > 0 ? (
          <span
            className={classNames('workspace-pane-header__badge', {
              ['workspace-pane-header__badge--bump-' + this.state.bump]:
                this.state.bump !== null,
            })}
            role="img"
            aria-label={`${changedFiles} changed ${
              changedFiles === 1 ? 'file' : 'files'
            }`}
          >
            {workspaceCount(changedFiles)}
          </span>
        ) : null}
      </span>
    )
  }

  public render() {
    const { isActive, isMissing, isCloning, isCompact } = this.props
    const showControls = isActive && !isMissing && !isCloning
    const { repository } = this.props
    const icon =
      repository === undefined ? {} : getCustomRepositoryIconProps(repository)
    const symbol =
      icon.symbol ??
      (repository === undefined
        ? octicons.deviceDesktop
        : iconForRepository(repository))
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
        <span
          className="workspace-pane-header__glyph"
          aria-hidden="true"
          style={icon.style}
        >
          <Octicon symbol={symbol} />
        </span>
        <span className="workspace-pane-header__title">{this.props.title}</span>
        {showControls ? (
          <div className="workspace-pane-header__controls">
            {this.props.controls}
          </div>
        ) : (
          this.renderSummary()
        )}
        {this.renderHiddenPanes()}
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
