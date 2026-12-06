import * as React from 'react'
import classNames from 'classnames'

import { MinPaneWidth } from '../../lib/workspace/pane-layout'
import { PaneId } from '../../lib/workspace/workspace-state'
import { KeyboardResizeStepPx } from './pane-resize'

interface IPaneDividerProps {
  /** The divider between pane `index` and pane `index + 1`. */
  readonly index: number

  /** Where the divider sits: the left edge of pane `index + 1`, in pixels. */
  readonly offsetPx: number

  /**
   * left px / (left px + right px) of the two panes next to this divider, NOT
   * of the window (DESIGN 9.5, 10.4 item 4).
   */
  readonly leftFraction: number
  readonly combinedWidth?: number
  readonly leftPaneId?: PaneId
  readonly leftTitle?: string
  readonly rightTitle?: string
  readonly isDragging?: boolean
  readonly onEqualize?: () => void

  /**
   * The divider is dragged `deltaPx` from where the drag started (not from the
   * previous move).
   */
  readonly onDrag: (index: number, deltaPx: number) => void

  /** The mouse button was released after a drag. */
  readonly onDragEnd: () => void

  /** An arrow key moved the divider by `deltaPx`. */
  readonly onKeyboardResize: (index: number, deltaPx: number) => void

  /** The divider was right-clicked (16b shows its menu). */
  readonly onContextMenu: (index: number) => void
}

/**
 * The vertical bar between two panes. Dragging it follows the pattern of
 * `Resizable` (mousedown here, then document mousemove and mouseup), not
 * pointer capture. The pane area decides what a move does.
 */
export class PaneDivider extends React.Component<IPaneDividerProps> {
  private dragStartX: number | null = null

  public componentWillUnmount() {
    // A pane can close in the middle of a drag.
    this.stopDragging()
  }

  private onMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return
    }

    this.dragStartX = event.clientX
    document.addEventListener('mousemove', this.onMouseMove)
    document.addEventListener('mouseup', this.onMouseUp)
    event.preventDefault()
  }

  private onMouseMove = (event: MouseEvent) => {
    if (this.dragStartX === null) {
      return
    }

    this.props.onDrag(this.props.index, event.clientX - this.dragStartX)
    event.preventDefault()
  }

  private onMouseUp = (event: MouseEvent) => {
    if (this.dragStartX === null) {
      return
    }

    this.stopDragging()
    this.props.onDragEnd()
    event.preventDefault()
  }

  private stopDragging() {
    this.dragStartX = null
    document.removeEventListener('mousemove', this.onMouseMove)
    document.removeEventListener('mouseup', this.onMouseUp)
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey) {
      return
    }

    const step = KeyboardResizeStepPx * (event.shiftKey ? 4 : 1)
    const { index, combinedWidth, onKeyboardResize, onEqualize } = this.props
    switch (event.key) {
      case 'ArrowLeft':
        onKeyboardResize(index, -step)
        break
      case 'ArrowRight':
        onKeyboardResize(index, step)
        break
      case 'Home':
      case 'End':
        if (combinedWidth === undefined || event.shiftKey) {
          return
        }
        onKeyboardResize(index, combinedWidth * (event.key === 'Home' ? -1 : 1))
        break
      case 'Enter':
        if (event.shiftKey) {
          return
        }
        onEqualize?.()
        break
      default:
        return
    }
    event.preventDefault()
  }

  private onDoubleClick = () => this.props.onEqualize?.()

  private onContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    this.props.onContextMenu(this.props.index)
  }

  public render() {
    const { combinedWidth, leftFraction, leftPaneId, leftTitle, rightTitle } =
      this.props
    const min =
      combinedWidth === undefined
        ? undefined
        : Math.ceil((100 * MinPaneWidth) / combinedWidth)
    const value = Math.round(100 * leftFraction)
    // A focusable separator is a widget (WAI-ARIA 1.2, "separator"): it takes
    // focus and arrow keys. jsx-a11y counts every separator as static.
    return (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
      <div
        className={classNames('workspace-pane-divider', {
          'workspace-pane-divider--dragging': this.props.isDragging,
        })}
        role="separator"
        aria-orientation="vertical"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        aria-label={
          leftTitle === undefined
            ? undefined
            : 'Resize ' + leftTitle + ' and ' + rightTitle
        }
        aria-controls={
          leftPaneId === undefined ? undefined : 'workspace-pane-' + leftPaneId
        }
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={min === undefined ? undefined : 100 - min}
        aria-valuetext={
          leftTitle === undefined
            ? undefined
            : leftTitle +
              ' ' +
              value +
              '%, ' +
              rightTitle +
              ' ' +
              (100 - value) +
              '%'
        }
        style={{ left: `${Math.round(this.props.offsetPx)}px` }}
        onMouseDown={this.onMouseDown}
        onDoubleClick={this.onDoubleClick}
        onKeyDown={this.onKeyDown}
        onContextMenu={this.onContextMenu}
      />
    )
  }
}
