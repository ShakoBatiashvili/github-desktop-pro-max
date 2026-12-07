import * as React from 'react'
import { AriaLiveContainer } from '../accessibility/aria-live-container'

import {
  MinPaneWidth,
  computePaneLayout,
} from '../../lib/workspace/pane-layout'
import {
  IWorkspacePane,
  IWorkspaceState,
  PaneId,
} from '../../lib/workspace/workspace-state'
import { PaneDivider } from './pane-divider'
import { resizeForDividerMenu } from './workspace-context-menu'
import {
  dividerOffsetsPx,
  pixelsToFractions,
  resizeAtDivider,
} from './pane-resize'

interface IPaneAreaProps {
  readonly workspace: IWorkspaceState
  readonly paneTitle?: (pane: IWorkspacePane) => string
  readonly isWorkspaceRestored?: boolean
  readonly initialEnteringPanes?: ReadonlyArray<PaneId>
  readonly onResizing?: (resizing: boolean) => void

  /**
   * The width of the pane area, in pixels: the width `Workspace` measured.
   * `null` until the first measurement: then no pane renders and
   * `onActivePaneHidden` is never called (a width of 0 would refocus pane 1,
   * which the store would persist over the restored active pane).
   */
  readonly containerWidth: number | null

  /** Renders one visible pane (a `Pane`) at its layout width. */
  readonly renderPane: (
    pane: IWorkspacePane,
    widthPx: number,
    isActive: boolean,
    visibleCount: number,
    isEntering: boolean
  ) => React.ReactNode

  /** The pane widths changed: fractions for every pane, hidden ones included. */
  readonly onResize: (fractions: ReadonlyArray<number>) => void

  /**
   * The active pane does not fit the container: the layout hides it, so focus
   * should move to the rightmost visible pane.
   */
  readonly onActivePaneHidden: (rightmostVisiblePaneId: PaneId) => void

  /** A divider was right-clicked; 16b builds the menu (DESIGN 10.4 item 13). */
  readonly onDividerContextMenu: (
    index: number,
    widthsPx: ReadonlyArray<number>
  ) => void
}

/** Fractions shown instead of the store's, while they are newer. */
interface IPanePreview {
  readonly fractions: ReadonlyArray<number>

  /**
   * The store's `paneWidths` when the preview was made. Once the store holds
   * other widths (usually the ones the preview sent it) the preview is stale.
   */
  readonly base: ReadonlyArray<number>
}

interface IPaneAreaState {
  readonly preview: IPanePreview | null
  readonly seenPanes: ReadonlyArray<IWorkspacePane> | null
  readonly entering: ReadonlySet<PaneId>
  readonly announcement: string | null
}

/** Where a divider drag started. */
interface IDragStart {
  readonly index: number
  readonly widthsPx: ReadonlyArray<number>
  readonly fractions: ReadonlyArray<number>
}

/**
 * The visible panes side by side, with a divider between each two. The layout
 * (how many panes fit and how wide each is) comes from `computePaneLayout`.
 *
 * A divider drag previews in local state on every mouse move and writes the
 * store (`onResize`) once, when the mouse button is released. A keyboard step
 * writes it once per key press. Either way the new widths stay on screen until
 * the store has them, so the panes do not jump back for a frame.
 */
export class PaneArea extends React.Component<IPaneAreaProps, IPaneAreaState> {
  public static getDerivedStateFromProps(
    props: IPaneAreaProps,
    state: IPaneAreaState
  ): Partial<IPaneAreaState> | null {
    const { panes } = props.workspace
    if (!props.isWorkspaceRestored || state.seenPanes === panes) {
      return null
    }
    const entering = new Set(state.entering)
    if (state.seenPanes !== null) {
      const known = new Set(state.seenPanes.map(pane => pane.id))
      for (const pane of panes) {
        if (!known.has(pane.id)) {
          entering.add(pane.id)
        }
      }
    }
    return { seenPanes: panes, entering }
  }

