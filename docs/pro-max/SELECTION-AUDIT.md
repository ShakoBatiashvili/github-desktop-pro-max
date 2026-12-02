# Selection audit (Phase 2)

Status: VERIFIED at `aa6bf72b4` (branch `pro-max/main`, Task 15a). Every row below was re-read in the code at this commit. This replaces the preliminary inventory (`.superpowers/sdd/TASKS/selection-sites-prelim.md`, written at `f6a649183`). Nothing is wired yet: 15a adds only pure helpers, so every row is open. Tasks 15b to 17 append the commit that fixed a row to its Task cell, and Task 17 Step 4 checks that no row lacks a Task.

Line numbers drift: search by the quoted symbol, not by the number.

## How to read this

Classes:

- `active pane`: keeps meaning "the focused pane's repository" (the compat shim `selectedRepository` / `selectedState`). No change, or only a guard.
- `every visible pane`: must act on every repository shown in a pane (and, where said, every tab), not just the focused one.
- `unrelated`: the name matches but it is not the single selected repository.
- `MIXED`: one site does both. The Split column says exactly how to cut it.

Task: the task that changes the row (`15b` workspace in the store, `15c` services for every visible repository, `16a` pane UI, `16b` menus and shortcuts, `17` popups, foldouts, title, `18` e2e) or `none` (nothing changes; the reason is in the row). `Phase 3` and `Phase 5` mean later phases.

No row is `UNCLASSIFIED`. The only one the preliminary inventory had (`app-store.ts` assisted-commit config) is resolved in the next section.

## Commands (re-run these to re-verify)

A "site" in the counts is a line printed by

```
grep -ciE 'selectedRepository|selectedState' <file>
```

Files matched by `grep -rliE 'selectedRepository|selectedState' app/src --include='*.ts' --include='*.tsx'` (case-insensitive, like the count): the 15 files in the table below, and no others. Other greps used:

```
grep -nE 'currentBackgroundFetcher|currentBranchPruner|(start|stop)(BackgroundFetching|BackgroundPruner|PullRequestUpdater)|_testPruneBranches' app/src/lib/stores/app-store.ts
grep -n 'getRepository()' app/src/ui/app.tsx
grep -nE '_selectRepository\(|updateRepositorySelectionAfterRepositoriesChanged\(' app/src/lib/stores/app-store.ts
grep -rn 'selectRepository(' app/src --include='*.ts' --include='*.tsx'
grep -rnE "\['selectedRepository'\]|_selectRepository|updateRepositorySelectionAfterRepositoriesChanged" app/test
```

## Counts per file

`Sites` is the `grep -c` output. Rows are the rows of this document (a method or family of lines is one row); the cell shows rows, with the grep lines in brackets. The Sites column equals the sum of the bracketed numbers in the row (checked).

| File | Sites (`grep -c`) | active pane | every visible pane | MIXED | unrelated |
|---|---|---|---|---|---|
| `app/src/lib/stores/app-store.ts` | 114 | 17 rows [61] | 9 rows [16] | 5 rows [37] | 0 |
| `app/src/ui/app.tsx` | 95 | 24 rows [59] | 1 row [17] | 6 rows [17] | 2 rows [2] |
| `app/src/lib/menu-update.ts` | 23 | 1 row [23] | 0 | 0 | 0 |
| `app/src/ui/index.tsx` | 8 | 0 | 1 row [4] | 0 | 1 row [4] |
| `app/src/ui/repositories-list/repositories-list.tsx` | 9 | 1 row [6] | 0 | 0 | 1 row [3] |
| `app/src/ui/no-repositories/no-repositories-view.tsx` | 11 | 0 | 0 | 0 | 1 row [11] |
| `app/src/ui/clone-repository/cloneable-repository-filter-list.tsx` | 3 | 0 | 0 | 0 | 1 row [3] |
| `app/src/ui/create-repository-group/create-repository-group-dialog.tsx` | 12 | 0 | 0 | 0 | 1 row [12] |
| `app/src/models/popup.ts` | 1 | 0 | 0 | 0 | 1 row [1] |
| `app/src/main-process/app-window.ts` | 9 | 1 row [9] | 0 | 0 | 0 |
| `app/src/main-process/main.ts` | 4 | 2 rows [4] | 0 | 0 | 0 |
| `app/src/ui/main-process-proxy.ts` | 1 | 1 row [1] | 0 | 0 | 0 |
| `app/src/lib/app-state.ts` | 1 | 1 row [1] | 0 | 0 | 0 |
| `app/src/lib/assisted-commit/types.ts` | 1 | 1 row [1] | 0 | 0 | 0 |
| `app/src/lib/assisted-commit/readers.ts` | 1 | 1 row [1] | 0 | 0 | 0 |

Sites that the selection grep cannot see (single-instance services, selection writers, `getRepository()` users, hooks, pane-scoping and duplicate-id sites) are in their own sections, each with its own grep and count.

## Resolved from the preliminary inventory

