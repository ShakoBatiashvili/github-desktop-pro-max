import * as React from 'react'
import * as Path from 'path'

import { TransitionGroup, CSSTransition } from 'react-transition-group'
import {
  IAppState,
  RepositorySectionTab,
  FoldoutType,
  SelectionType,
  HistoryTabMode,
  CommitOptions,
  PossibleSelections,
} from '../lib/app-state'
import { Dispatcher } from './dispatcher'
import { AppStore, GitHubUserStore, IssuesStore } from '../lib/stores'
import { DisabledCopilotModel } from '../lib/stores/copilot-store'
import { assertNever } from '../lib/fatal-error'
import { shell } from '../lib/app-shell'
import { RetryAction } from '../models/retry-actions'
import { FetchType } from '../models/fetch'
import { shouldRenderApplicationMenu } from './lib/features'
import { matchExistingRepository } from '../lib/repository-matching'
import { getVersion, getName } from './lib/app-proxy'
import { getOS, isOSNoLongerSupportedByElectron } from '../lib/get-os'
import { MenuEvent, isTestMenuEvent } from '../main-process/menu'
import {
  Repository,
  getGitHubHtmlUrl,
  getNonForkGitHubRepository,
  getUpdateBranchStrategy,
  isRepositoryWithGitHubRepository,
} from '../models/repository'
import { getNonGitHubUrl } from '../lib/repository-remote-url'
import { Branch } from '../models/branch'
import {
  getDiffFontFamilyCssValue,
  getDiffLineHeight,
} from '../models/diff-font'
import { PreferencesTab } from '../models/preferences'
import { findItemByAccessKey, itemIsSelectable } from '../models/app-menu'
import { Account, isDotComAccount } from '../models/account'
import { TipState } from '../models/tip'
import { CloneRepositoryTab } from '../models/clone-repository-tab'
import { CloningRepository } from '../models/cloning-repository'

import { TitleBar, ZoomInfo, FullScreenInfo } from './window'

import { RepositoriesList } from './repositories-list'
import { getKnownGroupNames } from './repositories-list'
import { Resizable } from './resizable'
import { RepositoryView } from './repository'
import { RenameBranch } from './rename-branch'
import { DeleteBranch, DeleteRemoteBranch } from './delete-branch'
import {
  CantDeleteCurrentBranch,
  CantDeleteCurrentBranchUncommittedChanges,
  DeleteUnusedLocalBranches,
} from './delete-branch'
import { CantDeleteMainBranch } from './delete-branch/cant-delete-main-branch'
import { CloningRepositoryView } from './cloning-repository'
import {
  Toolbar,
  ToolbarDropdown,
  DropdownState,
  PushPullButton,
  BranchDropdown,
  WorktreeDropdown,
  RevertProgress,
} from './toolbar'
import { iconForRepository, OcticonSymbol } from './octicons'
import * as octicons from './octicons/octicons.generated'
import { getCustomRepositoryIconProps } from './octicons/repository-icon'
import {
  showCertificateTrustDialog,
  sendReady,
  isInApplicationFolder,
  selectAllWindowContents,
  openRepositoryInNewWindow,
  setWindowTitle,
  setWindowSelectedRepository,
  setWindowWorkspaceSummary,
  closeWindow,
  getMoveTabTargets,
  resolveTabDrop,
} from './main-process-proxy'
import { DiscardChanges } from './discard-changes'
import { Welcome } from './welcome'
import { AppMenuBar } from './app-menu'
import { renderBanner } from './banners'
import { Preferences } from './preferences'
import { ConfirmRestart } from './preferences/confirm-restart'
import { CopilotSettingsDialog } from './preferences/copilot-settings-dialog'
import { CopilotCustomProvidersDialog } from './preferences/copilot-custom-providers-dialog'
import { EditCopilotBYOKProviderDialog } from './copilot/edit-byok-provider-dialog'
import { EditCopilotBYOKModelDialog } from './copilot/edit-byok-model-dialog'
import { ConfirmDeleteCopilotBYOKProviderDialog } from './copilot/confirm-delete-byok-provider-dialog'
import type { IBYOKProvider } from '../lib/copilot/byok'
import { getConflictResolutionModelDisplay } from '../lib/copilot/conflict-resolution-model'
import { OpenWithExternalEditor } from './open-with-external-editor/open-with-external-editor'
import { RepositorySettings } from './repository-settings'
import { RepositorySettingsTab } from './repository-settings/repository-settings'
import { RepositoryAccountDialog } from './repository-account/repository-account-dialog'
import { ConfirmAccountSignOut } from './repository-account/confirm-account-sign-out'
import { ManageAccountRepositoriesDialog } from './repository-account/manage-account-repositories-dialog'
import { AppError } from './app-error'
import { MissingRepository } from './missing-repository'
import { AddExistingRepository, CreateRepository } from './add-repository'
import { CloneRepository } from './clone-repository'
import { CreateBranch } from './create-branch'
import { SignIn } from './sign-in'
import { InstallGit } from './install-git'
import { EditorError } from './editor'
import { CopilotAppNotFoundDialog } from './copilot-app/copilot-app-not-found-dialog'
import { About } from './about'
import { Publish } from './publish-repository'
import { Acknowledgements } from './acknowledgements'
import { UntrustedCertificate } from './untrusted-certificate'
import { NoRepositoriesView } from './no-repositories'
import { ConfirmRemoveRepository } from './remove-repository'
import { TermsAndConditions } from './terms-and-conditions'
import { PushBranchCommits } from './branches'
import { CLIInstalled } from './cli-installed'
import { GenericGitAuthentication } from './generic-git-auth'
import { ShellError } from './shell'
import { InitializeLFS, AttributeMismatch } from './lfs'
import { UpstreamAlreadyExists } from './upstream-already-exists'
import { DeletePullRequest } from './delete-branch/delete-pull-request-dialog'
import { CommitConflictsWarning } from './merge-conflicts'
import { AppTheme } from './app-theme'
import { ApplicationTheme } from './lib/application-theme'
import { RepositoryStateCache } from '../lib/stores/repository-state-cache'
import { PopupType, Popup } from '../models/popup'
import { OversizedFiles } from './changes/oversized-files-warning'
import { PushNeedsPullWarning } from './push-needs-pull'
import { getCurrentBranchForcePushState } from '../lib/rebase'
import { Banner, BannerType } from '../models/banner'
import { StashAndSwitchBranch } from './stash-changes/stash-and-switch-branch-dialog'
import { ConfirmDiscardStashDialog } from './stashing/confirm-discard-stash'
import { RenameStashDialog } from './stashing/rename-stash-dialog'
import { ConfirmCheckoutCommitDialog } from './checkout/confirm-checkout-commit'
import { ConfirmDeletePushedTagDialog } from './tag/confirm-delete-pushed-tag'
import { CreateTutorialRepositoryDialog } from './no-repositories/create-tutorial-repository-dialog'
import { ConfirmExitTutorial } from './tutorial'
import { TutorialStep, isValidTutorialStep } from '../models/tutorial-step'
import { WorkflowPushRejectedDialog } from './workflow-push-rejected/workflow-push-rejected'
import { SAMLReauthRequiredDialog } from './saml-reauth-required/saml-reauth-required'
import { CreateForkDialog } from './forks/create-fork-dialog'
import { findContributionTargetDefaultBranch } from '../lib/branch'
import { UpdateBranchStrategy } from '../lib/update-branch-strategy'
import {
  GitHubRepository,
  hasWritePermission,
} from '../models/github-repository'
import { CreateTag } from './create-tag'
import { DeleteTag } from './delete-tag'
import { ChooseForkSettings } from './choose-fork-settings'
import { DiscardSelection } from './discard-changes/discard-selection-dialog'
import { LocalChangesOverwrittenDialog } from './local-changes-overwritten/local-changes-overwritten-dialog'
import memoizeOne from 'memoize-one'
import { AheadBehindStore } from '../lib/stores/ahead-behind-store'
import {
  getAccountForCopilot,
  getAccountForRepository,
} from '../lib/get-account-for-repository'
import { CommitOneLine } from '../models/commit'
import { CommitDragElement } from './drag-elements/commit-drag-element'
import classNames from 'classnames'
import { MoveToApplicationsFolder } from './move-to-applications-folder'
import { ChangeRepositoryAlias } from './change-repository-alias/change-repository-alias-dialog'
import { SnoozeRepository } from './snooze-repository/snooze-repository-dialog'
import { SnoozedRepositoriesDialog } from './snoozed-repositories/snoozed-repositories-dialog'
import { CreateRepositoryGroup } from './create-repository-group/create-repository-group-dialog'
import { DeleteRepositoryGroup } from './delete-repository-group/delete-repository-group-dialog'
import { ThankYou } from './thank-you'
import {
  getUserContributions,
  hasUserAlreadyBeenCheckedOrThanked,
  updateLastThankYou,
} from '../lib/thank-you'
import { ReleaseNote } from '../models/release-notes'
import { CommitMessageDialog } from './commit-message/commit-message-dialog'
import { buildAutocompletionProviders } from './autocompletion'
import { DragType, DropTargetSelector } from '../models/drag-drop'
import { dragAndDropManager } from '../lib/drag-and-drop-manager'
import { MultiCommitOperation } from './multi-commit-operation/multi-commit-operation'
import { WarnLocalChangesBeforeUndo } from './undo/warn-local-changes-before-undo'
import { WarnUndoPushedCommit } from './undo/warn-undo-pushed-commit'
import { WarningBeforeReset } from './reset/warning-before-reset'
import { WarnResetToPushedCommit } from './reset/warn-reset-to-pushed-commit'
import { InvalidatedToken } from './invalidated-token/invalidated-token'
import { MultiCommitOperationKind } from '../models/multi-commit-operation'
import { AddSSHHost } from './ssh/add-ssh-host'
import { SSHKeyPassphrase } from './ssh/ssh-key-passphrase'
import { getMultiCommitOperationChooseBranchStep } from '../lib/multi-commit-operation'
import { ConfirmForcePush } from './rebase/confirm-force-push'
import { PullRequestChecksFailed } from './notifications/pull-request-checks-failed'
import { CICheckRunRerunDialog } from './check-runs/ci-check-run-rerun-dialog'
import { WarnForcePushDialog } from './multi-commit-operation/dialog/warn-force-push-dialog'
import { clamp } from '../lib/clamp'
import { generateRepositoryListContextMenu } from './repositories-list/repository-list-item-context-menu'
import * as ipcRenderer from '../lib/ipc-renderer'
import { DiscardChangesRetryDialog } from './discard-changes/discard-changes-retry-dialog'
import { PullRequestReview } from './notifications/pull-request-review'
import { getRepositoryType } from '../lib/git'
import { getCommitsBetweenCommits } from '../lib/git'
import { SSHUserPassword } from './ssh/ssh-user-password'
import { showContextualMenu } from '../lib/menu-item'
import { UnreachableCommitsDialog } from './history/unreachable-commits-dialog'
import { OpenPullRequestDialog } from './open-pull-request/open-pull-request-dialog'
import { sendNonFatalException } from '../lib/helpers/non-fatal-exception'
import { ICustomIntegration } from '../lib/custom-integration'
import { DialogStackContext } from './dialog'
import { TestNotifications } from './test-notifications/test-notifications'
import { NotificationsDebugStore } from '../lib/stores/notifications-debug-store'
import { PullRequestComment } from './notifications/pull-request-comment'
import { UnknownAuthors } from './unknown-authors/unknown-authors-dialog'
import { UnsupportedOSBannerDismissedAtKey } from './banners/os-version-no-longer-supported-banner'
import { offsetFromNow } from '../lib/offset-from'
import { getNumber } from '../lib/local-storage'
import { IconPreviewDialog } from './octicons/icon-preview-dialog'
import { isCertificateErrorSuppressedFor } from '../lib/suppress-certificate-error'
import { webUtils } from 'electron'
import { showTestUI } from './lib/test-ui-components/test-ui-components'
import { ConfirmCommitFilteredChanges } from './changes/confirm-commit-filtered-changes-dialog'
import { TestCLIActionDialog } from './cli-action/test-cli-action-dialog'
import { TestCopilotSnapshotCardDialog } from './preferences/test-copilot-snapshot-card-dialog'
import { TestTokenExpirationDialog } from './preferences/test-token-expiration-dialog'
import {
  getCopilotAccountCacheKey,
  type CopilotFeature,
} from '../lib/stores/copilot-store'
import {
  ISecretScanResult,
  PushProtectionErrorDialog,
} from './secret-scanning/push-protection-error-dialog'
import { GenerateCommitMessageOverrideWarning } from './generate-commit-message/generate-commit-message-override-warning'
import { CopilotDisclaimer } from './copilot/copilot-disclaimer'
import { CopilotConflictResolutionAlwaysNudge } from './multi-commit-operation/dialog/copilot-conflict-resolution-always-nudge'
import { IAPICreatePushProtectionBypassResponse } from '../lib/api'
import {
  BypassPushProtectionDialog,
  BypassReason,
  BypassReasonType,
} from './secret-scanning/bypass-push-protection-dialog'
import { HookFailed } from './hook-failed/hook-failed'
import { CommitProgress } from './commit-progress/commit-progress'
import { AddWorktreeDialog } from './worktrees/add-worktree-dialog'
import { RenameWorktreeDialog } from './worktrees/rename-worktree-dialog'
import { DeleteWorktreeDialog } from './worktrees/delete-worktree-dialog'
import { DeleteWorktreeFailedDialog } from './worktrees/delete-worktree-failed-dialog'
import { PullBranchDeletedDialog } from './pull-branch-deleted/pull-branch-deleted-dialog'
import { ManageRemotesDialog } from './manage-remotes/manage-remotes-dialog'
import { AddRemoteDialog } from './manage-remotes/add-remote-dialog'
import { PushToRemoteDialog } from './push-to-remote/push-to-remote-dialog'
import {
  getEditorOverrideLabel,
  SystemDefaultProgramLabel,
} from '../models/editor-override'
import { IDeleteWorktreeOptions, WorktreeEntry } from '../models/worktree'
import { shouldShowWorktreeDropdown } from '../lib/worktree-dropdown'
import { isAssistedCommitRepositoryLocked } from '../models/assisted-commit-run'
import { isRepositoryAffectedByAssistedCommit } from '../lib/git/repository-operation'
import {
  IWorkspacePane,
  MaxPanes,
  PaneId,
  TabId,
} from '../lib/workspace/workspace-state'
import { PaneHeaderCompactWidthPx } from '../lib/workspace/pane-layout'
import {
  IWindowWorkspaceSummary,
  buildWindowWorkspaceSummary,
  isSameWindowWorkspaceSummary,
} from '../lib/workspace/window-routing'
import {
  getWorkspaceMenuState,
  isSelectionMovable,
} from '../lib/workspace/workspace-menu-state'
import {
  canMoveTab,
  MoveTabResult,
  MoveTabTarget,
  moveTabFailureMessage,
  moveTargetForDrop,
  moveTargetLabels,
} from '../lib/workspace/tab-move'
import {
  activeTabId,
  cycleTabId,
  nextHiddenTabId,
  tabIdForShortcutIndex,
} from '../lib/workspace/workspace-selectors'
import { Workspace } from './workspace/workspace'
import { PaneArea } from './workspace/pane-area'
import { Pane } from './workspace/pane'
import { PaneHeader } from './workspace/pane-header'
import { pixelsToFractions } from './workspace/pane-resize'
import { TabDragMimeType } from './workspace/workspace-tab-strip'
import { workspaceShortcutFor } from './workspace/workspace-shortcuts'
import { canSplitNow, openRowInSplit } from './workspace/open-mode'
import {
  DividerMenuResize,
  buildDividerContextMenu,
  buildTabContextMenu,
  resizeForDividerMenu,
} from './workspace/workspace-context-menu'
import {
  IPaneRepositoryActions,
  bindPaneRepositoryActions,
  buildTabViews,
  isMultiPane,
  paneRepositoryViewProps,
  shouldShowTabStrip,
} from './workspace/workspace-view'
import { windowTitleFor } from './workspace/window-title'
import { foldoutToCloseOnPaneChange } from './workspace/pane-foldouts'
import { queryInActivePane } from './workspace/pane-activity'

const MinuteInMilliseconds = 1000 * 60
const HourInMilliseconds = MinuteInMilliseconds * 60

/**
 * Send usage stats every 4 hours
 */
const SendStatsInterval = 4 * HourInMilliseconds

interface IAppProps {
  readonly dispatcher: Dispatcher
  readonly repositoryStateManager: RepositoryStateCache
  readonly appStore: AppStore
  readonly issuesStore: IssuesStore
  readonly gitHubUserStore: GitHubUserStore
  readonly aheadBehindStore: AheadBehindStore
  readonly notificationsDebugStore: NotificationsDebugStore
  readonly startTime: number
}

export const dialogTransitionTimeout = {
  enter: 250,
  exit: 100,
}

export const bannerTransitionTimeout = { enter: 500, exit: 400 }

/**
 * The time to delay (in ms) from when we've loaded the initial state to showing
 * the window. This is try to give Chromium enough time to flush our latest DOM
 * changes. See https://github.com/desktop/desktop/issues/1398.
 */
const ReadyDelay = 100
export class App extends React.Component<IAppProps, IAppState> {
  private loading = true

  /**
   * Used on non-macOS platforms to support the Alt key behavior for
   * the custom application menu. See the event handlers for window
   * keyup and keydown.
   */
  private lastKeyPressed: string | null = null

  private updateIntervalHandle?: number

  /**
   * The workspace summary last sent to the main process, or null before the
   * first one (so that the first is always sent).
   */
  private lastSentWorkspaceSummary: IWindowWorkspaceSummary | null = null

  private lastRenderedWorkspace: IAppState['workspace'] | null = null

  private repositoryViewRef = React.createRef<RepositoryView>()

  /** The callbacks of each pane's view, bound to its repository (stable per repository). */
  private readonly paneRepositoryActions = new WeakMap<
    Repository,
    IPaneRepositoryActions
  >()

  /** A tab's menu is being prepared or shown: no second menu opens meanwhile. */
  private isTabMenuOpen = false

  /** The tabs whose move to another window has not been answered yet. */
  private readonly movingTabIds = new Set<TabId>()

  /**
   * Gets a value indicating whether or not we're currently showing a
   * modal dialog such as the preferences, or an error dialog.
   */
  private get isShowingModal() {
    return this.state.currentPopup !== null
  }

  /**
   * Returns a memoized instance of onPopupDismissed() bound to the
   * passed popupType, so it can be used in render() without creating
   * multiple instances when the component gets re-rendered.
   */
  private getOnPopupDismissedFn = memoizeOne((popupId: number) => {
    return () => this.onPopupDismissed(popupId)
  })

  // AppStore creates a fresh repositories array on each emission. Reuse the
  // view across panes in that emission while the repository status map mutates.
  private readonly buildWorkspaceTabViews = memoizeOne(buildTabViews)

  private getLocalRepositories = memoizeOne(
    (repositories: ReadonlyArray<Repository | CloningRepository>) =>
      repositories.filter((r): r is Repository => r instanceof Repository)
  )

  public constructor(props: IAppProps) {
    super(props)

    props.dispatcher.loadInitialState().then(() => {
      this.loading = false
      this.forceUpdate()

      requestIdleCallback(
        () => {
          const now = performance.now()
          sendReady(now - props.startTime)

          requestIdleCallback(() => {
            this.performDeferredLaunchActions()
          })
        },
        { timeout: ReadyDelay }
      )
    })

    this.state = props.appStore.getState()
    props.appStore.onDidUpdate(state => {
      this.setState(state)
    })

    props.appStore.onDidError(error => {
      props.dispatcher.postError(error)
    })

    ipcRenderer.on('menu-event', (_, name) => this.onMenuEvent(name))

    ipcRenderer.on('launch-timing-stats', (_, stats) => {
      console.info(`App ready time: ${stats.mainReadyTime}ms`)
      console.info(`Load time: ${stats.loadTime}ms`)
      console.info(`Renderer ready time: ${stats.rendererReadyTime}ms`)

      this.props.dispatcher.recordLaunchStats(stats)
    })

    ipcRenderer.on('certificate-error', (_, certificate, error, url) => {
      if (isCertificateErrorSuppressedFor(url)) {
        return
      }

      this.props.dispatcher.showPopup({
        type: PopupType.UntrustedCertificate,
        certificate,
        url,
      })
    })

    dragAndDropManager.onDragEnded(this.onDragEnd)
  }

