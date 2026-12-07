import * as React from 'react'
import classNames from 'classnames'

import {
  MinPaneWidth,
  computePaneLayout,
} from '../../lib/workspace/pane-layout'
import { splitFitsWindow } from '../../lib/workspace/workspace-menu-state'
import { splitPaneWidths } from '../../lib/workspace/workspace-reducers'
import { TabId } from '../../lib/workspace/workspace-state'
import { Dispatcher } from '../dispatcher'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { TabDragMimeType, WorkspaceTabStrip } from './workspace-tab-strip'
import { IWorkspaceTabView } from './workspace-view'

interface IWorkspaceProps {
  readonly tabs: ReadonlyArray<IWorkspaceTabView>
  readonly showTabStrip: boolean

  /** Whether a tab may open in a new pane (fewer than three panes). */
  readonly canSplit: boolean

  /** How many panes the window has (`panes.length`), for the split rule. */
  readonly paneCount: number
  readonly paneWidths?: ReadonlyArray<number>
  readonly isWorkspaceRestored?: boolean
  readonly initialEnteringTabs?: ReadonlyArray<TabId>

  readonly dispatcher: Dispatcher

  /** A tab was right-clicked: App shows its menu (it knows the repository). */
  readonly onTabContextMenu: (tabId: TabId) => void

  /**
   * A tab's close button was clicked. App decides what that closes: the tab,
   * or the window when it is the only tab (the strip shows it while other
   * windows are open, Decision 6).
   */
  readonly onCloseTab: (tabId: TabId) => void

  /**
   * A tab of this window's strip was dragged and released with no drop on the
   * strip or the split zone: it may have been released over another window or
   * over empty space. App asks the main process where, and moves the tab.
   */
  readonly onTabDraggedOut: (tabId: TabId) => void

  /**
   * The body: the pane area, or the one repository view with a single pane.
   * A function receives the measured width of the body, `null` until the
   * first measurement. With one pane it is called again only when the number
   * of 480px columns that fit changes, not on every resize frame.
   */
  readonly children:
    | React.ReactNode
    | ((
        containerWidth: number | null,
        onResizing: (resizing: boolean) => void
      ) => React.ReactNode)
}

interface IWorkspaceState {
  /**
   * The body's width in pixels, `null` until the first measurement. Exact
   * with two panes or more; with one, it changes only when the number of
   * 480px columns that fit does (see onResized).
   */
  readonly containerWidth: number | null

  /** The tab of this window's strip that is being dragged. */
  readonly draggedTabId: TabId | null

  /** A drag is over the split zone (and the zone accepts it). */
  readonly isOverSplitZone: boolean
  readonly isDragOutside: boolean
  readonly isResizing: boolean
}

/** Why the split zone refuses a drop (DESIGN 5.3). */
type SplitRefusal = 'panes' | 'width'

const splitZoneLabels: Record<SplitRefusal | 'ready', string> = {
  ready: 'Split',
  panes: '3 panes max',
  width: 'Window too narrow',
}

/**
 * The tab strip above the window's panes. It replaces upstream's
 * `#repository` in the app's column; with one tab and no other window App
 * renders upstream's view without it.
 *
 * It measures its body, the width the pane area has (the window's), once for
 * everything that needs it: the pane layout, the split zone and the strip's
 * Cmd+click split. While a tab that is shown in no pane is dragged, a zone at
 * the right edge opens it in a new pane at the far right, or shows why it
 * cannot (DESIGN 5.2, 5.3).
 */
export class Workspace extends React.Component<
  IWorkspaceProps,
  IWorkspaceState