  private dragStart: IDragStart | null = null
  private readonly enterTimers = new Map<
    PaneId,
    ReturnType<typeof setTimeout>
  >()
  private announceTimer: ReturnType<typeof setTimeout> | null = null
  private announcedVisibleCount = 0

  /** The hidden active pane last reported, so that it is reported once. */
  private reportedHiddenPane: string | null = null

  public constructor(props: IPaneAreaProps) {
    super(props)
    this.state = {
      preview: null,
      seenPanes: null,
      entering: new Set(props.initialEnteringPanes),
      announcement: null,
    }
  }

  public componentDidMount() {
    this.announcedVisibleCount = this.layout.visibleCount
    this.reportHiddenActivePane()
    this.startEnterTimers()
  }

  public componentDidUpdate(prevProps: IPaneAreaProps) {
    const { preview } = this.state
    if (
      preview !== null &&
      this.dragStart === null &&
      preview.base !== this.props.workspace.paneWidths
    ) {
      this.setState({ preview: null })
    }

    this.reportHiddenActivePane()
    this.announceVisiblePanes(prevProps)
    this.startEnterTimers()
  }

  private startEnterTimers() {
    for (const id of this.state.entering) {
      if (!this.enterTimers.has(id)) {
        this.enterTimers.set(
          id,
          setTimeout(() => {
            this.enterTimers.delete(id)
            this.setState(({ entering }) => ({
              entering: new Set([...entering].filter(paneId => paneId !== id)),
            }))
          }, 200)
        )
      }
    }
  }

  public componentWillUnmount() {
    if (this.announceTimer !== null) {
      clearTimeout(this.announceTimer)
    }
    for (const timer of this.enterTimers.values()) {
      clearTimeout(timer)
    }
  }

  private announceVisiblePanes(prevProps: IPaneAreaProps) {
    const { workspace, containerWidth, paneTitle } = this.props
    const panesChanged =
      prevProps.workspace.panes.length !== workspace.panes.length
    if (prevProps.containerWidth === containerWidth && !panesChanged) {
      return
    }
    if (this.announceTimer !== null) {
      clearTimeout(this.announceTimer)
      this.announceTimer = null
    }
    const { visibleCount } = this.layout
    const previous = this.announcedVisibleCount
    if (
      panesChanged ||
      prevProps.containerWidth === null ||
      paneTitle === undefined
    ) {
      this.announcedVisibleCount = visibleCount
    } else if (previous !== visibleCount) {
      this.announceTimer = setTimeout(() => {
        this.announceTimer = null
        this.announcedVisibleCount = visibleCount
        const suffix =
          visibleCount < previous
            ? ' pane hidden, the window is too narrow'
            : ' pane shown'
        const announcement = workspace.panes
          .slice(
            Math.min(previous, visibleCount),
            Math.max(previous, visibleCount)
          )
          .map(pane => paneTitle(pane) + suffix)
          .join('. ')
        this.setState({ announcement })
      }, 1000)
    }
  }

  /** The fractions on screen: the preview's while it is current. */
  private get fractions(): ReadonlyArray<number> {
    const { preview } = this.state
    const { paneWidths } = this.props.workspace
    return preview !== null &&
      preview.base === paneWidths &&
      preview.fractions.length === paneWidths.length
      ? preview.fractions
      : paneWidths
  }

  private get layout() {
    return computePaneLayout(this.props.containerWidth ?? 0, this.fractions)
  }

  private reportHiddenActivePane() {
    if (this.props.containerWidth === null) {
      return
    }

    const { panes, activePaneId } = this.props.workspace
    const { visibleCount } = this.layout
    const activeIndex = panes.findIndex(pane => pane.id === activePaneId)

    if (visibleCount === 0 || activeIndex < visibleCount) {
      this.reportedHiddenPane = null
      return
    }

    const key = `${activePaneId}:${visibleCount}`
    if (this.reportedHiddenPane !== key) {
      this.reportedHiddenPane = key
      this.props.onActivePaneHidden(panes[visibleCount - 1].id)
    }
  }