  public componentWillUnmount() {
    window.clearInterval(this.updateIntervalHandle)

    if (__DARWIN__) {
      window.removeEventListener('keydown', this.onMacOSWindowKeyDown)
    }

    window.removeEventListener('keydown', this.onWorkspaceKeyDown, true)
  }

  private async performDeferredLaunchActions() {
    // Loading emoji is super important but maybe less important that loading
    // the app. So defer it until we have some breathing space.
    this.props.appStore.loadEmoji()

    this.props.dispatcher.reportStats()
    setInterval(() => this.props.dispatcher.reportStats(), SendStatsInterval)

    this.props.dispatcher.installGlobalLFSFilters(false)

    log.info(`launching: ${getVersion()} (${getOS()})`)
    log.info(`execPath: '${process.execPath}'`)

    // The launch prompts below are for the first window of a launch only:
    // every other window would show them again.
    if (!this.state.isLaunchWindow) {
      return
    }

    // Only show the popup in beta/production releases and mac machines
    if (
      __DEV__ === false &&
      this.state.askToMoveToApplicationsFolderSetting &&
      __DARWIN__ &&
      (await isInApplicationFolder()) === false
    ) {
      this.showPopup({ type: PopupType.MoveToApplicationsFolder })
    }

    this.setOnOpenBanner()
  }

  /**
   * This method sets the app banner on opening the app. The last banner set in
   * this method will be the one shown as only one banner is shown at a time.
   * The only exception is the update available banner is always
   * prioritized over other banners.
   *
   * Priority:
   * 1. OS Not Supported by Electron
   * 2. Accessibility Settings Banner
   * 3. Thank you banner
   */
  private setOnOpenBanner() {
    if (isOSNoLongerSupportedByElectron()) {
      const dismissedAt = getNumber(UnsupportedOSBannerDismissedAtKey, 0)

      // Remind the user that they're running an unsupported OS every 90 days
      if (dismissedAt < offsetFromNow(-90, 'days')) {
        this.setBanner({ type: BannerType.OSVersionNoLongerSupported })
        return
      }
    }

    this.checkIfThankYouIsInOrder()
  }

  private onMenuEvent(name: MenuEvent): any {
    // Don't react to menu events when an error dialog is shown.
    if (name !== 'test-app-error' && this.state.errorCount > 1) {
      return
    }

    switch (name) {
      case 'open-new-window':
        return this.openRepositoryInNewWindow(this.getRepository())
      case 'push':
        return this.push()
      case 'force-push':
        return this.push({ forceWithLease: true })
      case 'pull':
        return this.pull()
      case 'fetch':
        return this.fetch()
      case 'show-changes':
        return this.showChanges(true)
      case 'show-history':
        return this.showHistory(true)
      case 'show-compare':
        return this.showCompare(true)
      case 'choose-repository':
        return this.chooseRepository()
      case 'add-local-repository':
        return this.showAddLocalRepo()
      case 'create-branch':
        return this.showCreateBranch()
      case 'show-branches':
        return this.showBranches()
      case 'show-worktrees':
        return this.showWorktrees()
      case 'create-worktree':
        return this.showCreateWorktree()
      case 'remove-repository':
        return this.removeRepository(this.getRepository())
      case 'create-repository':
        return this.showCreateRepository()
      case 'rename-branch':
        return this.renameBranch()
      case 'delete-branch':
        return this.deleteBranch()
      case 'discard-all-changes':
        return this.discardAllChanges(false)
      case 'permanently-discard-all-changes':
        return this.discardAllChanges(true)
      case 'stash-all-changes':
        return this.stashAllChanges()
      case 'show-preferences':
        return this.props.dispatcher.showPopup({ type: PopupType.Preferences })
      case 'show-repository-preferences':
        return this.showRepositoryPreferences()
      case 'open-working-directory':
        return this.openCurrentRepositoryWorkingDirectory()
      case 'update-branch-with-contribution-target-branch':
        this.props.dispatcher.incrementMetric(
          'updateFromDefaultBranchMenuCount'
        )
        return this.updateBranchWithContributionTargetBranch()
      case 'compare-to-branch':
        return this.showCompare(true)
      case 'merge-branch':
        this.props.dispatcher.recordMenuInitiatedMerge()
        return this.mergeBranch()
      case 'squash-and-merge-branch':
        this.props.dispatcher.recordMenuInitiatedMerge(true)
        return this.mergeBranch(true)
      case 'rebase-branch':
        this.props.dispatcher.incrementMetric('rebaseCurrentBranchMenuCount')
        return this.showRebaseDialog()
      case 'show-repository-settings':
        return this.showRepositorySettings()
      case 'manage-remotes':
        return this.showManageRemotes()
      case 'view-repository-on-github':
        return this.viewRepositoryOnGitHub()
      case 'compare-on-github':
        return this.openBranchOnGitHub('compare')
      case 'branch-on-github':
        return this.openBranchOnGitHub('tree')
      case 'create-issue-in-repository-on-github':
        return this.openIssueCreationOnGitHub()
      case 'open-in-shell':
        return this.openCurrentRepositoryInShell()
      case 'clone-repository':
        return this.showCloneRepo()
      case 'show-about':
        return this.showAbout()
      case 'go-to-commit-message':
        return this.goToCommitMessage()
      case 'open-pull-request':
        return this.openPullRequest()
      case 'preview-pull-request':
        return this.startPullRequest()
      case 'install-darwin-cli':
        return this.props.dispatcher.installDarwinCLI()
      case 'open-external-editor':
        return this.openCurrentRepositoryInExternalEditor()
      case 'open-in-copilot-app':
        if (__LINUX__) {
          return
        }
        if (this.state.selectedState?.type === SelectionType.Repository) {
          return this.props.dispatcher.openInCopilotApp(
            this.state.selectedState.repository.path
          )
        }
        return
      case 'open-with-external-editor':
        return this.showOpenWithExternalEditor()
      case 'select-all':
        return this.selectAll()
      case 'show-stashed-changes':
        return this.showStashedChanges()
      case 'hide-stashed-changes':
        return this.hideStashedChanges()
      case 'find-text':
        return this.findText()
      case 'increase-active-resizable-width':
        return this.resizeActiveResizable('increase-active-resizable-width')
      case 'decrease-active-resizable-width':
        return this.resizeActiveResizable('decrease-active-resizable-width')
      case 'toggle-changes-filter':
        return this.toggleChangesFilterVisibility()
      case 'toggle-view-mode-switches':
        return this.props.dispatcher.toggleViewModeSwitchesVisibility()
      case 'close-tab':
        return this.closeActiveTab()
      case 'split-tab-right':
        return this.splitTabRight()
      case 'show-next-tab':
        return this.showAdjacentTab(1)
      case 'show-previous-tab':
        return this.showAdjacentTab(-1)
      case 'move-tab-to-new-window':
        return this.moveActiveTabToNewWindow()
      default:
        if (isTestMenuEvent(name)) {
          return showTestUI(
            name,
            this.getRepository(),
            this.props.dispatcher,
            this.state.emoji
          )
        }
        return assertNever(name, `Unknown menu event name: ${name}`)
    }
  }

  /** File > Close Tab (Cmd+W): with fewer than two tabs it closes the window. */
  private closeActiveTab() {
    const { workspace } = this.state
    if (workspace.tabs.length < 2) {
      closeWindow()
      return
    }

    const tabId = activeTabId(workspace)
    if (tabId !== null) {
      this.props.dispatcher.closeTab(tabId)
    }
  }

  /**
   * View > Split Tab Right (Cmd+\): the next tab that no pane shows, in a new
   * pane. The menu item may be stale (the window was resized after the last
   * menu update), so its rule, `splitFitsWindow` included, is checked again
   * with the current width; a stale item does nothing.
   */
  private splitTabRight() {
    const { workspace, selectedState } = this.state
    if (
      !getWorkspaceMenuState(
        workspace,
        window.innerWidth,
        isSelectionMovable(selectedState)
      ).splitTabRight
    ) {
      return
    }

    const tabId = nextHiddenTabId(workspace)
    if (tabId !== null) {
      this.props.dispatcher.splitTab(tabId)
    }
  }

  /**
   * Window > Move Tab to New Window: the active tab, as the tab's context menu
   * does. The menu item is enabled with two or more tabs and a movable
   * repository (`getWorkspaceMenuState`), but the item's state is the last
   * focused window's, and the event may reach another window (a click with no
   * focused window goes to the first one), so the rule is checked again here:
   * a window's only tab does not leave it for a new one, and neither the store
   * nor the main process refuse that. `moveTab` shows the error when the move
   * fails.
   */
  private moveActiveTabToNewWindow() {
    const { workspace, selectedState } = this.state
    if (
      !getWorkspaceMenuState(
        workspace,
        window.innerWidth,
        isSelectionMovable(selectedState)
      ).moveTabToNewWindow
    ) {
      return
    }

    const tabId = activeTabId(workspace)
    if (tabId !== null) {
      this.moveTab(tabId, { kind: 'new-window', at: null })
    }
  }

  /** View > Show Next Tab / Show Previous Tab, and Ctrl+(Shift+)Tab. */
  private showAdjacentTab(direction: 1 | -1) {
    const tabId = cycleTabId(this.state.workspace, direction)
    if (tabId !== null) {
      this.props.dispatcher.activateTab(tabId)
    }
  }

