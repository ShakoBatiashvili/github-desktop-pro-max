import * as React from 'react'
import classNames from 'classnames'

import { PaneId } from '../../lib/workspace/workspace-state'
import {
  ActivePaneClassName,
  InactivePaneClassName,
  PaneClassName,
} from './pane-activity'

interface IPaneProps {
  readonly paneId: PaneId

  /** Marks the root for lookups by repository (`data-repository-name`). */
  readonly repositoryName: string
  readonly title?: string
  readonly paneIndex?: number
  readonly paneCount?: number
  readonly isEntering?: boolean

  readonly isActive: boolean

  /** The pane's width from the layout, in pixels. */
  readonly widthPx: number

  /** The pane header (see PaneHeader). */
  readonly header: React.ReactNode

  /** What the pane shows, inside `.workspace-pane__body`. */
  readonly children: React.ReactNode

  /** Focus or a click entered the pane. */
  readonly onFocus: (paneId: PaneId) => void
}

/**
 * One column of the pane area. Active and inactive panes have the same element
 * structure, so a pane that becomes active keeps its body mounted (and the
 * element that received the focus keeps it).
 */
export class Pane extends React.Component<IPaneProps> {
  private onFocus = () => {
    this.props.onFocus(this.props.paneId)
  }

  public render() {
    const { paneId, repositoryName, isActive, widthPx } = this.props
    const className = classNames(
      PaneClassName,
      isActive ? ActivePaneClassName : InactivePaneClassName,
      { 'workspace-pane--entering': this.props.isEntering }
    )

    // The mouse handler is the pointer twin of onFocus: a click on something
    // that takes no focus (diff text, empty space) still focuses the pane.
    // Keyboard users reach a pane by focusing something inside it. It runs
    // in the bubble phase so that the header's close button can keep a click
    // on it from focusing the pane it closes.
    return (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
      <div
        className={className}
        id={'workspace-pane-' + paneId}
        role="region"
        aria-label={
          this.props.paneIndex === undefined
            ? this.props.title ?? repositoryName
            : (this.props.title ?? repositoryName) +
              ', pane ' +
              this.props.paneIndex +
              ' of ' +
              this.props.paneCount
        }
        aria-current={isActive ? 'true' : undefined}
        data-pane-id={paneId}
        data-repository-name={repositoryName}
        style={{ width: `${widthPx}px` }}
        onFocus={this.onFocus}
        onMouseDown={this.onFocus}
      >
        {this.props.header}
        <div className="workspace-pane__body">{this.props.children}</div>
      </div>
    )
  }
}
