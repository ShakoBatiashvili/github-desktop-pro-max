import * as React from 'react'
import classNames from 'classnames'

import { TabId } from '../../lib/workspace/workspace-state'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { IWorkspaceTabView } from './workspace-view'

/** How long a tab closed with the pointer fades before it is closed (DESIGN 7). */
const PointerCloseDelayMs = 120

interface IWorkspaceTabProps {
  readonly view: IWorkspaceTabView
  readonly isTabStop: boolean
  readonly isClosing: boolean
  readonly onClick: (tabId: TabId, event: React.MouseEvent) => void
  readonly onKeyDown: (tabId: TabId, event: React.KeyboardEvent) => void
  readonly onFocus: (tabId: TabId) => void
  readonly onBlur: (event: React.FocusEvent) => void
  readonly onCloseClick: (tabId: TabId) => void
  readonly onRef: (tabId: TabId, element: HTMLDivElement | null) => void
}

/** One tab of the strip. */
class WorkspaceTab extends React.Component<IWorkspaceTabProps> {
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

  private onRef = (element: HTMLDivElement | null) => {
    this.props.onRef(this.props.view.tabId, element)
  }

  private renderAheadBehind() {
    const { ahead, behind } = this.props.view
    if (ahead <= 0 && behind <= 0) {
      return null
    }

    return (
      <span className="workspace-tab__ahead-behind">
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
    )
  }

  public render() {
    const { view, isTabStop, isClosing } = this.props
    const className = classNames('workspace-tab', {
      'workspace-tab--active': view.isActive,
      'workspace-tab--visible': view.isVisible,
      'workspace-tab--cloning': view.isCloning,
      'workspace-tab--missing': view.isMissing,
      'workspace-tab--closing': isClosing,
    })

    // The close button is aria-hidden and out of the Tab order: inside a
    // `tab` its children are presentational (DESIGN 9.1).
    return (
      <div
        ref={this.onRef}
        className={className}
        role="tab"
        data-repository-name={view.title}
        aria-selected={view.isActive}
        tabIndex={isTabStop ? 0 : -1}
        onClick={this.onClick}
        onKeyDown={this.onKeyDown}
        onFocus={this.onFocus}
        onBlur={this.props.onBlur}
      >
        <button
          className="workspace-tab__close"
          aria-label={`Close ${view.title}`}
          aria-hidden="true"
          tabIndex={-1}
          onClick={this.onCloseClick}
        >
          <Octicon symbol={octicons.x} />
        </button>
        <span className="workspace-tab__title">{view.title}</span>
        {this.renderAheadBehind()}
        {view.changedFiles > 0 ? (
          <span className="workspace-tab__badge">{view.changedFiles}</span>
        ) : null}
      </div>
    )
  }
}

interface IWorkspaceTabStripProps {
  readonly tabs: ReadonlyArray<IWorkspaceTabView>

  /** Whether Cmd+click may open a tab in a new pane. */
  readonly canSplit: boolean

  readonly onActivate: (tabId: TabId) => void
  readonly onSplit: (tabId: TabId) => void
  readonly onClose: (tabId: TabId) => void
}

interface IWorkspaceTabStripState {
  /** The tab with keyboard focus while focus is in the strip. */
  readonly focusedTabId: TabId | null

  /** Tabs closed with the pointer that are fading out. */
  readonly closingTabIds: ReadonlySet<TabId>
}

/**
 * The repository tabs. One tab stop (roving tabindex): Left and Right move the
 * focus, wrapping around, and Enter or Space activates the focused tab. A
 * click activates a tab, Cmd+click opens it in a new pane when `canSplit`.
 */
export class WorkspaceTabStrip extends React.Component<
  IWorkspaceTabStripProps,
  IWorkspaceTabStripState
> {
  private readonly tabElements = new Map<TabId, HTMLDivElement>()
  private readonly closeTimers = new Map<TabId, ReturnType<typeof setTimeout>>()

  public constructor(props: IWorkspaceTabStripProps) {
    super(props)
    this.state = { focusedTabId: null, closingTabIds: new Set() }
  }

  public componentDidUpdate() {
    const present = new Set(this.props.tabs.map(tab => tab.tabId))

    // A tab that went away while it was fading must not be closed again.
    for (const [tabId, timer] of this.closeTimers) {
      if (!present.has(tabId)) {
        clearTimeout(timer)
        this.closeTimers.delete(tabId)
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
    for (const timer of this.closeTimers.values()) {
      clearTimeout(timer)
    }
    this.closeTimers.clear()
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

  private onTabClick = (tabId: TabId, event: React.MouseEvent) => {
    if (this.state.closingTabIds.has(tabId)) {
      return
    }

    if (event.metaKey && this.props.canSplit) {
      this.props.onSplit(tabId)
    } else {
      this.props.onActivate(tabId)
    }
  }

  private onTabKeyDown = (tabId: TabId, event: React.KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return
    }

    const { tabs } = this.props
    const index = tabs.findIndex(tab => tab.tabId === tabId)
    if (index === -1) {
      return
    }

    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      const step = event.key === 'ArrowRight' ? 1 : -1
      const next = tabs[(index + step + tabs.length) % tabs.length]
      this.tabElements.get(next.tabId)?.focus()
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.props.onActivate(tabId)
    }
  }

  private onTabFocus = (tabId: TabId) => {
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
    this.setState({ closingTabIds })

    this.closeTimers.set(
      tabId,
      setTimeout(() => {
        this.closeTimers.delete(tabId)
        this.props.onClose(tabId)
      }, PointerCloseDelayMs)
    )
  }

  private onTabRef = (tabId: TabId, element: HTMLDivElement | null) => {
    if (element === null) {
      this.tabElements.delete(tabId)
    } else {
      this.tabElements.set(tabId, element)
    }
  }

  public render() {
    const tabStopId = this.tabStopId

    return (
      <div className="workspace-tab-strip">
        <div
          className="workspace-tab-strip__tabs"
          role="tablist"
          aria-label="Open repositories"
          aria-orientation="horizontal"
        >
          {this.props.tabs.map(view => (
            <WorkspaceTab
              key={view.tabId}
              view={view}
              isTabStop={view.tabId === tabStopId}
              isClosing={this.state.closingTabIds.has(view.tabId)}
              onClick={this.onTabClick}
              onKeyDown={this.onTabKeyDown}
              onFocus={this.onTabFocus}
              onBlur={this.onTabBlur}
              onCloseClick={this.onTabCloseClick}
              onRef={this.onTabRef}
            />
          ))}
        </div>
      </div>
    )
  }
}
