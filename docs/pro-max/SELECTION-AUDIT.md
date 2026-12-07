# Selection audit (Phase 2)

Status: VERIFIED at `aa6bf72b4` (branch `pro-max/main`, Task 15a). Every row below was re-read in the code at this commit. This replaces the preliminary inventory (`.superpowers/sdd/TASKS/selection-sites-prelim.md`, written at `f6a649183`). Nothing is wired yet: 15a adds only pure helpers, so every row is open. Tasks 15b to 17 append the commit that fixed a row to its Task cell, and Task 17 Step 4 checks that no row lacks a Task. Fix round 1 (review of 15a) amended this file at the same code (docs-only commits above `47ba30a34` do not touch `app/`): X04 reclassified, hook rows H08 and H09, rows X06 to X09, two pane-prop rows in the pane-scoping table, more duplicate ids, corrected R10 and the Cmd+Enter note; see "Amendments in fix round 1" at the end.

Task 17 Step 4 (after `2eaa22eaa`): every row whose Task is 15b, 15c, 16a, 16b or 17 now names the commit(s) that fixed it: the task's main commit, with the rows' symbols spot-checked by `git log -S'<symbol>'` on `aa6bf72b4..2eaa22eaa`, and fix-round or test commits added where that check found them (15b `4f54b27c9`, fix round `cdce3cc83`, tests `d00e88125`; 15c `83abea55a`, `271b59168`, fix round `df322d96a`; 16a `ef2baabcd`, tests `d867250a6`; 16b `920cef3ae`, `08b8c585d`; 17 `2eaa22eaa`). Every row has a Task or `none`. The line numbers in the rows are still those of `aa6bf72b4`. What Phase 2 leaves open is listed in "Remaining after Task 17" at the end.

Line numbers drift: search by the quoted symbol, not by the number.

## How to read this

Classes:

- `active pane`: keeps meaning "the focused pane's repository" (the compat shim `selectedRepository` / `selectedState`). No change, or only a guard.
- `every visible pane`: must act on every repository shown in a pane (and, where said, every tab), not just the focused one.
- `unrelated`: the name matches but it is not the single selected repository.
- `MIXED`: one site does both. The Split column says exactly how to cut it.