  /** Shows `fractions` until the store changes its widths. */
  private preview(fractions: ReadonlyArray<number>) {
    this.setState({
      preview: { fractions, base: this.props.workspace.paneWidths },
    })
  }

  private onDrag = (index: number, deltaPx: number) => {
    if (this.dragStart === null || this.dragStart.index !== index) {
      this.props.onResizing?.(true)
      this.dragStart = {
        index,
        widthsPx: this.layout.widthsPx,
        fractions: this.fractions,
      }
    }

    const { widthsPx, fractions } = this.dragStart
    if (fractions.length !== this.props.workspace.paneWidths.length) {
      // The panes changed under the drag (one was closed): ignore it.
      return
    }

    this.preview(
      pixelsToFractions(
        resizeAtDivider(widthsPx, index, deltaPx, MinPaneWidth),
        fractions
      )
    )
  }

  private onDragEnd = () => {
    if (this.dragStart === null) {
      return
    }

    this.dragStart = null
    this.props.onResizing?.(false)
    this.forceUpdate()
    const { preview } = this.state
    if (
      preview !== null &&
      preview.base === this.props.workspace.paneWidths &&
      preview.fractions.length === preview.base.length
    ) {
      this.props.onResize(preview.fractions)
    }
  }

  private onKeyboardResize = (index: number, deltaPx: number) => {
    const { widthsPx } = this.layout
    this.commitWidths(resizeAtDivider(widthsPx, index, deltaPx, MinPaneWidth))
  }

  private onEqualize = () => {
    this.commitWidths(resizeForDividerMenu(this.layout.widthsPx, 0, 'equal'))
  }

  private commitWidths(resized: ReadonlyArray<number>) {
    const { widthsPx } = this.layout
    if (resized.every((width, i) => width === widthsPx[i])) {
      return
    }

    const fractions = pixelsToFractions(resized, this.fractions)
    this.preview(fractions)
    this.props.onResize(fractions)
  }

  private onDividerContextMenu = (index: number) => {
    this.props.onDividerContextMenu(index, this.layout.widthsPx)
  }

  public render() {
    if (this.props.containerWidth === null) {
      // Not measured yet: the empty container, for one frame (DESIGN 4.8).
      return <div className="workspace-pane-area" />
    }

    const { panes, activePaneId } = this.props.workspace
    const { visibleCount, widthsPx } = this.layout
    const offsets = dividerOffsetsPx(widthsPx)
    const children = new Array<React.ReactNode>()

    for (let i = 0; i < visibleCount; i++) {
      const pane = panes[i]
      children.push(
        <React.Fragment key={pane.id}>
          {this.props.renderPane(
            pane,
            widthsPx[i],
            pane.id === activePaneId,
            visibleCount,
            this.state.entering.has(pane.id)
          )}
        </React.Fragment>
      )

      if (i < visibleCount - 1) {
        const left = widthsPx[i]
        const right = widthsPx[i + 1]
        children.push(
          <PaneDivider
            key={`divider-${i}`}
            index={i}
            offsetPx={offsets[i]}
            leftFraction={left + right > 0 ? left / (left + right) : 0.5}
            combinedWidth={left + right}
            leftPaneId={pane.id}
            leftTitle={this.props.paneTitle?.(pane)}
            rightTitle={this.props.paneTitle?.(panes[i + 1])}
            isDragging={this.dragStart?.index === i}
            onEqualize={this.onEqualize}
            onDrag={this.onDrag}
            onDragEnd={this.onDragEnd}
            onKeyboardResize={this.onKeyboardResize}
            onContextMenu={this.onDividerContextMenu}
          />
        )
      }
    }

    return (
      <>
        <div className="workspace-pane-area">{children}</div>
        <AriaLiveContainer message={this.state.announcement} />
      </>
    )
  }
}
