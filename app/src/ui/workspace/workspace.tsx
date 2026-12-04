import * as React from 'react'

import { TabId } from '../../lib/workspace/workspace-state'
import { Dispatcher } from '../dispatcher'
import { WorkspaceTabStrip } from './workspace-tab-strip'
import { IWorkspaceTabView } from './workspace-view'

interface IWorkspaceProps {
  readonly tabs: ReadonlyArray<IWorkspaceTabView>
  readonly showTabStrip: boolean

  /** Whether a tab may open in a new pane (fewer than three panes). */
  readonly canSplit: boolean

  readonly dispatcher: Dispatcher

  /** The pane area, or the one repository view with a single pane. */
  readonly children: React.ReactNode
}

/**
 * The tab strip above the window's panes. It replaces upstream's
 * `#repository` in the app's column; with one tab App renders upstream's view
 * without it.
 */
export class Workspace extends React.Component<IWorkspaceProps> {
  private onActivate = (tabId: TabId) => {
    this.props.dispatcher.activateTab(tabId)
  }

  private onSplit = (tabId: TabId) => {
    this.props.dispatcher.splitTab(tabId)
  }

  private onClose = (tabId: TabId) => {
    this.props.dispatcher.closeTab(tabId)
  }

  public render() {
    return (
      <div className="workspace">
        {this.props.showTabStrip ? (
          <WorkspaceTabStrip
            tabs={this.props.tabs}
            canSplit={this.props.canSplit}
            onActivate={this.onActivate}
            onSplit={this.onSplit}
            onClose={this.onClose}
          />
        ) : null}
        <div className="workspace__body">{this.props.children}</div>
      </div>
    )
  }
}