> {
  private observer: ResizeObserver | null = null
  private observed: Element | null = null

  /** The latest positive width measured, which the state may lag behind. */
  private measuredWidth: number | null = null

  /** dragenter minus dragleave on the zone, so its children do not flicker it. */
  private splitZoneEnterCount = 0

  /**
   * The drag of this window's tab ended in a drop here (a reorder or the split
   * zone): it is not dragged out. Set at the drop, which comes before dragend,
   * and reset when the next drag starts.
   */
  private dropHandledHere = false

  public constructor(props: IWorkspaceProps) {
    super(props)
    this.state = {
      containerWidth: null,
      draggedTabId: null,
      isOverSplitZone: false,
      isDragOutside: false,
      isResizing: false,
    }
  }

  public componentDidUpdate() {
    // A split: the pane area needs the exact width, which the state may not
    // hold yet (see onResized).
    const width = this.measuredWidth
    if (
      width !== null &&
      width !== this.state.containerWidth &&
      this.needsExactWidth
    ) {
      this.setState({ containerWidth: width })
    }
  }

  public componentWillUnmount() {
    this.observer?.disconnect()
    this.observer = null
    this.observed = null
  }

  /** The pane area lays out two or more panes in the exact width. */
  private get needsExactWidth() {
    return this.props.paneCount >= 2 || this.state.draggedTabId !== null
  }

  private onBodyRef = (element: HTMLDivElement | null) => {
    if (element === this.observed) {
      return
    }

    this.observer?.disconnect()
    this.observed = element

    if (element === null || typeof ResizeObserver === 'undefined') {
      return
    }

    this.observer ??= new ResizeObserver(this.onResized)
    this.observer.observe(element)
  }

  /**
   * Only a positive width counts. Until the first one, the pane area renders
   * no panes: a width of 0 would give one visible pane and refocus pane 1,
   * which the store would persist over the restored active pane. A width of 0
   * later on (a body hidden for a moment) is ignored for the same reason.
   *
   * With one pane nothing lays out in the width: the split rule needs only
   * how many 480px columns fit. So the state (and the body, which with one
   * pane is the whole repository view) changes only when that number does,
   * not on every frame of a window resize.
   */
  private onResized = (entries: ReadonlyArray<ResizeObserverEntry>) => {
    const entry =
      entries.find(e => e.target === this.observed) ??
      entries[entries.length - 1]
    const width = entry?.contentRect.width

    if (width === undefined || !Number.isFinite(width) || width <= 0) {
      return
    }

    this.measuredWidth = width
    const current = this.state.containerWidth
    const columns = (w: number) => Math.floor(w / MinPaneWidth)
    if (
      current === null ||
      (width !== current &&
        (this.needsExactWidth || columns(width) !== columns(current)))
    ) {
      this.setState({ containerWidth: width })
    }
  }

  /** Whether a split would add a pane that the window can show. */
  private get splitFits() {
    return splitFitsWindow(this.props.paneCount, this.state.containerWidth)
  }

  private onActivate = (tabId: TabId) => {
    this.props.dispatcher.activateTab(tabId)
  }

  private onSplit = (tabId: TabId) => {
    this.props.dispatcher.splitTab(tabId)
  }

  private onClose = (tabId: TabId) => {
    this.props.onCloseTab(tabId)
  }

  private onReorder = (tabId: TabId, toIndex: number) => {
    this.dropHandledHere = true
    this.props.dispatcher.reorderTab(tabId, toIndex)
  }

  private onDragStateChange = (draggedTabId: TabId | null) => {
    if (draggedTabId !== null) {
      // Not on null: that is the dragend, which checks the flag next.
      this.dropHandledHere = false
    }
    this.splitZoneEnterCount = 0
    this.setState({
      draggedTabId,
      isOverSplitZone: false,
      isDragOutside: false,
    })
  }

  private onTabDragEnd = (tabId: TabId) => {
    const handled = this.dropHandledHere
    this.dropHandledHere = false
    if (!handled) {
      this.props.onTabDraggedOut(tabId)
    }
  }

  /** A tab of another window is dragged here (no drag of this window runs). */
  private isTabDragFromElsewhere(event: React.DragEvent) {
    return (
      this.state.draggedTabId === null &&
      event.dataTransfer.types.includes(TabDragMimeType)
    )
  }

  /**
   * Accepts a tab dragged in from another window, so that its release over
   * this window is a drop and not a refused one. The window it came from moves
   * the tab (see onTabDraggedOut): this window takes the drop and does nothing.
   * Other drags (files, text) are App's.
   */
  private onDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (this.state.isDragOutside) {
      this.setState({ isDragOutside: false })
    }
    if (this.isTabDragFromElsewhere(event)) {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
    }
  }

  private onDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    const { clientX, clientY } = event
    if (
      this.state.draggedTabId !== null &&
      (clientX <= 0 ||
        clientY <= 0 ||
        clientX >= window.innerWidth ||
        clientY >= window.innerHeight)
    ) {
      this.setState({ isDragOutside: true })
    }
  }

  private onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (this.isTabDragFromElsewhere(event)) {
      event.preventDefault()
    }
  }

  /** The dragged tab when the split zone applies: it is shown in no pane. */
  private get splitCandidate(): TabId | null {
    const { draggedTabId } = this.state
    const dragged = this.props.tabs.find(tab => tab.tabId === draggedTabId)
    return dragged === undefined || dragged.isVisible ? null : dragged.tabId
  }

  private get splitRefusal(): SplitRefusal | null {
    if (!this.props.canSplit) {
      return 'panes'
    }
    return this.splitFits ? null : 'width'
  }

  private onSplitZoneDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    this.splitZoneEnterCount++
    if (!this.state.isOverSplitZone) {
      this.setState({ isOverSplitZone: true })
    }
  }

  private onSplitZoneDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    // Without this, Chromium never fires drop on the zone.
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }

  private onSplitZoneDragLeave = () => {
    this.splitZoneEnterCount = Math.max(0, this.splitZoneEnterCount - 1)
    if (this.splitZoneEnterCount === 0 && this.state.isOverSplitZone) {
      this.setState({ isOverSplitZone: false })
    }
  }

  private onSplitZoneDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    this.dropHandledHere = true
    this.splitZoneEnterCount = 0
    this.setState({ isOverSplitZone: false })

    const tabId = this.splitCandidate
    if (tabId !== null && this.splitRefusal === null) {
      this.props.dispatcher.splitTab(tabId, { placement: 'end' })
    }
  }

  private renderSplitZone() {
    if (this.splitCandidate === null) {
      return null
    }

    const refusal = this.splitRefusal
    const pill = (
      <div className="workspace__split-zone-pill">
        <Octicon
          symbol={refusal === null ? octicons.splitView : octicons.circleSlash}
        />
        <span>{splitZoneLabels[refusal ?? 'ready']}</span>
      </div>
    )

    // A refused zone does not cancel dragover, so the pointer shows that no
    // drop is possible there and no drop fires.
    if (refusal !== null) {
      return (
        <div
          className="workspace__split-zone workspace__split-zone--refused"
          data-reason={refusal}
          aria-hidden="true"
        >
          {pill}
        </div>
      )
    }

    return (
      <div
        className={classNames('workspace__split-zone', {
          'workspace__split-zone--over': this.state.isOverSplitZone,
        })}
        aria-hidden="true"
        onDragEnter={this.onSplitZoneDragEnter}
        onDragOver={this.onSplitZoneDragOver}
        onDragLeave={this.onSplitZoneDragLeave}
        onDrop={this.onSplitZoneDrop}
      >
        {pill}
      </div>
    )
  }

  private renderSplitGhost() {
    const { containerWidth, isOverSplitZone } = this.state
    if (
      !isOverSplitZone ||
      containerWidth === null ||
      this.splitRefusal !== null
    ) {
      return null
    }

    const count = this.props.paneCount
    const fractions =
      this.props.paneWidths ?? Array<number>(count).fill(1 / count)
    const { widthsPx } = computePaneLayout(
      containerWidth,
      splitPaneWidths(fractions, count)
    )
    return (
      <div
        className="workspace__split-ghost"
        aria-hidden="true"
        style={{ left: containerWidth - widthsPx[count] }}
      />
    )
  }

  private onResizing = (isResizing: boolean) => this.setState({ isResizing })

  public render() {
    const { children } = this.props
    const body =
      typeof children === 'function'
        ? children(this.state.containerWidth, this.onResizing)
        : children
    const visiblePaneCount =
      this.state.containerWidth === null
        ? this.props.paneCount
        : computePaneLayout(
            this.state.containerWidth,
            this.props.paneWidths ?? []
          ).visibleCount
    const tabs =
      this.props.paneWidths === undefined
        ? this.props.tabs
        : this.props.tabs.map(tab => ({
            ...tab,
            isOffscreen:
              tab.paneIndex !== null && tab.paneIndex > visiblePaneCount,
          }))

    return (
      <div
        className={classNames('workspace', {
          'workspace--dragging-tab': this.state.draggedTabId !== null,
          'workspace--drag-outside': this.state.isDragOutside,
          'workspace--resizing': this.state.isResizing,
        })}
        onDragOver={this.onDragOver}
        onDragLeave={this.onDragLeave}
        onDrop={this.onDrop}
      >
        {this.props.showTabStrip ? (
          <WorkspaceTabStrip
            tabs={tabs}
            paneCount={this.props.paneCount}
            initialEnteringTabs={this.props.initialEnteringTabs}
            isWorkspaceRestored={this.props.isWorkspaceRestored}
            canSplit={this.props.canSplit && this.splitFits}
            onActivate={this.onActivate}
            onSplit={this.onSplit}
            onClose={this.onClose}
            onReorder={this.onReorder}
            onContextMenu={this.props.onTabContextMenu}
            onDragStateChange={this.onDragStateChange}
            onTabDragEnd={this.onTabDragEnd}
          />
        ) : null}
        <div className="workspace__body" ref={this.onBodyRef}>
          {body}
          {this.renderSplitGhost()}
          {this.renderSplitZone()}
        </div>
      </div>
    )
  }
}
