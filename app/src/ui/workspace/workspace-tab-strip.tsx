import * as React from 'react'
import * as ReactDOM from 'react-dom'
import classNames from 'classnames'

import { TabId } from '../../lib/workspace/workspace-state'
import { showContextualMenu } from '../../lib/menu-item'
import { createObservableRef } from '../lib/observable-ref'
import { Tooltip, TooltipDirection } from '../lib/tooltip'
import { Octicon, syncClockwise } from '../octicons'
import { iconForRepository } from '../octicons/repository'
import { getCustomRepositoryIconProps } from '../octicons/repository-icon'
import * as octicons from '../octicons/octicons.generated'
import { openModeFromClick } from './open-mode'
import {
  IWorkspaceTabView,
  workspaceBranchHint,
  workspaceCount,
  workspaceTabText,
} from './workspace-view'

/** The data type of a tab drag; the tab id is its only payload (DESIGN 5). */
export const TabDragMimeType = 'application/x-promax-workspace-tab'

/** How long a tab closed with the pointer fades before it is closed (DESIGN 7). */
const PointerCloseDelayMs = 120

/**
 * The padding around the drag preview's card (`--workspace-drag-preview-
 * padding`), which holds its shadow inside the drag image (DESIGN 5.4).
 */
const DragPreviewPaddingPx = 16

/** How long the strip waits after a drop for the reordered tabs (DESIGN 5.1). */
const ReorderAnswerTimeoutMs = 500

/** The slide back of the tabs (`--workspace-duration-reorder`, DESIGN 7). */
const SlideBackMs = 160
const TabEnterMs = 160
const TabMaxWidthPx = 220
const OverflowFadePx = 24
const DragScrollStepPx = 4

type Overflow = 'none' | 'start' | 'end' | 'both'

/**
 * Slide mode moves the other tabs aside to open the landing slot; bar mode,
 * under reduced motion, moves nothing and marks the landing side with a bar.
 */
type TabDragMode = 'slide' | 'bar'

/** A drag of one of this strip's tabs (a local drag, DESIGN 5.1). */
interface ITabDrag {
  /** Tells this drag's timers and frame from a later drag's. */
  readonly id: number
  readonly tabId: TabId
  readonly mode: TabDragMode

  /**
   * The distance between two slots (a tab's width plus the gap) and slot 0's
   * left edge, in the tablist's content coordinates. 0 without layout (jsdom),
   * and then there is no preview index.
   */
  readonly pitch: number
  readonly origin: number

  /** The source shows as the dashed slot: from one frame after dragstart. */
  readonly isLifted: boolean

  /** The slot the tab would land in; `null` when unknown or outside the strip. */
  readonly previewIndex: number | null

  /** `dragend` has fired: no drop bar any more. */
  readonly hasEnded: boolean

  /**
   * The tab order when a drop asked for a reorder. The drag's classes stay
   * until a render brings another order, and go in that very render.
   */
  readonly orderAtDrop: string | null

  /** The tabs slide back: the classes are gone, `data-drag` stays a moment. */
  readonly isSlidingBack: boolean
}

const orderOf = (tabs: ReadonlyArray<IWorkspaceTabView>) =>
  tabs.map(tab => tab.tabId).join('\n')

/**
 * `matchMedia` is checked first: jsdom has none, and the app had no earlier
 * use of it (DESIGN 5.1).
 */
function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/** Runs `callback` on the next frame; returns a function that cancels it. */
function onNextFrame(callback: () => void): () => void {
  if (typeof window.requestAnimationFrame === 'function') {
    const id = window.requestAnimationFrame(() => callback())
    return () => window.cancelAnimationFrame(id)
  }

  const timer = setTimeout(callback, 0)
  return () => clearTimeout(timer)
}

/** How a tab takes part in the current drag. */
interface ITabDragAppearance {
  readonly isDragging: boolean
  readonly shift: 'left' | 'right' | null
  readonly drop: 'before' | 'after' | null

  /** The source's offset in slots (`--workspace-drag-slots`), slide mode. */
  readonly slots: number | null
}

const noDrag: ITabDragAppearance = {
  isDragging: false,
  shift: null,
  drop: null,
  slots: null,
}

interface IWorkspaceTabProps {
  readonly lockedWidth?: number
  readonly paneCount: number
  readonly isEntering: boolean
  readonly isDragging: boolean
  readonly view: IWorkspaceTabView
  readonly isTabStop: boolean
  readonly isClosing: boolean
  readonly drag: ITabDragAppearance
  readonly onClick: (tabId: TabId, event: React.MouseEvent) => void
  readonly onKeyDown: (tabId: TabId, event: React.KeyboardEvent) => void
  readonly onFocus: (tabId: TabId) => void
  readonly onBlur: (event: React.FocusEvent) => void
  readonly onCloseClick: (tabId: TabId) => void
  readonly onContextMenu: (tabId: TabId, event: React.MouseEvent) => void
  readonly onPointerDown: (tabId: TabId, element: HTMLDivElement) => void
  readonly onDragStart: (tabId: TabId, event: React.DragEvent) => void
  readonly onDragEnd: (tabId: TabId) => void
  readonly onRef: (tabId: TabId, element: HTMLDivElement | null) => void
}