Task: the task that changes the row (`15b` workspace in the store, `15c` services for every visible repository, `16a` pane UI, `16b` menus and shortcuts, `17` popups, foldouts, title, `18` e2e, `19f` the main process knows every window's tabs) or `none` (nothing changes; the reason is in the row). `Phase 5` means a later phase.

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

Sites that the selection grep cannot see (single-instance services, selection writers, `getRepository()` users, hooks, pane-scoping and duplicate-id sites) are in their own sections. Each has its own grep and count, and the lines of the grep are exactly the lines the rows list (checked at `47ba30a34`'s code, unchanged since). Counts are `grep -c` of the pattern in the file:

- Services (the grep in Commands, `app-store.ts`): 36 lines = S1 10 + S2 14 + S3 12 (lines 3066 and 11162 are also in R08 and R25).
- `getRepository()` in `app.tsx`: 17 lines = the definition (1405) + the 16 call lines of "Users of `getRepository()`".
- `cachedRepoRulesets` in `app-store.ts`: 10 lines = all of X04.
- `recoverMissingRepository|recoverMissingWorktree|_refreshOrRecoverRepository` in `app-store.ts`: 7 lines = 2973 (H08), 5017 and 5022 (H09), 5032 and 5077 (their definitions, H08/H09), 5056 (the shared path of H08 and H09), 5148 (R16).
- `currentMergeTreePromise`: 6 lines = X06. `currentCommitFilterPromise`: 6 lines = X07.
- `_clearBanner|currentBanner` in `app-store.ts`: 13 lines = X08.
- `focusCommitMessage|goToCommitMessage` in `app.tsx`: 3 lines (531, 650, 4515) = the first pane-scoping row. `currentTutorialStep|currentOnboardingTutorialStep` in `app.tsx`: 5 lines (3954, 4209, 4337, 4540, 4695) and `currentTutorialStep` in `repository.tsx`: 7 lines (128, 411, 729, 737, 762, 967, 973) = the second pane-scoping row.
- Every `document.getElementById`, `querySelector`, `querySelectorAll` or `getElementsByClassName` consumer in `app/src` (13 lines): `index.tsx` 461 (`desktop-app-container`), `pull-request-quick-view.tsx` 115 (`foldout-container`), `app.tsx` 1648 (`commit-progress-dialog`, a dialog) and 1653 (`#repository-sidebar`, A14), `repositories-list.tsx` 899 and `lib/draggable.tsx` 51 (`dragElement`), `branch-dropdown.tsx` 553, 554, `push-pull-button.tsx` 390, `side-by-side-diff-row.tsx` 841, `side-by-side-diff.tsx` 834 (`desktop-app-chrome`), `app-store.ts` 4342 (`#repository-sidebar`, X09) and 14432 (`app-menu-bar`). Only 1653, 4342, 553, 554, 390 and 841 depend on a per-pane id; the rest are window-level ids. (`author-input.tsx` 212 uses `getElementsByClassName` on its own ref, so it is already scoped.)

## Resolved from the preliminary inventory

1. `app-store.ts:1058` (`selectedRepository: this.selectedRepository`), the one `UNCLASSIFIED` row. It is a getter. The object sits inside an arrow function, `() => ({ accounts: ..., selectedRepository: this.selectedRepository, ... })` (1054-1060), which is passed to the assisted-commit coordinator as `configuration: () => IAssistedCommitConfiguration` (`coordinator.ts:72`) and is called at each use (`readers.ts:326`). It therefore follows the focused repository and is never stale. Class: `active pane`. Task: none. It is not a bug, so nothing is recorded for 15b.
2. `assisted-commit/readers.ts:326` (`deferRefresh`). Not `MIXED`. It prefers the selected repository object only when it has the same id and path as the one being refreshed, and otherwise uses `getCurrent(repository)`. Deferral and runs are keyed by `repository.id` (`this.state.runs.get(repository.id)`), never by "the active repository", so a focus move during a run changes nothing. Class: `active pane`. Task: none.
3. `assisted-commit/types.ts:54` is only the field declaration of the same value. Class: `active pane`. Task: none.

## app/src/lib/stores/app-store.ts (114 sites, 31 rows)

| Row | Line(s) | Symbol / method | Sites | Class | Split (MIXED) / reason | Task |
|---|---|---|---|---|---|---|
| R01 | 584 | `LastSelectedRepositoryIDKey` | 1 | active pane | Fallback selection when the workspace is empty (first launch, after an import). Keep; it is not a substitute for the workspace restore. | none |
| R02 | 780 | field `selectedRepository` | 1 | active pane | The compat shim. Stays a plain writable field kept in step with the workspace: 13 test lines in 7 test files assign it directly (see "Tests that pin the shim"). | 15b (`4f54b27c9`) |
| R03 | 1058 | assisted-commit config thunk | 1 | active pane | Resolved above: a getter. | none |
| R04 | 1332 | `wireupStoreEventHandlers`, `accountsStore.onDidUpdate` calls `refreshSelectedRepositoryAfterAccountChange()` | 1 | every visible pane | Accounts changed: every visible repository may change its account and PR updater (see R22). | 15c (`271b59168`) |
| R05 | 1533-1534 | `getSelectedState` | 2 | active pane | Builds `selectedState`. Extract the body into `getSelectionFor(repository)` so every pane reuses it; `getSelectedState()` becomes `getSelectionFor(this.selectedRepository)`. | 15b (`4f54b27c9`) |
| R06 | 1580 | `getState`, `selectedState:` | 1 | active pane | `getState` also gains `workspace` and `workspacePaneSelections`. | 15b (`4f54b27c9`) |
| R07 | 2914-2991 | `_selectRepository` | 10 | MIXED | Split: the focus path (set `selectedRepository` at 2946, persist `LastSelectedRepositoryIDKey` at 2963, recent list, tutorial reset at 2935, `notificationsStore.selectRepository` at 2987) stays active pane. The service stops at 2949-2952 are every visible pane: the fetcher and PR updater stops become `syncVisibleRepositoryServices()`; the pruner stop stays. Entry hook: show the repository in the workspace (`'tab'` mode) before the focus path. | 15b (hook, `4f54b27c9`), 15c (services, `271b59168`) |
| R08 | 3039, 3055, 3066 | `_selectRepositoryRefreshTasks` (3037-3074) | 3 | MIXED | Split: the abort guard `this.selectedRepository !== repository` (3055) and the refresh, issues, mentionables and PR list work stay active pane. The fetcher and PR updater stop/start (3062-3067) move to `syncVisibleRepositoryServices()`; `withInitialSkew = !previouslySelectedRepository` (3066) becomes `!backgroundFetchLaunchDone` (set once after the launch selection in `loadInitialState`; every fetcher started during the launch is skewed, later ones fetch at once). The pruner lines (3064, 3069) stay. | 15c (`271b59168`; launch skew `df322d96a`) |
| R09 | 3180 | `fetchPullRequest`, `repository.id === this.selectedRepository?.id` | 1 | active pane | Prefers the focused repository when a PR URL matches several. | none |
| R10 | 3428, 3583, 4368, 4408, 4481, 7377, 10793, 10842, 10903, 10912, 11010, 11159, 12283, 13516, 15003 | `updateMenuLabelsForSelectedRepository()` calls | 15 | active pane | Menu labels follow focus. 11159 is inside `_setAppFocusState` (R25) and 12283 inside `onPullRequestChanged` (R28). `_selectRepository` does NOT call it: no line in `_selectRepository` / `_selectRepositoryRefreshTasks` (2910-3075) calls `updateMenuLabelsForSelectedRepository` or `updateMenuItemLabels` (the only callers of `updateMenuItemLabels` are 3785, 3787 and 5243). Labels reach the menu through `_selectRepositoryRefreshTasks` -> `_refreshRepository` -> `refreshRepositoryCore` (5242-5243, R17), so a future light focus path that skips the refresh must call `updateMenuLabelsForSelectedRepository()` itself or the menu keeps the previous pane's labels. | none (15b keeps the label update on the focus path) |
| R11 | 3597 | `isWorktreeDropdownVisible` | 1 | active pane | Header control of the focused repository. (`updateResizableConstraints`, 3613, uses it with `window.innerWidth`; the per-pane sidebar maximum is applied in 16a.) | none |
| R12 | 3778-3785 | `updateMenuLabelsForSelectedRepository` | 5 | active pane | Reads `getState().selectedState`. | none |
| R13 | 3801-3851 | `updateMenuItemLabels` | 11 | active pane | Menu item labels for the focused repository. | none |
| R14 | 3878-3915 | `updateRepositorySelectionAfterRepositoriesChanged` | 20 | MIXED | Split: repairing the selection (3878-3913; LastSelected at 3893, first unsnoozed at 3904) stays active pane; it is also the only hook that sees removed repositories (every tab). 15b first calls `pruneWorkspaceRepositories` (known = repositories + cloning repositories); when tabs remain, the new selection is the workspace's active repository, otherwise the upstream fallback applies. Callers: 1348 (`repositoriesStore.onDidUpdate`), 3313 (`loadInitialState`), 11290 (`_updateRepositoryAccount`), 11383 (`_updateAccountRepositories`). The name stays (two tests overwrite it). It matches only `this.repositories`, so the selection jumps off a clone (plan Decision 17). | 15b (`4f54b27c9`, `cdce3cc83`) |
| R15 | 3958 | `publishRepositoryStatus` calls the conflicts flow when `isSelectedRepository` | 1 | active pane | The conflicts popup is for the focused repository; focusing an inactive pane refreshes it and triggers then. | none |
| R16 | 5152-5153 | `refreshRepositoryCore`, recovered worktree (5148-5160) | 2 | MIXED | Split: the guard already selects the recovered repository only when it belonged to the selected one (active pane) and otherwise refreshes it; it does not steal focus (the preliminary claim was wrong). The tab part is missing: `repositoriesStore.switchWorktree` returns an existing row (different id) or updates the same row in place (same id). When the ids differ, `replaceRepository(missing.id, recovered.id)` the tab (it also closes the old tab when the recovered repository already has one); when equal, nothing. The other two callers of `recoverMissingWorktree` (through `recoverMissingRepository`) have the same gap: H08, H09. With 2-3 visible repositories: pane B's tab keeps the missing repository's id after its worktree is recovered into a different row, so B keeps showing the missing view while the recovered row is refreshed (or already sits in pane A). | 15b (`4f54b27c9`) |
| R17 | 5242 | `refreshRepositoryCore`, `updateMenuItemLabels` if selected | 1 | active pane | Menu labels follow focus. | none |
| R18 | 5425-5430 | `getRepositoriesForIndicatorRefresh` (5412-5432) | 4 | every visible pane | Exclude every visible repository id (the watcher refreshes them) and keep excluding the selected id even when the workspace is empty. Pinned by `app-store-indicators-test.ts:103` "excludes the selected repository when its instance has changed". | 15c (`271b59168`) |
| R19 | 5722-5723 | `_updateCommitIdentitySettings` refreshes the author of the selected repository | 2 | every visible pane | Each visible pane shows its own commit author. | 15c (`271b59168`) |
| R20 | 6058-6059 | `updateCheckoutProgress` (emit only if selected) | 2 | every visible pane | A checkout in a visible pane must re-render that pane. | 15c (`271b59168`) |
| R21 | 6672-6673 | `isSelectedRepository` | 2 | active pane | The helper stays. `isVisibleRepository(repository)` is added next to it for the visible-pane sites (R19, R20, R24, R26, R27). | 15c (`271b59168`) |
| R22 | 6705-6706 | `refreshSelectedRepositoryAfterAccountChange` | 2 | every visible pane | Restart each visible repository's PR updater and refresh its GitHub repository. Name kept. | 15c (`271b59168`) |
| R23 | 6807-6808 | `_snoozeRepository` (6795-6810) | 2 | MIXED | Split: reselecting the first unsnoozed repository when the focused one is snoozed (6810) stays active pane; a snoozed repository that has a tab in any pane, or hidden, is the every-tab part. Decision 10: snoozing closes the tab first, then the active-pane repair runs. | 15b (`4f54b27c9`) |
| R24 | 7174 | `updatePushPullFetchProgress` (emit if selected) | 1 | every visible pane | Progress in a visible, unfocused pane must re-render. | 15c (`271b59168`) |
| R25 | 11161-11162 | `_setAppFocusState` (11142-11172) | 2 | every visible pane | PR updaters start on app focus and stop on blur, for every visible repository (11162 starts only the selected one today; 11170 stops). 11159 is the menu-label call (R10). | 15c (`271b59168`) |
| R26 | 11291 | `_updateRepositoryAccount`, refresh author if selected | 1 | every visible pane | Each visible pane shows its own author. | 15c (`271b59168`) |
| R27 | 12028 | `updateRevertProgress` | 1 | every visible pane | A revert in a visible pane must re-render that pane. | 15c (`271b59168`) |
| R28 | 12277-12282 | `onPullRequestChanged` (12261-12287) | 3 | active pane | `emitUpdate` is unconditional; only the menu labels (12283) are guarded by the selection. Nothing to change (the plan's 15c line for this method is a no-op). | none |
| R29 | 12755-12756 | `_resolveCurrentEditor`, `updateCurrentTutorialStep(selected)` | 2 | active pane | The tutorial follows focus. | none |
| R30 | 13987-13988, 14001-14002, 14035-14036, 14049-14050, 14062-14063, 14076-14077 | `onChecksFailedNotification`, `onPullRequestReviewSubmitNotification`, `onPullRequestCommentNotification` | 12 | active pane | `this.selectedRepository ?? _selectRepository(repository)` then compares hashes to decide whether to show the popup now. Unchanged; the popups carry their repository (17 renders popups from `popup.repository`). | none |
| R31 | 14968 | `_createPushProtectionBypass` | 1 | failed push repository | Uses the repository captured from the failed push (see X03). | fixed (Task 22a) |

Sum of the Sites column: 114.

### Service rows (single-instance services; a second grep, 36 lines)

`grep -nE 'currentBackgroundFetcher|currentBranchPruner|(start|stop)(BackgroundFetching|BackgroundPruner|PullRequestUpdater)|_testPruneBranches' app/src/lib/stores/app-store.ts`. Lines 3066 and 11162 are also in R08 and R25.

| Row | Line(s) | Symbol | Lines | Class | Reason | Task |
|---|---|---|---|---|---|---|
| S1 | 783, 2949, 3062, 3066, 3117, 3118, 3121, 3252, 3256, 3275 | `currentBackgroundFetcher`, `startBackgroundFetching`, `stopBackgroundFetching` | 10 | every visible pane | Spec: one fetcher per visible repository. Becomes `backgroundFetchers: Map<number, ...>`. `startBackgroundFetching` calls `fatalError` when one exists (3256): the Map version must not. | 15c (`271b59168`) |
| S2 | 785, 2952, 3064, 3069, 3076, 3077, 3081, 3085, 3086, 3099, 3100, 12992, 12993, 12997 | `currentBranchPruner`, `startBackgroundPruner`, `stopBackgroundPruner`, `_testPruneBranches` | 14 | active pane | Pruning runs for the focused repository only; upstream starts it on selection. Stays single and follows focus. (`_testPruneBranches` is at 12992, not 12993 as the preliminary said.) | none |
| S3 | 2950, 3063, 3067, 3137, 3143, 3150, 3153, 3154, 6720, 6721, 11162, 11170 | `startPullRequestUpdater`, `stopPullRequestUpdater` | 12 | every visible pane | Spec: one PR updater per visible repository, only while the app is focused. `PullRequestCoordinator` holds a single `currentPullRequestUpdater` (`pull-request-coordinator.ts:27`, 198-218): needs `syncPullRequestUpdaters(targets)`. | 15c (`83abea55a`, `271b59168`) |

### Hook rows (selection writers and tab-lifecycle sites that the selection grep does not match)

| Row | Line(s) | Symbol | Class | Split (MIXED) / reason | Task |
|---|---|---|---|---|---|
| H01 | 8714-8767 (select at 8762) | `switchWorktreeCore` | MIXED | Split: selecting the resulting repository (focus path) stays active pane; when `result.repository.id` differs from the old one, `replaceRepository(old, new)` runs first so the pane's tab is replaced instead of a second tab being added (it also handles "the new one already has a tab": closes the old tab, shows or focuses the existing one). Same id: nothing to replace. | 15b (`4f54b27c9`; the narrower rule of the 15b brief: the tab is replaced only when the new repository has none, see the 15b report, concern 2) |
| H02 | 8943-8968 (select at 8966) | `moveCurrentWorktree` | MIXED | Split: as H01 (select the result = active pane; `replaceRepository(old, new)` of the tab first when the ids differ). | 15b (`4f54b27c9`; as H01, the 15b brief's narrower rule) |
| H03 | 8020 | `_clone` | every visible pane | The cloning repository gets a tab; on success the `CloningRepository` (id >= 1_000_000) is replaced in place by the added `Repository` (`cloneTabPaths`, `replaceRepository` through `pruneWorkspaceRepositories`). | 15b (`4f54b27c9`, `cdce3cc83`) |
| H04 | 8094, 11845, 11901, 11922 | `_removeCloningRepository`, `_removeRepository`, `removeRepositoryCore` | every visible pane | Removing a repository or a cloning repository must remove its tab. `cloningRepositoriesStore.onDidUpdate` (1302) only emits, so today nothing prunes. | 15b (`4f54b27c9`) |
| H05 | 11939-11978 (selects at 11961, 11976) | `_cloneAgain` | MIXED | Split: selecting the cloning repository then the result is the focus path (active pane); the tab must be replaced by path (`cloneTabPaths`), not duplicated. | 15b (`4f54b27c9`, `cdce3cc83`, `d00e88125`) |
| H06 | 3915, 5155, 6810, 8762, 8966, 11961, 11976, 13988, 14036, 14063; `dispatcher.ts:450-454` | all callers of `_selectRepository(` | active pane | They all go through the one entry, so the hook in `_selectRepository` (R07) covers them. | 15b (`4f54b27c9`) |
| H07 | 1314-1335, 1346-1348 | `wireupStoreEventHandlers`: `accountsStore.onDidUpdate` (R04), `repositoriesStore.onDidUpdate` (calls R14) | every visible pane | The only subscriptions that must call the prune. | 15b (`4f54b27c9`) |
| H08 | 2973 (`recoverMissingRepository` 5032-5062, `recoverMissingWorktree` call at 5056, 5077-5130) | `_selectRepository`: `refreshedRepository = await this.recoverMissingRepository(repository)` | MIXED | Split: selecting and refreshing the recovered repository stays active pane; the tab part is missing. `recoverMissingRepository` returns the same row for the regular and gitDir recoveries (5044-5053), but `recoverMissingWorktree` -> `repositoriesStore.switchWorktree` (`repositories-store.ts` 676-701) returns an EXISTING row with a different id when another repository already sits at the main worktree path (685-690). When `refreshedRepository.id !== repository.id`, `replaceRepository(repository.id, refreshedRepository.id)` the tab (closes the old tab and shows or focuses the existing one when the recovered repository already has a tab). With 2-3 visible repositories: focusing pane B's missing repository recovers into the repository that pane A already shows, so B keeps a tab for a repository that is now an alias of A's. | 15b (`4f54b27c9`) |
| H09 | 5017-5030 (call at 5022 -> `recoverMissingRepository` 5032 -> `recoverMissingWorktree` 5056, 5077) | `_refreshOrRecoverRepository`, reached by `dispatcher.refreshRepository` (`dispatcher.ts` 544-545): the window-focus refresh (`ui/index.tsx` 401, every visible pane after 15c), the missing-repository retry (`missing-repository.tsx` 160-162, `checkAgain`), `showRepositorySettingsFor` (`app.tsx` 3815) and the dispatcher's rebase and cherry-pick flows | every visible pane | It runs for any repository, focused or not; the recovered row (5022-5025 then `_refreshRepository(updatedRepository)`) may have a different id (see H08). When the ids differ, `replaceRepository(missing, recovered)` the tab of the missing repository (any pane or hidden), then refresh. With 2-3 visible repositories: the focus refresh of an unfocused missing pane recovers it into another row and leaves its tab (and the pane's missing view) on the stale id. | 15b (`4f54b27c9`) |

### Sites with no selection-grep match

| Row | Line(s) | Symbol | Class | Reason | Task |
|---|---|---|---|---|---|
| X01 | 5248 (and 1198-1212) | `refreshRepositoryCore` calls `updateCurrentTutorialStep(repository)` for ANY refreshed repository, which overwrites the global `currentOnboardingTutorialStep` | active pane | BUG once more than one repository refreshes: the tutorial assessor returns `NotApplicable` for a non-tutorial repository, so the live refresher (15c) or the window-focus refresh of an unfocused pane flips the tutorial step. Fix in 15c: guard the call with `isSelectedRepository(repository)`. The other callers (1256-1281: `_resumeTutorial`, `_pauseTutorial`, `_skipPickEditorTutorialStep`, `_markPullRequestTutorialStepAsComplete`, `_markTutorialCompletionAsAnnounced`) take a repository from the tutorial UI and are fine. | 15c (`271b59168`) |
| X02 | `notifications-store.ts` 76, 96-106, 151-389, 501-510 | `NotificationsStore.repository` (fed by `notificationsStore.selectRepository`, `app-store.ts:2987`) | active pane | Notifications follow the focused repository. | none (product decision; README Known limitations) |
| X03 | `app.tsx` 3456-3470, 3510; `app-store.ts` 14963 | `openBypassPushProtection`, `bypassPushProtection`, `_createPushProtectionBypass` | failed push repository | The push error carries its repository through the popup and the bypass callback independently of pane focus. | fixed (Task 22a) |
| X04 | 959, 1317, 1669, 1865, 1882, 1889, 1905, 1912, 1929, 2923 | `cachedRepoRulesets`: field (959), reset on account change (1317, `wireupStoreEventHandlers`), handed to the UI (1669, `getState`), captured and compared in `refreshBranchProtectionState` (1822; 1865, 1882, 1889, 1905, 1912), written by `_updateCachedRepoRulesets` (1926-1929), replaced in `_selectRepository` (2915-2923) | MIXED | Not "performance only": the Map identity is a staleness token. `refreshBranchProtectionState` captures it at 1865 and DISCARDS its result when the Map was replaced (1889, 1912). Split: the reset on account or endpoint change (1317) is right and stays; the replacement on a plain repository-id change (2915-2923: `previouslySelectedRepository.id !== repository.id`) must go, and the staleness check must compare something only an account change bumps (for example a generation counter) instead of the Map identity. With 2-3 visible repositories (Decision 8): focusing pane A replaces the Map, so pane B's in-flight branch-protection and rules result (callers 1740, 6567, 7473, 7874, 8572) is silently dropped and B's `currentBranchProtected` and `currentRepoRulesInfo` stay stale until its next refresh. | 15b (`4f54b27c9`) |
| X05 | `app.tsx` 304; uses 965, 983, 1006, 3586, 4487 | `repositoryViewRef` | active pane | Only the active pane's `RepositoryView` receives the ref (`setFocusHistoryNeeded` and the like). | 16a (`ef2baabcd`) |
| X06 | 884, 2314, 2315, 2319, 2332, 2335 (`grep -c currentMergeTreePromise` = 6); `_initializeCompare` 2086, call from `refreshRepositoryCore` at 5246 | `currentMergeTreePromise`, in `updateCompareToBranch` (2256-2340) | every visible pane | One in-flight promise for the whole store, not one per repository. `updateCompareToBranch` sets `mergeStatus: Loading` for ITS repository (2302-2308) and then, when the shared promise is set (2314-2315), returns the promise that belongs to ANOTHER repository, so its own `mergeStatus` is never replaced and stays Loading. Reachable from `refreshRepositoryCore` (5246 -> `_initializeCompare` 2086 -> `_executeCompare` 2145 -> `executeCompareReadCore` 2155 -> 2244/2250) for a repository whose compare tab has a branch comparison active. With 2-3 visible repositories: the window-focus loop (I02) refreshes every visible pane at once, so the second repository's merge preview spins forever. Key the promise by repository id (`Map<number, Promise<void>>`). | 15c (`271b59168`) |
| X07 | 885, 2720, 2721, 2750, 2754, 2755 (`grep -c currentCommitFilterPromise` = 6) | `currentCommitFilterPromise`, in `_updateCommitSearchQuery` (2712-2757) | every visible pane | Same shape as X06 but it only serializes: a commit search in pane B waits (2720-2722) for pane A's batch load, then continues; the result is per repository and correct. The first finisher resets the shared slot to null (2755) while the other's promise may still be pending, so later searches stop waiting for it. Noted, not fixed: no wrong result. | none |
| X08 | 792, 1599, 2951, 4147, 4148, 4300, 4301, 11015, 11020, 11021, 11022, 11026, 11030 (13 lines that contain `_clearBanner` or `currentBanner`); rendered at `app.tsx` 3710 (`renderBanner`, 4398; reads `this.state.currentBanner` at 4408) | `currentBanner` (one window-wide slot) and `_clearBanner()` in `_selectRepository` (2951); read by `_triggerConflictsFlow` (4127; 4147-4148) and cleared by `clearConflictsFlowVisuals` (4288; 4300-4301); `_setBanner` 11014-11015, `_clearBanner` 11020-11030 | unrelated | No pane owns the banner. Accepted (controller ruling: keep the upstream behaviour). With 2-3 visible repositories: every focus change clears the banner (2951), so a conflicts banner raised for pane B's repository disappears when pane A takes focus; focusing B again re-runs `_triggerConflictsFlow` (R15) and shows it again. | none |
| X09 | 4342 (`changeRepositorySectionReadCore` 4319; `_changeRepositorySection` 4305; callers 8263, 8355, 8412, 10236, 10296, `dispatcher.ts` 462) | `document.getElementById('repository-sidebar')` then `.tab-bar-item.selected` `.focus()`, only when `forceButtonFocus` is true, which only `_undoCommit` (8302; call at 8355-8358) passes | every visible pane | A duplicate-id consumer: it finds the FIRST `repository-sidebar` in the DOM, not the pane of the repository whose commit was undone, so the tab button focus lands in the wrong pane (`app.tsx` 1653-1654 is the other consumer, A14). With 2-3 visible repositories: undoing a commit in pane B focuses pane A's selected tab button. Scope the lookup to the pane of the undone repository (`getElementByIdInPane`, or find the sidebar from that repository's pane). Fixed: `findRepositorySidebar` finds the pane root by `data-pane-id`; one pane keeps the document lookup; a repository in no pane focuses nothing. Test `X09: undo commit focuses ...`. | 17 (`2eaa22eaa`) |

## app/src/ui/app.tsx (95 sites, 33 rows)

`this.state.selectedState` is the active pane's selection, so every row that only reads it is `active pane` until 16a renders panes from `workspacePaneSelections`.

| Row | Line(s) | Method | Sites | Class | Split (MIXED) / reason | Task |
|---|---|---|---|---|---|---|
| A01 | 79, 1158, 1167, 1168, 1170, 1195, 1198, 1201, 1202 | `setWindowSelectedRepository` import, `componentDidMount`, `componentDidUpdate`, `getSelectedRepositoryPath`, `updateSelectedRepository` | 9 | active pane | Sends the focused repository's path to the main process (`ipc-shared.ts:90`). Phase 3 gap: the main process routes "open repository" by that single path. Resolved: it stays as the `activePath` source, and `updateWorkspaceSummary` (called from `componentDidMount` and `componentDidUpdate`) also sends the paths of every tab and the focused repository's name (`set-window-workspace-summary`, only when the summary changed). | 19f |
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
| A12 | 1179 | `getWindowTitle` (1178) | 1 | active pane | The title follows the focused repository; 17 moves it into `windowTitleFor`. | 17 (`2eaa22eaa`) |
| A13 | 1406 | `getRepository` (1405) | 1 | active pane | Helper used by 16 callers (see "Users of `getRepository()`"). | none |
| A14 | 1642, 1644 | `onPopupDismissed` (1631) | 2 | MIXED | Split: reading the selection (active pane) is right; the `querySelector('#repository-sidebar button.commit-button')` (1653-1654) queries the first pane in the DOM, so scope the query to the active pane (`queryInActivePane`). The other `repository-sidebar` consumer is in the store: X09. | 17 (`2eaa22eaa`) |
| A15 | 2603 | `popupContent`, `preselectedRepositoryIds` | 1 | unrelated | Group-dialog picker. | none |
| A16 | 2710, 2713, 2714, 2719 | `popupContent` `MultiCommitOperation` (2709-2750) | 4 | MIXED | Split: the popup has `repository` but renders from `selectedState`; render from `repositoryStateManager.get(popup.repository)`, keeping the missing-state guard. | 17 (`2eaa22eaa`) |
| A17 | 2949, 2951, 2952, 2960 | `popupContent` `UnreachableCommits` (2948-2975) | 4 | MIXED | Split: the popup carries no repository, so it can only use the selection. Add `repository: Repository` to the popup (and to `dispatcher.showUnreachableCommits`) and render from it. | 17 (`2eaa22eaa`) |
| A18 | 3273, 3274 | `popupContent` `AddWorktree` (3271-3287) | 2 | MIXED | Split: the popup has `repository` but `allBranches` comes from `selectedState`; read it from `popup.repository`'s state. | 17 (`2eaa22eaa`) |
| A19 | 3445, 3447, 3448, 3453 | `getPullRequestState` (3444), used by `popupContent` `StartPullRequest` (2976-3032) | 4 | MIXED | Split: `StartPullRequest` carries `repository: Repository` (`popup.ts:527`) but the case takes its pull-request state from the selection; read it from `popup.repository`'s state. NOT in the plan's Task 17 list: add it there. | 17 (`2eaa22eaa`) |
| A20 | 3719, 3720, 3730 | `renderRepositoryList` (3718) | 3 | active pane | Highlights the focused repository in the list foldout. | none |
| A21 | 3811 | `showRepositorySettingsFor` (3807) | 1 | active pane | Parameter-driven; the selection is read only as an optimization. | none |
| A22 | 3832, 3834, 3835, 3836 | `viewOnGitHub` (3825) | 4 | active pane | Uses the selected state only when it is for the same repository; no regression against upstream. | none |
| A23 | 3921 | `onOpenInExternalEditor` (3920) | 1 | MIXED | Split: the callback is handed to every pane's `RepositoryView` (4538) but resolves the repository from the active selection. Bind it to the pane's repository in `renderRepository` so an unfocused pane opens its own file. The `StartPullRequest` popup (3029) hands out the same handler; it needs the popup's repository (see A19), so 17 passes it there. | 16a (panes, `ef2baabcd`), 17 (popup, `2eaa22eaa`) |
| A24 | 3968 | `renderRepositoryToolbarButton` (3967) | 1 | active pane | App-wide toolbar button. | none |
| A25 | 4050 | `onRepositoryToolbarButtonContextMenu` (4049) | 1 | active pane | Context menu for the focused repository. | none |
| A26 | 4074 | `onRepositoryToolbarButtonContextMenu`, `preselectedRepositoryIds: [repository.id]` | 1 | unrelated | Group-dialog picker. | none |
| A27 | 4139 | `renderPushPullToolbarButton` (4138) | 1 | active pane | With 2+ panes it renders in the active pane's header (Decision 5; single instance). | 16a (`ef2baabcd`) |
| A28 | 4221 | `showCreateBranch` (4220) | 1 | active pane | Action for the focused repository. | none |
| A29 | 4245 | `openPullRequest` (4244) | 1 | active pane | Action for the focused repository. | none |
| A30 | 4263 | `startPullRequest` (4262) | 1 | active pane | Action for the focused repository. | none |
| A31 | 4304 | `renderBranchToolbarButton` (4303) | 1 | active pane | With 2+ panes it renders in the active pane's header. | 16a (`ef2baabcd`) |
| A32 | 4352 | `renderWorktreeToolbarButton` (4347) | 1 | active pane | With 2+ panes it renders in the active pane's header. | 16a (`ef2baabcd`) |
| A33 | 4478, 4479, 4483, 4490, 4491, 4492, 4535, 4556, 4558, 4559, 4560, 4564, 4567, 4568, 4571, 4574, 4579 | `renderRepository` (4457-4581) | 17 | every visible pane | Becomes one render per pane from `workspacePaneSelections`; with one pane it stays the upstream path. (17 grep lines, not 18.) Two props of this split are global state that must not reach every pane unchanged: `focusCommitMessage` (4515) and `currentTutorialStep` (4540); see the two rows at the top of the pane-scoping table. | 16a (`ef2baabcd`) |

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
| 4657 | `onViewCommitOnGitHub` (4656) | MIXED | Split: the callback is handed to every pane's `RepositoryView` (4502) but resolves the repository from the active selection (a commit in an unfocused pane would link the focused repository). Bind it to the pane's repository in `renderRepository`. | 16a (`ef2baabcd`) |

Other methods in `app.tsx` that handle the selection without a grep line: `onResumeTutorialRepository` (919, tutorial, active pane, none), `onExitTutorialToHomeScreen` (3531) and `onExitTutorial` (3951, tutorial and global, none), `onBranchCreatedFromCommit` (3585, uses `repositoryViewRef`, X05, 16a), `onSelectionChanged` (4651, calls `dispatcher.selectRepository(repository, true)`; one of the selection writers below, 15b routes it).

## Other files

| Row | File:line | Symbol | Sites | Class | Reason | Task |
|---|---|---|---|---|---|---|
| M01 | `app/src/lib/menu-update.ts` 165-414 | `getRepositoryMenuBuilder` (all 23 lines: 165-173, 195-202, 211, 237-240, 365-366, 380-383, 410-414) | 23 | active pane | Enables menu items for the focused repository. | none |
| I01 | `app/src/ui/index.tsx` 166-170 | crash-report extras (`extra.selectedState`, `extra.selectedRepositorySection`) | 4 | unrelated | Diagnostics only. | none |
| I02 | `app/src/ui/index.tsx` 393-401 | window `focus` handler refreshes the selected repository | 4 | every visible pane | Decision 9: refresh every visible pane on window focus (`getVisibleRepositories()`), then `setAppFocusState(true)` as now. | 15c (`271b59168`) |
| L01 | `app/src/ui/repositories-list/repositories-list.tsx` 75, 192, 194, 199, 203, 1343 | `selectedRepository` prop and `getSelectedListItem` | 6 | active pane | Row highlight of the focused repository. | none |
| L02 | same file 1142, 1153, 1727 | `preselectedRepositoryIds` | 3 | unrelated | Group-dialog picker. | none |
| N01 | `app/src/ui/no-repositories/no-repositories-view.tsx` 65, 88, 213, 228, 235, 239, 250, 260, 261, 268, 269 | selected `IAPIRepository` to clone | 11 | unrelated | Clone picker. | none |
| C01 | `app/src/ui/clone-repository/cloneable-repository-filter-list.tsx` 91, 93, 96 | selected `IAPIRepository` | 3 | unrelated | Clone picker. | none |
| G01 | `app/src/ui/create-repository-group/create-repository-group-dialog.tsx` 28, 40, 60, 136, 213, 229, 232, 234, 237, 246, 249, 259 | `preselectedRepositoryIds`, `selectedRepositoryIds` | 12 | unrelated | Group picker. (The preliminary gave the path `app/src/ui/create-repository-group-dialog.tsx`, which does not exist.) | none |
| P01 | `app/src/models/popup.ts` 405 | `preselectedRepositoryIds` | 1 | unrelated | Popup field of the group dialog. | none |
| W01 | `app/src/main-process/app-window.ts` 37, 332, 333, 336, 337, 340, 341, 553, 554 | `selectedRepositoryPath`, `setSelectedRepositoryPath`, `hasSelectedRepositoryPath`, `AppWindowWithSelectedRepository` | 9 | active pane | Phase 3 gap: the main process knows one path per window. Resolved: `selectedRepositoryPath` and `setSelectedRepositoryPath` stay (the focused pane's path, the `activePath` of a routing candidate); `workspaceSummary` and `setWorkspaceSummary` hold the paths of every tab; `hasSelectedRepositoryPath` and `AppWindowWithSelectedRepository` are removed (nothing calls them: `windowsByFocus` lists the loaded windows). | 19f |
| W02 | `app/src/main-process/main.ts` 199, 201, 205 | `findWindowForRepositoryPath` (197; caller at 449) | 3 | active pane | Same Phase 3 gap: routing by the focused path only. Resolved: the name and the caller (`handleCLIAction`) stay; the body calls `pickWindowForRepositoryPath` over `windowsByFocus()` (loaded windows, the most recently focused first), matching a window's focused path or any of its tab paths, through `normalizeRepositoryPath`. | 19f |
| W03 | `app/src/main-process/main.ts` 723 | `set-window-selected-repository` handler (channel declared at `ipc-shared.ts:90`, which the grep cannot see) | 1 | active pane | Same Phase 3 gap. Resolved: the handler stays (the `activePath` source); a second handler, `set-window-workspace-summary`, stores the tab paths after `parseWindowWorkspaceSummary` has checked the payload, and `get-move-tab-targets` lists the other windows from those summaries. | 19f |
| W04 | `app/src/ui/main-process-proxy.ts` 254 | `setWindowSelectedRepository` | 1 | active pane | Same Phase 3 gap. Resolved: it stays (the `activePath` source); `setWindowWorkspaceSummary` and `getMoveTabTargets` are added beside it. | 19f |
| D01 | `app/src/lib/app-state.ts` 126 | `IAppState.selectedState` | 1 | active pane | Stays as the shim; 15b adds `workspace` and `workspacePaneSelections` beside it. | 15b (`4f54b27c9`) |
| T01 | `app/src/lib/assisted-commit/types.ts` 54 | `IAssistedCommitConfiguration.selectedRepository` | 1 | active pane | Field declaration; the value is a getter (see "Resolved"). | none |
| T02 | `app/src/lib/assisted-commit/readers.ts` 326 | `deferRefresh` | 1 | active pane | Resolved above. | none |

## Selection write entry points

The ways a new selection starts, so that 15b knows where the workspace has to follow. All end in `AppStore._selectRepository` (R07) through `dispatcher.selectRepository` (`dispatcher.ts:450-454`), so one hook there covers them; the list is for the 15b tests and for 16b.

| File:line | Caller | Class | Task |
|---|---|---|---|
| `app.tsx` 1350, 1369 | drag and drop of folders: select an added or existing repository | active pane | 15b (hook in R07, `4f54b27c9`) |
| `app.tsx` 4652 | `onSelectionChanged`: the repository list foldout | active pane | 15b (hook in R07, `4f54b27c9`); 16b (list split, `920cef3ae`, `08b8c585d`) |
| `dispatcher.ts` 1031, 1046 | clone: select the cloning repository, then the added repository | active pane | 15b (hook in R07, tab lifecycle H03; `4f54b27c9`, `cdce3cc83`) |
| `dispatcher.ts` 2545 | `openPullRequestFromUrl` | active pane | 15b (hook in R07, `4f54b27c9`) |
| `dispatcher.ts` 2608 | CLI `open-repository` (with `persistSelection`) | active pane | 15b (hook in R07, `4f54b27c9`) |
| `dispatcher.ts` 2758, 2776 | `openOrCloneRepository`, `openOrAddRepository` | active pane | 15b (hook in R07, `4f54b27c9`) |
| `repositories-list.tsx` 1699 | `onShowWorktrees` | active pane | 15b (hook in R07, `4f54b27c9`) |
| `add-repository/create-repository.tsx` 302, `add-repository/add-existing-repository.tsx` 317 | create or add a repository | active pane | 15b (hook in R07, `4f54b27c9`) |
| `notifications/pull-request-checks-failed.tsx` 425, `pull-request-review.tsx` 157, `pull-request-comment.tsx` 148 | notification popups | active pane | 15b (hook in R07, `4f54b27c9`) |
| `app-store.ts` 3915, 5155, 6810, 8762, 8966, 11961, 11976, 13988, 14036, 14063 | store internals (R14, R16, R23, H01, H02, H05, R30; listed as H06) | active pane | 15b (hook in R07, `4f54b27c9`) |

## Pane-scoping and duplicate-id sites (not selection reads)

Sites that act in every pane, or look an element up by an id that two panes repeat. The key handlers all start with a `defaultPrevented` guard, so only the first registered (mounted) handler acts, not every pane; the problem is therefore "the wrong pane" rather than "all panes".

Class here is the pane the site is meant to act for.

| File:line | Site | Class | Problem with 2+ panes | Task |
|---|---|---|---|---|
| `ui/app.tsx` 4515 (`renderRepository`); flag set by `goToCommitMessage` 650-653 (called at 531) -> `dispatcher.setCommitMessageFocus(true)` -> `AppStore._setCommitMessageFocus` 8599; state field `app-store.ts` 790, 1587; `ui/repository.tsx` 77, 393; `ui/changes/sidebar.tsx` 80, 549; `ui/changes/commit-message.tsx` 524, 590-593, 752-759 | `focusCommitMessage={state.focusCommitMessage}` | active pane | One global flag, passed to every pane. Every mounted `CommitMessage` focuses its summary on mount and when the flag flips (524; 590-593 -> `focusSummary` 752-759) and each one then calls `onCommitMessageFocusSet` (`changes/filter-changes-list.tsx` 1432, 1498-1499 -> `setCommitMessageFocus(false)`), which resets the flag, so the LAST pane in DOM order wins the focus, not the active pane (the menu command "Go to Commit Message" focuses another repository's summary box). Fix: pass `focusCommitMessage && isActivePane`. | 16a (`ef2baabcd`) |
| `ui/app.tsx` 4540 (`renderRepository`; the other four reads of the step, 3954, 4209, 4337 and 4695, are in the app chrome or the active pane's header and follow focus: active pane, none); `ui/repository.tsx` 128, 411, 729, 737, 762, 967, 973 | `currentTutorialStep={state.currentOnboardingTutorialStep}` | MIXED | Split: the global step stays one value that follows focus (store side: X01, R29; `_selectRepository` resets it to `NotApplicable` at 2935 when focus moves to a non-tutorial repository). The per-pane prop must be derived: `repository.tsx` acts on it with no repository check (shouldNudgeToCommit 411, `TutorialDone` 729-739, `renderTutorialPane` 762, `TutorialPanel` 967-973), so while the tutorial repository's pane has focus every OTHER pane receives the valid step and renders `TutorialPanel` / `TutorialWelcome` for its own, non-tutorial repository. Fix: pass the step only to the pane whose repository `isTutorialRepository`, `TutorialStep.NotApplicable` to the others. (The tutorial pane itself loses its panel while another pane has focus; accepted, the tutorial follows focus.) | 16a (`ef2baabcd`) |
| `ui/repository.tsx` 874, 903-918 | window `keydown` `onGlobalKeyDown` (Ctrl+Tab section toggle) | active pane | Only the first mounted `RepositoryView` toggles, not the focused one. With 2+ panes there are 2+ tabs, so the capture-phase workspace shortcut (Ctrl+Tab cycles tabs) calls `preventDefault` first and covers it. | 16b (`920cef3ae`) |
| `ui/changes/commit-message.tsx` 523, 1160-1201 (guard at 1179) | window `keydown` Cmd+Enter commit, `canExcecuteCommitShortcut` | active pane | The first pane whose commit button is enabled commits (1193 or 1197, then `preventDefault` at 1195 or 1199 stops the later panes' handlers at 1179), even when focus is in another pane: `canExcecuteCommitShortcut` (1160-1176) passes whenever no foldout or modal is showing (1174). Correctness bug (it commits the wrong repository). The gating fix is unchanged: act only in the active pane. | 16a (`ef2baabcd`; tests `d867250a6`) |
| `ui/diff/side-by-side-diff.tsx` 334, 2051-2052 (guard at 2052) | window `keydown` Cmd+F | active pane | Only the first mounted diff opens its search. Gate to the active pane. | 16a (`ef2baabcd`; tests `d867250a6`) |
| `ui/diff/side-by-side-diff.tsx` 338 | `document` `find-text` (`showSearch`) | active pane | Fires in EVERY mounted diff. Gate to the active pane. | 16a (`ef2baabcd`; tests `d867250a6`) |
| `ui/diff/side-by-side-diff.tsx` 340-343 | document-level cut/copy (`onCutOrCopy`, guarded by `isEntireDiffSelected`, 456) and `selectionchange` | every visible pane | Each diff handles its own selection; low risk because `isEntireDiffSelected` compares against that diff's own container. Accept. | none |
| `ui/toolbar/push-pull-button-dropdown.tsx` 29 | window `keydown` | active pane | Only while its dropdown is open; one instance (Decision 5). | none |
| `ui/app.tsx` 1145, 1150 | App-level `keydown` | unrelated | App-level and single; workspace shortcuts are added here. | 16b (`920cef3ae`) |
| `ui/repository.tsx` 849 | `<UiView id="repository">` | unrelated | Duplicate id per pane. CSS also selects `#repository` (`styles/ui/_repository.scss:4`); accept. | accepted (Decision 10, accessibility only) |
| `ui/repository.tsx` 591 | `id="repository-sidebar"` | active pane | Duplicate id; queried in TWO places: `app.tsx` 1653-1654 (`onPopupDismissed`, A14) and `app-store.ts` 4342 (`changeRepositorySectionReadCore`, undo commit, X09); both hit the first pane in the DOM. Both consumers are scoped now (A14, X09); the id itself still repeats, styles only (see "Remaining after Task 17"). | 17 (`2eaa22eaa`) |
| `ui/changes/filter-changes-list.tsx` 1962 | `id="changes-list"` | unrelated | Duplicate id; CSS only (`_changes-list.scss:3`). Accept. | accepted (Decision 10, accessibility only) |
| `ui/history/compare.tsx` 193, 216; `commit-graph-sidebar.tsx` 615 (`id="compare-view"`); `selected-commits.tsx` 228 (`id="diff"`), 420 (`id="history"`); `id="diff"` also in `binary-file.tsx` 27, `new-image-diff.tsx` 46, 74, `deleted-image-diff.tsx` 46, 74, `modified-image-diff.tsx` 194, 213 | duplicate ids that CSS and `aria-labelledby` use | unrelated | Duplicates; no `getElementById` consumer. Accept in Phase 2. | accepted (Decision 10, accessibility only) |
| `ui/repository.tsx` 258 (`id="changes-tab"`), 263 (`id="history-tab"`), 268 (`id="compare-tab"`); targets of `aria-labelledby` in `ui/changes/sidebar.tsx` 499, `ui/history/commit-graph-sidebar.tsx` 615 (`history-tab`), `ui/history/compare.tsx` 193, 216 (`compare-tab`) | duplicate ids used only by `aria-labelledby` | unrelated | Accessibility only: the label of pane B's tabpanel resolves to pane A's tab. No `getElementById` or CSS consumer. | accepted (Decision 10, accessibility only) |
| `ui/stashing/stash-diff-viewer.tsx` 73, 156 (`StashDiffViewerId`, `id="stash-diff-viewer"`); `aria-controls` in `ui/changes/filter-changes-list.tsx` 1673, 1709 | duplicate id used only by `aria-controls` | unrelated | Accessibility only, and only when two panes both show a stash entry. | accepted (Decision 10, accessibility only) |
| `ui/history/commit-list.tsx` 713 (`id="commit-list"`; `lib/configure-git-user.tsx` 189 is a dialog example, not a pane); `ui/history/expandable-commit-summary.tsx` 531 (`id="expandable-commit-summary"`, `aria-controls` at 230); `ui/changes/undo-commit.tsx` 37 (`id="undo-commit"`); `ui/changes/continue-rebase.tsx` 59 (`id="continue-rebase"`) | duplicate ids that CSS (`styles/ui/_app.scss` 78-92, `history/_commit-list.scss` 3, `changes/_undo-commit.scss` 1, `changes/_continue-rebase.scss` 3) and `aria-controls` use | unrelated | Styles match every element with the id, so they still apply per pane; no `getElementById` consumer (grep of `app/src`). Accessibility only. | accepted (Decision 10, accessibility only) |
| `ui/diff/side-by-side-diff-row.tsx` 731, 840-841 | `getElementById('line-numbers-<row>-<col>')` | every visible pane | The whitespace hint anchors to the first pane that has that row. Scope to the pane (`getElementByIdInPane`). | 17 (`2eaa22eaa`) |
| `ui/toolbar/branch-dropdown.tsx` 553 (`pr-badge`; `rerun-check-runs` at 554), `ui/toolbar/push-pull-button.tsx` 390 (`push-pull-button-state`) | `getElementById` | active pane | Safe only while one instance exists in the active pane's header (Decision 5). Keep a single instance. | none |

## Tests that pin the shim

15b must keep these passing (or update them deliberately).

- `appStore['selectedRepository'] = x`: 13 lines in 7 test files (12 assignments and one read at `stores/app-store-add-accounts-test.ts:470`). So `selectedRepository` stays a plain writable field.
- `_selectRepository` is replaced by a mock in 4 test files: `ui/assisted-repository-creation-test.tsx:36`, `stores/app-store-add-accounts-test.ts:124`, `stores/app-store-accounts-test.ts:127`, `git/repository-operation-test.ts:1235`.
- `updateRepositorySelectionAfterRepositoriesChanged` is overwritten in `trampoline-credential-helper-test.ts:149` and `stores/assisted-commit-upstream-integration-test.ts:72`.
- `stores/app-store-indicators-test.ts:103` "excludes the selected repository when its instance has changed" pins R18.

## Corrections to the preliminary inventory

1. The `UNCLASSIFIED` row is a getter (not a bug); both assisted-commit rows are `active pane`, not `MIXED` (see "Resolved").
2. `refreshRepositoryCore` recovered worktree (R16) does not "steal focus": the guard at 5151-5153 already selects only when the recovered repository belonged to the selected one. The real gap is the missing `replaceRepository` of the tab (R16, H01, H02, and the two other callers of `recoverMissingWorktree`, H08 and H09).
3. `onPullRequestChanged` (R28) is `active pane`, not `MIXED`: it emits unconditionally. The plan's 15c bullet for it changes nothing.
4. The keydown sites do not "fire in every pane": `defaultPrevented` guards make only the first mounted handler act. Exception: the `find-text` document listener in `side-by-side-diff.tsx` fires in every mounted diff. The Ctrl+Tab row goes to 16b, not 16a.
5. Counts and lines: the `app.tsx` "81" was only `selectedState` lines (the full grep is 95: 81 `selectedState` and 15 `selectedRepository` lines, one line in both); `renderRepository` has 17 lines, not 18; `_selectRepositoryRefreshTasks` is 3037-3074; `updateMenuItemLabels` 3797-3875; `getRepositoriesForIndicatorRefresh` 5412-5432; `_testPruneBranches` 12992-12997; `main.ts` has 4 lines (199, 201, 205, 723) and not 2; `app-window.ts` has 9 (37, 332-333, 336-337, 340-341, 553-554) and not 3; the group dialog is under `ui/create-repository-group/`.
6. Rows the preliminary missed, now in this document: X01 (tutorial step overwritten by any refresh, a bug for 15c), X02, X03, X04, A19 (`StartPullRequest`), A23 and `onViewCommitOnGitHub` (callbacks that every pane shares but that resolve the repository from the active selection), and the selection-writer list.
7. Confirmed unchanged: the `ui/index.tsx` focus handler (I02) and `_setAppFocusState` (R25, 11142-11172) are every-visible-pane sites for 15c, as the preliminary said.

## Amendments in fix round 1

The review of 15a approved the code and found these gaps in this audit. The lexical `grep -c` counts of the "Counts per file" table are unchanged (the review verified them); the added sites have no selection-grep match and are counted in the bullet list under that table. The code is unchanged since `47ba30a34`: every line number above was re-checked against the current tree.

| Finding | Change in this file | Task |
|---|---|---|
| 1. X04 misclassified | X04 is now `MIXED`: the `cachedRepoRulesets` Map identity is a staleness token (captured at 1865, compared at 1889 and 1912); `_selectRepository` replaces it on every repository-id change (2915-2923), so focusing pane A drops pane B's in-flight branch-protection result. Split: keep the reset on account change (1317), drop the selection-driven reset, compare a generation counter. | 15b (`4f54b27c9`) |
| 2. Other callers of `recoverMissingRepository` | H08 (`_selectRepository` 2973) and H09 (`_refreshOrRecoverRepository` 5017-5030, reached by the window-focus refresh and the missing-repository retry), both reaching `recoverMissingWorktree` 5056; R16 cross-references them. When the recovered id differs, `replaceRepository(missing, recovered)` the tab. | 15b (`4f54b27c9`) |
| 3. Pane-prop bugs inside the `renderRepository` split | Two rows at the top of the pane-scoping table: `focusCommitMessage` (4515; the last mounted pane wins the focus) and `currentTutorialStep` (4540; non-tutorial panes would render the tutorial panel). A33 points to them. | 16a (`ef2baabcd`) |
| 4. Single in-flight promises | X06 `currentMergeTreePromise` (a second repository's `mergeStatus` stays Loading; key by repository id) and X07 `currentCommitFilterPromise` (serializes only; noted). | 15c (`271b59168`), none |
| Small | X08 `currentBanner` / `_clearBanner()` in `_selectRepository` (window-wide slot, accepted, per the controller). X09 `document.getElementById('repository-sidebar')` in `changeRepositorySectionReadCore` (4342, undo commit): a duplicate-id consumer; the `#repository-sidebar` row and A14 now name both consumers. | none, 17 (`2eaa22eaa`) |
| m1 | R10: `_selectRepository` does not call `updateMenuLabelsForSelectedRepository` or `updateMenuItemLabels`; labels arrive through `refreshRepositoryCore` 5242-5243 (R17), so a light focus path must keep the update. | none |
| m2 | Duplicate-id table: `#changes-tab`, `#history-tab`, `#compare-tab` and their `aria-labelledby` targets, `stash-diff-viewer` and its `aria-controls`, `#commit-list`, `#expandable-commit-summary`, `#undo-commit`, `#continue-rebase`; all Phase 5 (accessibility and CSS only, no `getElementById` consumer). | accepted (Decision 10, accessibility only) |
| m3 | Cmd+Enter row: the first pane whose commit button is enabled commits even when focus is in another pane, not simply "the first mounted pane"; the fix (active pane only) is unchanged. | 16a (`ef2baabcd`) |

## Remaining after Task 17

Every `getElementById` / `querySelector` consumer of a per-pane id is scoped since `2eaa22eaa` (A14, X09 and the diff-row whitespace hint; `branch-dropdown.tsx` and `push-pull-button.tsx` stay single instances in the active pane's header, Decision 5). What Phase 2 leaves open:

Duplicate ids with 2+ panes (Phase 5; styles still apply per pane, no lookup depends on them):

| Id | Where | Used by | Task |
|---|---|---|---|
| `#repository` | `ui/repository.tsx` (`UiView`) | CSS (`_repository.scss`) | accepted (Decision 10, accessibility only) |
| `#repository-sidebar` | `ui/repository.tsx` | CSS; both lookups scoped (A14, X09) | accepted (Decision 10, accessibility only) |
| `#changes-list` | `ui/changes/filter-changes-list.tsx` | CSS | accepted (Decision 10, accessibility only) |
| `#compare-view`, `#diff`, `#history` | `ui/history/compare.tsx`, `commit-graph-sidebar.tsx`, `selected-commits.tsx`, the image and binary diff views | CSS, `aria-labelledby` | accepted (Decision 10, accessibility only) |
| `#changes-tab`, `#history-tab`, `#compare-tab` | `ui/repository.tsx` | `aria-labelledby` of the tab panels (accessibility only) | accepted (Decision 10, accessibility only) |
| `#stash-diff-viewer` (`StashDiffViewerId`) | `ui/stashing/stash-diff-viewer.tsx` | `aria-controls` in `filter-changes-list.tsx` (accessibility only) | accepted (Decision 10, accessibility only) |
| `#commit-list`, `#expandable-commit-summary`, `#undo-commit`, `#continue-rebase` | `history/commit-list.tsx`, `history/expandable-commit-summary.tsx`, `changes/undo-commit.tsx`, `changes/continue-rebase.tsx` | CSS, `aria-controls` | accepted (Decision 10, accessibility only) |

Other rows left for later phases, unchanged by Phase 2:

- X03 / R31 were fixed in Task 22a. The popup keeps the failed push repository through the bypass request.
- X02: Notifications follow the focused repository by product decision.

Resolved in Phase 3: A01 and W01-W04 (the main process knew one repository path per window; since 19f it knows every window's tab paths).