  /**
   * The workspace's own shortcuts (Ctrl+Tab and Cmd+Opt+digit). In the capture
   * phase, so that it runs before RepositoryView's Ctrl+Tab handler, which
   * returns when the event is default-prevented.
   */
  private onWorkspaceKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      this.isShowingModal ||
      this.state.currentFoldout !== null
    ) {
      return
    }

    const { workspace } = this.state
    const shortcut = workspaceShortcutFor(event, workspace.tabs.length)
    if (shortcut === null) {
      return
    }

    event.preventDefault()

    if (shortcut.kind === 'cycle') {
      this.showAdjacentTab(shortcut.direction)
    } else {
      const tabId = tabIdForShortcutIndex(workspace, shortcut.digit)
      if (tabId !== null) {
        this.props.dispatcher.activateTab(tabId)
      }
    }
  }

  /**
   * This method dispatches an action to update the changes filter visibility
   */
  private toggleChangesFilterVisibility() {
    this.props.dispatcher.toggleChangesFilterVisibility()
  }

  /**
   * Handler for the 'increase-active-resizable-width' and
   * 'decrease-active-resizable-width' menu event, dispatches a custom DOM event
   * originating from the element which currently has keyboard focus. Components
   * have a chance to intercept this event and implement their resize logic.
   */
  private resizeActiveResizable(
    menuId:
      | 'increase-active-resizable-width'
      | 'decrease-active-resizable-width'
  ) {
    document.activeElement?.dispatchEvent(
      new CustomEvent(menuId, {
        bubbles: true,
        cancelable: true,
      })
    )
  }

  /**
   * Handler for the 'select-all' menu event, dispatches
   * a custom DOM event originating from the element which
   * currently has keyboard focus. Components have a chance
   * to intercept this event and implement their own 'select
   * all' logic.
   */
  private selectAll() {
    const event = new CustomEvent('select-all', {
      bubbles: true,
      cancelable: true,
    })

    if (
      document.activeElement != null &&
      document.activeElement.dispatchEvent(event)
    ) {
      selectAllWindowContents()
    }
  }

  /**
   * Handler for the 'find-text' menu event, dispatches
   * a custom DOM event originating from the element which
   * currently has keyboard focus (or the document if no element
   * has focus). Components have a chance to intercept this
   * event and implement their own 'find-text' logic. One
   * example of this custom event is the text diff which
   * will trigger a search dialog when seeing this event.
   */
  private findText() {
    const event = new CustomEvent('find-text', {
      bubbles: true,
      cancelable: true,
    })

    if (document.activeElement != null) {
      document.activeElement.dispatchEvent(event)
    } else {
      document.dispatchEvent(event)
    }
  }

  private async goToCommitMessage() {
    await this.showChanges(false)
    this.props.dispatcher.setCommitMessageFocus(true)
  }

  private async updateBranchWithContributionTargetBranch() {
    const { selectedState } = this.state
    if (
      selectedState == null ||
      selectedState.type !== SelectionType.Repository
    ) {
      return
    }

    const { state, repository } = selectedState

    const contributionTargetDefaultBranch = findContributionTargetDefaultBranch(
      repository,
      state.branchesState
    )
    if (!contributionTargetDefaultBranch) {
      return
    }

    await this.props.dispatcher.fetch(repository, FetchType.UserInitiatedTask)

    if (getUpdateBranchStrategy(repository) === UpdateBranchStrategy.Rebase) {
      await this.rebaseOntoContributionTargetBranch(repository)
      return
    }

    this.props.dispatcher.initializeMergeOperation(
      repository,
      false,
      contributionTargetDefaultBranch
    )

    const { mergeStatus } = state.compareState
    this.props.dispatcher.mergeBranch(
      repository,
      contributionTargetDefaultBranch,
      mergeStatus
    )
  }

  private async rebaseOntoContributionTargetBranch(repository: Repository) {
    // Re-read the repo state after the fetch so the force-push warning and the
    // rebase progress reflect the just-fetched commits on the default branch.
    const state = this.props.repositoryStateManager.get(repository)

    const contributionTargetDefaultBranch = findContributionTargetDefaultBranch(
      repository,
      state.branchesState
    )
    if (contributionTargetDefaultBranch === null) {
      return
    }

    const { tip } = state.branchesState
    if (tip.kind !== TipState.Valid) {
      return
    }

    const commits = await getCommitsBetweenCommits(
      repository,
      contributionTargetDefaultBranch.tip.sha,
      tip.branch.tip.sha
    )

    if (commits === null) {
      return
    }

    await this.props.dispatcher.startRebase(
      repository,
      contributionTargetDefaultBranch,
      tip.branch,
      commits
    )
  }

  private mergeBranch(isSquash: boolean = false) {
    const selectedState = this.state.selectedState
    if (
      selectedState == null ||
      selectedState.type !== SelectionType.Repository
    ) {
      return
    }
    const { repository } = selectedState
    this.props.dispatcher.startMergeBranchOperation(repository, isSquash)
  }

  private openBranchOnGitHub(view: 'tree' | 'compare') {
    const htmlURL = this.getCurrentRepositoryGitHubURL()
    if (!htmlURL) {
      return
    }

    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    const branchTip = state.state.branchesState.tip
    if (
      branchTip.kind !== TipState.Valid ||
      !branchTip.branch.upstreamWithoutRemote
    ) {
      return
    }

    const urlEncodedBranchName = encodeURIComponent(
      branchTip.branch.upstreamWithoutRemote
    )

    const repoType = state.repository.gitHubRepository?.type ?? 'github'
    const baseBranch =
      state.repository.defaultBranch ??
      state.state.branchesState.defaultBranch?.nameWithoutRemote ??
      'main'
    const URLS = {
      github: {
        tree: `${htmlURL}/tree/${urlEncodedBranchName}`,
        compare: `${htmlURL}/compare/${urlEncodedBranchName}`,
      },
      bitbucket: {
        tree: `${htmlURL}/src/${urlEncodedBranchName}`,
        compare: `${htmlURL}/branches/compare/${urlEncodedBranchName}..`,
      },
      gitlab: {
        tree: `${htmlURL}/tree/${urlEncodedBranchName}`,
        compare: `${htmlURL}/compare/${baseBranch}...${urlEncodedBranchName}`,
      },
      forgejo: {
        tree: `${htmlURL}/src/branch/${urlEncodedBranchName}`,
        compare: `${htmlURL}/compare/${baseBranch}...${urlEncodedBranchName}`,
      },
      gitea: {
        tree: `${htmlURL}/src/branch/${urlEncodedBranchName}`,
        compare: `${htmlURL}/compare/${baseBranch}...${urlEncodedBranchName}`,
      },
    }

    this.props.dispatcher.openInBrowser(URLS[repoType][view])
  }

  private openCurrentRepositoryWorkingDirectory() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.showRepository(state.repository)
  }

  private renameBranch() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    const tip = state.state.branchesState.tip
    if (tip.kind === TipState.Valid) {
      this.props.dispatcher.showPopup({
        type: PopupType.RenameBranch,
        repository: state.repository,
        branch: tip.branch,
      })
    }
  }

  private deleteBranch() {
    const state = this.state.selectedState
    if (state === null || state.type !== SelectionType.Repository) {
      return
    }

    const tip = state.state.branchesState.tip

    if (tip.kind === TipState.Valid) {
      const currentPullRequest = state.state.branchesState.currentPullRequest
      if (currentPullRequest !== null) {
        this.props.dispatcher.showPopup({
          type: PopupType.DeletePullRequest,
          repository: state.repository,
          branch: tip.branch,
          pullRequest: currentPullRequest,
        })
      } else {
        const existsOnRemote = state.state.aheadBehind !== null

        this.props.dispatcher.showPopup({
          type: PopupType.DeleteBranch,
          repository: state.repository,
          branch: tip.branch,
          existsOnRemote: existsOnRemote,
        })
      }
    }
  }

  private discardAllChanges(permanentlyDiscard: boolean) {
    const state = this.state.selectedState

    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    const { workingDirectory } = state.state.changesState

    this.props.dispatcher.showPopup({
      type: PopupType.ConfirmDiscardChanges,
      repository: state.repository,
      files: workingDirectory.files,
      showDiscardChangesSetting: false,
      discardingAllChanges: true,
      permanentlyDelete: permanentlyDiscard,
    })
  }

  private stashAllChanges() {
    const repository = this.getRepository()

    if (repository !== null && repository instanceof Repository) {
      this.props.dispatcher.createStashForCurrentBranch(repository)
    }
  }

  private showAddLocalRepo = () => {
    return this.props.dispatcher.showPopup({ type: PopupType.AddRepository })
  }

  private showCreateRepository = () => {
    this.props.dispatcher.showPopup({
      type: PopupType.CreateRepository,
    })
  }

  private showCloneRepo = (cloneUrl?: string) => {
    let initialURL: string | null = null

    if (cloneUrl !== undefined) {
      this.props.dispatcher.changeCloneRepositoriesTab(
        CloneRepositoryTab.Generic
      )
      initialURL = cloneUrl
    }

    return this.props.dispatcher.showPopup({
      type: PopupType.CloneRepository,
      initialURL,
    })
  }

  private showCreateTutorialRepositoryPopup = () => {
    const account =
      this.state.accounts.find(isDotComAccount) ?? this.state.accounts.at(0)

    if (!account) {
      return
    }

    this.props.dispatcher.showPopup({
      type: PopupType.CreateTutorialRepository,
      account,
    })
  }

  private onResumeTutorialRepository = () => {
    const tutorialRepository = this.getSelectedTutorialRepository()
    if (!tutorialRepository) {
      return
    }

    this.props.dispatcher.resumeTutorial(tutorialRepository)
  }

  private getSelectedTutorialRepository() {
    const { selectedState } = this.state
    const selectedRepository =
      selectedState && selectedState.type === SelectionType.Repository
        ? selectedState.repository
        : null

    const isTutorialRepository =
      selectedRepository && selectedRepository.isTutorialRepository

    return isTutorialRepository ? selectedRepository : null
  }

  private showAbout() {
    this.props.dispatcher.showPopup({ type: PopupType.About })
  }

  private async showHistory(shouldFocusHistory: boolean) {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    await this.props.dispatcher.closeCurrentFoldout()

    await this.props.dispatcher.initializeCompare(state.repository, {
      kind: HistoryTabMode.History,
    })

    await this.props.dispatcher.changeRepositorySection(
      state.repository,
      RepositorySectionTab.History
    )

    this.props.dispatcher.setCommitSearchQuery(state.repository, '')

    if (shouldFocusHistory) {
      this.repositoryViewRef.current?.setFocusHistoryNeeded()
    }
  }

  private async showChanges(shouldFocusChanges: boolean) {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.closeCurrentFoldout()

    await this.props.dispatcher.changeRepositorySection(
      state.repository,
      RepositorySectionTab.Changes
    )

    if (shouldFocusChanges) {
      this.repositoryViewRef.current?.setFocusChangesNeeded()
    }
  }

  private async showCompare(shouldFocusCompare: boolean) {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.closeCurrentFoldout()

    await this.props.dispatcher.changeRepositorySection(
      state.repository,
      RepositorySectionTab.Compare
    )

    this.props.dispatcher.updateCompareForm(state.repository, {
      filterText: '',
      showBranchList: true,
    })

    if (shouldFocusCompare) {
      this.repositoryViewRef.current?.setFocusCompareNeeded()
    }
  }

  private chooseRepository() {
    if (
      this.state.currentFoldout &&
      this.state.currentFoldout.type === FoldoutType.Repository
    ) {
      return this.props.dispatcher.closeFoldout(FoldoutType.Repository)
    }

    return this.props.dispatcher.showFoldout({
      type: FoldoutType.Repository,
    })
  }

  private showBranches() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    if (
      this.state.currentFoldout &&
      this.state.currentFoldout.type === FoldoutType.Branch
    ) {
      return this.props.dispatcher.closeFoldout(FoldoutType.Branch)
    }

    return this.props.dispatcher.showFoldout({ type: FoldoutType.Branch })
  }

  private showWorktrees() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    if (
      this.state.currentFoldout &&
      this.state.currentFoldout.type === FoldoutType.Worktree
    ) {
      return this.props.dispatcher.closeFoldout(FoldoutType.Worktree)
    }

    return this.props.dispatcher.showFoldout({ type: FoldoutType.Worktree })
  }

  private showCreateWorktree() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.showPopup({
      type: PopupType.AddWorktree,
      repository: state.repository,
    })
  }

  private push(options?: { forceWithLease: boolean }) {
    const state = this.state.selectedState
    if (state?.type !== SelectionType.Repository) {
      return
    }

    if (options && options.forceWithLease) {
      this.props.dispatcher.confirmOrForcePush(state.repository)
    } else {
      this.props.dispatcher.push(state.repository)
    }
  }

  private async pull() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.pull(state.repository)
  }

  private async fetch() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.fetch(state.repository, FetchType.UserInitiatedTask)
  }

  private showStashedChanges() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.selectStashedFile(state.repository)
  }

  private hideStashedChanges() {
    const state = this.state.selectedState
    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.hideStashedChanges(state.repository)
  }

  public componentDidMount() {
    this.rememberRenderedWorkspace()
    document.ondragover = e => {
      // A workspace tab drag is the strip's and the split zone's: they accept
      // it where it can land. Accepting it everywhere here would let it drop
      // on a refused split zone, and its 'copy' would override their 'move'.
      if (e.dataTransfer?.types.includes(TabDragMimeType)) {
        return
      }

      if (e.dataTransfer != null) {
        if (this.isShowingModal) {
          e.dataTransfer.dropEffect = 'none'
        } else {
          e.dataTransfer.dropEffect = 'copy'
        }
      }

      e.preventDefault()
    }

    document.ondrop = e => {
      e.preventDefault()
    }

    document.body.ondrop = e => {
      if (this.isShowingModal) {
        return
      }
      if (e.dataTransfer != null) {
        const files = e.dataTransfer.files
        this.handleDragAndDrop(files)
      }
      e.preventDefault()
    }

    if (shouldRenderApplicationMenu()) {
      window.addEventListener('keydown', this.onWindowKeyDown)
      window.addEventListener('keyup', this.onWindowKeyUp)
    }

    if (__DARWIN__) {
      window.addEventListener('keydown', this.onMacOSWindowKeyDown)
    }

    window.addEventListener('keydown', this.onWorkspaceKeyDown, true)

    document.addEventListener('focus', this.onDocumentFocus, {
      capture: true,
    })

    this.updateWindowTitle()
    this.updateSelectedRepository()
    this.updateWorkspaceSummary()
  }

  public componentDidUpdate(prevProps: IAppProps, prevState: IAppState): void {
    if (this.getWindowTitle(prevState) !== this.getWindowTitle()) {
      this.updateWindowTitle()
    }

    if (
      this.getSelectedRepositoryPath(prevState) !==
      this.getSelectedRepositoryPath()
    ) {
      this.updateSelectedRepository()
    }

    this.updateWorkspaceSummary()
    this.rememberRenderedWorkspace()

    // A header foldout opened for the previous pane closes when another pane
    // takes the focus: it belongs to that pane's repository.
    const foldoutToClose = foldoutToCloseOnPaneChange(
      prevState.workspace.activePaneId,
      this.state.workspace.activePaneId,
      this.state.currentFoldout?.type ?? null
    )
    if (foldoutToClose !== null) {
      this.props.dispatcher.closeFoldout(foldoutToClose)
    }
  }

  private onDocumentFocus = (event: FocusEvent) => {
    this.props.dispatcher.appFocusedElementChanged()
  }

  private getWindowTitle(state: IAppState = this.state): string {
    // `selectedState` is the active pane's selection.
    return windowTitleFor(state.selectedState?.repository)
  }

  private updateWindowTitle() {
    setWindowTitle(this.getWindowTitle())
  }

  private getSelectedRepositoryPath(
    state: IAppState = this.state
  ): string | null {
    return state.selectedState?.repository.path ?? null
  }

  private updateSelectedRepository() {
    setWindowSelectedRepository(this.getSelectedRepositoryPath())
  }

  /**
   * Tells the main process which repositories this window has in its tabs and
   * the focused repository's name, when that changed since the last time. Runs
   * on every update, so it builds the summary (a few tabs) and compares by
   * value before it sends anything.
   */
  private updateWorkspaceSummary() {
    const summary = buildWindowWorkspaceSummary(
      this.state.workspace,
      this.state.repositories,
      this.state.selectedState?.repository ?? null
    )

    if (
      this.lastSentWorkspaceSummary !== null &&
      isSameWindowWorkspaceSummary(this.lastSentWorkspaceSummary, summary)
    ) {
      return
    }

    this.lastSentWorkspaceSummary = summary
    setWindowWorkspaceSummary(summary)
  }

  /**
   * Manages keyboard shortcuts specific to macOS.
   * - adds Shift+F10 to open the context menus (like on Windows so macOS
   *   keyboard users are not required to use VoiceOver to trigger context
   *   menus)
   */
  private onMacOSWindowKeyDown = (event: KeyboardEvent) => {
    // We do not want to override Shift+F10 behavior for the context menu on Windows.
    if (!__DARWIN__) {
      return
    }

    if (event.defaultPrevented) {
      return
    }

    if (event.shiftKey && event.key === 'F10') {
      document.activeElement?.dispatchEvent(
        new Event('contextmenu', {
          bubbles: true, // Required for React's event system
        })
      )
    }
  }

  /**
   * On Windows pressing the Alt key and holding it down should
   * highlight the application menu.
   *
   * This method in conjunction with the onWindowKeyUp sets the
   * appMenuToolbarHighlight state when the Alt key (and only the
   * Alt key) is pressed.
   */
  private onWindowKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) {
      return
    }

    if (this.isShowingModal) {
      return
    }

    if (shouldRenderApplicationMenu()) {
      if (event.key === 'Shift' && event.altKey) {
        this.props.dispatcher.setAccessKeyHighlightState(false)
      } else if (event.key === 'Alt') {
        if (event.shiftKey) {
          return
        }
        // Immediately close the menu if open and the user hits Alt. This is
        // a Windows convention.
        if (
          this.state.currentFoldout &&
          this.state.currentFoldout.type === FoldoutType.AppMenu
        ) {
          // Only close it the menu when the key is pressed if there's an open
          // menu. If there isn't we should close it when the key is released
          // instead and that's taken care of in the onWindowKeyUp function.
          if (this.state.appMenuState.length > 1) {
            this.props.dispatcher.setAppMenuState(menu => menu.withReset())
            this.props.dispatcher.closeFoldout(FoldoutType.AppMenu)
          }
        }

        this.props.dispatcher.setAccessKeyHighlightState(true)
      } else if (event.altKey && !event.ctrlKey && !event.metaKey) {
        if (this.state.appMenuState.length) {
          const candidates = this.state.appMenuState[0].items
          const menuItemForAccessKey = findItemByAccessKey(
            event.key,
            candidates
          )

          if (menuItemForAccessKey && itemIsSelectable(menuItemForAccessKey)) {
            if (menuItemForAccessKey.type === 'submenuItem') {
              this.props.dispatcher.setAppMenuState(menu =>
                menu
                  .withReset()
                  .withSelectedItem(menuItemForAccessKey)
                  .withOpenedMenu(menuItemForAccessKey, true)
              )

              this.props.dispatcher.showFoldout({
                type: FoldoutType.AppMenu,
                enableAccessKeyNavigation: true,
              })
            } else {
              this.props.dispatcher.executeMenuItem(menuItemForAccessKey)
            }

            event.preventDefault()
          }
        }
      } else if (!event.altKey) {
        this.props.dispatcher.setAccessKeyHighlightState(false)
      }
    }

    this.lastKeyPressed = event.key
  }

  /**
   * Open the application menu foldout when the Alt key is pressed.
   *
   * See onWindowKeyDown for more information.
   */
  private onWindowKeyUp = (event: KeyboardEvent) => {
    if (event.defaultPrevented) {
      return
    }

    if (shouldRenderApplicationMenu()) {
      if (event.key === 'Alt') {
        this.props.dispatcher.setAccessKeyHighlightState(false)

        if (this.lastKeyPressed === 'Alt') {
          if (
            this.state.currentFoldout &&
            this.state.currentFoldout.type === FoldoutType.AppMenu
          ) {
            this.props.dispatcher.setAppMenuState(menu => menu.withReset())
            this.props.dispatcher.closeFoldout(FoldoutType.AppMenu)
          } else {
            this.props.dispatcher.showFoldout({
              type: FoldoutType.AppMenu,
              enableAccessKeyNavigation: true,
            })
          }
        }
      }
    }
  }

  private async handleDragAndDrop(fileList: FileList) {
    const paths = Array.from(fileList, webUtils.getPathForFile)
    const { dispatcher } = this.props

    // If they're bulk adding repositories then just blindly try to add them.
    // But if they just dragged one, use the dialog so that they can initialize
    // it if needed.
    if (paths.length > 1) {
      const addedRepositories = await dispatcher.addRepositories(paths)

      if (addedRepositories.length > 0) {
        dispatcher.recordAddExistingRepository()
        await dispatcher.selectRepository(addedRepositories[0])
      }
    } else if (paths.length === 1) {
      // user may accidentally provide a folder within the repository
      // this ensures we use the repository root, if it is actually a repository
      // otherwise we consider it an untracked repository
      const path = await getRepositoryType(paths[0])
        .then(t =>
          t.kind === 'regular' ? t.topLevelWorkingDirectory : paths[0]
        )
        .catch(e => {
          log.error('Could not determine repository type', e)
          return paths[0]
        })

      const { repositories } = this.state
      const existingRepository = matchExistingRepository(repositories, path)

      if (existingRepository) {
        await dispatcher.selectRepository(existingRepository)
      } else {
        await this.showPopup({ type: PopupType.AddRepository, path })
      }
    }
  }

  private removeRepository = (
    repository: Repository | CloningRepository | null
  ) => {
    if (!repository) {
      return
    }

    if (repository instanceof CloningRepository || repository.missing) {
      this.props.dispatcher.removeRepository(repository, false)
      return
    }

    if (this.state.askForConfirmationOnRepositoryRemoval) {
      this.props.dispatcher.showPopup({
        type: PopupType.RemoveRepository,
        repository,
      })
    } else {
      this.props.dispatcher.removeRepository(repository, false)
    }
  }

  private onConfirmRepoRemoval = async (
    repository: Repository,
    deleteRepoFromDisk: boolean
  ) => {
    await this.props.dispatcher.removeRepository(repository, deleteRepoFromDisk)
  }

  private getRepository(): Repository | CloningRepository | null {
    const state = this.state.selectedState
    if (state == null) {
      return null
    }

    return state.repository
  }

  private showRebaseDialog() {
    const repository = this.getRepository()

    if (!repository || repository instanceof CloningRepository) {
      return
    }

    this.props.dispatcher.showRebaseDialog(repository)
  }

  private showRepositorySettings() {
    const repository = this.getRepository()

    if (!repository || repository instanceof CloningRepository) {
      return
    }
    this.props.dispatcher.showPopup({
      type: PopupType.RepositorySettings,
      repository,
    })
  }

  private showManageRemotes() {
    const repository = this.getRepository()

    if (!repository || repository instanceof CloningRepository) {
      return
    }
    this.props.dispatcher.showPopup({
      type: PopupType.ManageRemotes,
      repository,
    })
  }

  /**
   * Opens a browser to the issue creation page
   * of the current GitHub repository.
   */
  private openIssueCreationOnGitHub() {
    const repository = this.getRepository()
    // this will likely never be null since we disable the
    // issue creation menu item for non-GitHub repositories
    if (repository instanceof Repository) {
      this.props.dispatcher.openIssueCreationPage(repository)
    }
  }

  private viewRepositoryOnGitHub() {
    const repository = this.getRepository()

    this.viewOnGitHub(repository)
  }

  /** Returns the URL to the current repository if hosted on GitHub */
  private getCurrentRepositoryGitHubURL() {
    const repository = this.getRepository()

    if (
      !repository ||
      repository instanceof CloningRepository ||
      !repository.gitHubRepository
    ) {
      return null
    }

    return repository.gitHubRepository.htmlURL
  }

  private openCurrentRepositoryInShell = () => {
    const repository = this.getRepository()
    if (!repository) {
      return
    }

    this.openInShell(repository)
  }

  /**
   * Gets a label string for the currently selected external editor, or
   * `undefined` if the user has selected a custom editor.
   */
  private getExternalEditorLabel(repo: Repository | CloningRepository) {
    if (repo instanceof Repository && repo.customEditorOverride) {
      return getEditorOverrideLabel(repo.customEditorOverride)
    }
    return this.defaultExternalEditorLabel
  }

  private get defaultExternalEditorLabel() {
    if (this.state.useSystemDefaultProgram) {
      return SystemDefaultProgramLabel
    }
    return this.state.useCustomEditor
      ? undefined
      : this.state.selectedExternalEditor ?? undefined
  }

  private getConflictsEditorLabel(repo: Repository): string | null {
    const override = repo.customEditorOverride
    const settings = override ?? this.state

    if (settings.useSystemDefaultProgram) {
      return SystemDefaultProgramLabel
    }
    if (settings.useCustomEditor && settings.customEditor) {
      return __DARWIN__ ? 'External Editor' : 'external editor'
    }
    return override?.selectedExternalEditor ?? this.state.resolvedExternalEditor
  }

  private openCurrentRepositoryInExternalEditor() {
    const repository = this.getRepository()
    if (!repository) {
      return
    }

    this.openInExternalEditor(repository)
  }

  /**
   * Conditionally renders a menu bar. The menu bar is currently only rendered
   * on Windows.
   */
  private renderAppMenuBar() {
    // We do not render the app menu bar on macOS
    if (__DARWIN__) {
      return null
    }

    // Have we received an app menu from the main process yet?
    if (!this.state.appMenuState.length) {
      return null
    }

    // Don't render the menu bar during the welcome flow
    if (this.state.showWelcomeFlow) {
      return null
    }

    const currentFoldout = this.state.currentFoldout

    // AppMenuBar requires us to pass a strongly typed AppMenuFoldout state or
    // null if the AppMenu foldout is not currently active.
    const foldoutState =
      currentFoldout && currentFoldout.type === FoldoutType.AppMenu
        ? currentFoldout
        : null

    return (
      <AppMenuBar
        appMenu={this.state.appMenuState}
        dispatcher={this.props.dispatcher}
        highlightAppMenuAccessKeys={this.state.highlightAccessKeys}
        foldoutState={foldoutState}
        onLostFocus={this.onMenuBarLostFocus}
      />
    )
  }

  private onMenuBarLostFocus = () => {
    // Note: This event is emitted in an animation frame separate from
    // that of the AppStore. See onLostFocusWithin inside of the AppMenuBar
    // for more details. This means that it's possible that the current
    // app state in this component's state might be out of date so take
    // caution when considering app state in this method.
    this.props.dispatcher.closeFoldout(FoldoutType.AppMenu)
    this.props.dispatcher.setAppMenuState(menu => menu.withReset())
  }

  private renderTitlebar() {
    const inFullScreen = this.state.windowState === 'full-screen'

    const menuBarActive =
      this.state.currentFoldout &&
      this.state.currentFoldout.type === FoldoutType.AppMenu

    // We do not render the app menu bar on Linux when the user has selected
    // the "native" menu option
    if (__LINUX__ && this.state.titleBarStyle !== 'custom') {
      return null
    }

    // When we're in full-screen mode on Windows we only need to render
    // the title bar when the menu bar is active. On other platforms we
    // never render the title bar while in full-screen mode.
    if (inFullScreen) {
      if (__DARWIN__ || !menuBarActive) {
        return null
      }
    }

    const showAppIcon = !__DARWIN__ && !this.state.showWelcomeFlow
    const inWelcomeFlow = this.state.showWelcomeFlow
    const inNoRepositoriesView = this.inNoRepositoriesViewState()

    // The light title bar style should only be used while we're in
    // the welcome flow as well as the no-repositories blank slate
    // on macOS. The latter case has to do with the application menu
    // being part of the title bar on Windows. We need to render
    // the app menu in the no-repositories blank slate on Windows but
    // the menu doesn't support the light style at the moment so we're
    // forcing it to use the dark style.
    const titleBarStyle =
      inWelcomeFlow || (__DARWIN__ && inNoRepositoriesView) ? 'light' : 'dark'

    return (
      <TitleBar
        showAppIcon={showAppIcon}
        titleBarStyle={titleBarStyle}
        windowState={this.state.windowState}
        windowZoomFactor={this.state.windowZoomFactor}
      >
        {this.renderAppMenuBar()}
      </TitleBar>
    )
  }

  private onPopupDismissed = (popupId: number) => {
    // If the commit progress dialog is open and remains open until after the
    // commit is done the button that triggered the dialog will be gone so focus
    // will return to the document. Instead we'll manually move focus to the
    // commit button under those circumstances to ensure that keyboard users
    // are dropped off in a logical place after the dialog is dismissed.
    //
    // https://github.com/github/accessibility-audits/issues/15830
    if (this.state.currentPopup?.id === popupId) {
      if (
        this.state.currentPopup.type === PopupType.CommitProgress &&
        this.state.selectedState?.type === SelectionType.Repository
      ) {
        const repo = this.state.selectedState.repository
        const repoState = this.props.repositoryStateManager.get(repo)

        if (!repoState.isCommitting) {
          const dialog = document.getElementById('commit-progress-dialog')
          if (dialog && dialog instanceof HTMLDialogElement) {
            dialog.addEventListener(
              'close',
              () => {
                // With 2+ panes every pane has a `#repository-sidebar`: the
                // active pane's (the selection's) is the one that committed.
                const btn = queryInActivePane(
                  '#repository-sidebar button.commit-button'
                )

                if (btn && btn instanceof HTMLButtonElement) {
                  btn.focus()
                }
              },
              { once: true }
            )
          }
        }
      }
    }

    return this.props.dispatcher.closePopupById(popupId)
  }

  private onContinueWithUntrustedCertificate = (
    certificate: Electron.Certificate
  ) => {
    showCertificateTrustDialog(
      certificate,
      'Could not securely connect to the server, because its certificate is not trusted. Attackers might be trying to steal your information.\n\nTo connect unsafely, which may put your data at risk, you can “Always trust” the certificate and try again.'
    )
  }

  private allPopupContent(): JSX.Element | null {
    const { allPopups } = this.state

    if (allPopups.length === 0) {
      return null
    }

    return (
      <>
        {allPopups.map(popup => {
          const isTopMost = this.state.currentPopup?.id === popup.id
          return (
            <DialogStackContext.Provider key={popup.id} value={{ isTopMost }}>
              {this.popupContent(popup, isTopMost)}
            </DialogStackContext.Provider>
          )
        })}
      </>
    )
  }

  private getCopilotModelsForAccount(account: Account) {
    return (
      this.state.copilotModelsByAccount.get(
        getCopilotAccountCacheKey(account)
      ) ?? null
    )
  }

  private getCopilotQuotaSnapshotsForAccount(account: Account) {
    return (
      this.state.copilotQuotaSnapshotsByAccount.get(
        getCopilotAccountCacheKey(account)
      ) ?? null
    )
  }

  private getSelectedCopilotModelsForAccount(account: Account) {
    return (
      this.state.selectedCopilotModelsByAccount.get(
        getCopilotAccountCacheKey(account)
      ) ?? {}
    )
  }

  private onSelectedCopilotModelChanged = (
    account: Account,
    feature: CopilotFeature,
    model: string | null
  ) => {
    this.props.dispatcher.setSelectedCopilotModel(account, feature, model)
  }

  private onAlwaysUseCopilotForConflictResolutionChanged = (
    checked: boolean
  ) => {
    this.props.dispatcher.setAlwaysUseCopilotForConflictResolution(checked)
  }

  private onAddCopilotBYOKProvider = () => {
    this.props.dispatcher.showPopup({
      type: PopupType.EditCopilotBYOKProvider,
      provider: null,
    })
  }

  private onEditCopilotBYOKProvider = (provider: IBYOKProvider) => {
    this.props.dispatcher.showPopup({
      type: PopupType.EditCopilotBYOKProvider,
      provider,
    })
  }

  private onDeleteCopilotBYOKProvider = (provider: IBYOKProvider) => {
    this.props.dispatcher.showPopup({
      type: PopupType.ConfirmDeleteCopilotBYOKProvider,
      provider,
    })
  }

  private onConfigureCopilotCustomProviders = () => {
    this.props.dispatcher.showPopup({
      type: PopupType.CopilotCustomProviders,
    })
  }

  private popupContent(popup: Popup, isTopMost: boolean): JSX.Element | null {
    if (popup.id === undefined) {
      // Should not be possible... but if it does we want to know about it.
      sendNonFatalException(
        'PopupNoId',
        new Error(
          `Attempted to open a popup of type '${popup.type}' without an Id`
        )
      )
      return null
    }

    const onPopupDismissedFn = this.getOnPopupDismissedFn(popup.id)

    switch (popup.type) {
      case PopupType.RenameBranch:
        return (
          <RenameBranch
            key="rename-branch"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            branch={popup.branch}
            accounts={this.state.accounts}
            cachedRepoRulesets={this.state.cachedRepoRulesets}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.CantDeleteCurrentBranch:
        return (
          <CantDeleteCurrentBranch
            key="cant-delete-current-branch"
            branchToDelete={popup.branchToDelete}
            blockedByBranch={popup.blockedByBranch}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.CantDeleteMainBranch:
        return (
          <CantDeleteMainBranch
            key="cant-delete-main-branch"
            branchToDelete={popup.branchToDelete}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.CantDeleteCurrentBranchUncommittedChanges:
        return (
          <CantDeleteCurrentBranchUncommittedChanges
            key="cant-delete-current-branch-uncommitted-changes"
            branchToDelete={popup.branchToDelete}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.DeleteBranch:
        return (
          <DeleteBranch
            key="delete-branch"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            branch={popup.branch}
            existsOnRemote={popup.existsOnRemote}
            onDismissed={onPopupDismissedFn}
            onDeleted={this.onBranchDeleted}
          />
        )
      case PopupType.DeleteUnusedLocalBranches:
        return (
          <DeleteUnusedLocalBranches
            key="delete-unused-local-branches"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            branches={popup.branches}
            onDismissed={onPopupDismissedFn}
            onDeleted={this.onBranchDeleted}
          />
        )
      case PopupType.DeleteRemoteBranch:
        return (
          <DeleteRemoteBranch
            key="delete-remote-branch"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            branch={popup.branch}
            onDismissed={onPopupDismissedFn}
            onDeleted={this.onBranchDeleted}
          />
        )
      case PopupType.ConfirmDiscardChanges:
        const showSetting =
          popup.showDiscardChangesSetting === undefined
            ? true
            : popup.showDiscardChangesSetting
        const discardingAllChanges =
          popup.discardingAllChanges === undefined
            ? false
            : popup.discardingAllChanges
        const permanentlyDelete = popup.permanentlyDelete ?? false

        return (
          <DiscardChanges
            key="discard-changes"
            repository={popup.repository}
            dispatcher={this.props.dispatcher}
            files={popup.files}
            confirmDiscardChanges={
              this.state.askForConfirmationOnDiscardChanges
            }
            showDiscardChangesSetting={showSetting}
            discardingAllChanges={discardingAllChanges}
            permanentlyDelete={permanentlyDelete}
            onDismissed={onPopupDismissedFn}
            onConfirmDiscardChangesChanged={this.onConfirmDiscardChangesChanged}
          />
        )
      case PopupType.ConfirmDiscardSelection:
        return (
          <DiscardSelection
            key="discard-selection"
            repository={popup.repository}
            dispatcher={this.props.dispatcher}
            file={popup.file}
            diff={popup.diff}
            selection={popup.selection}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.Preferences:
        let repository = this.getRepository()

        if (repository instanceof CloningRepository) {
          repository = null
        }

        return (
          <Preferences
            key="preferences"
            commitIdentitySettings={this.state.commitIdentitySettings}
            initialSelectedTab={popup.initialSelectedTab}
            dispatcher={this.props.dispatcher}
            accounts={this.state.accounts}
            confirmRepositoryRemoval={
              this.state.askForConfirmationOnRepositoryRemoval
            }
            confirmDiscardChanges={
              this.state.askForConfirmationOnDiscardChanges
            }
            confirmDiscardChangesPermanently={
              this.state.askForConfirmationOnDiscardChangesPermanently
            }
            confirmDiscardStash={this.state.askForConfirmationOnDiscardStash}
            confirmCheckoutCommit={
              this.state.askForConfirmationOnCheckoutCommit
            }
            confirmForcePush={this.state.askForConfirmationOnForcePush}
            confirmUndoCommit={this.state.askForConfirmationOnUndoCommit}
            askForConfirmationOnCommitFilteredChanges={
              this.state.askForConfirmationOnCommitFilteredChanges
            }
            confirmCommitMessageOverride={
              this.state.askForConfirmationOnCommitMessageOverride
            }
            confirmWorktreeRemoval={
              this.state.askForConfirmationOnWorktreeRemoval
            }
            uncommittedChangesStrategy={this.state.uncommittedChangesStrategy}
            selectedExternalEditor={this.state.selectedExternalEditor}
            useWindowsOpenSSH={this.state.useWindowsOpenSSH}
            showCommitLengthWarning={this.state.showCommitLengthWarning}
            showCommitAuthorInfo={this.state.showCommitAuthorInfo}
            notificationsEnabled={this.state.notificationsEnabled}
            optOutOfUsageTracking={this.state.optOutOfUsageTracking}
            useExternalCredentialHelper={this.state.useExternalCredentialHelper}
            repository={repository}
            onDismissed={onPopupDismissedFn}
            selectedShell={this.state.selectedShell}
            selectedTheme={this.state.selectedTheme}
            selectedTabSize={this.state.selectedTabSize}
            showChangedFileCount={this.state.showChangedFileCount}
            recentRepositoriesCount={this.state.recentRepositoriesCount}
            selectedDiffFontSize={this.state.selectedDiffFontSize}
            selectedDiffFontFamily={this.state.selectedDiffFontFamily}
            useCustomEditor={this.state.useCustomEditor}
            useSystemDefaultProgram={this.state.useSystemDefaultProgram}
            customEditor={this.state.customEditor}
            useCustomShell={this.state.useCustomShell}
            customShell={this.state.customShell}
            copilotAppPath={this.state.copilotAppPath}
            branchPresetScript={this.state.branchPresetScript}
            titleBarStyle={this.state.titleBarStyle}
            showWorktrees={this.state.showWorktrees}
            showWorktreesInRepoList={this.state.showWorktreesInRepoList}
            showCompareTab={this.state.showCompareTab}
            showConventionalCommitBadges={
              this.state.showConventionalCommitBadges
            }
            repositoryIndicatorsEnabled={this.state.repositoryIndicatorsEnabled}
            hideWindowOnQuit={this.state.hideWindowOnQuit}
            onEditGlobalGitConfig={this.editGlobalGitConfig}
            underlineLinks={this.state.underlineLinks}
            showDiffCheckMarks={this.state.showDiffCheckMarks}
            alwaysShowWorktreeList={this.state.alwaysShowWorktreeList}
            showBranchNameInRepoList={this.state.showBranchNameInRepoList}
            branchSortOrder={this.state.branchSortOrder}
            copyPathNormalization={this.state.copyPathNormalization}
            selectedCopilotModelsByAccount={
              this.state.selectedCopilotModelsByAccount
            }
            copilotModelsByAccount={this.state.copilotModelsByAccount}
            copilotQuotaSnapshotsByAccount={
              this.state.copilotQuotaSnapshotsByAccount
            }
            byokProviders={this.state.byokProviders}
            alwaysUseCopilotForConflictResolution={
              this.state.alwaysUseCopilotForConflictResolution
            }
          />
        )
      case PopupType.CopilotUserSettings:
        return (
          <CopilotSettingsDialog
            key={`copilot-settings-${getCopilotAccountCacheKey(popup.account)}`}
            account={popup.account}
            selectedCopilotModels={this.getSelectedCopilotModelsForAccount(
              popup.account
            )}
            copilotModels={this.getCopilotModelsForAccount(popup.account)}
            copilotQuotaSnapshots={this.getCopilotQuotaSnapshotsForAccount(
              popup.account
            )}
            byokProviders={this.state.byokProviders}
            showBYOKSettings={true}
            alwaysUseCopilotForConflictResolution={
              this.state.alwaysUseCopilotForConflictResolution
            }
            onSelectedCopilotModelChanged={this.onSelectedCopilotModelChanged}
            onAlwaysUseCopilotForConflictResolutionChanged={
              this.onAlwaysUseCopilotForConflictResolutionChanged
            }
            onConfigureCustomProviders={this.onConfigureCopilotCustomProviders}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.CopilotCustomProviders:
        return (
          <CopilotCustomProvidersDialog
            key="copilot-custom-providers"
            providers={this.state.byokProviders}
            onAddProvider={this.onAddCopilotBYOKProvider}
            onEditProvider={this.onEditCopilotBYOKProvider}
            onDeleteProvider={this.onDeleteCopilotBYOKProvider}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.RepositoryAccount:
        return (
          <RepositoryAccountDialog
            key={`repository-account-${popup.repository.id}`}
            repository={popup.repository}
            accounts={popup.accounts ?? this.state.accounts}
            dispatcher={this.props.dispatcher}
            onComplete={popup.onComplete}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.ConfirmAccountSignOut:
        return (
          <ConfirmAccountSignOut
            key="confirm-account-sign-out"
            account={popup.account}
            repositoryCount={popup.repositoryCount}
            onComplete={popup.onComplete}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.ManageAccountRepositories:
        return (
          <ManageAccountRepositoriesDialog
            key="manage-account-repositories"
            account={popup.account}
            accounts={this.state.accounts}
            repositories={this.getLocalRepositories(this.state.repositories)}
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.RepositorySettings: {
        const repository = popup.repository
        const state = this.props.repositoryStateManager.get(repository)
        const repositoryAccount = getAccountForRepository(
          this.state.accounts,
          repository
        )

        return (
          <RepositorySettings
            key={`repository-settings-${repository.hash}`}
            commitIdentitySettings={this.state.commitIdentitySettings}
            initialSelectedTab={popup.initialSelectedTab}
            remote={state.remote}
            dispatcher={this.props.dispatcher}
            repository={repository}
            repositoryAccount={repositoryAccount}
            accounts={this.state.accounts}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.SignIn:
        return (
          <SignIn
            key="sign-in"
            signInState={this.state.signInState}
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.AddRepository:
        return (
          <AddExistingRepository
            key="add-existing-repository"
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            path={popup.path}
          />
        )
      case PopupType.CreateRepository:
        return (
          <CreateRepository
            key="create-repository"
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            initialPath={popup.path}
            isTopMost={isTopMost}
          />
        )
      case PopupType.CloneRepository:
        return (
          <CloneRepository
            key="clone-repository"
            accounts={this.state.accounts}
            initialURL={popup.initialURL}
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            selectedTab={this.state.selectedCloneRepositoryTab}
            onTabSelected={this.onCloneRepositoriesTabSelected}
            selectedAccount={this.state.selectedCloneAccount}
            apiRepositories={this.state.apiRepositories}
            onRefreshRepositories={this.onRefreshRepositories}
            isTopMost={isTopMost}
          />
        )
      case PopupType.CreateBranch: {
        const state = this.props.repositoryStateManager.get(popup.repository)
        const branchesState = state.branchesState
        const repository = popup.repository

        if (branchesState.tip.kind === TipState.Unknown) {
          onPopupDismissedFn()
          return null
        }

        let upstreamGhRepo: GitHubRepository | null = null
        let upstreamDefaultBranch: Branch | null = null

        if (isRepositoryWithGitHubRepository(repository)) {
          upstreamGhRepo = getNonForkGitHubRepository(repository)
          upstreamDefaultBranch = branchesState.upstreamDefaultBranch
        }

        return (
          <CreateBranch
            key="create-branch"
            tip={branchesState.tip}
            defaultBranch={branchesState.defaultBranch}
            upstreamDefaultBranch={upstreamDefaultBranch}
            allBranches={branchesState.allBranches}
            repository={repository}
            targetCommit={popup.targetCommit}
            baseBranch={popup.baseBranch}
            upstreamGitHubRepository={upstreamGhRepo}
            accounts={this.state.accounts}
            cachedRepoRulesets={this.state.cachedRepoRulesets}
            onBranchCreatedFromCommit={this.onBranchCreatedFromCommit}
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            initialName={popup.initialName || ''}
          />
        )
      }
      case PopupType.InstallGit:
        return (
          <InstallGit
            key="install-git"
            onDismissed={onPopupDismissedFn}
            onOpenShell={this.onOpenShellIgnoreWarning}
            path={popup.path}
          />
        )
      case PopupType.EditCopilotBYOKProvider:
        return (
          <EditCopilotBYOKProviderDialog
            key="edit-copilot-byok-provider"
            dispatcher={this.props.dispatcher}
            provider={popup.provider}
            onSave={this.onSaveCopilotBYOKProvider}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.EditCopilotBYOKModel:
        return (
          <EditCopilotBYOKModelDialog
            key="edit-copilot-byok-model"
            model={popup.model}
            otherModelIds={popup.otherModelIds}
            onSave={popup.onSave}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.ConfirmDeleteCopilotBYOKProvider:
        return (
          <ConfirmDeleteCopilotBYOKProviderDialog
            key="confirm-delete-copilot-byok-provider"
            provider={popup.provider}
            onConfirm={this.onConfirmDeleteCopilotBYOKProvider}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.About:
        const version = __DEV__ ? __SHA__.substring(0, 10) : getVersion()

        return (
          <About
            key="about"
            onDismissed={onPopupDismissedFn}
            applicationName={getName()}
            applicationVersion={version}
            applicationArchitecture={process.arch}
            onShowAcknowledgements={this.showAcknowledgements}
            onShowTermsAndConditions={this.showTermsAndConditions}
          />
        )
      case PopupType.PublishRepository:
        return (
          <Publish
            key="publish"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            accounts={this.state.accounts}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.UntrustedCertificate:
        return (
          <UntrustedCertificate
            key="untrusted-certificate"
            certificate={popup.certificate}
            url={popup.url}
            onDismissed={onPopupDismissedFn}
            onContinue={this.onContinueWithUntrustedCertificate}
          />
        )
      case PopupType.Acknowledgements:
        return (
          <Acknowledgements
            key="acknowledgements"
            onDismissed={onPopupDismissedFn}
            applicationVersion={getVersion()}
          />
        )
      case PopupType.RemoveRepository:
        return (
          <ConfirmRemoveRepository
            key="confirm-remove-repository"
            repository={popup.repository}
            onConfirmation={this.onConfirmRepoRemoval}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.TermsAndConditions:
        return (
          <TermsAndConditions
            key="terms-and-conditions"
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.PushBranchCommits:
        return (
          <PushBranchCommits
            key="push-branch-commits"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            branch={popup.branch}
            unPushedCommits={popup.unPushedCommits}
            onConfirm={this.openCreatePullRequestInBrowser}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.CLIInstalled:
        return (
          <CLIInstalled key="cli-installed" onDismissed={onPopupDismissedFn} />
        )
      case PopupType.GenericGitAuthentication:
        const onDismiss = () => {
          popup.onDismiss?.()
          onPopupDismissedFn()
        }

        return (
          <GenericGitAuthentication
            key="generic-git-authentication"
            remoteUrl={popup.remoteUrl}
            username={popup.username}
            // eslint-disable-next-line react/jsx-no-bind
            onDismiss={onDismiss}
            onSave={popup.onSubmit}
          />
        )
      case PopupType.ExternalEditorFailed:
        const openPreferences = popup.openPreferences
        const suggestDefaultEditor = popup.suggestDefaultEditor

        return (
          <EditorError
            key="editor-error"
            message={popup.message}
            onDismissed={onPopupDismissedFn}
            showPreferencesDialog={this.onShowIntegrationsPreferences}
            viewPreferences={openPreferences}
            suggestDefaultEditor={suggestDefaultEditor}
          />
        )
      case PopupType.OpenWithExternalEditor:
        return (
          <OpenWithExternalEditor
            onDismissed={onPopupDismissedFn}
            onOpenWithEditor={this.openRepositoryInSelectedEditor}
          />
        )
      case PopupType.CopilotAppNotFound:
        return (
          <CopilotAppNotFoundDialog
            key="copilot-app"
            onDismissed={onPopupDismissedFn}
            showPreferencesDialog={this.onShowIntegrationsPreferences}
          />
        )
      case PopupType.OpenShellFailed:
        return (
          <ShellError
            key="shell-error"
            message={popup.message}
            onDismissed={onPopupDismissedFn}
            showPreferencesDialog={this.onShowIntegrationsPreferences}
          />
        )
      case PopupType.InitializeLFS:
        return (
          <InitializeLFS
            key="initialize-lfs"
            repositories={popup.repositories}
            onDismissed={onPopupDismissedFn}
            onInitialize={this.initializeLFS}
          />
        )
      case PopupType.LFSAttributeMismatch:
        return (
          <AttributeMismatch
            key="lsf-attribute-mismatch"
            onDismissed={onPopupDismissedFn}
            onUpdateExistingFilters={this.updateExistingLFSFilters}
            onEditGlobalGitConfig={this.editGlobalGitConfig}
          />
        )
      case PopupType.UpstreamAlreadyExists:
        return (
          <UpstreamAlreadyExists
            key="upstream-already-exists"
            repository={popup.repository}
            existingRemote={popup.existingRemote}
            onDismissed={onPopupDismissedFn}
            onUpdate={this.onUpdateExistingUpstreamRemote}
            onIgnore={this.onIgnoreExistingUpstreamRemote}
          />
        )
      case PopupType.DeletePullRequest:
        return (
          <DeletePullRequest
            key="delete-pull-request"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            branch={popup.branch}
            onDismissed={onPopupDismissedFn}
            pullRequest={popup.pullRequest}
          />
        )
      case PopupType.OversizedFiles:
        return (
          <OversizedFiles
            key="oversized-files"
            oversizedFiles={popup.oversizedFiles}
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            context={popup.context}
            repository={popup.repository}
          />
        )
      case PopupType.CommitConflictsWarning:
        return (
          <CommitConflictsWarning
            key="commit-conflicts-warning"
            dispatcher={this.props.dispatcher}
            files={popup.files}
            repository={popup.repository}
            context={popup.context}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.PushNeedsPull:
        return (
          <PushNeedsPullWarning
            key="push-needs-pull"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.ConfirmForcePush: {
        const { askForConfirmationOnForcePush } = this.state

        return (
          <ConfirmForcePush
            key="confirm-force-push"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            upstreamBranch={popup.upstreamBranch}
            askForConfirmationOnForcePush={askForConfirmationOnForcePush}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.StashAndSwitchBranch: {
        const { repository, branchToCheckout } = popup
        const { branchesState } =
          this.props.repositoryStateManager.get(repository)
        const { tip } = branchesState

        if (tip.kind !== TipState.Valid) {
          return null
        }

        const currentBranch = tip.branch

        return (
          <StashAndSwitchBranch
            key="stash-and-switch-branch"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            currentBranch={currentBranch}
            branchToCheckout={branchToCheckout}
            onCheckedOut={popup.onCheckedOut}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.ConfirmDiscardStash: {
        const { repository, stash } = popup

        return (
          <ConfirmDiscardStashDialog
            key="confirm-discard-stash-dialog"
            dispatcher={this.props.dispatcher}
            askForConfirmationOnDiscardStash={
              this.state.askForConfirmationOnDiscardStash
            }
            repository={repository}
            stash={stash}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.RenameStash: {
        const { repository, stash } = popup

        return (
          <RenameStashDialog
            key="rename-stash-dialog"
            dispatcher={this.props.dispatcher}
            repository={repository}
            stash={stash}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.ConfirmCheckoutCommit: {
        const { repository, commit } = popup

        return (
          <ConfirmCheckoutCommitDialog
            key="confirm-checkout-commit-dialog"
            dispatcher={this.props.dispatcher}
            askForConfirmationOnCheckoutCommit={
              this.state.askForConfirmationOnDiscardStash
            }
            repository={repository}
            commit={commit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.ConfirmDeletePushedTag: {
        const { repository, tagName } = popup

        return (
          <ConfirmDeletePushedTagDialog
            key="confirm-delete-pushed-tag-dialog"
            dispatcher={this.props.dispatcher}
            repository={repository}
            tagName={tagName}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.CreateTutorialRepository: {
        return (
          <CreateTutorialRepositoryDialog
            key="create-tutorial-repository-dialog"
            account={popup.account}
            progress={popup.progress}
            onDismissed={onPopupDismissedFn}
            onCreateTutorialRepository={this.onCreateTutorialRepository}
          />
        )
      }
      case PopupType.ConfirmExitTutorial: {
        return (
          <ConfirmExitTutorial
            key="confirm-exit-tutorial"
            onDismissed={onPopupDismissedFn}
            onContinue={this.onExitTutorialToHomeScreen}
          />
        )
      }
      case PopupType.PushRejectedDueToMissingWorkflowScope:
        return (
          <WorkflowPushRejectedDialog
            onDismissed={onPopupDismissedFn}
            rejectedPath={popup.rejectedPath}
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
          />
        )
      case PopupType.SAMLReauthRequired:
        return (
          <SAMLReauthRequiredDialog
            onDismissed={onPopupDismissedFn}
            organizationName={popup.organizationName}
            endpoint={popup.endpoint}
            retryAction={popup.retryAction}
            dispatcher={this.props.dispatcher}
          />
        )
      case PopupType.CreateFork:
        return (
          <CreateForkDialog
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            account={popup.account}
          />
        )
      case PopupType.CreateTag: {
        return (
          <CreateTag
            key="create-tag"
            repository={popup.repository}
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            targetCommitSha={popup.targetCommitSha}
            initialName={popup.initialName}
            localTags={popup.localTags}
          />
        )
      }
      case PopupType.DeleteTag: {
        return (
          <DeleteTag
            key="delete-tag"
            repository={popup.repository}
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
            tagName={popup.tagName}
          />
        )
      }
      case PopupType.ChooseForkSettings: {
        return (
          <ChooseForkSettings
            repository={popup.repository}
            onDismissed={onPopupDismissedFn}
            dispatcher={this.props.dispatcher}
          />
        )
      }
      case PopupType.LocalChangesOverwritten:
        // Now that we support multiple stashes, lie to the dialog so that it always shows the "stash changes" option.
        const existingStash = null
        return (
          <LocalChangesOverwrittenDialog
            repository={popup.repository}
            dispatcher={this.props.dispatcher}
            hasExistingStash={existingStash !== null}
            retryAction={popup.retryAction}
            onDismissed={onPopupDismissedFn}
            files={popup.files}
          />
        )
      case PopupType.MoveToApplicationsFolder: {
        return (
          <MoveToApplicationsFolder
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.ChangeRepositoryAlias: {
        return (
          <ChangeRepositoryAlias
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.CreateRepositoryGroup: {
        return (
          <CreateRepositoryGroup
            dispatcher={this.props.dispatcher}
            repositories={popup.repositories}
            preselectedRepositoryIds={popup.preselectedRepositoryIds}
            editedGroupName={popup.editedGroupName}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.DeleteRepositoryGroup: {
        return (
          <DeleteRepositoryGroup
            dispatcher={this.props.dispatcher}
            groupName={popup.groupName}
            repositories={popup.repositories}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.SnoozeRepository: {
        return (
          <SnoozeRepository
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.SnoozedRepositories: {
        return (
          <SnoozedRepositoriesDialog
            dispatcher={this.props.dispatcher}
            repositories={this.state.repositories}
            snoozedRepositories={this.state.snoozedRepositories}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.ThankYou:
        return (
          <ThankYou
            key="thank-you"
            emoji={this.state.emoji}
            userContributions={popup.userContributions}
            friendlyName={popup.friendlyName}
            latestVersion={popup.latestVersion}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.CommitMessage:
        const repositoryState = this.props.repositoryStateManager.get(
          popup.repository
        )

        const { tip } = repositoryState.branchesState
        const currentBranchName: string | null =
          tip.kind === TipState.Valid ? tip.branch.name : null

        const hasWritePermissionForRepository =
          popup.repository.gitHubRepository === null ||
          hasWritePermission(popup.repository.gitHubRepository)

        const autocompletionProviders = buildAutocompletionProviders(
          popup.repository,
          this.props.dispatcher,
          this.state.emoji,
          this.props.issuesStore,
          this.props.gitHubUserStore,
          this.state.accounts
        )

        const repositoryAccount = getAccountForRepository(
          this.state.accounts,
          popup.repository
        )

        return (
          <CommitMessageDialog
            commitIdentityMode={this.state.commitIdentitySettings.mode}
            key="commit-message"
            autocompletionProviders={autocompletionProviders}
            branch={currentBranchName}
            coAuthors={popup.coAuthors}
            commitAuthor={repositoryState.commitAuthor}
            commitMessage={popup.commitMessage}
            commitSpellcheckEnabled={this.state.commitSpellcheckEnabled}
            showCommitLengthWarning={this.state.showCommitLengthWarning}
            dialogButtonText={popup.dialogButtonText}
            dialogTitle={popup.dialogTitle}
            dispatcher={this.props.dispatcher}
            prepopulateCommitSummary={popup.prepopulateCommitSummary}
            repository={popup.repository}
            showBranchProtected={
              repositoryState.changesState.currentBranchProtected
            }
            repoRulesInfo={repositoryState.changesState.currentRepoRulesInfo}
            aheadBehind={repositoryState.aheadBehind}
            showCoAuthoredBy={popup.showCoAuthoredBy}
            showNoWriteAccess={!hasWritePermissionForRepository}
            onDismissed={onPopupDismissedFn}
            onSubmitCommitMessage={popup.onSubmitCommitMessage}
            repositoryAccount={repositoryAccount}
            accounts={this.state.accounts}
            skipCommitHooks={repositoryState.skipCommitHooks}
            signOffCommits={repositoryState.signOffCommits}
            allowEmptyCommit={repositoryState.allowEmptyCommit}
            onUpdateCommitOptions={this.onUpdateCommitOptions}
          />
        )
      case PopupType.MultiCommitOperation: {
        const { emoji } = this.state

        // The popup's repository, not the focused one: with 2+ panes focus
        // can move to another pane while the operation runs.
        const { changesState, multiCommitOperationState } =
          this.props.repositoryStateManager.get(popup.repository)
        const { workingDirectory, conflictState } = changesState
        if (multiCommitOperationState === null) {
          log.warn(
            '[App] invalid state encountered - multi commit flow should not be active when step is null'
          )
          return null
        }

        const account = getAccountForCopilot(
          this.state.accounts,
          popup.repository
        )
        const selectedCopilotModels =
          account === undefined
            ? {}
            : this.getSelectedCopilotModelsForAccount(account)
        const copilotModels =
          account === undefined
            ? null
            : this.getCopilotModelsForAccount(account)

        return (
          <MultiCommitOperation
            key="multi-commit-operation"
            repository={popup.repository}
            dispatcher={this.props.dispatcher}
            state={multiCommitOperationState}
            conflictState={conflictState}
            emoji={emoji}
            workingDirectory={workingDirectory}
            askForConfirmationOnForcePush={
              this.state.askForConfirmationOnForcePush
            }
            branchSortOrder={this.state.branchSortOrder}
            accounts={this.state.accounts}
            cachedRepoRulesets={this.state.cachedRepoRulesets}
            shouldShowCopilotConflictResolutionCallOut={
              this.state.copilotConflictResolutionClickCount === 0
            }
            copilotConflictResolutionModel={getConflictResolutionModelDisplay(
              selectedCopilotModels['conflict-resolution'] ?? null,
              copilotModels,
              this.state.byokProviders
            )}
            conflictResolutionDisabled={
              selectedCopilotModels['conflict-resolution'] ===
              DisabledCopilotModel
            }
            openFileInExternalEditor={this.getOpenFileInExternalEditorHandler(
              popup.repository
            )}
            resolvedExternalEditor={this.getConflictsEditorLabel(
              popup.repository
            )}
            openRepositoryInShell={this.openCurrentRepositoryInShell}
            wrapDiffLines={this.state.wrapDiffLines}
          />
        )
      }
      case PopupType.WarnLocalChangesBeforeUndo: {
        const { repository, commit, isWorkingDirectoryClean } = popup
        return (
          <WarnLocalChangesBeforeUndo
            key="warn-local-changes-before-undo"
            dispatcher={this.props.dispatcher}
            repository={repository}
            commit={commit}
            isWorkingDirectoryClean={isWorkingDirectoryClean}
            confirmUndoCommit={this.state.askForConfirmationOnUndoCommit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.WarnUndoPushedCommit: {
        const { repository, commit } = popup
        return (
          <WarnUndoPushedCommit
            key="warn-undo-pushed-commit"
            dispatcher={this.props.dispatcher}
            repository={repository}
            commit={commit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.WarningBeforeReset: {
        const { repository, commit } = popup
        return (
          <WarningBeforeReset
            key="warning-before-reset"
            dispatcher={this.props.dispatcher}
            repository={repository}
            commit={commit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.WarnResetToPushedCommit: {
        const { repository, commit } = popup
        return (
          <WarnResetToPushedCommit
            key="warn-reset-to-pushed-commit"
            dispatcher={this.props.dispatcher}
            repository={repository}
            commit={commit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.InvalidatedToken: {
        return (
          <InvalidatedToken
            key="invalidated-token"
            dispatcher={this.props.dispatcher}
            account={popup.account}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.AddSSHHost: {
        return (
          <AddSSHHost
            key="add-ssh-host"
            host={popup.host}
            ip={popup.ip}
            keyType={popup.keyType}
            fingerprint={popup.fingerprint}
            onSubmit={popup.onSubmit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.SSHKeyPassphrase: {
        return (
          <SSHKeyPassphrase
            key="ssh-key-passphrase"
            keyPath={popup.keyPath}
            onSubmit={popup.onSubmit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.SSHUserPassword: {
        return (
          <SSHUserPassword
            key="ssh-user-password"
            username={popup.username}
            onSubmit={popup.onSubmit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.PullRequestChecksFailed: {
        return (
          <PullRequestChecksFailed
            key="pull-request-checks-failed"
            dispatcher={this.props.dispatcher}
            shouldChangeRepository={popup.shouldChangeRepository}
            repository={popup.repository}
            pullRequest={popup.pullRequest}
            checks={popup.checks}
            accounts={this.state.accounts}
            onSubmit={onPopupDismissedFn}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.CICheckRunRerun: {
        return (
          <CICheckRunRerunDialog
            key="rerun-check-runs"
            localRepository={popup.localRepository}
            checkRuns={popup.checkRuns}
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            prRef={popup.prRef}
            onDismissed={onPopupDismissedFn}
            failedOnly={popup.failedOnly}
          />
        )
      }
      case PopupType.WarnForcePush: {
        const { askForConfirmationOnForcePush } = this.state
        return (
          <WarnForcePushDialog
            key="warn-force-push"
            dispatcher={this.props.dispatcher}
            operation={popup.operation}
            askForConfirmationOnForcePush={askForConfirmationOnForcePush}
            onBegin={this.getWarnForcePushDialogOnBegin(
              popup.onBegin,
              onPopupDismissedFn
            )}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.DiscardChangesRetry: {
        return (
          <DiscardChangesRetryDialog
            key="discard-changes-retry"
            dispatcher={this.props.dispatcher}
            retryAction={popup.retryAction}
            onDismissed={onPopupDismissedFn}
            onConfirmDiscardChangesChanged={
              this.onConfirmDiscardChangesPermanentlyChanged
            }
          />
        )
      }
      case PopupType.PullRequestReview: {
        return (
          <PullRequestReview
            key="pull-request-review"
            dispatcher={this.props.dispatcher}
            shouldCheckoutBranch={popup.shouldCheckoutBranch}
            shouldChangeRepository={popup.shouldChangeRepository}
            repository={popup.repository}
            pullRequest={popup.pullRequest}
            review={popup.review}
            emoji={this.state.emoji}
            onSubmit={onPopupDismissedFn}
            onDismissed={onPopupDismissedFn}
            underlineLinks={this.state.underlineLinks}
            accounts={this.state.accounts}
          />
        )
      }
      case PopupType.UnreachableCommits: {
        const { emoji } = this.state
        const {
          commitLookup,
          commitSelection: { shas, shasInDiff },
        } = this.props.repositoryStateManager.get(popup.repository)

        return (
          <UnreachableCommitsDialog
            dispatcher={this.props.dispatcher}
            selectedShas={shas}
            shasInDiff={shasInDiff}
            commitLookup={commitLookup}
            selectedTab={popup.selectedTab}
            emoji={emoji}
            onDismissed={onPopupDismissedFn}
            accounts={this.state.accounts}
            preferAbsoluteDates={this.state.preferAbsoluteDates}
          />
        )
      }
      case PopupType.StartPullRequest: {
        // Intentionally chose to get the current pull request state  on
        // rerender because state variables such as file selection change
        // via the dispatcher.
        const pullRequestState = this.getPullRequestState(popup.repository)
        if (pullRequestState === null) {
          // This shouldn't happen..
          sendNonFatalException(
            'FailedToStartPullRequest',
            new Error(
              'Failed to start pull request because pull request state was null'
            )
          )
          return null
        }

        const { pullRequestFilesListWidth, hideWhitespaceInPullRequestDiff } =
          this.state

        const {
          prBaseBranches,
          currentBranch,
          defaultBranch,
          imageDiffType,
          externalEditorLabel,
          nonLocalCommitSHA,
          prRecentBaseBranches,
          repository,
          showSideBySideDiff,
          currentBranchHasPullRequest,
        } = popup

        return (
          <OpenPullRequestDialog
            key="open-pull-request"
            prBaseBranches={prBaseBranches}
            currentBranch={currentBranch}
            defaultBranch={defaultBranch}
            dispatcher={this.props.dispatcher}
            fileListWidth={pullRequestFilesListWidth}
            hideWhitespaceInDiff={hideWhitespaceInPullRequestDiff}
            imageDiffType={imageDiffType}
            nonLocalCommitSHA={nonLocalCommitSHA}
            pullRequestState={pullRequestState}
            prRecentBaseBranches={prRecentBaseBranches}
            repository={repository}
            externalEditorLabel={externalEditorLabel}
            showDiffMinimap={this.state.showDiffMinimap}
            wrapDiffLines={this.state.wrapDiffLines}
            showSideBySideDiff={showSideBySideDiff}
            currentBranchHasPullRequest={currentBranchHasPullRequest}
            branchSortOrder={this.state.branchSortOrder}
            onDismissed={onPopupDismissedFn}
            onOpenInExternalEditor={
              this.getPaneRepositoryActions(repository).onOpenInExternalEditor
            }
          />
        )
      }
      case PopupType.Error: {
        return (
          <AppError
            error={popup.error}
            showCauses={popup.showCauses}
            onDismissed={onPopupDismissedFn}
            onShowPopup={this.showPopup}
            onRetryAction={this.onRetryAction}
          />
        )
      }
      case PopupType.TestNotifications: {
        return (
          <TestNotifications
            key="test-notifications"
            dispatcher={this.props.dispatcher}
            notificationsDebugStore={this.props.notificationsDebugStore}
            repository={popup.repository}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.PullRequestComment: {
        return (
          <PullRequestComment
            key="pull-request-comment"
            dispatcher={this.props.dispatcher}
            shouldCheckoutBranch={popup.shouldCheckoutBranch}
            shouldChangeRepository={popup.shouldChangeRepository}
            repository={popup.repository}
            pullRequest={popup.pullRequest}
            comment={popup.comment}
            emoji={this.state.emoji}
            onSubmit={onPopupDismissedFn}
            onDismissed={onPopupDismissedFn}
            underlineLinks={this.state.underlineLinks}
            accounts={this.state.accounts}
          />
        )
      }
      case PopupType.UnknownAuthors: {
        return (
          <UnknownAuthors
            key="unknown-authors"
            authors={popup.authors}
            onCommit={popup.onCommit}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.TestIcons: {
        return (
          <IconPreviewDialog
            key="octicons-preview"
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.ConfirmRestart: {
        return <ConfirmRestart onDismissed={onPopupDismissedFn} />
      }
      case PopupType.ConfirmCommitFilteredChanges: {
        return (
          <ConfirmCommitFilteredChanges
            onCommitAnyway={popup.onCommitAnyway}
            onDismissed={onPopupDismissedFn}
            showFilesToBeCommitted={popup.showFilesToBeCommitted}
            setConfirmCommitFilteredChanges={
              this.setConfirmCommitFilteredChanges
            }
          />
        )
      }
      case PopupType.TestCLIAction:
        return (
          <TestCLIActionDialog
            key="test-cli-action"
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.TestCopilotSnapshotCard:
        return (
          <TestCopilotSnapshotCardDialog
            key="test-copilot-snapshot-card"
            accounts={this.state.accounts}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.TestTokenExpiration:
        return (
          <TestTokenExpirationDialog
            key="test-token-expiration"
            accounts={this.state.accounts}
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.PushProtectionError:
        return (
          <PushProtectionErrorDialog
            key="push-protection-error"
            secrets={popup.secrets}
            repository={popup.repository}
            onDelegatedBypassLinkClick={this.onSecretDelegatedBypassLinkClick}
            onRemediationInstructionsLinkClick={
              this.onSecretRemediationInstructionsLinkClick
            }
            bypassPushProtection={this.openBypassPushProtection}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.BypassPushProtection:
        return (
          <BypassPushProtectionDialog
            key="bypass-push-protection"
            secret={popup.secret}
            bypassPushProtection={popup.bypassPushProtection}
            onDismissed={this.onDismissBypassPushProtection(
              popup.id,
              popup.onDismissed
            )}
          />
        )
      case PopupType.GenerateCommitMessageOverrideWarning: {
        const account = getAccountForCopilot(
          this.state.accounts,
          popup.repository
        )

        return (
          <GenerateCommitMessageOverrideWarning
            key="generate-commit-message-override-warning"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            filesSelected={popup.filesSelected}
            showCopilotInstructionsTip={account !== undefined}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.GenerateCommitMessageDisclaimer: {
        const { repository, filesSelected } = popup
        const onAccepted = () => {
          this.props.dispatcher.updateCommitMessageGenerationDisclaimerLastSeen()
          this.props.dispatcher.generateCommitMessage(repository, filesSelected)
        }
        return (
          <CopilotDisclaimer
            key="generate-commit-message-disclaimer"
            // eslint-disable-next-line react/jsx-no-bind
            onAccepted={onAccepted}
            onDismissed={onPopupDismissedFn}
          >
            Review and edit the generated message carefully before use.
          </CopilotDisclaimer>
        )
      }
      case PopupType.AssistedCommitDisclaimer: {
        return (
          <CopilotDisclaimer
            key="assisted-commit-disclaimer"
            onAccepted={popup.onAccepted}
            onDismissed={onPopupDismissedFn}
          >
            Copilot will plan your selected changes, and GitHub Desktop will
            create one or more local commits with their generated messages.
            Copilot will not edit your files. You can cancel before local
            acceptance to undo commits created by this run. If Push after
            committing is enabled, all local commits are kept once pushing
            starts, even if the push fails.
          </CopilotDisclaimer>
        )
      }
      case PopupType.CopilotConflictResolutionDisclaimer: {
        const { repository } = popup
        const onAccepted = () => {
          this.props.dispatcher.updateCopilotConflictResolutionDisclaimerLastSeen()
          this.props.dispatcher.attemptCopilotConflictResolution(repository)
        }
        return (
          <CopilotDisclaimer
            key="copilot-conflict-resolution-disclaimer"
            // eslint-disable-next-line react/jsx-no-bind
            onAccepted={onAccepted}
            onDismissed={onPopupDismissedFn}
          >
            Review the suggested resolutions carefully before applying them to
            your files.
          </CopilotDisclaimer>
        )
      }
      case PopupType.CopilotConflictResolutionAlwaysNudge: {
        const { repository } = popup
        const onAlwaysUseCopilot = () => {
          this.props.dispatcher.setAlwaysUseCopilotForConflictResolution(true)
          this.props.dispatcher.closePopup(
            PopupType.CopilotConflictResolutionAlwaysNudge
          )
          this.props.dispatcher.attemptCopilotConflictResolution(repository)
        }
        const onDecline = () => {
          this.props.dispatcher.closePopup(
            PopupType.CopilotConflictResolutionAlwaysNudge
          )
          this.props.dispatcher.attemptCopilotConflictResolution(repository)
        }
        return (
          <CopilotConflictResolutionAlwaysNudge
            key="copilot-conflict-resolution-always-nudge"
            // eslint-disable-next-line react/jsx-no-bind
            onAlwaysUseCopilot={onAlwaysUseCopilot}
            // eslint-disable-next-line react/jsx-no-bind
            onDecline={onDecline}
            // eslint-disable-next-line react/jsx-no-bind
            onDismissed={onDecline}
          />
        )
      }
      case PopupType.HookFailed: {
        return (
          <HookFailed
            key="hook-failure-dialog"
            hookName={popup.hookName}
            terminalOutput={popup.terminalOutput}
            resolve={popup.resolve}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.CommitProgress: {
        return (
          <CommitProgress
            key="commit-progress-dialog"
            subscribeToCommitOutput={popup.subscribeToCommitOutput}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.AddWorktree: {
        const { allBranches } = this.props.repositoryStateManager.get(
          popup.repository
        ).branchesState
        return (
          <AddWorktreeDialog
            key="add-worktree"
            repository={popup.repository}
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
            initialBranchName={popup.initialBranchName}
            initialWorktreeName={popup.initialWorktreeName}
            allBranches={allBranches}
          />
        )
      }
      case PopupType.RenameWorktree: {
        return (
          <RenameWorktreeDialog
            key="rename-worktree"
            repository={popup.repository}
            worktreePath={popup.worktreePath}
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.DeleteWorktree: {
        return (
          <DeleteWorktreeDialog
            key="delete-worktree"
            repository={popup.repository}
            worktreePath={popup.worktreePath}
            options={popup.options}
            askForConfirmationOnWorktreeRemoval={
              this.state.askForConfirmationOnWorktreeRemoval
            }
            onDeleteWorktree={this.onDeleteWorkTree}
            onConfirmWorktreeRemovalChanged={
              this.onConfirmWorktreeRemovalChanged
            }
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.DeleteWorktreeFailed: {
        return (
          <DeleteWorktreeFailedDialog
            key="delete-worktree-failed"
            repository={popup.repository}
            worktreePath={popup.worktreePath}
            error={popup.error}
            originalWorktree={popup.originalWorktree}
            options={popup.options}
            onDeleteWorktree={this.onDeleteWorkTree}
            onSwitchToWorktree={this.onSwitchToWorktree}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      case PopupType.PullBranchDeleted:
        return (
          <PullBranchDeletedDialog
            key="pull-branch-deleted"
            dispatcher={this.props.dispatcher}
            repository={popup.repository}
            branchName={popup.branchName}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.ManageRemotes:
        return (
          <ManageRemotesDialog
            key="manage-remotes"
            repository={popup.repository}
            dispatcher={this.props.dispatcher}
            isTopMost={isTopMost}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.AddRemote:
        return (
          <AddRemoteDialog
            key="add-remote"
            repository={popup.repository}
            existingRemoteNames={popup.existingRemoteNames}
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      case PopupType.PushToRemote: {
        const { tip } = this.props.repositoryStateManager.get(
          popup.repository
        ).branchesState

        if (tip.kind !== TipState.Valid) {
          onPopupDismissedFn()
          return null
        }

        return (
          <PushToRemoteDialog
            key="push-to-remote"
            repository={popup.repository}
            remotes={popup.remotes}
            branch={tip.branch}
            dispatcher={this.props.dispatcher}
            onDismissed={onPopupDismissedFn}
          />
        )
      }
      default:
        return assertNever(popup, `Unknown popup type: ${popup}`)
    }
  }

  private onSwitchToWorktree = (
    repository: Repository,
    worktree: WorktreeEntry
  ) => {
    return this.props.dispatcher.switchWorktree(repository, worktree)
  }

  private onDeleteWorkTree = (
    repository: Repository,
    worktreePath: string,
    options?: IDeleteWorktreeOptions
  ) => {
    return this.props.dispatcher.deleteWorktree(
      repository,
      worktreePath,
      options
    )
  }

  private onConfirmWorktreeRemovalChanged = (value: boolean) => {
    this.props.dispatcher.setConfirmWorktreeRemovalSetting(value)
  }

  private onUpdateCommitOptions = (
    repository: Repository,
    options: Partial<CommitOptions>
  ) => {
    this.props.dispatcher.updateCommitOptions(repository, options)
  }

  private onSecretDelegatedBypassLinkClick = () => {
    this.props.dispatcher.incrementMetric(
      'secretsDetectedOnPushDelegatedBypassLinkClickedCount'
    )
  }

  private onSecretRemediationInstructionsLinkClick = () => {
    this.props.dispatcher.incrementMetric(
      'secretRemediationInstructionsLinkClickedCount'
    )
  }

  private onDismissBypassPushProtection = (
    popupId: number,
    popupDismiss: () => void
  ) => {
    return () => {
      popupDismiss()
      this.onPopupDismissed(popupId)
    }
  }

  private setConfirmCommitFilteredChanges = (value: boolean) => {
    this.props.dispatcher.setConfirmCommitFilteredChanges(value)
  }

  /** The pull request state of the popup's repository, not the focused one's. */
  private getPullRequestState(repository: Repository) {
    return this.props.repositoryStateManager.get(repository).pullRequestState
  }

  private openBypassPushProtection = (
    repository: Repository | null,
    secret: ISecretScanResult
  ) => {
    return new Promise<IAPICreatePushProtectionBypassResponse | null>(
      resolve => {
        this.props.dispatcher.showPopup({
          type: PopupType.BypassPushProtection,
          secret,
          bypassPushProtection: (
            secret: ISecretScanResult,
            reason: BypassReasonType
          ) => {
            this.bypassPushProtection(repository, secret, reason)
              .then(response => {
                this.recordSecretBypassStats(reason)
                resolve(response)
              })
              .catch(error => {
                resolve(null)
                this.props.dispatcher.postError(error)
              })
              .finally(() => {
                this.props.dispatcher.closePopup(PopupType.BypassPushProtection)
              })
          },
          onDismissed: () => {
            resolve(null)
          },
        })
      }
    )
  }

  private recordSecretBypassStats = (reason: BypassReasonType) => {
    this.props.dispatcher.incrementMetric('secretsDetectedOnPushBypassedCount')
    switch (reason) {
      case BypassReason.FalsePositive:
        this.props.dispatcher.incrementMetric(
          'secretsDetectedOnPushBypassedAsFalsePositiveCount'
        )
        break
      case BypassReason.UsedInTests:
        this.props.dispatcher.incrementMetric(
          'secretsDetectedOnPushBypassedAsUsedInTestCount'
        )
        break
      case BypassReason.WillFixLater:
        this.props.dispatcher.incrementMetric(
          'secretsDetectedOnPushBypassedAsWillFixLaterCount'
        )
        break
      default:
        return assertNever(reason, `Unknown Bypass reason: ${reason}`)
    }
  }

  private bypassPushProtection = (
    repository: Repository | null,
    secret: ISecretScanResult,
    reason: BypassReasonType
  ): Promise<IAPICreatePushProtectionBypassResponse | null> => {
    return this.props.dispatcher.createPushProtectionBypass(
      repository,
      reason,
      secret.id,
      secret.bypassURL
    )
  }

  private getWarnForcePushDialogOnBegin(
    onBegin: () => void,
    onPopupDismissedFn: () => void
  ) {
    return () => {
      onBegin()
      onPopupDismissedFn()
    }
  }

  private onExitTutorialToHomeScreen = () => {
    const tutorialRepository = this.getSelectedTutorialRepository()
    if (!tutorialRepository) {
      return false
    }

    this.props.dispatcher.pauseTutorial(tutorialRepository)
    return true
  }

  private onCreateTutorialRepository = (account: Account) => {
    this.props.dispatcher.createTutorialRepository(account)
  }

  private onUpdateExistingUpstreamRemote = (repository: Repository) => {
    this.props.dispatcher.updateExistingUpstreamRemote(repository)
  }

  private onIgnoreExistingUpstreamRemote = (repository: Repository) => {
    this.props.dispatcher.ignoreExistingUpstreamRemote(repository)
  }

  private updateExistingLFSFilters = () => {
    this.props.dispatcher.installGlobalLFSFilters(true)
  }

  private editGlobalGitConfig = () =>
    this.props.dispatcher.editGlobalGitConfig()

  private initializeLFS = (repositories: ReadonlyArray<Repository>) => {
    this.props.dispatcher.installLFSHooks(repositories)
  }

  private onCloneRepositoriesTabSelected = (tab: CloneRepositoryTab) => {
    this.props.dispatcher.changeCloneRepositoriesTab(tab)
  }

  private onRefreshRepositories = (account: Account) => {
    this.props.dispatcher.refreshApiRepositories(account)
  }

  private onShowIntegrationsPreferences = () => {
    this.props.dispatcher.showPopup({
      type: PopupType.Preferences,
      initialSelectedTab: PreferencesTab.Integrations,
    })
  }

  private showOpenWithExternalEditor = () => {
    this.props.dispatcher.showPopup({
      type: PopupType.OpenWithExternalEditor,
    })
  }

  private onBranchCreatedFromCommit = () => {
    const repositoryView = this.repositoryViewRef.current
    if (repositoryView !== null) {
      repositoryView.scrollCompareListToTop()
    }
  }

  private onOpenShellIgnoreWarning = (path: string) => {
    this.props.dispatcher.openShell(path, true)
  }

  private onSaveCopilotBYOKProvider = (
    provider: IBYOKProvider,
    secret: string | null | undefined
  ) => {
    if (this.state.byokProviders.some(p => p.id === provider.id)) {
      this.props.dispatcher.updateCopilotBYOKProvider(provider, secret)
    } else {
      this.props.dispatcher.addCopilotBYOKProvider(provider, secret ?? null)
    }
  }

  private onConfirmDeleteCopilotBYOKProvider = (provider: IBYOKProvider) => {
    this.props.dispatcher.deleteCopilotBYOKProvider(provider.id)
  }

  private showAcknowledgements = () => {
    this.props.dispatcher.showPopup({ type: PopupType.Acknowledgements })
  }

  private showTermsAndConditions = () => {
    this.props.dispatcher.showPopup({ type: PopupType.TermsAndConditions })
  }

  private renderPopups() {
    const popupContent = this.allPopupContent()

    return (
      <TransitionGroup>
        {popupContent && (
          <CSSTransition classNames="modal" timeout={dialogTransitionTimeout}>
            {popupContent}
          </CSSTransition>
        )}
      </TransitionGroup>
    )
  }

  private renderDragElement() {
    return <div id="dragElement">{this.renderCurrentDragElement()}</div>
  }

  /**
   * Render the current drag element based on it's type. Used in conjunction
   * with the `Draggable` component.
   */
  private renderCurrentDragElement(): JSX.Element | null {
    const { currentDragElement, emoji } = this.state
    if (currentDragElement === null) {
      return null
    }

    const { gitHubRepository, commit, selectedCommits } = currentDragElement
    switch (currentDragElement.type) {
      case DragType.Commit:
        return (
          <CommitDragElement
            gitHubRepository={gitHubRepository}
            commit={commit}
            selectedCommits={selectedCommits}
            emoji={emoji}
            accounts={this.state.accounts}
          />
        )
      default:
        return assertNever(
          currentDragElement.type,
          `Unknown drag element type: ${currentDragElement}`
        )
    }
  }

  private renderZoomInfo() {
    return <ZoomInfo windowZoomFactor={this.state.windowZoomFactor} />
  }

  private renderFullScreenInfo() {
    return <FullScreenInfo windowState={this.state.windowState} />
  }

  private onConfirmDiscardChangesChanged = (value: boolean) => {
    this.props.dispatcher.setConfirmDiscardChangesSetting(value)
  }

  private onConfirmDiscardChangesPermanentlyChanged = (value: boolean) => {
    this.props.dispatcher.setConfirmDiscardChangesPermanentlySetting(value)
  }

  private onRetryAction = (retryAction: RetryAction) => {
    this.props.dispatcher.performRetry(retryAction)
  }

  private showPopup = (popup: Popup) => {
    this.props.dispatcher.showPopup(popup)
  }

  private setBanner = (banner: Banner) =>
    this.props.dispatcher.setBanner(banner)

  private getDesktopAppContentsClassNames = (): string => {
    const { currentDragElement } = this.state
    const isCommitBeingDragged =
      currentDragElement !== null && currentDragElement.type === DragType.Commit
    return classNames({
      'commit-being-dragged': isCommitBeingDragged,
    })
  }

  private renderApp() {
    return (
      <div
        id="desktop-app-contents"
        className={this.getDesktopAppContentsClassNames()}
      >
        {this.renderToolbar()}
        {this.renderBanner()}
        {this.renderRepository()}
        {this.renderPopups()}
        {this.renderDragElement()}
      </div>
    )
  }

  private renderRepositoryList = (): JSX.Element => {
    const selectedRepository = this.state.selectedState
      ? this.state.selectedState.repository
      : null

    const { useCustomShell, selectedShell } = this.state
    const filterText = this.state.repositoryFilterText
    const repositories = this.state.repositories
    return (
      <RepositoriesList
        filterText={filterText}
        onFilterTextChanged={this.onRepositoryFilterTextChanged}
        selectedRepository={selectedRepository}
        onSelectionChanged={this.onSelectionChanged}
        onOpenInSplit={this.canOpenInSplit ? this.onOpenInSplit : undefined}
        repositories={repositories}
        recentRepositories={this.state.recentRepositories}
        snoozedRepositories={this.state.snoozedRepositories}
        localRepositoryStateLookup={this.state.localRepositoryStateLookup}
        askForConfirmationOnRemoveRepository={
          this.state.askForConfirmationOnRepositoryRemoval
        }
        onRemoveRepository={this.removeRepository}
        onViewOnGitHub={this.viewOnGitHub}
        onOpenInNewWindow={this.openRepositoryInNewWindow}
        onOpenInShell={this.openInShell}
        onShowRepository={this.showRepository}
        onOpenInExternalEditor={this.openInExternalEditor}
        externalEditorLabel={this.defaultExternalEditorLabel}
        shellLabel={useCustomShell ? undefined : selectedShell}
        accounts={this.state.accounts}
        onChangeRepositoryAccount={this.changeRepositoryAccount}
        onShowRepositorySettings={this.showRepositorySettingsFor}
        dispatcher={this.props.dispatcher}
        showChangedFileCount={this.state.showChangedFileCount}
        showBranchNameInRepoList={this.state.showBranchNameInRepoList}
        showWorktrees={this.state.showWorktrees}
        showWorktreesInRepoList={this.state.showWorktreesInRepoList}
      />
    )
  }

  /**
   * The repository list foldout covers the sidebar along with its resize
   * handle, so it needs a handle of its own for that same sidebar width.
   */
  private renderResizableRepositoryList = (): JSX.Element => {
    const { sidebarWidth } = this.state

    return (
      <Resizable
        id="repository-list-resizable"
        width={sidebarWidth.value}
        maximumWidth={sidebarWidth.max}
        minimumWidth={sidebarWidth.min}
        onResize={this.onRepositoryListResize}
        onReset={this.onRepositoryListSizeReset}
        description="Repository list"
      >
        {this.renderRepositoryList()}
      </Resizable>
    )
  }

  private onRepositoryListResize = (width: number) => {
    this.props.dispatcher.setSidebarWidth(width)
  }

  private onRepositoryListSizeReset = () => {
    this.props.dispatcher.resetSidebarWidth()
  }

  private changeRepositoryAccount = async (
    repository: Repository,
    login: string
  ) => {
    try {
      await this.props.dispatcher.updateRepositoryAccount(repository, login)
      this.props.dispatcher.incrementMetric(
        'repositoryAccountChangedFromContextMenuCount'
      )
    } catch (e) {
      this.props.dispatcher.postError(e)
    }
  }

  /**
   * Show the settings for a repository that may not be selected, without
   * changing the selection.
   */
  private showRepositorySettingsFor = async (
    repository: Repository,
    initialSelectedTab?: RepositorySettingsTab
  ) => {
    const selected = this.state.selectedState?.repository
    // The dialog reads the remote from the repository's state, which is only
    // loaded once the repository has been refreshed.
    if (!(selected instanceof Repository) || selected.id !== repository.id) {
      await this.props.dispatcher.refreshRepository(repository)
    }

    this.props.dispatcher.showPopup({
      type: PopupType.RepositorySettings,
      repository,
      initialSelectedTab,
    })
  }

  private viewOnGitHub = (
    repository: Repository | CloningRepository | null
  ) => {
    if (!(repository instanceof Repository)) {
      return
    }

    const { selectedState } = this.state
    const loadedRemote =
      selectedState?.type === SelectionType.Repository &&
      selectedState.repository.id === repository.id
        ? selectedState.state.remote
        : undefined
    const url =
      getGitHubHtmlUrl(repository) ?? getNonGitHubUrl(repository, loadedRemote)

    if (url) {
      this.props.dispatcher.openInBrowser(url)
    }
  }

  private openInShell = (
    repository: Repository | CloningRepository,
    path?: string
  ) => {
    if (!(repository instanceof Repository)) {
      return
    }

    this.props.dispatcher.openShell(path ?? repository.path)
  }

  private openRepositoryInNewWindow = (
    repository: Repository | CloningRepository | null,
    path?: string
  ) => {
    if (!(repository instanceof Repository) || repository.missing) {
      return
    }

    openRepositoryInNewWindow(path ?? repository.path)
  }

  private showRepositoryPreferences = () => {
    const repository = this.getRepository()
    if (repository instanceof Repository) {
      this.props.dispatcher.showPopup({
        type: PopupType.RepositorySettings,
        repository,
      })
    }
  }

  private getOpenFileInExternalEditorHandler(repository: Repository) {
    return (fullPath: string) =>
      this.openFileInExternalEditor(repository, fullPath)
  }

  private openFileInExternalEditor = (
    repository: Repository,
    fullPath: string
  ) => {
    this.props.dispatcher.openInExternalEditor(repository, fullPath)
  }

  private openInExternalEditor = (
    repository: Repository | CloningRepository,
    path?: string
  ) => {
    if (!(repository instanceof Repository)) {
      return
    }

    this.props.dispatcher.openInExternalEditor(
      repository,
      path ?? repository.path
    )
  }

  private openRepositoryInSelectedEditor = async (
    selectedEditor: string | null,
    customEditor: ICustomIntegration | null
  ) => {
    const repository = this.getRepository()
    if (!(repository instanceof Repository)) {
      return
    }

    await this.props.dispatcher.openInSelectedExternalEditor(
      repository.path,
      selectedEditor,
      customEditor
    )
  }

  private showRepository = (
    repository: Repository | CloningRepository,
    path?: string
  ) => {
    if (!(repository instanceof Repository)) {
      return
    }

    shell.showFolderContents(path ?? repository.path)
  }

  private onRepositoryDropdownStateChanged = (newState: DropdownState) => {
    if (newState === 'open') {
      this.props.dispatcher.showFoldout({ type: FoldoutType.Repository })
    } else {
      this.props.dispatcher.closeFoldout(FoldoutType.Repository)
    }
  }

  private onExitTutorial = () => {
    if (
      this.state.repositories.length === 1 &&
      isValidTutorialStep(this.state.currentOnboardingTutorialStep)
    ) {
      // If the only repository present is the tutorial repo,
      // prompt for confirmation and exit to the BlankSlateView
      this.props.dispatcher.showPopup({
        type: PopupType.ConfirmExitTutorial,
      })
    } else {
      // Otherwise pop open repositories panel
      this.onRepositoryDropdownStateChanged('open')
    }
  }

  private renderRepositoryToolbarButton() {
    const selection = this.state.selectedState

    const repository = selection ? selection.repository : null

    let icon: OcticonSymbol
    let title: string
    if (repository) {
      const alias = repository instanceof Repository ? repository.alias : null
      icon = iconForRepository(repository)
      icon = getCustomRepositoryIconProps(repository).symbol ?? icon
      title = alias ?? repository.name
      if (selection?.type === SelectionType.Repository) {
        title += this.getWorktreeSuffix(repository, selection.state.worktrees)
      }
    } else if (this.state.repositories.length > 0) {
      icon = octicons.repo
      title = __DARWIN__ ? 'Select a Repository' : 'Select a repository'
    } else {
      icon = octicons.repo
      title = __DARWIN__ ? 'No Repositories' : 'No repositories'
    }

    const isOpen =
      this.state.currentFoldout &&
      this.state.currentFoldout.type === FoldoutType.Repository

    const currentState: DropdownState = isOpen ? 'open' : 'closed'

    const tooltip = repository && !isOpen ? repository.path : undefined

    const foldoutWidth = clamp(this.state.sidebarWidth)

    const foldoutStyle: React.CSSProperties = {
      position: 'absolute',
      marginLeft: 0,
      width: foldoutWidth,
      minWidth: foldoutWidth,
      height: '100%',
      top: 0,
    }

    /** The dropdown focus trap will stop focus event propagation we made need
     * in some of our dialogs (noticed with Lists). Disabled this when dialogs
     * are open */
    const enableFocusTrap = this.state.currentPopup === null

    return (
      <ToolbarDropdown
        icon={icon}
        title={title}
        description={__DARWIN__ ? 'Current Repository' : 'Current repository'}
        tooltip={tooltip}
        foldoutStyle={foldoutStyle}
        onContextMenu={this.onRepositoryToolbarButtonContextMenu}
        onDropdownStateChanged={this.onRepositoryDropdownStateChanged}
        dropdownContentRenderer={this.renderResizableRepositoryList}
        dropdownState={currentState}
        enableFocusTrap={enableFocusTrap}
      />
    )
  }

  private getWorktreeSuffix(
    repository: Repository | CloningRepository,
    worktrees: readonly WorktreeEntry[]
  ): string {
    // If the worktrees dropdown is enabled, there is no need to add a suffix to the repository name
    if (this.state.showWorktrees || !(repository instanceof Repository)) {
      return ''
    }
    const isMainWorktree = worktrees.some(
      worktree => worktree.path === repository.path && worktree.type === 'main'
    )
    if (isMainWorktree) {
      return ''
    } else {
      const worktreeName = Path.basename(repository.path)
      return ` (${worktreeName})`
    }
  }

  private onRepositoryToolbarButtonContextMenu = () => {
    const repository = this.state.selectedState?.repository
    if (repository === undefined) {
      return
    }

    const onChangeRepositoryAlias = (repository: Repository) => {
      this.showRepositorySettingsFor(
        repository,
        RepositorySettingsTab.Appearance
      )
    }

    const onRemoveRepositoryAlias = (repository: Repository) => {
      this.props.dispatcher.changeRepositoryAlias(repository, null)
    }

    const onNewGroupForRepository = (repository: Repository) => {
      const repositories = this.state.repositories.filter(
        (r): r is Repository => r instanceof Repository
      )

      this.props.dispatcher.showPopup({
        type: PopupType.CreateRepositoryGroup,
        repositories,
        preselectedRepositoryIds: [repository.id],
      })
    }

    const onRemoveRepositoryGroupName = (repository: Repository) => {
      this.props.dispatcher.changeRepositoryGroupName(repository, null)
    }

    const onAssignRepositoryGroupName = (
      repository: Repository,
      groupName: string
    ) => {
      this.props.dispatcher.changeRepositoryGroupName(repository, groupName)
    }

    const onCreateWorktree = (repository: Repository) => {
      this.props.dispatcher.showPopup({
        type: PopupType.AddWorktree,
        repository,
      })
    }

    const onShowWorktrees = () => {
      this.showWorktrees()
    }

    const onSnoozeRepository = (repository: Repository) => {
      this.props.dispatcher.showPopup({
        type: PopupType.SnoozeRepository,
        repository,
      })
    }

    const items = generateRepositoryListContextMenu({
      onRemoveRepository: this.removeRepository,
      onSnoozeRepository: onSnoozeRepository,
      onShowRepository: this.showRepository,
      onOpenInShell: this.openInShell,
      onOpenInExternalEditor: this.openInExternalEditor,
      askForConfirmationOnRemoveRepository:
        this.state.askForConfirmationOnRepositoryRemoval,
      accounts: this.state.accounts,
      onChangeRepositoryAccount: this.changeRepositoryAccount,
      onShowRepositorySettings: this.showRepositorySettingsFor,
      externalEditorLabel: this.getExternalEditorLabel(repository),
      onChangeRepositoryAlias: onChangeRepositoryAlias,
      onRemoveRepositoryAlias: onRemoveRepositoryAlias,
      onNewGroupForRepository: onNewGroupForRepository,
      onRemoveRepositoryGroupName: onRemoveRepositoryGroupName,
      groupNames: getKnownGroupNames(this.state.repositories),
      onAssignRepositoryGroupName: onAssignRepositoryGroupName,
      onViewOnGitHub: this.viewOnGitHub,
      onCreateWorktree,
      onShowWorktrees,
      repository: repository,
      shellLabel: this.state.useCustomShell
        ? undefined
        : this.state.selectedShell,
      onCopyRepoPath: path => this.props.dispatcher.copyPathToClipboard(path),
    })

    showContextualMenu(items)
  }

  private renderPushPullToolbarButton() {
    const selection = this.state.selectedState
    if (!selection || selection.type !== SelectionType.Repository) {
      return null
    }

    const state = selection.state
    const revertProgress = state.revertProgress
    if (revertProgress) {
      return (
        <RevertProgress
          progress={revertProgress}
          width={this.state.pushPullButtonWidth}
          dispatcher={this.props.dispatcher}
        />
      )
    }

    let remoteName = state.remote ? state.remote.name : null
    const progress = state.pushPullFetchProgress

    const { conflictState } = state.changesState

    const rebaseInProgress =
      conflictState !== null && conflictState.kind === 'rebase'

    const { aheadBehind, branchesState } = state
    const { pullWithRebase, tip } = branchesState

    if (tip.kind === TipState.Valid && tip.branch.upstreamRemoteName !== null) {
      remoteName = tip.branch.upstreamRemoteName

      if (tip.branch.upstreamWithoutRemote !== tip.branch.name) {
        remoteName = tip.branch.upstream
      }
    }

    const currentFoldout = this.state.currentFoldout

    const isDropdownOpen =
      currentFoldout !== null && currentFoldout.type === FoldoutType.PushPull

    const forcePushBranchState = getCurrentBranchForcePushState(
      branchesState,
      aheadBehind
    )

    /** The dropdown focus trap will stop focus event propagation we made need
     * in some of our dialogs (noticed with Lists). Disabled this when dialogs
     * are open */
    const enableFocusTrap = this.state.currentPopup === null

    return (
      <PushPullButton
        dispatcher={this.props.dispatcher}
        repository={selection.repository}
        aheadBehind={state.aheadBehind}
        numTagsToPush={state.tagsToPush !== null ? state.tagsToPush.length : 0}
        remoteName={remoteName}
        lastFetched={state.lastFetched}
        networkActionInProgress={state.isPushPullFetchInProgress}
        disabled={
          isAssistedCommitRepositoryLocked(state.changesState.assistedCommit) ||
          isRepositoryAffectedByAssistedCommit(selection.repository.path)
        }
        progress={progress}
        tipState={tip.kind}
        pullWithRebase={pullWithRebase}
        rebaseInProgress={rebaseInProgress}
        forcePushBranchState={forcePushBranchState}
        shouldNudge={
          this.state.currentOnboardingTutorialStep === TutorialStep.PushBranch
        }
        isDropdownOpen={isDropdownOpen}
        askForConfirmationOnForcePush={this.state.askForConfirmationOnForcePush}
        onDropdownStateChanged={this.onPushPullDropdownStateChanged}
        enableFocusTrap={enableFocusTrap}
        pushPullButtonWidth={this.state.pushPullButtonWidth}
      />
    )
  }

  private showCreateBranch = () => {
    const selection = this.state.selectedState

    // NB: This should never happen but in the case someone
    // manages to delete the last repository while the drop down is
    // open we'll just bail here.
    if (!selection || selection.type !== SelectionType.Repository) {
      return
    }

    // We explicitly disable the menu item in this scenario so this
    // should never happen.
    if (selection.state.branchesState.tip.kind === TipState.Unknown) {
      return
    }

    const repository = selection.repository

    return this.props.dispatcher.showPopup({
      type: PopupType.CreateBranch,
      repository,
    })
  }

  private openPullRequest = () => {
    const state = this.state.selectedState

    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    const currentPullRequest = state.state.branchesState.currentPullRequest
    const dispatcher = this.props.dispatcher

    if (currentPullRequest == null) {
      dispatcher.createPullRequest(state.repository)
      dispatcher.incrementMetric('createPullRequestCount')
    } else {
      dispatcher.showPullRequest(state.repository)
    }
  }

  private startPullRequest = () => {
    const state = this.state.selectedState

    if (state == null || state.type !== SelectionType.Repository) {
      return
    }

    this.props.dispatcher.startPullRequest(state.repository)
  }

  private openCreatePullRequestInBrowser = (
    repository: Repository,
    branch: Branch
  ) => {
    this.props.dispatcher.openCreatePullRequestInBrowser(repository, branch)
  }

  private onPushPullDropdownStateChanged = (newState: DropdownState) => {
    if (newState === 'open') {
      this.props.dispatcher.showFoldout({ type: FoldoutType.PushPull })
    } else {
      this.props.dispatcher.closeFoldout(FoldoutType.PushPull)
    }
  }

  private onBranchDropdownStateChanged = (newState: DropdownState) => {
    if (newState === 'open') {
      this.props.dispatcher.showFoldout({ type: FoldoutType.Branch })
    } else {
      this.props.dispatcher.closeFoldout(FoldoutType.Branch)
    }
  }

  private onWorktreeDropdownStateChanged = (newState: DropdownState) => {
    if (newState === 'open') {
      this.props.dispatcher.showFoldout({ type: FoldoutType.Worktree })
    } else {
      this.props.dispatcher.closeFoldout(FoldoutType.Worktree)
    }
  }

  private renderBranchToolbarButton(): JSX.Element | null {
    const selection = this.state.selectedState

    if (selection == null || selection.type !== SelectionType.Repository) {
      return null
    }

    const currentFoldout = this.state.currentFoldout

    const isOpen =
      currentFoldout !== null && currentFoldout.type === FoldoutType.Branch

    const repository = selection.repository
    const { branchesState } = selection.state

    /** The dropdown focus trap will stop focus event propagation we made need
     * in some of our dialogs (noticed with Lists). Disabled this when dialogs
     * are open */
    const enableFocusTrap = this.state.currentPopup === null

    return (
      <BranchDropdown
        dispatcher={this.props.dispatcher}
        isOpen={isOpen}
        branchDropdownWidth={this.state.branchDropdownWidth}
        branchSortOrder={this.state.branchSortOrder}
        onDropDownStateChanged={this.onBranchDropdownStateChanged}
        repository={repository}
        repositoryState={selection.state}
        selectedTab={this.state.selectedBranchesTab}
        pullRequests={branchesState.openPullRequests}
        currentPullRequest={branchesState.currentPullRequest}
        isLoadingPullRequests={branchesState.isLoadingPullRequests}
        shouldNudge={
          this.state.currentOnboardingTutorialStep === TutorialStep.CreateBranch
        }
        showCIStatusPopover={this.state.showCIStatusPopover}
        emoji={this.state.emoji}
        enableFocusTrap={enableFocusTrap}
        underlineLinks={this.state.underlineLinks}
      />
    )
  }

  private renderWorktreeToolbarButton(): JSX.Element | null {
    if (!this.state.showWorktrees) {
      return null
    }

    const selection = this.state.selectedState

    if (selection == null || selection.type !== SelectionType.Repository) {
      return null
    }

    const { worktrees } = selection.state

    const currentFoldout = this.state.currentFoldout

    const isOpen =
      currentFoldout !== null && currentFoldout.type === FoldoutType.Worktree

    if (
      !shouldShowWorktreeDropdown(
        worktrees.length,
        isOpen,
        this.state.alwaysShowWorktreeList
      )
    ) {
      return null
    }

    const repository = selection.repository

    const enableFocusTrap = this.state.currentPopup === null

    return (
      <WorktreeDropdown
        dispatcher={this.props.dispatcher}
        repository={repository}
        worktrees={worktrees}
        isOpen={isOpen}
        onDropDownStateChanged={this.onWorktreeDropdownStateChanged}
        enableFocusTrap={enableFocusTrap}
        worktreeDropdownWidth={this.state.worktreeDropdownWidth}
        disabled={
          isAssistedCommitRepositoryLocked(
            selection.state.changesState.assistedCommit
          ) || isRepositoryAffectedByAssistedCommit(repository.path)
        }
      />
    )
  }

  // we currently only render one banner at a time
  private renderBanner(): JSX.Element | null {
    // The inset light title bar style without the toolbar
    // can't support banners at the moment. So for the
    // no-repositories blank slate we'll have to live without
    // them.
    if (this.inNoRepositoriesViewState()) {
      return null
    }

    let banner = null
    if (this.state.currentBanner !== null) {
      banner = renderBanner(
        this.state.currentBanner,
        this.props.dispatcher,
        this.onBannerDismissed
      )
    }
    return (
      <div role="alert" aria-atomic="false">
        <TransitionGroup>
          {banner && (
            <CSSTransition
              classNames="banner"
              timeout={bannerTransitionTimeout}
            >
              {banner}
            </CSSTransition>
          )}
        </TransitionGroup>
      </div>
    )
  }

  private onBannerDismissed = () => {
    this.props.dispatcher.clearBanner()
  }

  private renderToolbar() {
    /**
     * No toolbar if we're in the blank slate view.
     */
    if (this.inNoRepositoriesViewState()) {
      return null
    }

    const width = clamp(this.state.sidebarWidth)

    // With two or more panes the worktree, branch and push/pull buttons live
    // in the active pane's header (Decision 5: one instance only).
    if (isMultiPane(this.state.workspace)) {
      return (
        <Toolbar id="desktop-app-toolbar">
          <div className="sidebar-section" style={{ width }}>
            {this.renderRepositoryToolbarButton()}
          </div>
        </Toolbar>
      )
    }

    return (
      <Toolbar id="desktop-app-toolbar">
        <div className="sidebar-section" style={{ width }}>
          {this.renderRepositoryToolbarButton()}
        </div>
        {this.renderWorktreeToolbarButton()}
        {this.renderBranchToolbarButton()}
        {this.renderPushPullToolbarButton()}
      </Toolbar>
    )
  }

  private rememberRenderedWorkspace() {
    this.lastRenderedWorkspace = this.state.isWorkspaceRestored
      ? this.state.workspace
      : null
  }

  private renderRepository() {
    const { accounts } = this.state

    if (this.inNoRepositoriesViewState()) {
      return (
        <NoRepositoriesView
          accounts={accounts}
          onCreate={this.showCreateRepository}
          onClone={this.showCloneRepo}
          onAdd={this.showAddLocalRepo}
          onCreateTutorialRepository={this.showCreateTutorialRepositoryPopup}
          onResumeTutorialRepository={this.onResumeTutorialRepository}
          tutorialPaused={this.isTutorialPaused()}
          apiRepositories={this.state.apiRepositories}
          onRefreshRepositories={this.onRefreshRepositories}
        />
      )
    }

    const { workspace } = this.state

    // Two panes imply two tabs, so the pane area is always inside Workspace,
    // which measures the width it lays the panes out in. The strip also shows
    // one tab while other windows are open: the layout is then the one of two
    // tabs in one pane.
    const { windowCount } = this.state
    return shouldShowTabStrip(workspace, windowCount) ||
      isMultiPane(workspace) ? (
      <Workspace
        tabs={this.getWorkspaceTabViews()}
        showTabStrip={shouldShowTabStrip(workspace, windowCount)}
        canSplit={workspace.panes.length < MaxPanes}
        paneCount={workspace.panes.length}
        paneWidths={workspace.paneWidths}
        initialEnteringTabs={
          this.lastRenderedWorkspace === null
            ? undefined
            : workspace.tabs
                .filter(
                  tab =>
                    !this.lastRenderedWorkspace?.tabs.some(
                      previous => previous.id === tab.id
                    )
                )
                .map(tab => tab.id)
        }
        isWorkspaceRestored={this.state.isWorkspaceRestored}
        dispatcher={this.props.dispatcher}
        onTabContextMenu={this.onTabContextMenu}
        onCloseTab={this.onCloseTab}
        onTabDraggedOut={this.onTabDraggedOut}
      >
        {this.renderWorkspaceBody}
      </Workspace>
    ) : (
      this.renderSelection(this.state.selectedState, true, null)
    )
  }

  /** The panes at the width Workspace measured, or the one repository view. */
  private renderWorkspaceBody = (
    containerWidth: number | null,
    onResizing: (resizing: boolean) => void
  ) =>
    isMultiPane(this.state.workspace) ? (
      <PaneArea
        workspace={this.state.workspace}
        containerWidth={containerWidth}
        paneTitle={this.getPaneTitle}
        onResizing={onResizing}
        initialEnteringPanes={
          this.lastRenderedWorkspace === null
            ? undefined
            : this.state.workspace.panes
                .filter(
                  pane =>
                    !this.lastRenderedWorkspace?.panes.some(
                      previous => previous.id === pane.id
                    )
                )
                .map(pane => pane.id)
        }
        isWorkspaceRestored={this.state.isWorkspaceRestored}
        renderPane={this.renderPane}
        onResize={this.onResizePanes}
        onActivePaneHidden={this.onActivePaneHidden}
        onDividerContextMenu={this.onDividerContextMenu}
      />
    ) : (
      this.renderSelection(this.state.selectedState, true, null)
    )

  private getWorkspaceTabViews() {
    const state = this.state
    return this.buildWorkspaceTabViews(
      state.workspace,
      state.repositories,
      state.localRepositoryStateLookup,
      state.workspaceLiveModes
    )
  }

  private renderPane = (
    pane: IWorkspacePane,
    widthPx: number,
    isActive: boolean,
    visibleCount: number,
    isEntering: boolean
  ) => {
    const { workspace, localRepositoryStateLookup } = this.state
    const views = this.getWorkspaceTabViews()
    const view = views.find(v => v.tabId === pane.tabId)
    const selection = this.state.workspacePaneSelections.get(pane.id) ?? null
    const title = view?.title ?? selection?.repository.name ?? ''
    const paneIndex = workspace.panes.indexOf(pane) + 1
    const hiddenPanes =
      paneIndex === visibleCount
        ? workspace.panes.slice(visibleCount).map(hidden => ({
            id: hidden.id,
            title: views.find(tab => tab.tabId === hidden.tabId)?.title ?? '',
          }))
        : []
    const local =
      view === undefined
        ? undefined
        : localRepositoryStateLookup.get(view.repositoryId)

    const controls = isActive ? (
      <>
        {this.renderWorktreeToolbarButton()}
        {this.renderBranchToolbarButton()}
        {this.renderPushPullToolbarButton()}
      </>
    ) : null

    return (
      <Pane
        key={pane.id}
        paneId={pane.id}
        repositoryName={view?.name ?? selection?.repository.name ?? ''}
        title={title}
        paneIndex={paneIndex}
        paneCount={workspace.panes.length}
        isEntering={isEntering}
        isActive={isActive}
        widthPx={widthPx}
        onFocus={this.onPaneFocus}
        header={
          <PaneHeader
            paneId={pane.id}
            title={title}
            repository={view?.repository}
            hiddenPanes={hiddenPanes}
            branchName={local?.branchName ?? null}
            ahead={view?.ahead ?? 0}
            behind={view?.behind ?? 0}
            liveMode={view?.liveMode ?? null}
            isActive={isActive}
            canClose={workspace.panes.length > 1}
            controls={controls}
            onFocus={this.onPaneFocus}
            onClose={this.onPaneClose}
            changedFiles={view?.changedFiles ?? 0}
            isMissing={view?.isMissing ?? false}
            isCloning={view?.isCloning ?? false}
            isCompact={widthPx < PaneHeaderCompactWidthPx}
          />
        }
      >
        {this.renderSelection(selection, isActive, widthPx)}
      </Pane>
    )
  }

  private getPaneTitle = (pane: IWorkspacePane) =>
    this.getWorkspaceTabViews().find(view => view.tabId === pane.tabId)
      ?.title ?? ''

  private onPaneFocus = (paneId: PaneId) => {
    if (this.state.workspace.activePaneId !== paneId) {
      this.props.dispatcher.focusPane(paneId)
    }
  }

  private onPaneClose = (paneId: PaneId) => {
    this.props.dispatcher.closePane(paneId)
  }

  private onResizePanes = (fractions: ReadonlyArray<number>) => {
    this.props.dispatcher.resizePanes(fractions)
  }

  private onActivePaneHidden = (rightmostVisiblePaneId: PaneId) => {
    this.props.dispatcher.focusPane(rightmostVisiblePaneId)
  }

  /** The divider's menu (DESIGN 4.6, 10.4 item 13). */
  private onDividerContextMenu = (
    index: number,
    widthsPx: ReadonlyArray<number>
  ) => {
    // Each item writes the store once, as a keyboard step does: new pixel
    // widths for the visible panes, then fractions for every pane.
    const resize = (kind: DividerMenuResize) => () => {
      const { paneWidths } = this.state.workspace
      this.props.dispatcher.resizePanes(
        pixelsToFractions(
          resizeForDividerMenu(widthsPx, index, kind),
          paneWidths
        )
      )
    }

    showContextualMenu(
      buildDividerContextMenu(widthsPx, index, {
        makeEqual: resize('equal'),
        leftTwoThirds: resize('left-two-thirds'),
        rightTwoThirds: resize('right-two-thirds'),
        widenLeft: resize('widen-left'),
        widenRight: resize('widen-right'),
      })
    )
  }

  /**
   * The close button of a tab. The only tab (the strip shows it while other
   * windows are open) closes the window, like File > Close Tab with one tab; the
   * store never closes the only tab.
   */
  private onCloseTab = (tabId: TabId) => {
    if (this.state.workspace.tabs.length < 2) {
      closeWindow()
      return
    }

    this.props.dispatcher.closeTab(tabId)
  }

  /**
   * The other windows a tab can move to, as menu items. When the main process
   * cannot say, the menu still opens, without a window to move to.
   */
  private async getTabMoveTargets() {
    try {
      return moveTargetLabels(await getMoveTabTargets())
    } catch (e) {
      log.error('Could not list the windows a tab can move to', e)
      return []
    }
  }

  /**
   * A tab's menu (DESIGN 9.5): open in a new window, move to another window,
   * move within the strip, close. It asks the main process for the other
   * windows first, so a second right-click meanwhile (or while the menu is
   * open) does not open another menu.
   */
  private onTabContextMenu = async (tabId: TabId) => {
    if (this.isTabMenuOpen) {
      return
    }

    this.isTabMenuOpen = true
    try {
      const targets = await this.getTabMoveTargets()

      // Read after the wait: the tab may have closed or moved meanwhile.
      const { workspace, repositories } = this.state
      const view = this.getWorkspaceTabViews().find(v => v.tabId === tabId)
      // Positions in the store's strip, which reorderTab works in.
      const index = workspace.tabs.findIndex(tab => tab.id === tabId)
      if (view === undefined || index === -1) {
        return
      }

      const { dispatcher } = this.props
      const repository = repositories.find(r => r.id === view.repositoryId)

      await showContextualMenu(
        buildTabContextMenu(view, index, workspace.tabs.length, targets, {
          openInNewWindow: () =>
            this.openRepositoryInNewWindow(repository ?? null),
          moveToNewWindow: () =>
            this.moveTab(tabId, { kind: 'new-window', at: null }),
          moveToWindow: windowId =>
            this.moveTab(tabId, { kind: 'window', windowId }),
          moveLeft: () => this.reorderTabFromMenu(tabId, index - 1),
          moveRight: () => this.reorderTabFromMenu(tabId, index + 1),
          // The strip's close button closes the window when this is the only
          // tab; the menu item is disabled then.
          close: () => dispatcher.closeTab(tabId),
        })
      )
    } catch (e) {
      log.error('Could not show the menu of a tab', e)
    } finally {
      this.isTabMenuOpen = false
    }
  }

  private reorderTabFromMenu(tabId: TabId, index: number) {
    this.props.dispatcher
      .reorderTab(tabId, index)
      .then(() => {
        requestAnimationFrame(() => {
          document.getElementById('workspace-tab-' + tabId)?.focus()
        })
      })
      .catch(e => log.error('Could not reorder the tab', e))
  }

  /**
   * Moves the tab to another window or to a new one. The tab leaves this window
   * only once the other window has taken it; when it did not, the error says so
   * and the tab stays. A tab whose move is still running is not moved again:
   * the store would answer that second move with 'failed', and the error would
   * be shown for a move that may well succeed.
   *
   * Menu actions do not wait for the promise nor handle its rejection, so
   * nothing throws out of here.
   */
  private async moveTab(tabId: TabId, target: MoveTabTarget) {
    if (this.movingTabIds.has(tabId)) {
      return
    }

    let result: MoveTabResult = 'failed'
    this.movingTabIds.add(tabId)
    try {
      result = await this.props.dispatcher.moveTabToWindow(tabId, target)
    } catch (e) {
      log.error('Could not move a tab to another window', e)
    } finally {
      this.movingTabIds.delete(tabId)
    }

    const message = moveTabFailureMessage(result)
    if (message === null) {
      return
    }

    try {
      await this.props.dispatcher.postError(new Error(message))
    } catch (e) {
      log.error('Could not show why a tab did not move', e)
    }
  }

  /**
   * A tab of this window's strip was released with no drop on the strip or the
   * split zone: the main process says where, from the cursor. Over another
   * window it moves there; over empty space it moves to a new window at that
   * point, unless it is this window's only tab; inside this window nothing
   * happens (a drop that did not reorder or split, or a cancelled drag).
   *
   * The strip's callback does not wait for the promise nor handle its
   * rejection, so nothing throws out of here. A drop that cannot be resolved is
   * logged: the user did not ask for a dialog, and the tab stays. The tabs are
   * read after the wait: one may have closed meanwhile.
   */
  private onTabDraggedOut = async (tabId: TabId) => {
    try {
      const drop = await resolveTabDrop()
      const { tabs } = this.state.workspace
      const view = this.getWorkspaceTabViews().find(tab => tab.tabId === tabId)
      if (view === undefined || !canMoveTab(view)) {
        return
      }

      const target = moveTargetForDrop(drop, tabs.length)
      if (target !== null) {
        await this.moveTab(tabId, target)
      }
    } catch (e) {
      log.error('Could not move a tab dragged out of the strip', e)
    }
  }

  /** The callbacks of a pane's view, bound to the pane's own repository. */
  private getPaneRepositoryActions(repository: Repository) {
    let actions = this.paneRepositoryActions.get(repository)
    if (actions === undefined) {
      actions = bindPaneRepositoryActions(repository, this.props.dispatcher)
      this.paneRepositoryActions.set(repository, actions)
    }
    return actions
  }

  /**
   * What a pane shows: the repository view, or the cloning or missing view.
   * `isActivePane` scopes the window-wide props to the focused pane;
   * `paneWidthPx` is `null` with one pane (no pane area), which renders
   * exactly as upstream.
   */
  private renderSelection(
    selectedState: PossibleSelections | null,
    isActivePane: boolean,
    paneWidthPx: number | null
  ) {
    const state = this.state

    if (!selectedState) {
      // A pane whose selection is not loaded yet shows its empty body.
      return paneWidthPx === null ? <NoRepositorySelected /> : null
    }

    if (selectedState.type === SelectionType.Repository) {
      const paneProps = paneRepositoryViewProps(
        selectedState.repository,
        isActivePane,
        paneWidthPx,
        {
          focusCommitMessage: state.focusCommitMessage,
          currentTutorialStep: state.currentOnboardingTutorialStep,
          sidebarWidth: state.sidebarWidth,
        }
      )
      const paneActions = this.getPaneRepositoryActions(
        selectedState.repository
      )

      return (
        <RepositoryView
          commitIdentityMode={this.state.commitIdentitySettings.mode}
          ref={isActivePane ? this.repositoryViewRef : undefined}
          // When switching repositories we want to remount the RepositoryView
          // component to reset the scroll positions.
          key={selectedState.repository.hash}
          repository={selectedState.repository}
          state={selectedState.state}
          dispatcher={this.props.dispatcher}
          emoji={state.emoji}
          sidebarWidth={paneProps.sidebarWidth}
          commitSummaryWidth={state.commitSummaryWidth}
          commitGraphBranchListWidth={state.commitGraphBranchListWidth}
          stashedFilesWidth={state.stashedFilesWidth}
          issuesStore={this.props.issuesStore}
          gitHubUserStore={this.props.gitHubUserStore}
          branchSortOrder={state.branchSortOrder}
          onViewCommitOnGitHub={paneActions.onViewCommitOnGitHub}
          imageDiffType={state.imageDiffType}
          hideWhitespaceInChangesDiff={state.hideWhitespaceInChangesDiff}
          hideWhitespaceInHistoryDiff={state.hideWhitespaceInHistoryDiff}
          showDiffCheckMarks={state.showDiffCheckMarks}
          preferAbsoluteDates={state.preferAbsoluteDates}
          showConventionalCommitBadges={state.showConventionalCommitBadges}
          showSideBySideDiff={state.showSideBySideDiff}
          showDiffMinimap={state.showDiffMinimap}
          wrapDiffLines={state.wrapDiffLines}
          fileTreeView={state.fileTreeView}
          historyFileTreeView={state.historyFileTreeView}
          showViewModeSwitches={state.showViewModeSwitches}
          focusCommitMessage={paneProps.focusCommitMessage}
          askForConfirmationOnDiscardChanges={
            state.askForConfirmationOnDiscardChanges
          }
          askForConfirmationOnDiscardStash={
            state.askForConfirmationOnDiscardStash
          }
          askForConfirmationOnCheckoutCommit={
            state.askForConfirmationOnCheckoutCommit
          }
          askForConfirmationOnCommitFilteredChanges={
            state.askForConfirmationOnCommitFilteredChanges
          }
          accounts={state.accounts}
          isExternalEditorAvailable={
            state.useCustomEditor ||
            state.selectedExternalEditor !== null ||
            state.useSystemDefaultProgram
          }
          externalEditorLabel={this.getExternalEditorLabel(
            selectedState.repository
          )}
          resolvedExternalEditor={state.resolvedExternalEditor}
          onOpenInExternalEditor={paneActions.onOpenInExternalEditor}
          appMenu={state.appMenuState[0]}
          currentTutorialStep={paneProps.currentTutorialStep}
          onExitTutorial={this.onExitTutorial}
          isShowingModal={this.isShowingModal}
          isShowingFoldout={this.state.currentFoldout !== null}
          aheadBehindStore={this.props.aheadBehindStore}
          commitSpellcheckEnabled={this.state.commitSpellcheckEnabled}
          showCommitLengthWarning={this.state.showCommitLengthWarning}
          showCommitAuthorInfo={this.state.showCommitAuthorInfo}
          onCherryPick={this.startCherryPickWithoutBranch}
          pullRequestSuggestedNextAction={state.pullRequestSuggestedNextAction}
          showChangesFilter={state.showChangesFilter}
          showCompareTab={this.state.showCompareTab}
          shouldShowGenerateCommitMessageCallOut={
            !this.state.commitMessageGenerationButtonClicked
          }
          commitMessageGenerationDisabled={this.isCommitMessageGenerationDisabled(
            selectedState.repository
          )}
          skipCommitHooks={selectedState.state.skipCommitHooks}
          signOffCommits={selectedState.state.signOffCommits}
          allowEmptyCommit={selectedState.state.allowEmptyCommit}
          onUpdateCommitOptions={this.onUpdateCommitOptions}
        />
      )
    } else if (selectedState.type === SelectionType.CloningRepository) {
      return (
        <CloningRepositoryView
          repository={selectedState.repository}
          progress={selectedState.progress}
        />
      )
    } else if (selectedState.type === SelectionType.MissingRepository) {
      return (
        <MissingRepository
          repository={selectedState.repository}
          dispatcher={this.props.dispatcher}
        />
      )
    } else {
      return assertNever(selectedState, `Unknown state: ${selectedState}`)
    }
  }

  private isCommitMessageGenerationDisabled(repository: Repository): boolean {
    const commitMessageGenerationAccount = getAccountForCopilot(
      this.state.accounts,
      repository
    )
    return (
      commitMessageGenerationAccount !== undefined &&
      this.getSelectedCopilotModelsForAccount(commitMessageGenerationAccount)[
        'commit-message-generation'
      ] === DisabledCopilotModel
    )
  }

  private renderWelcomeFlow() {
    return (
      <Welcome
        dispatcher={this.props.dispatcher}
        accounts={this.state.accounts}
        signInState={this.state.signInState}
      />
    )
  }

  public render() {
    if (this.loading) {
      return null
    }

    const className = classNames(
      this.state.appIsFocused ? 'focused' : 'blurred',
      {
        'underline-links': this.state.underlineLinks,
      }
    )

    const currentTheme = this.state.showWelcomeFlow
      ? ApplicationTheme.Light
      : this.state.currentTheme

    const currentTabSize = this.state.selectedTabSize
    const appStyle = {
      tabSize: currentTabSize,
      '--diff-font-size': `${this.state.selectedDiffFontSize}px`,
      '--diff-font-family': getDiffFontFamilyCssValue(
        this.state.selectedDiffFontFamily
      ),
      '--diff-line-height': `${getDiffLineHeight(
        this.state.selectedDiffFontSize
      )}px`,
    } as React.CSSProperties

    return (
      <div id="desktop-app-chrome" className={className} style={appStyle}>
        <AppTheme theme={currentTheme} />
        {this.renderTitlebar()}
        {this.state.showWelcomeFlow
          ? this.renderWelcomeFlow()
          : this.renderApp()}
        {this.renderZoomInfo()}
        {this.renderFullScreenInfo()}
      </div>
    )
  }

  private onRepositoryFilterTextChanged = (text: string) => {
    this.props.dispatcher.setRepositoryFilterText(text)
  }

  private onSelectionChanged = (repository: Repository | CloningRepository) => {
    this.props.dispatcher.selectRepository(repository, true)
    this.props.dispatcher.closeFoldout(FoldoutType.Repository)
  }

  /** Cmd+click on a repository-list row. */
  private onOpenInSplit = (repository: Repository | CloningRepository) => {
    // Checked again now: the window may have been resized since the render
    // that offered the split; then it is a plain select.
    const { dispatcher } = this.props
    openRowInSplit(
      repository,
      this.state.workspace.panes.length,
      window.innerWidth,
      {
        openInSplit: r => dispatcher.openRepositoryInSplit(r),
        select: r => dispatcher.selectRepository(r, true),
      }
    )
    dispatcher.closeFoldout(FoldoutType.Repository)
  }

  /**
   * Whether a split may open now: under three panes, and room in the window
   * for the new pane (the split rule, DESIGN 4.7). The window's width stands in
   * for the pane area's, which spans it.
   */
  private get canOpenInSplit() {
    return canSplitNow(this.state.workspace.panes.length, window.innerWidth)
  }

  private onBranchDeleted = (repository: Repository) => {
    // In the event a user is in the middle of a compare
    // we need to exit out of the compare state after the
    // branch has been deleted. Calling executeCompare allows
    // us to do just that.
    this.props.dispatcher.executeCompare(repository, {
      kind: HistoryTabMode.History,
    })
  }

  private inNoRepositoriesViewState() {
    return this.state.repositories.length === 0 || this.isTutorialPaused()
  }

  private isTutorialPaused() {
    return this.state.currentOnboardingTutorialStep === TutorialStep.Paused
  }

  /**
   * When starting cherry pick from context menu, we need to initialize the
   * cherry pick state flow step with the ChooseTargetBranch as opposed
   * to drag and drop which will start at the ShowProgress step.
   *
   * Step initialization must be done before and outside of the
   * `currentPopupContent` method because it is a rendering method that is
   * re-run on every update. It will just keep showing the step initialized
   * there otherwise - not allowing for other flow steps.
   */
  private startCherryPickWithoutBranch = (
    repository: Repository,
    commits: ReadonlyArray<CommitOneLine>,
    sourceBranch?: Branch
  ) => {
    const repositoryState = this.props.repositoryStateManager.get(repository)

    const { tip } = repositoryState.branchesState
    let currentBranch: Branch | null = null

    if (tip.kind === TipState.Valid) {
      currentBranch = tip.branch
    } else {
      throw new Error(
        'Tip is not in a valid state, which is required to start the cherry-pick flow'
      )
    }

    this.props.dispatcher.initializeMultiCommitOperation(
      repository,
      {
        kind: MultiCommitOperationKind.CherryPick,
        sourceBranch: sourceBranch ?? currentBranch,
        branchCreated: false,
        commits,
      },
      null,
      commits,
      tip.branch.tip.sha
    )

    const initialStep = getMultiCommitOperationChooseBranchStep(
      repositoryState,
      null,
      sourceBranch
    )

    this.props.dispatcher.setMultiCommitOperationStep(repository, initialStep)
    this.props.dispatcher.incrementMetric('cherryPickViaContextMenuCount')

    this.showPopup({
      type: PopupType.MultiCommitOperation,
      repository,
    })
  }

  /**
   * Check if the user signed into their dotCom account has been tagged in
   * our release notes or if they already have received a thank you card.
   *
   * Notes: A user signed into a GHE account should not be contributing to
   * Desktop as that account should be used for GHE repos. Tho, technically it
   * is possible through commit misattribution and we are intentionally ignoring
   * this scenario as it would be expected any misattributed commit would not
   * be able to be detected.
   */
  private async checkIfThankYouIsInOrder(): Promise<void> {
    const dotComAccount = this.state.accounts.find(isDotComAccount)
    if (!dotComAccount) {
      // The user is not signed in or is a GHE user who should not have any.
      return
    }

    const { lastThankYou } = this.state
    const { login } = dotComAccount
    if (hasUserAlreadyBeenCheckedOrThanked(lastThankYou, login, getVersion())) {
      return
    }

    const isOnlyLastRelease =
      lastThankYou !== undefined && lastThankYou.checkedUsers.includes(login)
    const userContributions = await getUserContributions(
      isOnlyLastRelease,
      login
    )
    if (userContributions === null) {
      // This will prevent unnecessary release note retrieval on every time the
      // app is opened for a non-contributor.
      updateLastThankYou(
        this.props.dispatcher,
        lastThankYou,
        login,
        getVersion()
      )
      return
    }

    // If this is the first time user has seen the card, we want to thank them
    // for all previous versions. Thus, only specify current version if they
    // have been thanked before.
    const displayVersion = isOnlyLastRelease ? getVersion() : null
    const banner: Banner = {
      type: BannerType.OpenThankYouCard,
      // Grab emoji's by reference because we could still be loading emoji's
      emoji: this.state.emoji,
      onOpenCard: () =>
        this.openThankYouCard(userContributions, displayVersion, dotComAccount),
      onThrowCardAway: () => {
        updateLastThankYou(
          this.props.dispatcher,
          lastThankYou,
          login,
          getVersion()
        )
      },
    }
    this.setBanner(banner)
  }

  private openThankYouCard = (
    userContributions: ReadonlyArray<ReleaseNote>,
    latestVersion: string | null = null,
    account: Account
  ) => {
    const { friendlyName } = account

    this.props.dispatcher.showPopup({
      type: PopupType.ThankYou,
      userContributions,
      friendlyName,
      latestVersion,
    })
  }

  private onDragEnd = (dropTargetSelector: DropTargetSelector | undefined) => {
    this.props.dispatcher.closeFoldout(FoldoutType.Branch)
    if (dropTargetSelector === undefined) {
      this.props.dispatcher.incrementMetric('dragStartedAndCanceledCount')
    }
  }
}

function NoRepositorySelected() {
  return <div className="panel blankslate">No repository selected</div>
}