interface IWorkspaceTabState {
  readonly bump: 'a' | 'b' | null
}

/** One tab of the strip. */
class WorkspaceTab extends React.Component<
  IWorkspaceTabProps,
  IWorkspaceTabState
> {
  private readonly tooltipTarget = createObservableRef<HTMLDivElement>()

  public state: IWorkspaceTabState = { bump: null }

  public componentDidUpdate(prevProps: IWorkspaceTabProps) {
    if (prevProps.view.changedFiles !== this.props.view.changedFiles) {
      this.setState(({ bump }) => ({ bump: bump === 'a' ? 'b' : 'a' }))
    }
  }

  private onAuxClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button === 1) {
      event.preventDefault()
      this.props.onCloseClick(this.props.view.tabId)
    }
  }

  private onClick = (event: React.MouseEvent<HTMLDivElement>) => {
    this.props.onClick(this.props.view.tabId, event)
  }

  private onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    this.props.onKeyDown(this.props.view.tabId, event)
  }

  private onFocus = () => {
    this.props.onFocus(this.props.view.tabId)
  }

  private onCloseClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    // The close button sits inside the tab: closing must not activate it.
    event.stopPropagation()
    this.props.onCloseClick(this.props.view.tabId)
  }

  private onContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    this.props.onContextMenu(this.props.view.tabId, event)
  }

  private onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    this.props.onPointerDown(this.props.view.tabId, event.currentTarget)
  }

  private onDragStart = (event: React.DragEvent<HTMLDivElement>) => {
    this.props.onDragStart(this.props.view.tabId, event)
  }

  private onDragEnd = () => {
    this.props.onDragEnd(this.props.view.tabId)
  }

  private onRef = (element: HTMLDivElement | null) => {
    if (element !== null) {
      this.tooltipTarget(element)
    }
    this.props.onRef(this.props.view.tabId, element)
  }

  private renderAheadBehind() {
    const { ahead, behind, isMissing, isCloning } = this.props.view
    if (isMissing || isCloning || (ahead <= 0 && behind <= 0)) {
      return null
    }

    return (
      <span className="workspace-tab__ahead-behind" aria-hidden="true">
        {ahead > 0 ? (
          <span>
            <Octicon symbol={octicons.arrowUp} height={10} />
            {workspaceCount(ahead)}
          </span>
        ) : null}
        {behind > 0 ? (
          <span>
            <Octicon symbol={octicons.arrowDown} height={10} />
            {workspaceCount(behind)}
          </span>
        ) : null}
      </span>
    )
  }

  private renderBadge() {
    const { isMissing, isCloning, changedFiles } = this.props.view
    if (isMissing) {
      return (
        <span
          aria-hidden="true"
          className="workspace-tab__badge workspace-tab__badge--error"
        >
          <Octicon symbol={octicons.alert} height={10} />
        </span>
      )
    }
    if (isCloning) {
      return (
        <span
          aria-hidden="true"
          className="workspace-tab__badge workspace-tab__badge--cloning"
        >
          <Octicon symbol={syncClockwise} className="spin" height={12} />
        </span>
      )
    }

    return changedFiles > 0 ? (
      <span
        aria-hidden="true"
        className={classNames(
          'workspace-tab__badge workspace-tab__badge--count',
          {
            ['workspace-tab__badge--bump-' + this.state.bump]:
              this.state.bump !== null,
          }
        )}
      >
        {workspaceCount(changedFiles)}
      </span>
    ) : null
  }

  public render() {
    const { view, isTabStop, isClosing, drag, paneCount } = this.props
    const className = classNames('workspace-tab', {
      'workspace-tab--active': view.isActive,
      'workspace-tab--visible': view.isVisible && !view.isOffscreen,
      'workspace-tab--offscreen': view.isOffscreen,
      'workspace-tab--entering': this.props.isEntering,
      'workspace-tab--cloning': view.isCloning,
      'workspace-tab--missing': view.isMissing,
      'workspace-tab--closing': isClosing,
      'workspace-tab--dragging': drag.isDragging,
      'workspace-tab--shift-left': drag.shift === 'left',
      'workspace-tab--shift-right': drag.shift === 'right',
      'workspace-tab--drop-before': drag.drop === 'before',
      'workspace-tab--drop-after': drag.drop === 'after',
    })
    const { lockedWidth } = this.props
    const style = {
      flex: lockedWidth === undefined ? undefined : '0 0 ' + lockedWidth + 'px',
      '--workspace-drag-slots': drag.slots ?? undefined,
    } as React.CSSProperties

    const icon =
      view.repository === undefined
        ? {}
        : getCustomRepositoryIconProps(view.repository)
    const defaultIcon =
      view.repository === undefined
        ? octicons.deviceDesktop
        : iconForRepository(view.repository)
    const hint = view.disambiguation ?? workspaceBranchHint(view)
    const { label, detail, presence } = workspaceTabText(view, paneCount)

    // The close button is aria-hidden and out of the Tab order: inside a
    // `tab` its children are presentational (DESIGN 9.1).
    return (
      <div
        ref={this.onRef}
        className={className}
        style={style}
        role="tab"
        id={'workspace-tab-' + view.tabId}
        data-repository-name={view.name}
        aria-label={label}
        aria-controls={
          paneCount > 1 && view.paneId !== null && !view.isOffscreen
            ? 'workspace-pane-' + view.paneId
            : undefined
        }
        aria-selected={view.isActive}
        tabIndex={isTabStop ? 0 : -1}
        draggable={true}
        onClick={this.onClick}
        onAuxClick={this.onAuxClick}
        onKeyDown={this.onKeyDown}
        onFocus={this.onFocus}
        onBlur={this.props.onBlur}
        onContextMenu={this.onContextMenu}
        onPointerDown={this.onPointerDown}
        onDragStart={this.onDragStart}
        onDragEnd={this.onDragEnd}
      >
        <span
          className="workspace-tab__glyph"
          aria-hidden="true"
          style={icon.style}
        >
          <Octicon symbol={icon.symbol ?? defaultIcon} />
        </span>
        <button
          className="workspace-tab__close"
          aria-label={`Close ${view.title}`}
          aria-hidden="true"
          tabIndex={-1}
          onClick={this.onCloseClick}
        >
          <Octicon symbol={octicons.x} />
        </button>
        <span className="workspace-tab__label">
          <span className="workspace-tab__title">{view.title}</span>
          {hint === null ? null : (
            <span
              aria-hidden="true"
              className={
                'workspace-tab__hint workspace-tab__hint--' +
                (view.disambiguation === null ? 'branch' : 'disambiguation')
              }
            >
              {hint}
            </span>
          )}
        </span>
        {this.renderAheadBehind()}
        {this.renderBadge()}
        <Tooltip
          target={this.tooltipTarget}
          accessible={false}
          direction={TooltipDirection.SOUTH}
          disabled={this.props.isDragging}
        >
          <strong>{view.title}</strong>
          <div>{view.path}</div>
          {detail ? <div>{detail}</div> : null}
          {presence === null ? null : <div>{presence}</div>}
        </Tooltip>
      </div>
    )
  }
}