1. `app-store.ts:1058` (`selectedRepository: this.selectedRepository`), the one `UNCLASSIFIED` row. It is a getter. The object sits inside an arrow function, `() => ({ accounts: ..., selectedRepository: this.selectedRepository, ... })` (1054-1060), which is passed to the assisted-commit coordinator as `configuration: () => IAssistedCommitConfiguration` (`coordinator.ts:72`) and is called at each use (`readers.ts:326`). It therefore follows the focused repository and is never stale. Class: `active pane`. Task: none. It is not a bug, so nothing is recorded for 15b.
2. `assisted-commit/readers.ts:326` (`deferRefresh`). Not `MIXED`. It prefers the selected repository object only when it has the same id and path as the one being refreshed, and otherwise uses `getCurrent(repository)`. Deferral and runs are keyed by `repository.id` (`this.state.runs.get(repository.id)`), never by "the active repository", so a focus move during a run changes nothing. Class: `active pane`. Task: none.
3. `assisted-commit/types.ts:54` is only the field declaration of the same value. Class: `active pane`. Task: none.

## app/src/lib/stores/app-store.ts (114 sites, 31 rows)

| Row | Line(s) | Symbol / method | Sites | Class | Split (MIXED) / reason | Task |
|---|---|---|---|---|---|---|
| R01 | 584 | `LastSelectedRepositoryIDKey` | 1 | active pane | Fallback selection when the workspace is empty (first launch, after an import). Keep; it is not a substitute for the workspace restore. | none |
| R02 | 780 | field `selectedRepository` | 1 | active pane | The compat shim. Stays a plain writable field kept in step with the workspace: 13 test lines in 7 test files assign it directly (see "Tests that pin the shim"). | 15b |
| R03 | 1058 | assisted-commit config thunk | 1 | active pane | Resolved above: a getter. | none |
| R04 | 1332 | `wireupStoreEventHandlers`, `accountsStore.onDidUpdate` calls `refreshSelectedRepositoryAfterAccountChange()` | 1 | every visible pane | Accounts changed: every visible repository may change its account and PR updater (see R22). | 15c |
| R05 | 1533-1534 | `getSelectedState` | 2 | active pane | Builds `selectedState`. Extract the body into `getSelectionFor(repository)` so every pane reuses it; `getSelectedState()` becomes `getSelectionFor(this.selectedRepository)`. | 15b |
| R06 | 1580 | `getState`, `selectedState:` | 1 | active pane | `getState` also gains `workspace` and `workspacePaneSelections`. | 15b |
| R07 | 2914-2991 | `_selectRepository` | 10 | MIXED | Split: the focus path (set `selectedRepository` at 2946, persist `LastSelectedRepositoryIDKey` at 2963, recent list, tutorial reset at 2935, `notificationsStore.selectRepository` at 2987) stays active pane. The service stops at 2949-2952 are every visible pane: the fetcher and PR updater stops become `syncVisibleRepositoryServices()`; the pruner stop stays. Entry hook: show the repository in the workspace (`'tab'` mode) before the focus path. | 15b (hook), 15c (services) |
| R08 | 3039, 3055, 3066 | `_selectRepositoryRefreshTasks` (3037-3074) | 3 | MIXED | Split: the abort guard `this.selectedRepository !== repository` (3055) and the refresh, issues, mentionables and PR list work stay active pane. The fetcher and PR updater stop/start (3062-3067) move to `syncVisibleRepositoryServices()`; `withInitialSkew = !previouslySelectedRepository` (3066) becomes the `hasStartedBackgroundFetching` flag. The pruner lines (3064, 3069) stay. | 15c |
| R09 | 3180 | `fetchPullRequest`, `repository.id === this.selectedRepository?.id` | 1 | active pane | Prefers the focused repository when a PR URL matches several. | none |
| R10 | 3428, 3583, 4368, 4408, 4481, 7377, 10793, 10842, 10903, 10912, 11010, 11159, 12283, 13516, 15003 | `updateMenuLabelsForSelectedRepository()` calls | 15 | active pane | Menu labels follow focus. 11159 is inside `_setAppFocusState` (R25) and 12283 inside `onPullRequestChanged` (R28). `_selectRepository` already calls it when the active pane changes. | none |
| R11 | 3597 | `isWorktreeDropdownVisible` | 1 | active pane | Header control of the focused repository. (`updateResizableConstraints`, 3613, uses it with `window.innerWidth`; the per-pane sidebar maximum is applied in 16a.) | none |
| R12 | 3778-3785 | `updateMenuLabelsForSelectedRepository` | 5 | active pane | Reads `getState().selectedState`. | none |
| R13 | 3801-3851 | `updateMenuItemLabels` | 11 | active pane | Menu item labels for the focused repository. | none |
| R14 | 3878-3915 | `updateRepositorySelectionAfterRepositoriesChanged` | 20 | MIXED | Split: repairing the selection (3878-3913; LastSelected at 3893, first unsnoozed at 3904) stays active pane; it is also the only hook that sees removed repositories (every tab). 15b first calls `pruneWorkspaceRepositories` (known = repositories + cloning repositories); when tabs remain, the new selection is the workspace's active repository, otherwise the upstream fallback applies. Callers: 1348 (`repositoriesStore.onDidUpdate`), 3313 (`loadInitialState`), 11290 (`_updateRepositoryAccount`), 11383 (`_updateAccountRepositories`). The name stays (two tests overwrite it). It matches only `this.repositories`, so the selection jumps off a clone (plan Decision 17). | 15b |
| R15 | 3958 | `publishRepositoryStatus` calls the conflicts flow when `isSelectedRepository` | 1 | active pane | The conflicts popup is for the focused repository; focusing an inactive pane refreshes it and triggers then. | none |
| R16 | 5152-5153 | `refreshRepositoryCore`, recovered worktree (5148-5160) | 2 | MIXED | Split: the guard already selects the recovered repository only when it belonged to the selected one (active pane) and otherwise refreshes it; it does not steal focus (the preliminary claim was wrong). The tab part is missing: `repositoriesStore.switchWorktree` returns an existing row (different id) or updates the same row in place (same id). When the ids differ, `replaceRepository(missing.id, recovered.id)` the tab (it also closes the old tab when the recovered repository already has one); when equal, nothing. | 15b |
| R17 | 5242 | `refreshRepositoryCore`, `updateMenuItemLabels` if selected | 1 | active pane | Menu labels follow focus. | none |
| R18 | 5425-5430 | `getRepositoriesForIndicatorRefresh` (5412-5432) | 4 | every visible pane | Exclude every visible repository id (the watcher refreshes them) and keep excluding the selected id even when the workspace is empty. Pinned by `app-store-indicators-test.ts:103` "excludes the selected repository when its instance has changed". | 15c |
| R19 | 5722-5723 | `_updateCommitIdentitySettings` refreshes the author of the selected repository | 2 | every visible pane | Each visible pane shows its own commit author. | 15c |
| R20 | 6058-6059 | `updateCheckoutProgress` (emit only if selected) | 2 | every visible pane | A checkout in a visible pane must re-render that pane. | 15c |
| R21 | 6672-6673 | `isSelectedRepository` | 2 | active pane | The helper stays. `isVisibleRepository(repository)` is added next to it for the visible-pane sites (R19, R20, R24, R26, R27). | 15c |
| R22 | 6705-6706 | `refreshSelectedRepositoryAfterAccountChange` | 2 | every visible pane | Restart each visible repository's PR updater and refresh its GitHub repository. Name kept. | 15c |
| R23 | 6807-6808 | `_snoozeRepository` (6795-6810) | 2 | MIXED | Split: reselecting the first unsnoozed repository when the focused one is snoozed (6810) stays active pane; a snoozed repository that has a tab in any pane, or hidden, is the every-tab part. Decision 10: snoozing closes the tab first, then the active-pane repair runs. | 15b |
| R24 | 7174 | `updatePushPullFetchProgress` (emit if selected) | 1 | every visible pane | Progress in a visible, unfocused pane must re-render. | 15c |
| R25 | 11161-11162 | `_setAppFocusState` (11142-11172) | 2 | every visible pane | PR updaters start on app focus and stop on blur, for every visible repository (11162 starts only the selected one today; 11170 stops). 11159 is the menu-label call (R10). | 15c |
| R26 | 11291 | `_updateRepositoryAccount`, refresh author if selected | 1 | every visible pane | Each visible pane shows its own author. | 15c |
| R27 | 12028 | `updateRevertProgress` | 1 | every visible pane | A revert in a visible pane must re-render that pane. | 15c |
| R28 | 12277-12282 | `onPullRequestChanged` (12261-12287) | 3 | active pane | `emitUpdate` is unconditional; only the menu labels (12283) are guarded by the selection. Nothing to change (the plan's 15c line for this method is a no-op). | none |
| R29 | 12755-12756 | `_resolveCurrentEditor`, `updateCurrentTutorialStep(selected)` | 2 | active pane | The tutorial follows focus. | none |
| R30 | 13987-13988, 14001-14002, 14035-14036, 14049-14050, 14062-14063, 14076-14077 | `onChecksFailedNotification`, `onPullRequestReviewSubmitNotification`, `onPullRequestCommentNotification` | 12 | active pane | `this.selectedRepository ?? _selectRepository(repository)` then compares hashes to decide whether to show the popup now. Unchanged; the popups carry their repository (17 renders popups from `popup.repository`). | none |
| R31 | 14968 | `_createPushProtectionBypass` | 1 | active pane | Uses the selection although its popup carries no repository (see X03). | none (Phase 5) |

Sum of the Sites column: 114.

### Service rows (single-instance services; a second grep, 36 lines)

`grep -nE 'currentBackgroundFetcher|currentBranchPruner|(start|stop)(BackgroundFetching|BackgroundPruner|PullRequestUpdater)|_testPruneBranches' app/src/lib/stores/app-store.ts`. Lines 3066 and 11162 are also in R08 and R25.

| Row | Line(s) | Symbol | Lines | Class | Reason | Task |
|---|---|---|---|---|---|---|
| S1 | 783, 2949, 3062, 3066, 3117, 3118, 3121, 3252, 3256, 3275 | `currentBackgroundFetcher`, `startBackgroundFetching`, `stopBackgroundFetching` | 10 | every visible pane | Spec: one fetcher per visible repository. Becomes `backgroundFetchers: Map<number, ...>`. `startBackgroundFetching` calls `fatalError` when one exists (3256): the Map version must not. | 15c |
| S2 | 785, 2952, 3064, 3069, 3076, 3077, 3081, 3085, 3086, 3099, 3100, 12992, 12993, 12997 | `currentBranchPruner`, `startBackgroundPruner`, `stopBackgroundPruner`, `_testPruneBranches` | 14 | active pane | Pruning runs for the focused repository only; upstream starts it on selection. Stays single and follows focus. (`_testPruneBranches` is at 12992, not 12993 as the preliminary said.) | none |
| S3 | 2950, 3063, 3067, 3137, 3143, 3150, 3153, 3154, 6720, 6721, 11162, 11170 | `startPullRequestUpdater`, `stopPullRequestUpdater` | 12 | every visible pane | Spec: one PR updater per visible repository, only while the app is focused. `PullRequestCoordinator` holds a single `currentPullRequestUpdater` (`pull-request-coordinator.ts:27`, 198-218): needs `syncPullRequestUpdaters(targets)`. | 15c |

### Hook rows (selection writers and tab-lifecycle sites that the selection grep does not match)

| Row | Line(s) | Symbol | Class | Split (MIXED) / reason | Task |
|---|---|---|---|---|---|
| H01 | 8714-8767 (select at 8762) | `switchWorktreeCore` | MIXED | Split: selecting the resulting repository (focus path) stays active pane; when `result.repository.id` differs from the old one, `replaceRepository(old, new)` runs first so the pane's tab is replaced instead of a second tab being added (it also handles "the new one already has a tab": closes the old tab, shows or focuses the existing one). Same id: nothing to replace. | 15b |
| H02 | 8943-8968 (select at 8966) | `moveCurrentWorktree` | MIXED | Split: as H01 (select the result = active pane; `replaceRepository(old, new)` of the tab first when the ids differ). | 15b |
| H03 | 8020 | `_clone` | every visible pane | The cloning repository gets a tab; on success the `CloningRepository` (id >= 1_000_000) is replaced in place by the added `Repository` (`cloneTabPaths`, `replaceRepository` through `pruneWorkspaceRepositories`). | 15b |
| H04 | 8094, 11845, 11901, 11922 | `_removeCloningRepository`, `_removeRepository`, `removeRepositoryCore` | every visible pane | Removing a repository or a cloning repository must remove its tab. `cloningRepositoriesStore.onDidUpdate` (1302) only emits, so today nothing prunes. | 15b |
| H05 | 11939-11978 (selects at 11961, 11976) | `_cloneAgain` | MIXED | Split: selecting the cloning repository then the result is the focus path (active pane); the tab must be replaced by path (`cloneTabPaths`), not duplicated. | 15b |
| H06 | 3915, 5155, 6810, 8762, 8966, 11961, 11976, 13988, 14036, 14063; `dispatcher.ts:450-454` | all callers of `_selectRepository(` | active pane | They all go through the one entry, so the hook in `_selectRepository` (R07) covers them. | 15b |
| H07 | 1314-1335, 1346-1348 | `wireupStoreEventHandlers`: `accountsStore.onDidUpdate` (R04), `repositoriesStore.onDidUpdate` (calls R14) | every visible pane | The only subscriptions that must call the prune. | 15b |

### Sites with no selection-grep match

| Row | Line(s) | Symbol | Class | Reason | Task |
|---|---|---|---|---|---|
| X01 | 5248 (and 1198-1212) | `refreshRepositoryCore` calls `updateCurrentTutorialStep(repository)` for ANY refreshed repository, which overwrites the global `currentOnboardingTutorialStep` | active pane | BUG once more than one repository refreshes: the tutorial assessor returns `NotApplicable` for a non-tutorial repository, so the live refresher (15c) or the window-focus refresh of an unfocused pane flips the tutorial step. Fix in 15c: guard the call with `isSelectedRepository(repository)`. The other callers (1256-1281: `_resumeTutorial`, `_pauseTutorial`, `_skipPickEditorTutorialStep`, `_markPullRequestTutorialStepAsComplete`, `_markTutorialCompletionAsAnnounced`) take a repository from the tutorial UI and are fine. | 15c |
| X02 | `notifications-store.ts` 76, 96-106, 151-389, 501-510 | `NotificationsStore.repository` (fed by `notificationsStore.selectRepository`, `app-store.ts:2987`) | active pane | Notifications are only produced for the focused repository. Product decision; widen in Phase 4/5. | none |
| X03 | `app.tsx` 3456-3470, 3510; `app-store.ts` 14963 | `openBypassPushProtection`, `bypassPushProtection`, `_createPushProtectionBypass` | active pane | The popup carries no repository, so the bypass uses the selection at click time; if focus moves between the push error and the click it targets the wrong repository. Risk noted. | none (Phase 5) |
| X04 | 959, 1317, 2923 | `cachedRepoRulesets` reset on account change and on selection | active pane | Performance only (the cache refills on use). | none |
| X05 | `app.tsx` 304; uses 965, 983, 1006, 3586, 4487 | `repositoryViewRef` | active pane | Only the active pane's `RepositoryView` receives the ref (`setFocusHistoryNeeded` and the like). | 16a |

## app/src/ui/app.tsx (95 sites, 33 rows)

`this.state.selectedState` is the active pane's selection, so every row that only reads it is `active pane` until 16a renders panes from `workspacePaneSelections`.

| Row | Line(s) | Method | Sites | Class | Split (MIXED) / reason | Task |
|---|---|---|---|---|---|---|
| A01 | 79, 1158, 1167, 1168, 1170, 1195, 1198, 1201, 1202 | `setWindowSelectedRepository` import, `componentDidMount`, `componentDidUpdate`, `getSelectedRepositoryPath`, `updateSelectedRepository` | 9 | active pane | Sends the focused repository's path to the main process (`ipc-shared.ts:90`). Phase 3 gap: the main process routes "open repository" by that single path. | none (Phase 3) |
| A02 | 544, 546 | `onMenuEvent` (441) | 2 | active pane | Menu acts on focus (`getRepository()` at 449, 477, 572 as well). | none |
| A03 | 656, 658, 659, 664 | `updateBranchWithContributionTargetBranch` (655) | 4 | active pane | Menu handler. | none |
| A04 | 732, 734, 735, 739 | `mergeBranch` (731) | 4 | active pane | Menu handler. | none |
| A05 | 749 | `openBranchOnGitHub` (743) | 1 | active pane | Menu handler. | none |
| A06 | 798 | `openCurrentRepositoryWorkingDirectory` (797) | 1 | active pane | Menu handler. | none |
| A07 | 807 | `renameBranch` (806) | 1 | active pane | Menu handler. | none |
| A08 | 823 | `deleteBranch` (822) | 1 | active pane | Menu handler. | none |
| A09 | 853 | `discardAllChanges` (852) | 1 | active pane | Menu handler. | none |
| A10 | 929, 930, 931, 932, 936, 938 | `getSelectedTutorialRepository` (928) | 6 | active pane | The tutorial follows focus. | none |
| A11 | 946, 970, 988, 1024, 1040, 1056, 1068, 1081, 1090, 1099, 1108 | `showHistory`, `showChanges`, `showCompare`, `showBranches`, `showWorktrees`, `showCreateWorktree`, `push`, `pull`, `fetch`, `showStashedChanges`, `hideStashedChanges` | 11 | active pane | Menu and shortcut handlers. | none |
| A12 | 1179 | `getWindowTitle` (1178) | 1 | active pane | The title follows the focused repository; 17 moves it into `windowTitleFor`. | 17 |
| A13 | 1406 | `getRepository` (1405) | 1 | active pane | Helper used by 16 callers (see "Users of `getRepository()`"). | none |
| A14 | 1642, 1644 | `onPopupDismissed` (1631) | 2 | MIXED | Split: reading the selection (active pane) is right; the `querySelector('#repository-sidebar button.commit-button')` queries the first pane in the DOM, so scope the query to the active pane (`queryInActivePane`). | 17 |
| A15 | 2603 | `popupContent`, `preselectedRepositoryIds` | 1 | unrelated | Group-dialog picker. | none |
| A16 | 2710, 2713, 2714, 2719 | `popupContent` `MultiCommitOperation` (2709-2750) | 4 | MIXED | Split: the popup has `repository` but renders from `selectedState`; render from `repositoryStateManager.get(popup.repository)`, keeping the missing-state guard. | 17 |
| A17 | 2949, 2951, 2952, 2960 | `popupContent` `UnreachableCommits` (2948-2975) | 4 | MIXED | Split: the popup carries no repository, so it can only use the selection. Add `repository: Repository` to the popup (and to `dispatcher.showUnreachableCommits`) and render from it. | 17 |
| A18 | 3273, 3274 | `popupContent` `AddWorktree` (3271-3287) | 2 | MIXED | Split: the popup has `repository` but `allBranches` comes from `selectedState`; read it from `popup.repository`'s state. | 17 |
| A19 | 3445, 3447, 3448, 3453 | `getPullRequestState` (3444), used by `popupContent` `StartPullRequest` (2976-3032) | 4 | MIXED | Split: `StartPullRequest` carries `repository: Repository` (`popup.ts:527`) but the case takes its pull-request state from the selection; read it from `popup.repository`'s state. NOT in the plan's Task 17 list: add it there. | 17 |
| A20 | 3719, 3720, 3730 | `renderRepositoryList` (3718) | 3 | active pane | Highlights the focused repository in the list foldout. | none |
| A21 | 3811 | `showRepositorySettingsFor` (3807) | 1 | active pane | Parameter-driven; the selection is read only as an optimization. | none |
| A22 | 3832, 3834, 3835, 3836 | `viewOnGitHub` (3825) | 4 | active pane | Uses the selected state only when it is for the same repository; no regression against upstream. | none |
| A23 | 3921 | `onOpenInExternalEditor` (3920) | 1 | MIXED | Split: the callback is handed to every pane's `RepositoryView` (4538) but resolves the repository from the active selection. Bind it to the pane's repository in `renderRepository` so an unfocused pane opens its own file. The `StartPullRequest` popup (3029) hands out the same handler; it needs the popup's repository (see A19), so 17 passes it there. | 16a (panes), 17 (popup) |
| A24 | 3968 | `renderRepositoryToolbarButton` (3967) | 1 | active pane | App-wide toolbar button. | none |
| A25 | 4050 | `onRepositoryToolbarButtonContextMenu` (4049) | 1 | active pane | Context menu for the focused repository. | none |
| A26 | 4074 | `onRepositoryToolbarButtonContextMenu`, `preselectedRepositoryIds: [repository.id]` | 1 | unrelated | Group-dialog picker. | none |
| A27 | 4139 | `renderPushPullToolbarButton` (4138) | 1 | active pane | With 2+ panes it renders in the active pane's header (Decision 5; single instance). | 16a |
| A28 | 4221 | `showCreateBranch` (4220) | 1 | active pane | Action for the focused repository. | none |
| A29 | 4245 | `openPullRequest` (4244) | 1 | active pane | Action for the focused repository. | none |
| A30 | 4263 | `startPullRequest` (4262) | 1 | active pane | Action for the focused repository. | none |
| A31 | 4304 | `renderBranchToolbarButton` (4303) | 1 | active pane | With 2+ panes it renders in the active pane's header. | 16a |
| A32 | 4352 | `renderWorktreeToolbarButton` (4347) | 1 | active pane | With 2+ panes it renders in the active pane's header. | 16a |
| A33 | 4478, 4479, 4483, 4490, 4491, 4492, 4535, 4556, 4558, 4559, 4560, 4564, 4567, 4568, 4571, 4574, 4579 | `renderRepository` (4457-4581) | 17 | every visible pane | Becomes one render per pane from `workspacePaneSelections`; with one pane it stays the upstream path. (17 grep lines, not 18.) | 16a |

Sum of the Sites column: 95.

### Users of `getRepository()` (16 lines, none in the selection grep)

`getRepository()` reads `this.state.selectedState` (1405).

| Line | Method | Class | Split (MIXED) / reason | Task |
|---|---|---|---|---|
| 449, 477, 572 | `onMenuEvent` | active pane | Menu acts on focus. | none |
| 872 | `stashAllChanges` | active pane | Menu handler. | none |
| 1415, 1425, 1437, 1453, 1462, 1469, 1483, 1525 | `showRebaseDialog`, `showRepositorySettings`, `showManageRemotes`, `openIssueCreationOnGitHub`, `viewRepositoryOnGitHub`, `getCurrentRepositoryGitHubURL`, `openCurrentRepositoryInShell`, `openCurrentRepositoryInExternalEditor` | active pane | Menu handlers. | none |
| 1892 | `popupContent` `Preferences` | active pane | Repository-level settings of the focused repository. | none |
| 3869 | `showRepositoryPreferences` | active pane | Opens settings of the focused repository. | none |
| 3908 | `openRepositoryInSelectedEditor` | active pane | Menu handler. | none |
| 4657 | `onViewCommitOnGitHub` (4656) | MIXED | Split: the callback is handed to every pane's `RepositoryView` (4502) but resolves the repository from the active selection (a commit in an unfocused pane would link the focused repository). Bind it to the pane's repository in `renderRepository`. | 16a |

Other methods in `app.tsx` that handle the selection without a grep line: `onResumeTutorialRepository` (919, tutorial, active pane, none), `onExitTutorialToHomeScreen` (3531) and `onExitTutorial` (3951, tutorial and global, none), `onBranchCreatedFromCommit` (3585, uses `repositoryViewRef`, X05, 16a), `onSelectionChanged` (4651, calls `dispatcher.selectRepository(repository, true)`; one of the selection writers below, 15b routes it).

## Other files

| Row | File:line | Symbol | Sites | Class | Reason | Task |
|---|---|---|---|---|---|---|
| M01 | `app/src/lib/menu-update.ts` 165-414 | `getRepositoryMenuBuilder` (all 23 lines: 165-173, 195-202, 211, 237-240, 365-366, 380-383, 410-414) | 23 | active pane | Enables menu items for the focused repository. | none |
| I01 | `app/src/ui/index.tsx` 166-170 | crash-report extras (`extra.selectedState`, `extra.selectedRepositorySection`) | 4 | unrelated | Diagnostics only. | none |
| I02 | `app/src/ui/index.tsx` 393-401 | window `focus` handler refreshes the selected repository | 4 | every visible pane | Decision 9: refresh every visible pane on window focus (`getVisibleRepositories()`), then `setAppFocusState(true)` as now. | 15c |
| L01 | `app/src/ui/repositories-list/repositories-list.tsx` 75, 192, 194, 199, 203, 1343 | `selectedRepository` prop and `getSelectedListItem` | 6 | active pane | Row highlight of the focused repository. | none |
| L02 | same file 1142, 1153, 1727 | `preselectedRepositoryIds` | 3 | unrelated | Group-dialog picker. | none |
| N01 | `app/src/ui/no-repositories/no-repositories-view.tsx` 65, 88, 213, 228, 235, 239, 250, 260, 261, 268, 269 | selected `IAPIRepository` to clone | 11 | unrelated | Clone picker. | none |
| C01 | `app/src/ui/clone-repository/cloneable-repository-filter-list.tsx` 91, 93, 96 | selected `IAPIRepository` | 3 | unrelated | Clone picker. | none |
| G01 | `app/src/ui/create-repository-group/create-repository-group-dialog.tsx` 28, 40, 60, 136, 213, 229, 232, 234, 237, 246, 249, 259 | `preselectedRepositoryIds`, `selectedRepositoryIds` | 12 | unrelated | Group picker. (The preliminary gave the path `app/src/ui/create-repository-group-dialog.tsx`, which does not exist.) | none |
| P01 | `app/src/models/popup.ts` 405 | `preselectedRepositoryIds` | 1 | unrelated | Popup field of the group dialog. | none |
| W01 | `app/src/main-process/app-window.ts` 37, 332, 333, 336, 337, 340, 341, 553, 554 | `selectedRepositoryPath`, `setSelectedRepositoryPath`, `hasSelectedRepositoryPath`, `AppWindowWithSelectedRepository` | 9 | active pane | Phase 3 gap: the main process knows one path per window. | none (Phase 3) |
| W02 | `app/src/main-process/main.ts` 199, 201, 205 | `findWindowForRepositoryPath` (197; caller at 449) | 3 | active pane | Same Phase 3 gap: routing by the focused path only. | none (Phase 3) |
| W03 | `app/src/main-process/main.ts` 723 | `set-window-selected-repository` handler (channel declared at `ipc-shared.ts:90`, which the grep cannot see) | 1 | active pane | Same Phase 3 gap. | none (Phase 3) |
| W04 | `app/src/ui/main-process-proxy.ts` 254 | `setWindowSelectedRepository` | 1 | active pane | Same Phase 3 gap. | none (Phase 3) |
| D01 | `app/src/lib/app-state.ts` 126 | `IAppState.selectedState` | 1 | active pane | Stays as the shim; 15b adds `workspace` and `workspacePaneSelections` beside it. | 15b |
| T01 | `app/src/lib/assisted-commit/types.ts` 54 | `IAssistedCommitConfiguration.selectedRepository` | 1 | active pane | Field declaration; the value is a getter (see "Resolved"). | none |
| T02 | `app/src/lib/assisted-commit/readers.ts` 326 | `deferRefresh` | 1 | active pane | Resolved above. | none |

## Selection write entry points

The ways a new selection starts, so that 15b knows where the workspace has to follow. All end in `AppStore._selectRepository` (R07) through `dispatcher.selectRepository` (`dispatcher.ts:450-454`), so one hook there covers them; the list is for the 15b tests and for 16b.

| File:line | Caller | Class | Task |
|---|---|---|---|
| `app.tsx` 1350, 1369 | drag and drop of folders: select an added or existing repository | active pane | 15b (hook in R07) |
| `app.tsx` 4652 | `onSelectionChanged`: the repository list foldout | active pane | 15b (hook in R07); 16b (list split) |
| `dispatcher.ts` 1031, 1046 | clone: select the cloning repository, then the added repository | active pane | 15b (hook in R07, tab lifecycle H03) |
| `dispatcher.ts` 2545 | `openPullRequestFromUrl` | active pane | 15b (hook in R07) |
| `dispatcher.ts` 2608 | CLI `open-repository` (with `persistSelection`) | active pane | 15b (hook in R07) |
| `dispatcher.ts` 2758, 2776 | `openOrCloneRepository`, `openOrAddRepository` | active pane | 15b (hook in R07) |
| `repositories-list.tsx` 1699 | `onShowWorktrees` | active pane | 15b (hook in R07) |
| `add-repository/create-repository.tsx` 302, `add-repository/add-existing-repository.tsx` 317 | create or add a repository | active pane | 15b (hook in R07) |
| `notifications/pull-request-checks-failed.tsx` 425, `pull-request-review.tsx` 157, `pull-request-comment.tsx` 148 | notification popups | active pane | 15b (hook in R07) |
| `app-store.ts` 3915, 5155, 6810, 8762, 8966, 11961, 11976, 13988, 14036, 14063 | store internals (R14, R16, R23, H01, H02, H05, R30; listed as H06) | active pane | 15b (hook in R07) |

## Pane-scoping and duplicate-id sites (not selection reads)

Sites that act in every pane, or look an element up by an id that two panes repeat. The key handlers all start with a `defaultPrevented` guard, so only the first registered (mounted) handler acts, not every pane; the problem is therefore "the wrong pane" rather than "all panes".

Class here is the pane the site is meant to act for.

| File:line | Site | Class | Problem with 2+ panes | Task |
|---|---|---|---|---|
| `ui/repository.tsx` 874, 903-918 | window `keydown` `onGlobalKeyDown` (Ctrl+Tab section toggle) | active pane | Only the first mounted `RepositoryView` toggles, not the focused one. With 2+ panes there are 2+ tabs, so the capture-phase workspace shortcut (Ctrl+Tab cycles tabs) calls `preventDefault` first and covers it. | 16b |
| `ui/changes/commit-message.tsx` 523, 1160-1201 (guard at 1179) | window `keydown` Cmd+Enter commit, `canExcecuteCommitShortcut` | active pane | The first mounted pane commits. Correctness bug. Gate to the active pane. | 16a |
| `ui/diff/side-by-side-diff.tsx` 334, 2051-2052 (guard at 2052) | window `keydown` Cmd+F | active pane | Only the first mounted diff opens its search. Gate to the active pane. | 16a |
| `ui/diff/side-by-side-diff.tsx` 338 | `document` `find-text` (`showSearch`) | active pane | Fires in EVERY mounted diff. Gate to the active pane. | 16a |
| `ui/diff/side-by-side-diff.tsx` 340-343 | document-level cut/copy (`onCutOrCopy`, guarded by `isEntireDiffSelected`, 456) and `selectionchange` | every visible pane | Each diff handles its own selection; low risk because `isEntireDiffSelected` compares against that diff's own container. Accept. | none |
| `ui/toolbar/push-pull-button-dropdown.tsx` 29 | window `keydown` | active pane | Only while its dropdown is open; one instance (Decision 5). | none |
| `ui/app.tsx` 1145, 1150 | App-level `keydown` | unrelated | App-level and single; workspace shortcuts are added here. | 16b |
| `ui/repository.tsx` 849 | `<UiView id="repository">` | unrelated | Duplicate id per pane. CSS also selects `#repository` (`styles/ui/_repository.scss:4`); accept. | none (Phase 5) |
| `ui/repository.tsx` 591 | `id="repository-sidebar"` | active pane | Duplicate id; queried by `app.tsx` 1653-1654 (`onPopupDismissed`, A14). | 17 |
| `ui/changes/filter-changes-list.tsx` 1962 | `id="changes-list"` | unrelated | Duplicate id; CSS only (`_changes-list.scss:3`). Accept. | none (Phase 5) |
| `ui/history/compare.tsx` 193, 216; `commit-graph-sidebar.tsx` 615 (`id="compare-view"`); `selected-commits.tsx` 228 (`id="diff"`), 420 (`id="history"`); `id="diff"` also in `binary-file.tsx` 27, `new-image-diff.tsx` 46, 74, `deleted-image-diff.tsx` 46, 74, `modified-image-diff.tsx` 194, 213 | duplicate ids that CSS and `aria-labelledby` use | unrelated | Duplicates; no `getElementById` consumer. Accept in Phase 2. | none (Phase 5) |
| `ui/diff/side-by-side-diff-row.tsx` 731, 840-841 | `getElementById('line-numbers-<row>-<col>')` | every visible pane | The whitespace hint anchors to the first pane that has that row. Scope to the pane (`getElementByIdInPane`). | 17 |
| `ui/toolbar/branch-dropdown.tsx` 553 (`pr-badge`; `rerun-check-runs` at 554), `ui/toolbar/push-pull-button.tsx` 390 (`push-pull-button-state`) | `getElementById` | active pane | Safe only while one instance exists in the active pane's header (Decision 5). Keep a single instance. | none |

## Tests that pin the shim

15b must keep these passing (or update them deliberately).

- `appStore['selectedRepository'] = x`: 13 lines in 7 test files (12 assignments and one read at `stores/app-store-add-accounts-test.ts:470`). So `selectedRepository` stays a plain writable field.
- `_selectRepository` is replaced by a mock in 4 test files: `ui/assisted-repository-creation-test.tsx:36`, `stores/app-store-add-accounts-test.ts:124`, `stores/app-store-accounts-test.ts:127`, `git/repository-operation-test.ts:1235`.
- `updateRepositorySelectionAfterRepositoriesChanged` is overwritten in `trampoline-credential-helper-test.ts:149` and `stores/assisted-commit-upstream-integration-test.ts:72`.
- `stores/app-store-indicators-test.ts:103` "excludes the selected repository when its instance has changed" pins R18.

## Corrections to the preliminary inventory

1. The `UNCLASSIFIED` row is a getter (not a bug); both assisted-commit rows are `active pane`, not `MIXED` (see "Resolved").
2. `refreshRepositoryCore` recovered worktree (R16) does not "steal focus": the guard at 5151-5153 already selects only when the recovered repository belonged to the selected one. The real gap is the missing `replaceRepository` of the tab (R16, H01, H02).
3. `onPullRequestChanged` (R28) is `active pane`, not `MIXED`: it emits unconditionally. The plan's 15c bullet for it changes nothing.
4. The keydown sites do not "fire in every pane": `defaultPrevented` guards make only the first mounted handler act. Exception: the `find-text` document listener in `side-by-side-diff.tsx` fires in every mounted diff. The Ctrl+Tab row goes to 16b, not 16a.
5. Counts and lines: the `app.tsx` "81" was only `selectedState` lines (the full grep is 95: 81 `selectedState` and 15 `selectedRepository` lines, one line in both); `renderRepository` has 17 lines, not 18; `_selectRepositoryRefreshTasks` is 3037-3074; `updateMenuItemLabels` 3797-3875; `getRepositoriesForIndicatorRefresh` 5412-5432; `_testPruneBranches` 12992-12997; `main.ts` has 4 lines (199, 201, 205, 723) and not 2; `app-window.ts` has 9 (37, 332-333, 336-337, 340-341, 553-554) and not 3; the group dialog is under `ui/create-repository-group/`.
6. Rows the preliminary missed, now in this document: X01 (tutorial step overwritten by any refresh, a bug for 15c), X02, X03, X04, A19 (`StartPullRequest`), A23 and `onViewCommitOnGitHub` (callbacks that every pane shares but that resolve the repository from the active selection), and the selection-writer list.
7. Confirmed unchanged: the `ui/index.tsx` focus handler (I02) and `_setAppFocusState` (R25, 11142-11172) are every-visible-pane sites for 15c, as the preliminary said.