interface IWorkspaceTabStripProps {
  readonly initialEnteringTabs?: ReadonlyArray<TabId>
  readonly paneCount?: number
  readonly isWorkspaceRestored?: boolean
  readonly tabs: ReadonlyArray<IWorkspaceTabView>

  /**
   * Whether Cmd+click and Cmd+Enter may open a tab in a new pane: fewer than
   * three panes and room for another one in the window.
   */
  readonly canSplit: boolean

  readonly onActivate: (tabId: TabId) => void
  readonly onSplit: (tabId: TabId) => void
  readonly onClose: (tabId: TabId) => void

  /** Move the tab to `toIndex` in the strip (a drop, or Alt+Left/Right). */
  readonly onReorder: (tabId: TabId, toIndex: number) => void

  /** The tab was right-clicked (or Shift+F10 on it): show its menu. */
  readonly onContextMenu: (tabId: TabId) => void

  /** A tab of this strip is dragged (its id), or the drag ended (`null`). */
  readonly onDragStateChange: (draggedTabId: TabId | null) => void

  /** The drag of that tab of this strip ended, wherever it was released. */
  readonly onTabDragEnd: (tabId: TabId) => void
}

interface IWorkspaceTabStripState {
  readonly lockedWidths: ReadonlyMap<TabId, number>
  readonly overflow: Overflow
  readonly seenTabs: ReadonlyArray<IWorkspaceTabView> | null
  readonly entering: ReadonlySet<TabId>
  /** The tab with keyboard focus while focus is in the strip. */
  readonly focusedTabId: TabId | null

  /** Tabs closed with the pointer that are fading out. */
  readonly closingTabIds: ReadonlySet<TabId>

  /** The tab the drag preview shows: the one last pressed (DESIGN 5.4). */
  readonly previewTabId: TabId | null

  /** That tab's width when it was pressed, `null` without layout. */
  readonly previewWidth: number | null

  readonly drag: ITabDrag | null
}

/**
 * The repository tabs. One tab stop (roving tabindex): Left and Right move the
 * focus, wrapping around, and Enter or Space activates the focused tab. A
 * click activates a tab, Cmd+click (or Cmd+Enter) opens it in a new pane when
 * `canSplit`. Alt+Left and Alt+Right move the focused tab. Tabs reorder by
 * drag and drop (DESIGN 5.1); a drag to the window's right edge is the
 * workspace's to handle.
 */
export class WorkspaceTabStrip extends React.Component<
  IWorkspaceTabStripProps,
  IWorkspaceTabStripState
> {
  /** The drag ends with the tabs in another order than at the drop. */
  public static getDerivedStateFromProps(
    props: IWorkspaceTabStripProps,
    state: IWorkspaceTabStripState
  ): Partial<IWorkspaceTabStripState> | null {
    const { drag, seenTabs } = state
    const ended =
      drag !== null &&
      drag.orderAtDrop !== null &&
      orderOf(props.tabs) !== drag.orderAtDrop
    if (!props.isWorkspaceRestored || seenTabs === props.tabs) {
      return ended ? { drag: null } : null
    }

    const entering = new Set(state.entering)
    if (seenTabs !== null) {
      const known = new Set(seenTabs.map(tab => tab.tabId))
      for (const tab of props.tabs) {
        if (!known.has(tab.tabId)) {
          entering.add(tab.tabId)
        }
      }
    }
    return { seenTabs: props.tabs, entering, drag: ended ? null : drag }
  }

  private readonly tabElements = new Map<TabId, HTMLDivElement>()
  private readonly enterTimers = new Map<TabId, ReturnType<typeof setTimeout>>()
  private readonly closeTimers = new Map<TabId, ReturnType<typeof setTimeout>>()
  private pointerClose: {
    readonly tabId: TabId
    readonly offsets: ReadonlyMap<TabId, number>
  } | null = null

  private tablist: HTMLDivElement | null = null
  private resizeObserver: ResizeObserver | null = null
  private cancelScroll: (() => void) | null = null
  private dragScrollX: number | null = null
  private preview: HTMLDivElement | null = null

  private nextDragId = 1
  private dragTimer: ReturnType<typeof setTimeout> | null = null
  private cancelLift: (() => void) | null = null

  /** A drop in the strip asked for a reorder; `dragend` resets it. */
  private dropHandled = false

  /** The tab moved with Alt+Left/Right, to keep focused when it moves. */
  private pendingFocusTabId: TabId | null = null
  private keyboardClosedTabId: TabId | null = null

  public constructor(props: IWorkspaceTabStripProps) {
    super(props)
    this.state = {
      overflow: 'none',
      lockedWidths: new Map(),
      seenTabs: null,
      entering: new Set(props.initialEnteringTabs),
      focusedTabId: null,
      closingTabIds: new Set(),
      previewTabId: null,
      previewWidth: null,
      drag: null,
    }
  }

  public componentDidMount() {
    window.addEventListener('resize', this.updateOverflow)
    this.updateOverflow()
    this.startEnterTimers()
    const active = this.props.tabs.find(tab => tab.isActive)
    if (active !== undefined) {
      this.revealTab(active.tabId)
    }
  }

  public componentDidUpdate(prevProps: IWorkspaceTabStripProps) {
    const present = new Set(this.props.tabs.map(tab => tab.tabId))
    this.updateOverflow()
    this.startEnterTimers()
    this.settleClosedTab()
    const active = this.props.tabs.find(tab => tab.isActive)
    if (
      active !== undefined &&
      !prevProps.tabs.some(tab => tab.isActive && tab.tabId === active.tabId)
    ) {
      this.revealTab(active.tabId)
    }

    // A tab that went away while it was fading must not be closed again.
    for (const [tabId, timer] of this.closeTimers) {
      if (!present.has(tabId)) {
        clearTimeout(timer)
        this.closeTimers.delete(tabId)
      }
    }

    if (this.state.drag === null) {
      this.stopDragTimers()
    }

    this.keepFocusOnMovedTab(prevProps)
    if (
      this.keyboardClosedTabId !== null &&
      !present.has(this.keyboardClosedTabId)
    ) {
      this.keyboardClosedTabId = null
      const active = this.props.tabs.find(tab => tab.isActive)
      if (active !== undefined && document.activeElement === document.body) {
        this.tabElements.get(active.tabId)?.focus()
      }
    }

    const { closingTabIds, focusedTabId } = this.state
    const stillClosing = [...closingTabIds].filter(id => present.has(id))
    const focusIsGone = focusedTabId !== null && !present.has(focusedTabId)
    if (stillClosing.length !== closingTabIds.size || focusIsGone) {
      this.setState({
        closingTabIds: new Set(stillClosing),
        focusedTabId: focusIsGone ? null : focusedTabId,
      })
    }
  }

  public componentWillUnmount() {
    window.removeEventListener('resize', this.updateOverflow)
    this.resizeObserver?.disconnect()
    this.stopDragScroll()
    for (const timer of this.enterTimers.values()) {
      clearTimeout(timer)
    }
    for (const timer of this.closeTimers.values()) {
      clearTimeout(timer)
    }
    this.closeTimers.clear()
    this.stopDragTimers()
  }

  private startEnterTimers() {
    for (const id of this.state.entering) {
      if (!this.enterTimers.has(id)) {
        this.enterTimers.set(
          id,
          setTimeout(() => {
            this.enterTimers.delete(id)
            this.setState(({ entering }) => ({
              entering: new Set([...entering].filter(tabId => tabId !== id)),
            }))
          }, TabEnterMs)
        )
      }
    }
  }

  private releaseTabWidths = () => {
    if (this.state.lockedWidths.size > 0) {
      this.setState({ lockedWidths: new Map() })
    }
  }

  private tabWidthsForClose() {
    if (this.state.lockedWidths.size > 0) {
      return this.state.lockedWidths
    }
    const widths = new Map<TabId, number>()
    for (const [id, tab] of this.tabElements) {
      const width = tab.getBoundingClientRect().width
      if (width > 0 && width < TabMaxWidthPx) {
        widths.set(id, width)
      }
    }
    return widths
  }

  private settleClosedTab() {
    const close = this.pointerClose
    if (close === null || this.tabElements.has(close.tabId)) {
      return
    }
    this.pointerClose = null

    if (prefersReducedMotion()) {
      return
    }
    for (const [id, tab] of this.tabElements) {
      const previous = close.offsets.get(id)
      if (
        previous === undefined ||
        previous === tab.offsetLeft ||
        typeof tab.animate !== 'function'
      ) {
        continue
      }
      tab.classList.add('workspace-tab--settling')
      const animation = tab.animate(
        [
          { transform: 'translateX(' + (previous - tab.offsetLeft) + 'px)' },
          { transform: 'none' },
        ],
        { duration: SlideBackMs, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
      )
      animation.addEventListener(
        'finish',
        () => tab.classList.remove('workspace-tab--settling'),
        { once: true }
      )
    }
  }

  private updateOverflow = () => {
    const list = this.tablist
    if (
      list === null ||
      list.parentElement === null ||
      list.clientWidth === 0
    ) {
      return
    }

    const canOverflow = list.scrollWidth - list.parentElement.clientWidth > 1
    const start = canOverflow && list.scrollLeft > 1
    const end =
      canOverflow && list.scrollWidth - list.clientWidth - list.scrollLeft > 1
    const overflow = start ? (end ? 'both' : 'start') : end ? 'end' : 'none'
    if (overflow !== this.state.overflow) {
      this.setState({ overflow })
    }
  }

  private onWheel = (event: WheelEvent) => {
    const list = this.tablist
    if (list !== null && event.deltaX === 0 && this.state.overflow !== 'none') {
      event.preventDefault()
      const scale =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
          ? list.clientWidth
          : 1
      list.scrollLeft += event.deltaY * scale
    }
  }

  private revealTab(tabId: TabId) {
    this.tabElements
      .get(tabId)
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }

  private showOverflowMenu = () => {
    showContextualMenu(
      this.props.tabs.map(tab => ({
        type: 'checkbox',
        label:
          tab.disambiguation === null
            ? tab.title
            : tab.title + ' - ' + tab.disambiguation,
        checked: tab.isActive,
        action: () => this.props.onActivate(tab.tabId),
      }))
    ).catch(error =>
      log.error('Could not show the open repositories menu', error)
    )
  }

  private scrollDrag = () => {
    this.cancelScroll = null
    const list = this.tablist
    const drag = this.liveDrag
    const x = this.dragScrollX
    if (list === null || drag === null || x === null) {
      return
    }
    const { left, right } = list.getBoundingClientRect()
    const before = list.scrollLeft
    if (x >= left && x < left + OverflowFadePx) {
      list.scrollLeft -= DragScrollStepPx
    } else if (x <= right && x > right - OverflowFadePx) {
      list.scrollLeft += DragScrollStepPx
    }
    if (list.scrollLeft !== before) {
      const previewIndex = this.slotAt(drag, x)
      if (previewIndex !== drag.previewIndex) {
        this.updateDrag(drag.id, current => ({ ...current, previewIndex }))
      }
      this.cancelScroll = onNextFrame(this.scrollDrag)
    }
  }

  private stopDragScroll() {
    this.cancelScroll?.()
    this.cancelScroll = null
    this.dragScrollX = null
  }

  /** The tab in the Tab order: the focused tab, else the active, else the first. */
  private get tabStopId(): TabId | null {
    const { tabs } = this.props
    const { focusedTabId } = this.state
    if (focusedTabId !== null && tabs.some(tab => tab.tabId === focusedTabId)) {
      return focusedTabId
    }
    return (tabs.find(tab => tab.isActive) ?? tabs[0])?.tabId ?? null
  }

  /**
   * A moved tab's element is moved in the DOM, which can take the focus away
   * from it (Chromium). After Alt+Left/Right the focus stays on the moved tab
   * (DESIGN 9.3).
   */
  private keepFocusOnMovedTab(prevProps: IWorkspaceTabStripProps) {
    const tabId = this.pendingFocusTabId
    if (tabId === null || prevProps.tabs === this.props.tabs) {
      return
    }

    this.pendingFocusTabId = null
    const element = this.tabElements.get(tabId)
    const focused = document.activeElement
    if (
      element !== undefined &&
      focused !== element &&
      (focused === null || focused === document.body)
    ) {
      element.focus()
    }
  }

  /** The tab whose element is, or contains, `target`. */
  private tabIdAt(target: EventTarget | null): TabId | null {
    const element =
      target instanceof Element ? target.closest('.workspace-tab') : null
    for (const [tabId, tabElement] of this.tabElements) {
      if (tabElement === element) {
        return tabId
      }
    }
    return null
  }

  private onTabClick = (tabId: TabId, event: React.MouseEvent) => {
    if (this.state.closingTabIds.has(tabId)) {
      return
    }

    if (openModeFromClick(event, this.props.canSplit) === 'split') {
      this.props.onSplit(tabId)
    } else {
      this.props.onActivate(tabId)
    }
  }

  private onTabKeyDown = (tabId: TabId, event: React.KeyboardEvent) => {
    const { tabs } = this.props
    const index = tabs.findIndex(tab => tab.tabId === tabId)
    if (index === -1) {
      return
    }

    const isArrow = event.key === 'ArrowRight' || event.key === 'ArrowLeft'
    const step = event.key === 'ArrowRight' ? 1 : -1

    if (
      event.key === 'ContextMenu' ||
      (event.shiftKey && event.key === 'F10')
    ) {
      this.onTabContextMenu(tabId, event)
      return
    }

    if (
      isArrow &&
      event.altKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey
    ) {
      // Alt+Left/Right moves the tab; at that end of the strip, nothing.
      event.preventDefault()
      const toIndex = index + step
      if (toIndex >= 0 && toIndex < tabs.length) {
        this.pendingFocusTabId = tabId
        this.props.onReorder(tabId, toIndex)
      }
      return
    }

    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return
    }

    if (isArrow) {
      event.preventDefault()
      const next = tabs[(index + step + tabs.length) % tabs.length]
      this.tabElements.get(next.tabId)?.focus()
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const next = event.key === 'Home' ? tabs[0] : tabs[tabs.length - 1]
      this.tabElements.get(next.tabId)?.focus()
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault()
      if (tabs.length > 1 && !this.state.closingTabIds.has(tabId)) {
        this.keyboardClosedTabId = tabId
        this.props.onClose(tabId)
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onActivate(tabId)
    }
  }

  /**
   * Cmd+Enter in the strip opens the focused tab in a split, or activates it
   * when a split is not allowed. `CommitMessage` commits on a Cmd+Enter that
   * reaches `window` without being default-prevented, so every Cmd+Enter here
   * is stopped first (DESIGN 9.2).
   */
  private onTablistKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!event.metaKey || event.key !== 'Enter') {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    const tabId = this.tabIdAt(event.target)
    if (tabId === null || this.state.closingTabIds.has(tabId)) {
      return
    }

    if (openModeFromClick(event, this.props.canSplit) === 'split') {
      this.props.onSplit(tabId)
    } else {
      this.props.onActivate(tabId)
    }
  }

  private onTabFocus = (tabId: TabId) => {
    this.revealTab(tabId)
    if (this.state.focusedTabId !== tabId) {
      this.setState({ focusedTabId: tabId })
    }
  }

  private onTabBlur = (event: React.FocusEvent) => {
    const next = event.relatedTarget
    const leavesStrip =
      !(next instanceof HTMLElement) ||
      !next.closest('.workspace-tab-strip__tabs')
    if (leavesStrip && this.state.focusedTabId !== null) {
      this.setState({ focusedTabId: null })
    }
  }

  private onTabCloseClick = (tabId: TabId) => {
    if (this.closeTimers.has(tabId)) {
      return
    }

    const closingTabIds = new Set(this.state.closingTabIds)
    closingTabIds.add(tabId)
    this.setState({ closingTabIds, lockedWidths: this.tabWidthsForClose() })

    this.closeTimers.set(
      tabId,
      setTimeout(() => {
        this.closeTimers.delete(tabId)
        this.pointerClose = {
          tabId,
          offsets: new Map(
            [...this.tabElements].map(([id, tab]) => [id, tab.offsetLeft])
          ),
        }
        this.props.onClose(tabId)
      }, PointerCloseDelayMs)
    )
  }

  private onTabContextMenu = (tabId: TabId, event: React.SyntheticEvent) => {
    event.preventDefault()
    if (!this.state.closingTabIds.has(tabId)) {
      this.props.onContextMenu(tabId)
    }
  }

  /** Fills the drag preview before a drag can start (DESIGN 5.1 step 1). */
  private onTabPointerDown = (tabId: TabId, element: HTMLDivElement) => {
    const previewWidth = element.offsetWidth > 0 ? element.offsetWidth : null
    if (
      this.state.previewTabId !== tabId ||
      this.state.previewWidth !== previewWidth
    ) {
      this.setState({ previewTabId: tabId, previewWidth })
    }
  }

  private onTabDragStart = (tabId: TabId, event: React.DragEvent) => {
    const { dataTransfer } = event
    const source = this.tabElements.get(tabId)
    const sourceIndex = this.props.tabs.findIndex(tab => tab.tabId === tabId)
    if (!dataTransfer || source === undefined || sourceIndex === -1) {
      return
    }

    dataTransfer.setData(TabDragMimeType, tabId)
    dataTransfer.effectAllowed = 'move'

    this.setDragImage(tabId, source, event)

    // The slots, in the tablist's content coordinates: offsetLeft ignores the
    // tablist's scroll (it is the offsetParent) and any transform.
    const [first, second] = this.props.tabs.map(tab =>
      this.tabElements.get(tab.tabId)
    )
    const origin = first?.offsetLeft ?? 0
    const pitch =
      first !== undefined && second !== undefined
        ? second.offsetLeft - first.offsetLeft
        : 0

    this.stopDragTimers()
    this.dropHandled = false
    const id = this.nextDragId++
    this.setState({
      drag: {
        id,
        tabId,
        mode: prefersReducedMotion() ? 'bar' : 'slide',
        pitch: pitch > 0 ? pitch : 0,
        origin,
        isLifted: false,
        previewIndex: null,
        hasEnded: false,
        orderAtDrop: null,
        isSlidingBack: false,
      },
    })

    // One frame later: Chromium takes its fallback image during dragstart, and
    // the dashed slot would end up in it (DESIGN 5.1 step 3).
    this.cancelLift = onNextFrame(() => {
      this.cancelLift = null
      this.updateDrag(id, drag => ({ ...drag, isLifted: true }))
    })

    this.props.onDragStateChange(tabId)
  }

  /** The preview card of the dragged tab is the drag image (DESIGN 5.4). */
  private setDragImage(
    tabId: TabId,
    source: HTMLDivElement,
    event: React.DragEvent
  ) {
    if (this.state.previewTabId !== tabId) {
      const previewWidth = source.offsetWidth > 0 ? source.offsetWidth : null
      // The image is taken during dragstart: the preview must show this tab
      // before setDragImage, not after the next render (DESIGN 5.4).
      // eslint-disable-next-line no-sync
      ReactDOM.flushSync(() =>
        this.setState({ previewTabId: tabId, previewWidth })
      )
    }

    const { dataTransfer } = event
    if (
      this.preview === null ||
      typeof dataTransfer.setDragImage !== 'function'
    ) {
      return
    }

    const rect = source.getBoundingClientRect()
    dataTransfer.setDragImage(
      this.preview,
      event.clientX - rect.left + DragPreviewPaddingPx,
      event.clientY - rect.top + DragPreviewPaddingPx
    )
  }

  /** Applies `update` when drag `id` is still the strip's drag. */
  private updateDrag(id: number, update: (drag: ITabDrag) => ITabDrag | null) {
    this.setState(state =>
      state.drag !== null && state.drag.id === id
        ? { drag: update(state.drag) }
        : null
    )
  }

  /** A drag that started in this strip and has not been dropped or cancelled. */
  private get liveDrag(): ITabDrag | null {
    const { drag } = this.state
    return drag !== null && !drag.hasEnded && drag.orderAtDrop === null
      ? drag
      : null
  }

  /** The slot under the pointer, `null` without layout (DESIGN 5.1 step 4). */
  private slotAt(drag: ITabDrag, clientX: number): number | null {
    const tablist = this.tablist
    if (drag.pitch <= 0 || tablist === null) {
      return null
    }

    const x =
      clientX -
      tablist.getBoundingClientRect().left -
      tablist.clientLeft +
      tablist.scrollLeft -
      drag.origin
    const last = this.props.tabs.length - 1
    return Math.min(Math.max(Math.floor(x / drag.pitch), 0), last)
  }

  private onTablistDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    // A drag from another window gets no preview here; Workspace accepts it.
    const drag = this.liveDrag
    if (drag === null) {
      return
    }

    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'

    this.dragScrollX = event.clientX
    if (this.cancelScroll === null) {
      this.cancelScroll = onNextFrame(this.scrollDrag)
    }
    const previewIndex = this.slotAt(drag, event.clientX)
    if (previewIndex !== drag.previewIndex) {
      this.updateDrag(drag.id, d => ({ ...d, previewIndex }))
    }
  }

  private onTablistDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    const drag = this.liveDrag
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) {
      return
    }
    this.stopDragScroll()
    if (drag === null || drag.previewIndex === null) {
      return
    }

    // The pointer left the strip: the shifted tabs slide back.
    this.updateDrag(drag.id, d => ({ ...d, previewIndex: null }))
  }

  private onTablistDrop = (event: React.DragEvent<HTMLDivElement>) => {
    const drag = this.liveDrag
    if (drag === null) {
      return
    }

    event.preventDefault()

    const { tabs } = this.props
    const fromIndex = tabs.findIndex(tab => tab.tabId === drag.tabId)
    const overTab = this.tabIdAt(event.target)
    const toIndex =
      drag.previewIndex ??
      (overTab === null ? -1 : tabs.findIndex(tab => tab.tabId === overTab))

    if (fromIndex === -1 || toIndex === -1 || toIndex === fromIndex) {
      // Nothing to wait for: the tabs are where they were.
      this.updateDrag(drag.id, () => null)
      return
    }

    this.dropHandled = true
    this.updateDrag(drag.id, d => ({ ...d, orderAtDrop: orderOf(tabs) }))
    this.props.onReorder(drag.tabId, toIndex)

    // A refused reorder: the tabs slide back (DESIGN 5.1 step 6).
    this.dragTimer = setTimeout(
      () => this.slideBack(drag.id),
      ReorderAnswerTimeoutMs
    )
  }

  private onTabDragEnd = (tabId: TabId) => {
    this.props.onDragStateChange(null)
    // Always reported: a drop at the tab's own slot clears the strip's drag
    // state before dragend.
    this.props.onTabDragEnd(tabId)

    const { drag } = this.state
    const dropHandled = this.dropHandled
    this.dropHandled = false
    if (drag === null) {
      return
    }

    if (dropHandled) {
      // The reordered tabs, or the 500ms fallback, clear the rest.
      this.updateDrag(drag.id, d => ({ ...d, hasEnded: true }))
    } else {
      // Escape, or a drop outside the strip.
      this.slideBack(drag.id)
    }
  }

  /** Removes the drag's classes now and `data-drag` after the slide back. */
  private slideBack(id: number) {
    this.stopDragTimers()
    this.updateDrag(id, drag => ({
      ...drag,
      isSlidingBack: true,
      hasEnded: true,
    }))
    this.dragTimer = setTimeout(
      () => this.updateDrag(id, () => null),
      SlideBackMs
    )
  }

  private stopDragTimers() {
    this.stopDragScroll()
    if (this.dragTimer !== null) {
      clearTimeout(this.dragTimer)
      this.dragTimer = null
    }
    this.cancelLift?.()
    this.cancelLift = null
  }

  /** How the tab at `index` takes part in the drag (DESIGN 5.1 step 4). */
  private dragAppearance(index: number, sourceIndex: number) {
    const { drag } = this.state
    if (drag === null || drag.isSlidingBack || sourceIndex === -1) {
      return noDrag
    }

    const p = drag.previewIndex
    const isSource = index === sourceIndex
    let shift: ITabDragAppearance['shift'] = null
    let dropSide: ITabDragAppearance['drop'] = null

    if (p !== null && drag.mode === 'slide') {
      if (p > sourceIndex && index > sourceIndex && index <= p) {
        shift = 'left'
      } else if (p < sourceIndex && index >= p && index < sourceIndex) {
        shift = 'right'
      }
    } else if (p !== null && !drag.hasEnded && index === p) {
      dropSide = p > sourceIndex ? 'after' : p < sourceIndex ? 'before' : null
    }

    if (!isSource && shift === null && dropSide === null) {
      return noDrag
    }

    return {
      isDragging: isSource && drag.isLifted,
      shift,
      drop: dropSide,
      slots:
        isSource && p !== null && drag.mode === 'slide'
          ? p - sourceIndex
          : null,
    }
  }

  private onTabRef = (tabId: TabId, element: HTMLDivElement | null) => {
    if (element === null) {
      this.tabElements.delete(tabId)
    } else {
      this.tabElements.set(tabId, element)
    }
  }

  private onTablistRef = (element: HTMLDivElement | null) => {
    this.tablist?.removeEventListener('wheel', this.onWheel)
    this.resizeObserver?.disconnect()
    this.tablist = element
    if (element !== null) {
      element.addEventListener('wheel', this.onWheel, { passive: false })
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver ??= new ResizeObserver(this.updateOverflow)
        this.resizeObserver.observe(element)
      }
    }
  }

  private onPreviewRef = (element: HTMLDivElement | null) => {
    this.preview = element
  }

  private renderDragPreview() {
    const { previewTabId, previewWidth } = this.state
    const view = this.props.tabs.find(tab => tab.tabId === previewTabId)

    return (
      <div
        className="workspace-tab-drag-preview"
        aria-hidden="true"
        ref={this.onPreviewRef}
      >
        {view === undefined ? null : (
          <div
            className="workspace-tab-drag-preview__card"
            style={previewWidth === null ? undefined : { width: previewWidth }}
          >
            <span className="workspace-tab__title">{view.title}</span>
            {view.changedFiles > 0 ? (
              <span className="workspace-tab__badge">{view.changedFiles}</span>
            ) : null}
          </div>
        )}
      </div>
    )
  }

  public render() {
    const tabStopId = this.tabStopId
    const { drag } = this.state
    const { tabs } = this.props
    const sourceIndex =
      drag === null ? -1 : tabs.findIndex(tab => tab.tabId === drag.tabId)
    const tablistStyle =
      drag === null || drag.pitch <= 0
        ? undefined
        : ({
            '--workspace-drag-pitch': `${drag.pitch}px`,
          } as React.CSSProperties)

    // The tablist is a composite widget: its tabs take focus (roving
    // tabindex), never the tablist itself, so its keydown handler hears the
    // focused tab's keys. jsx-a11y wants every element with a handler and an
    // interactive role to be focusable.
    return (
      <div
        className="workspace-tab-strip"
        data-overflow={this.state.overflow}
        onMouseLeave={this.releaseTabWidths}
      >
        {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus */}
        <div
          ref={this.onTablistRef}
          className="workspace-tab-strip__tabs"
          role="tablist"
          aria-label="Open repositories"
          aria-orientation="horizontal"
          data-drag={drag === null ? undefined : drag.mode}
          style={tablistStyle}
          onKeyDown={this.onTablistKeyDown}
          onScroll={this.updateOverflow}
          onDragOver={this.onTablistDragOver}
          onDragLeave={this.onTablistDragLeave}
          onDrop={this.onTablistDrop}
        >
          {tabs.map((view, index) => (
            <WorkspaceTab
              key={view.tabId}
              view={view}
              lockedWidth={this.state.lockedWidths.get(view.tabId)}
              paneCount={this.props.paneCount ?? 1}
              isEntering={this.state.entering.has(view.tabId)}
              isDragging={drag !== null}
              isTabStop={view.tabId === tabStopId}
              isClosing={this.state.closingTabIds.has(view.tabId)}
              drag={this.dragAppearance(index, sourceIndex)}
              onClick={this.onTabClick}
              onKeyDown={this.onTabKeyDown}
              onFocus={this.onTabFocus}
              onBlur={this.onTabBlur}
              onCloseClick={this.onTabCloseClick}
              onContextMenu={this.onTabContextMenu}
              onPointerDown={this.onTabPointerDown}
              onDragStart={this.onTabDragStart}
              onDragEnd={this.onTabDragEnd}
              onRef={this.onTabRef}
            />
          ))}
        </div>
        {this.state.overflow === 'none' ? null : (
          <button
            className="workspace-tab-strip__overflow"
            aria-label="All open repositories"
            aria-haspopup="menu"
            onClick={this.showOverflowMenu}
          >
            <Octicon symbol={octicons.chevronDown} />
          </button>
        )}
        {this.renderDragPreview()}
      </div>
    )
  }
}
