# Architecture: a code map of what Pro Max added

For an engineer or an AI agent who has not seen the earlier work. Read [`HANDOVER.md`](HANDOVER.md) first (status,
standing safety rules, resume steps). This file says where the code is and how the parts fit. Every path is
repo-relative; every name was checked against the code at the commit named below.

- Checked at: branch `pro-max/main`, HEAD `122bae837` (Phase 3 tasks 19a to 19j; task 19k then added only test files and
  records). Tags `promax-p1`, `promax-p2` and `promax-p3` exist.
- "What Pro Max added" is measured from the merge commit `6cba9e984` (GitHub Desktop 3.7.1 merged once with Desktop
  Plus, see [`BASES.md`](BASES.md)). Phase 1 ends at tag `promax-p1` (`ed26e3a18`); `729509d44` is the docs commit
  after the Phase 1 gate and the start of the Phase 2 diff; Phase 2 ends at tag `promax-p2` (`f74cbc3a0`).
  The `windows` map, `lastFocusedWindowId`, `findWindowForRepositoryPath`, the `set-window-selected-repository` and
  `open-repository-in-new-window` channels and `AppWindow` itself already existed in that merged base: Pro Max
  extended them, it did not create them.
- Related records: decisions in [`RULINGS.md`](RULINGS.md), open findings in [`DEFERRED.md`](DEFERRED.md), per-task
  status in [`TASK-LOG.md`](TASK-LOG.md), the plan in [`TASKS.md`](TASKS.md), the audit of "one selected repository"
  assumptions in [`SELECTION-AUDIT.md`](SELECTION-AUDIT.md), the visual spec in [`design/DESIGN.md`](design/DESIGN.md).

Short per-directory guides: `app/src/lib/workspace/README.md`, `app/src/ui/workspace/README.md`,
`app/src/main-process/PRO-MAX.md`, `app/test/e2e/README.md`, `script/pro-max/README.md`.

## 1. Overview

One window is one renderer process with one `AppStore`. Pro Max keeps upstream's single-selection model (the store
still has one `selectedRepository`) and puts a workspace on top of it: the window's tabs and up to three panes. The
selected repository is always the one the **active pane** shows. Several windows are several renderers that share the
profile's storage and are coordinated by the main process, which knows only each window's slot, tab paths and the
focused repository's name.

```
 main process (app/src/main-process/)                       one per app
 +----------------------------------------------------------------------------------+
 | main.ts: windows Map, focusOrder, windowSession, reservedSlots, IPC handlers      |
 |  window-restore.ts   restoreWindows(plan)      window-session-file.ts  JSON file   |
 |  tab-move-coordinator.ts  two-phase move       window-session-freeze.ts  flag      |
 |  app-window.ts: BrowserWindow + slot + per-slot bounds + workspace summary         |
 +--------------+-------------------------------+-----------------------------------+
                | URL hash ws= wsmode= keep=    | IPC: kinds, summaries, adopt-tab,
                | (window start)                | window count, drop resolution
 +--------------v-----------+   +----------------v---------+
 | renderer, window slot 0  |   | renderer, window slot 1  |  ...  up to slot 99
 |  ui/index.tsx            |   |                          |
 |  AppStore (one)          |   |  AppStore (one)          |
 |   IWorkspaceState        |   |   IWorkspaceState        |
 |   RepositoryLiveRefresher|   |   RepositoryLiveRefresher|
 |  App -> Workspace ->     |   |                          |
 |   tab strip, PaneArea    |   |                          |
 +--------------+-----------+   +-------------+------------+
                |  localStorage                |
                v  (one Local Storage for all windows of the profile)
 +----------------------------------------------------------------------------------+
 | storage (shared by every window of one profile)                                   |
 |  localStorage  promax.workspace.<slot>   one saved workspace per window slot      |
 |                users (accounts, no tokens)  last-selected-repository-id, ...      |
 |  IndexedDB     repositories database (RepositoriesDatabase)                       |
 |  keychain      account tokens (service names from lib/pro-max/keychain.ts)        |
 |  userData dir  .promax-window-session.json, window-state[-<slot>].json            |
 +----------------------------------------------------------------------------------+
```

What Pro Max adds on top of GitHub Desktop 3.7.1, by phase:

| Phase | Added | Where it lives |
| --- | --- | --- |
| 1 | own identity (name, URL schemes, keychain names, user agent, OAuth App), no auto-update, no telemetry, restricted one-time repository import, isolation tooling | section 7 |
| 2 | tabs, 1 to 3 split panes, dividers, live refresh, menus and shortcuts, per-pane services | sections 2 to 4 |
| 3 | several windows: session restore, routing, shared repository list and accounts, tab moves, drag-out | section 5 |

## 2. Workspace model (`app/src/lib/workspace/`)

Pure TypeScript: no React, no store, no Electron (the main process imports several of these files). Every reducer
returns a new state, or the same object when nothing changes; ids come from an injected `newId`.

### 2.1 State

`workspace-state.ts` defines `IWorkspaceState`:

| Field | Meaning |
| --- | --- |
| `tabs` | `IWorkspaceTab { id, repositoryId }[]` in strip order; a repository has at most one tab per window |
| `panes` | `IWorkspacePane { id, tabId }[]`, left to right; `[]` only without tabs, else 1 to `MaxPanes` (3); a tab is in at most one pane |
| `activePaneId` | the focused pane; `null` only without panes |
| `paneWidths` | one fraction per pane, summing to 1 |

Constants: `MaxPanes = 3`, `MinPaneFraction = 0.15` (resize clamp in fractions). `emptyWorkspace` is a frozen shared
value; reducers return it as is.

### 2.2 Files

| File | Role |
| --- | --- |
| `workspace-state.ts` | the types and constants above |
| `workspace-reducers.ts` | `openRepository(s, id, 'tab' or 'split', newId)`, `focusPane`, `showTabInActivePane`, `closeTab`, `reorderTab`, `splitTab(..., { placement: 'active' or 'end' })`, `closePane`, `resizePanes`, `removeRepository`, `replaceRepository` (a clone or worktree becomes another repository, tab kept), `visibleRepositoryIds`, `activeRepositoryId`, `equalPaneWidths`, `normalizePaneWidths` |
| `workspace-selectors.ts` | `activeTabId`, `tabIdForRepository`, `paneIdForTab`, `nextHiddenTabId`, `cycleTabId`, `tabIdForShortcutIndex` (1 to 8 by position, 9 = last tab) |
| `workspace-sync.ts` | `pruneWorkspaceRepositories`: drop tabs of repositories that are gone; a finished clone's tab is handed to the repository at its path |
| `workspace-persistence.ts` | `serializeWorkspace` (format `version: 1`), `deserializeWorkspace(json, validRepositoryIds)` repairs and never throws |
| `pane-layout.ts` | `MinPaneWidth = 480`, `PaneHeaderCompactWidthPx = 704`, `computePaneLayout(containerWidth, widths)` |
| `workspace-menu-state.ts` | `getWorkspaceMenuState`, `splitFitsWindow`, `isSelectionMovable` (enabled state of the tab menu items) |
| `window-slot.ts` | slot, launch mode and storage key helpers (2.3) |
| `window-session.ts` | the session of open window slots and `planWindowRestore` (5.2) |
| `window-routing.ts` | `pickWindowForRepositoryPath`, the window workspace summary and its validator (5.3) |
| `tab-move.ts` | move request and result types, validators, drop rules (5.4, 5.7) |
| `window-placement.ts` | `placeNewWindow`, `CascadeOffsetPx = 28` (5.1) |
| `shared-state-sync.ts` | `SharedStateKind`, `SharedStateNotifyDelayMs = 250`, `createCoalescedNotifier` (5.5) |

### 2.3 Persistence, slot and launch modes

- Key: `promax.workspace.<slot>` (`WorkspaceStorageKeyPrefix` plus the slot, `workspaceStorageKey(slot)` in
  `window-slot.ts`). The store saves on every change that replaces the workspace object; an empty workspace removes the
  key. Nothing is saved before `restoreWorkspace` has run (`workspaceRestored` in `app-store.ts`).
- The slot is **not** `BrowserWindow.id`. The main process gives each new window the lowest slot no open window uses
  (`lowestFreeSlot`, `nextWindowSlot` in `window-restore.ts`, 0 to `MaxWorkspaceSlot = 99`). The renderer reads it from
  its URL hash: `#lc=<country>&ws=<slot>&wsmode=<mode>[&keep=<a>.<b>...]`, built by `windowLaunchHashParameters` in
  the main process and read by `parseWindowLaunchOptions` in `app/src/ui/index.tsx`.
- `wsmode` is a `WorkspaceRestoreMode`:

| Mode | Who | Behaviour |
| --- | --- | --- |
| `launch` | the first window of a launch (also `activate` with no windows) | restores its slot; when empty falls back like upstream (last selected, first, first unsnoozed repository) |
| `restore` | the other windows of the last session | restores its slot; never falls back |
| `empty` | a window opened for a repository or a moved tab | removes its slot's saved workspace; starts empty; never falls back |

  No `wsmode` gives `launch` for slot 0 and `empty` otherwise.
- `keep=` appears only on the launch window of a restore: the slots whose saved workspaces survive.
  `staleWorkspaceKeys` (in `window-slot.ts`) picks every other `promax.workspace.<one or two digits>` key and
  `ui/index.tsx` removes them before the store is built. Other keys are never touched.
- `deserializeWorkspace` drops tabs of unknown repositories, second tabs of one repository and duplicate ids; drops
  panes with an unknown or already shown tab; keeps at most 3 panes; repairs the widths (equal fractions when unusable);
  the active pane falls back to the first. `AppStore.restoreWorkspace` also drops snoozed repositories and raises
  widths to `MinPaneFraction` through `resizePanes`.
- After a repository import the keys under the prefix are cleared with the other repository-keyed state
  (`app/src/lib/pro-max/repository-keyed-state.ts`, `ValueKeyPrefixes`), because repository ids restart at 1.

### 2.4 Pane layout rules (`pane-layout.ts`)

- `computePaneLayout(containerWidth, widths)` returns `{ visibleCount, widthsPx }`.
- `visibleCount = min(max(floor(container / 480), 1), widths.length)`: panes that do not fit at `MinPaneWidth` are
  hidden from the right (the workspace keeps them; the layout only decides what is drawn). At least one pane is always
  visible. A single pane gets the whole container even below 480 px.
- The visible fractions are rescaled to sum to 1, then turned into whole pixels that add up to
  `floor(containerWidth)`; a pane that would fall under 480 is pinned at 480 and the others share the rest.
- A split needs room: `splitFitsWindow(paneCount, width)` is `floor(width / 480) >= max(paneCount, 1) + 1`
  (`null` width never refuses). Used by the menu, the split drop zone and Cmd+click.
- A pane narrower than `PaneHeaderCompactWidthPx` (704) gets a compact header (icons only).

## 3. Renderer UI

### 3.1 Files in `app/src/ui/workspace/`

| File | Role |
| --- | --- |
| `workspace.tsx` | `Workspace`: the tab strip plus the body; measures the body width once (ResizeObserver); the split drop zone and layout preview at the right edge (`placement: 'end'`); calls `onTabDraggedOut` when a drag of this window's tab ends without a drop here; accepts a tab dragged in from another window as a no-op drop |
| `workspace-tab-strip.tsx` | `WorkspaceTabStrip`, `TabDragMimeType = 'application/x-promax-workspace-tab'`; tabs, close button, drag reorder with slide or bar mode (reduced motion), roving focus, keyboard close and reorder, overflow menu, wheel and drag scrolling |
| `pane-area.tsx` | `PaneArea`: lays out the visible panes with `computePaneLayout`; previews a divider drag locally and writes the store once on release; announces width-hidden panes and reports a hidden active pane (`onActivePaneHidden`) |
| `pane-divider.tsx` | `PaneDivider`: mouse drag, keyboard bounds and equalise, arrow keys (`KeyboardResizeStepPx = 16`), context menu |
| `pane.tsx` | `Pane`: one column, header plus body; classes `workspace-pane`, `--active`, `--inactive`; focuses on mouse down |
| `pane-header.tsx` | `PaneHeader`: title, branch, badge, live indicator, hidden-pane menu and close; the active pane hosts the worktree, branch and push/pull controls |
| `workspace-view.ts` | pure tab views, path and branch hints, accessible names and tooltip details: `buildTabViews`, `shouldShowTabStrip(workspace, windowCount)`, `isMultiPane`, `paneRepositoryViewProps`, `bindPaneRepositoryActions` |
| `workspace-context-menu.ts` | pure native menus: `buildTabContextMenu` (Open in New Window, Move to New Window, Move to Window, Move Tab Left/Right, Close Tab), `buildDividerContextMenu`, `resizeForDividerMenu` |
| `open-mode.ts` | `openModeFromClick` (Cmd+click = split), `canSplitNow`, `openRowInSplit` (re-checks the width at click time) |
| `pane-activity.ts` | which pane an element is in: `isInsideInactivePane`, `getElementByIdInPane`, `queryInActivePane` (duplicate DOM ids across panes) |
| `pane-foldouts.ts` | `PaneHeaderFoldouts` (branch, push/pull, worktree) and `foldoutToCloseOnPaneChange` |
| `pane-resize.ts` | pixel arithmetic for dividers: `resizeAtDivider`, `pixelsToFractions`, `dividerOffsetsPx` |
| `workspace-shortcuts.ts` | `workspaceShortcutFor`: Ctrl+Tab / Ctrl+Shift+Tab cycle (only with 2 or more tabs), Cmd+Opt+1..9 select a tab |
| `window-title.ts` | `windowTitleFor`: `<alias or name> - GitHub Desktop Pro Max` |

Styles: `app/styles/ui/_workspace.scss` (imported from `app/styles/_ui.scss`).

### 3.2 How `app.tsx` and `app-store.ts` hook in

- **State** (`app/src/lib/app-state.ts`, `IAppState`): `workspace`, `workspacePaneSelections` (per pane, the active pane's
  entry equals `selectedState`), `workspaceLiveModes`, `isLaunchWindow`, `windowCount` (1 until the main process says
  otherwise).
- **Selection hooks** (`app/src/lib/stores/app-store.ts`):
  - `_selectRepository` calls `openSelectedRepositoryInWorkspace` (reducer `openRepository(..., 'tab')`) before it selects;
    when the workspace declines a stale instance it re-selects the active pane's repository.
  - `_openRepositoryInSplit` (applies `openRepository(..., 'split')`, then `_selectRepository`), and
    `_activateWorkspaceTab`, `_closeWorkspaceTab` (never the only tab), `_reorderWorkspaceTab`, `_splitWorkspaceTab`,
    `_focusWorkspacePane`, `_closeWorkspacePane`, `_resizeWorkspacePanes`. The latter go through `commitWorkspace`,
    which applies the workspace, saves it (`saveWorkspace`) and makes the selection follow the active pane. The
    dispatcher (`app/src/ui/dispatcher/dispatcher.ts`) exposes them as `openRepositoryInTab`, `openRepositoryInSplit`,
    `activateTab`, `closeTab`, `reorderTab`, `splitTab`, `focusPane`, `closePane`, `resizePanes`.
  - `_adoptWorkspaceTab(repositoryId, path)`: the target side of a tab move (3.4); `_moveWorkspaceTab(tabId, target)`: the
    source side; `_releaseWorkspaceTab`: closes a tab that another window took (the last tab may go); `_setWindowCount`.
    Dispatcher names: `adoptTab`, `moveTabToWindow`, `setWindowCount`.
  - Prune and reconcile: `reconcileWorkspace` (uses `pruneWorkspaceRepositories`) runs from
    `updateRepositorySelectionAfterRepositoriesChanged` (the only place that sees repositories go away) and when a clone
    fails or stops waiting; finished clones and recovered missing repositories keep their tab through `replaceRepository`.
- **Rendering** (`app/src/ui/app.tsx`): `renderWorkspace` shows `Workspace` when `shouldShowTabStrip` or `isMultiPane`;
  `renderWorkspaceBody` shows `PaneArea` from 2 panes, else upstream's single repository view; `renderPane` builds
  `Pane` + `PaneHeader`. With one tab and one window the strip is hidden and the upstream view renders unchanged.
- **Window messages from `app.tsx`**: `updateWorkspaceSummary` sends `set-window-workspace-summary` when the summary
  changed by value; `updateSelectedRepository` sends `set-window-selected-repository`; `updateWindowTitle`.
  Launch prompts run only in the launch window (`isLaunchWindow`).
- **Renderer entry** (`app/src/ui/index.tsx`): parses the launch hash, removes stale workspace keys, builds the
  `AppStore(slot, mode)`, relays shared-state changes (5.5), answers `adopt-tab`, receives `window-count-changed`, and on
  window focus refreshes every visible repository (`appStore.getVisibleRepositories()`).
- **Other touched UI** (all small): `repositories-list/repositories-list.tsx` (`onOpenInSplit` for Cmd+click and Cmd+Enter);
  `toolbar/dropdown.tsx` (a foldout opened from a pane header stays inside the window); `toolbar/push-pull-button.tsx`
  (`PushPullFoldoutMinWidth`, a last-fetched tooltip because a compact header hides it); `diff/side-by-side-diff.tsx`
  and `changes/commit-message.tsx` (only the active pane reacts to window-level events, via `isInsideInactivePane`);
  `diff/side-by-side-diff-row.tsx` (looks up its anchor with `getElementByIdInPane`); `history/selected-commits.tsx` and `models/popup.ts` (the unreachable-commits
  popup carries its repository, not the selected one).

### 3.3 Menu ids, events and shortcuts added

| Menu item | Id and event | Accelerator | Handler in `app.tsx` |
| --- | --- | --- | --- |
| File > Close Tab | `close-tab` | Cmd+W (closes the window with fewer than two tabs) | `closeActiveTab` |
| View > Split Tab Right | `split-tab-right` | Cmd+\ | `splitTabRight` (re-checks `splitFitsWindow`) |
| View > Show Next Tab | `show-next-tab` | Cmd+Shift+] | `showAdjacentTab(1)` |
| View > Show Previous Tab | `show-previous-tab` | Cmd+Shift+[ | `showAdjacentTab(-1)` |
| Window > Move Tab to New Window | `move-tab-to-new-window` | none | `moveActiveTabToNewWindow` (re-checks `getWorkspaceMenuState`) |
| Window > Close (role) | role `close` | Cmd+Opt+Shift+W (moved from Cmd+W) | native |

Ids are in `app/src/models/menu-ids.ts` and `app/src/lib/menu-update.ts` (`allMenuIds`, `getWorkspaceMenuBuilder`);
events in `app/src/main-process/menu/menu-event.ts`; items in `app/src/main-process/menu/build-default-menu.ts`.
Not menu items: Ctrl+Tab / Ctrl+Shift+Tab and Cmd+Opt+1..9 (`onWorkspaceKeyDown`, capture phase, in `app.tsx`).

### 3.4 Tab moves in the UI

`App.onTabContextMenu` asks `get-move-tab-targets` first, then shows `buildTabContextMenu`; `App.moveTab` calls
`dispatcher.moveTabToWindow` and shows `moveTabFailureMessage` when the move did not succeed; `App.onCloseTab` closes the
window when the only tab's close button is used; `App.onTabDraggedOut` handles drag-out (data flow 5).

## 4. Live refresh

| Piece | File | Notes |
| --- | --- | --- |
| `RepositoryLiveRefresher` | `app/src/lib/stores/helpers/repository-live-refresher.ts` | pure orchestration; file system, timers and store are injected (`ILiveRefresherDeps`); no `fs` import |
| `createFsWatch` | `app/src/lib/stores/helpers/repository-fs-watch.ts` | the real `watch`: `fs.watch(path, { recursive: true, persistent: false })` (FSEvents on macOS); also watches the gitdir when `.git` is a file (linked worktree, submodule) and reports its events under `<root>/.git` |
| Wiring | `app/src/lib/stores/app-store.ts` | `startLiveRefresher` (end of `loadInitialState`), `syncLiveRefresher`, `syncVisibleRepositoryServices`, `refreshLiveRepository`, `readRepositoryBadge`, `applyRepositoryBadge` |
| Pull request updaters | `app/src/lib/stores/pull-request-coordinator.ts` | `syncPullRequestUpdaters(targets)`: one updater per visible GitHub repository with an account, only while the app is focused |
| Background fetchers | `app/src/lib/stores/app-store.ts` | `syncBackgroundFetchers`: one `BackgroundFetcher` per visible GitHub repository |

Constants (all exported from `repository-live-refresher.ts` unless noted):

| Constant | Value | Meaning |
| --- | --- | --- |
| `WatchDebounceMs` | 600 | quiet period after the last accepted event before `refreshFull` |
| `MaxDebounceWaitMs` | 5000 | latest start of a refresh after the first unserved event, however often events keep arriving |
| `BackgroundPollMs` | 60_000 | badge poll of a hidden tab |
| `VisibleFallbackPollMs` | 10_000 | full refresh interval of a visible repository whose watcher failed (mode `polling`) |
| `SelfEventSuppressionMs` | 500 | after a refresh, `.git/index` and `.git/index.lock` events are taken to be our own |
| `BackgroundStaggerMs` | 500 (not exported) | spacing of the first badge reads of newly added hidden tabs |
| `LiveRefreshSettleTimeoutMs` | 2 * 60 * 1000 (`app-store.ts`) | a refresh or badge read that does not settle in 2 minutes is abandoned |
| `DefaultIgnoredSegments` | `node_modules`, `.git/objects`, `.git/logs`, `.git/lfs`, `dist`, `build`, `out`, `target`, `.next`, `.turbo`, `.cache`, `__pycache__`, `.venv` | never start a refresh; known limit: a tracked file under `dist` or `build` is only seen on the next focus refresh |

Entry points: `setVisible(repos)` (panes: watcher), `setBackground(repos)` (hidden tabs: badge poll), `getMode(id)`
(`live`, `polling`, `background`, or `null`), `dispose()`. Call `setVisible` before `setBackground` when a tab moves
into a pane (`syncLiveRefresher` does). The store maps modes into `workspaceLiveModes`, which `buildTabViews` and
`PaneHeader` show. A repository open in two windows is watched and fetched twice (accepted, ruling R78 decision 10 in `RULINGS.md`).

## 5. Multi-window (`app/src/main-process/`)

### 5.1 Window lifecycle (`main.ts`, `app-window.ts`)

- State in `main.ts`: `windows` (by `BrowserWindow.id`), `focusOrder` (most recently focused first, see `windowsByFocus`),
  `windowSession`, `reservedSlots`.
- `createWindow(options: ICreateWindowOptions, onLoad?)`: slot = `options.slot` or the lowest slot not used by an open
  window and not in `reservedSlots`. With all 100 slots in use (`nextWindowSlot` returns `null`),
  `reuseWindowAtSlotLimit` focuses an existing window and runs the callback on it instead of opening one.
  It builds `new AppWindow({ slot, mode, keepSlots }, placement)`, records `withWindowOpened`, and on close records
  `withWindowClosed` and calls `broadcastWindowCount`.
- `AppWindow` (`app-window.ts`): the constructor takes `IWindowLaunchOptions` and bounds. Each slot has its own
  `electron-window-state` file (`window-state.json` for slot 0, `window-state-<slot>.json` otherwise). A window created
  with explicit bounds (`placement`) ignores saved bounds and saved full screen. It stores the reported selected path
  and `workspaceSummary`. `renderer-ready` is matched by sender, because all windows send it on one channel.
- Placement: `cascadedPlacement` (an `empty` window opens `CascadeOffsetPx` = 28 right and down from the focused window,
  inside its display) and `tabWindowPlacement` (a moved tab's window opens with its strip under the drop point: top-left
  is `(x - 120, y - 12)`, kept inside the display's work area); both use `placeNewWindow`. Minimum window size 960 x 660.
- Window count: `sendWindowCount`/`broadcastWindowCount` send `window-count-changed` with `windows.size` when a window
  has loaded or closed, and again on `did-finish-load` (a reloading renderer starts over with 1).

### 5.2 Session and restore

- `window-session.ts` (pure): `IWindowSession { openSlots, focusedSlot }`, `parseWindowSession` (version 1, never throws),
  `withWindowOpened`, `withWindowClosed`, `withFocusedSlot`, `planWindowRestore(session, { importPending })`: after a
  repository import, or with no saved slots, the plan is slot 0 alone; otherwise every saved slot and the saved focus.
- `window-session-file.ts`: file `.promax-window-session.json` in the user data folder; `readWindowSession`,
  `writeWindowSession` (write `.tmp`, then rename; errors logged by code only, never with the path).
- `window-session-freeze.ts`: a flag. `main.ts` calls `freezeWindowSession()` on `before-quit` (after
  `saveFocusedWindowSlot`), in `handleUncaughtException`, in `restart-app`, and `profile-import-glue.ts` calls it before
  its relaunch; `cancel-quitting` calls `unfreezeWindowSession()`. While frozen `saveWindowSession` writes nothing, so
  windows closed by a quit, crash or relaunch are not recorded as closed by the user.
- `window-restore.ts`: `restoreWindows(plan, deps)` creates the launch window first and alone (it removes stale saved
  workspaces and does the import reset before any other window reads the shared Local Storage), reserves the other
  slots in `reservedSlots`, creates each other slot with mode `restore` once the launch window has loaded, and focuses
  `plan.focusSlot` once all of them loaded or closed. The `ready` handler in `main.ts` saves the plan first
  (`saveWindowSession({ openSlots: plan.slots, focusedSlot: null })`), so a crash during launch still keeps them.

### 5.3 Routing (`window-routing.ts`, `main.ts`)

- Each renderer reports `IWindowWorkspaceSummary { activeRepositoryName, tabRepositoryPaths }` (`set-window-workspace-summary`).
- `findWindowForRepositoryPath` (`main.ts`) feeds `windowsByFocus()` into `pickWindowForRepositoryPath`. A path matches when,
  normalized, it equals a tab path or starts with `<path><separator>`. Rank: a match with the focused repository beats
  a match with a tab; then the longest path; then the most recently focused window.
- Used only by `handleCLIAction`, for `open-repository` actions: `--cli-open` on the command line (also from a second
  instance, through `handleCommandLineArguments`) and a folder dropped on the app or opened from Finder (`open-file`).
  With a match the window is revealed and gets the action; without one the action goes to the target window (`onDidLoad`:
  the focused window, else the first loaded one). URL actions (`handleAppURL`) do not use routing. `--cli-new-window`
  and `open-repository-in-new-window` open an `empty` window.

### 5.4 Tab-move coordinator (`tab-move-coordinator.ts`)

Two phases: the target takes the tab, then the source drops it. `createTabMoveCoordinator(deps)` returns
`{ move(source, request), acceptAdoptResult(sender, requestId, result) }`.

1. Source renderer: `AppStore._moveWorkspaceTab` (refuses with `'failed'` for an unknown tab, a tab already moving, or a
   cloning or missing repository) sends `move-tab-to-window` with `IMoveTabRequest { repositoryId, path, target }`.
2. `move` validates the request (`isMoveTabRequest`), then for `target.kind === 'window'` finds the loaded window; for
   `'new-window'` opens an `empty` window (`openWindow`) and waits for it to load.
3. It sends `adopt-tab(requestId, repositoryId, path)` to the target and waits for `adopted-tab`.
4. The target (`AppStore._adoptWorkspaceTab`) finds the repository by id (reading the database once if the list lacks
   it), requires the same normalized path, selects it, and answers `'focused'` (it had a tab) or `'opened'`; or
   `'failed'`, also when its own tab for that repository is itself moving away.
5. Back in the source, only `'opened'` and `'focused'` release the tab (`shouldReleaseSourceTab`). Every other result
   leaves it and shows `moveTabFailureMessage`.

Results (`MoveTabResult`): `'opened'`, `'focused'`, `'failed'` (bad request, target equals source, the target said so),
`'target-gone'` (unknown window, target or source destroyed or crashed, new window did not open), `'timed-out'` (no
answer). Timeout: `AdoptTabTimeoutMs = 15_000`, used twice: for a new window to load, then for the target's answer.
A window opened for a move that did not succeed is closed again; on success the target is revealed and focused.
Only the WebContents that was asked may answer, and only for a pending request id.

### 5.5 Shared-state sync (`shared-state-sync.ts`, `ui/index.tsx`, `main.ts`)

- Windows have their own stores but share the profile's databases. A window that changed shared state tells the main
  process only the kind (`'repositories'` or `'accounts'`), never data.
- Renderer side: `createCoalescedNotifier(send, SharedStateNotifyDelayMs = 250, timers)` merges the notifications of
  one kind into one send per 250 ms. `RepositoriesStore.onDidChangeLocally` (fires only for changes this window made)
  and `AccountsStore.onDidPersist` (end of `save()`) feed it.
- Main process: `notify-shared-state-changed` is relayed **at once** as `shared-state-changed` to every other window.
- Receiving window: `'repositories'` calls `RepositoriesStore.reload()` (re-reads and emits; never reported as a local
  change, so there is no ping-pong); `'accounts'` calls `AccountsStore.reloadFromStorage()`.
- Preferences are not synced.

### 5.6 Accounts across windows (security-sensitive; `app/src/lib/stores/accounts-store.ts`)

`reloadFromStorage()` brings this window's accounts in line with what other windows persisted. Rules:

- Adopts `users` entries whose key this window has not loaded: reads the credential from secure storage as
  `loadFromStore` does, then `credentials.restore`, and adds the key to `ownUserKeys`.
- Forgets accounts this window holds that are gone from `users` (`forgetAccountsRemovedElsewhere`), and removes the key
  from `ownUserKeys` so a later sign-in by another window is kept by `save()`.
- Never writes `users`, secure storage or `commit-identity-settings`; never calls `credentials.restore` for a loaded key;
  never deletes an unreadable or unusable credential (the window that owns it decides); skips entries that
  `loadFromStore` would migrate (legacy fields, no `apiType`, old `.ghe.com` endpoint) until the next launch.
- Runs one call after another (`reloading` chain), re-checks `users` after reading credentials (nothing yields between
  that check and the merge), emits `onDidUpdate` only when account keys or tokens changed. Errors never include the
  stored value. Tokens never travel over IPC. The final review gives it an explicit security pass (Task 25a).

### 5.7 Drag-out resolution

`dragend` carries no usable position once a drag leaves the window, so the renderer asks the main process. The handler
for `resolve-tab-drop` in `main.ts` reads `screen.getCursorScreenPoint()` and calls `tabDropTarget(cursor, sourceId, windows)`
(`tab-move.ts`) with every window's bounds, front to back (`windowsByFocus`), excluding hidden and minimized ones. The
first window containing the cursor decides: `{ kind: 'source' }`, `{ kind: 'window', windowId }`, or
`{ kind: 'outside', x, y }`. The handler never rejects (it answers `source`, which asks for no move).
`moveTargetForDrop(drop, tabCount)` (renderer) turns that into a request: nothing for `source`; a new window at the
cursor for `outside`, unless it is the window's only tab; the window for `window`.

## 6. IPC table (channels Pro Max added)

Types are in `app/src/lib/ipc-shared.ts` (`RequestChannels` for one-way messages, `RequestResponseChannels` for
`invoke`/`handle`); renderer proxies in `app/src/ui/main-process-proxy.ts`. All `ipcMain` registrations go through
`app/src/main-process/ipc-main.ts`, whose `safeListener` drops messages from a WebContents that is not a trusted sender
(`trusted-ipc-sender.ts`). Names in `RequestChannels` do not say the direction; the table does.

| Channel | Direction | Payload | Sender | Handler or listener | Validation |
| --- | --- | --- | --- | --- | --- |
| `notify-shared-state-changed` | renderer to main | `SharedStateKind` | `notifySharedStateChanged` (via the notifier in `ui/index.tsx`) | `main.ts` | sender is an app window; `isSharedStateKind` |
| `shared-state-changed` | main to renderer | `SharedStateKind` | `main.ts` (every other window) | `ui/index.tsx` | only the two known kinds act |
| `set-window-workspace-summary` | renderer to main | `IWindowWorkspaceSummary` | `setWindowWorkspaceSummary` (`App.updateWorkspaceSummary`) | `main.ts` to `AppWindow.setWorkspaceSummary` | `parseWindowWorkspaceSummary`: exact shape, at most `MaxSummaryTabPaths` = 200 string paths; malformed is ignored and logged |
| `window-count-changed` | main to renderer | `number` | `sendWindowCount`, `broadcastWindowCount` (`main.ts`) | `ui/index.tsx` to `Dispatcher.setWindowCount` | `_setWindowCount` ignores anything but an integer of at least 1 |
| `adopt-tab` | main to renderer | `(requestId, repositoryId, path)` | `tab-move-coordinator.ts` through `ipcWebContents.send` | `ui/index.tsx` to `Dispatcher.adoptTab` | the store checks id and normalized path (5.4) |
| `adopted-tab` | renderer to main | `(requestId, AdoptTabResult)` | `sendAdoptedTab` | `main.ts` to `acceptAdoptResult` | only the asked WebContents, only a pending id; `isAdoptTabResult` else `'failed'` |
| `get-move-tab-targets` | renderer to main, invoke | none, returns `IMoveTabTargetWindow[]` | `getMoveTabTargets` (`App.getTabMoveTargets`) | `main.ts` | other loaded windows that are visible or minimized, by ascending slot |
| `move-tab-to-window` | renderer to main, invoke | `IMoveTabRequest`, returns `MoveTabResult` | `moveTabToWindow` (`AppStore.moveTabToWindowProxy`) | `main.ts` to `coordinator.move` | `isMoveTabRequest`: integer id, non-empty path of at most `MaxMoveTabPathLength` = 32_767, valid target |
| `resolve-tab-drop` | renderer to main, invoke | none, returns `TabDropTarget` | `resolveTabDrop` (`App.onTabDraggedOut`) | `main.ts` | never rejects; `source` when the window is gone |
| `is-import-state-reset-pending` | renderer to main, sync | none, returns boolean | `isImportStateResetPendingSync` | `main.ts` | Phase 1 |
| `acknowledge-import-state-reset` | renderer to main | none | `acknowledgeImportStateReset` | `main.ts` | Phase 1 |

Removed in Phase 1: the updater channels (`quit-and-install-updates`, `auto-updater-*`, `check-for-updates`,
`show-installing-update`), the Windows CLI and arm64-translation channels and `get-config-migration-result`.
Pinned by `app/test/unit/ipc-contract-test.ts` (every channel listed exactly once).

## 7. Identity and isolation (Phase 1)

- **Preflight**: `script/pro-max/preflight.ts` (CLI, `npm run preflight`) scans every tracked text file and every tracked
  path name against `script/pro-max/preflight-rules.ts` (pure rules: legacy URL schemes, legacy bundle id, the upstream
  update host, the Plus domain, name and author, URL scheme registrations other than ours, hardcoded OAuth credentials,
  legacy keychain service names under `app/src`). Exemptions: `script/pro-max/preflight-allowlist.json` (anchored globs:
  `docs/**`, `NOTICE.md`, `README.md` at the root, `LICENSE*`, the rules file, `app/test/unit/pro-max/**`, fixtures).
  It scans tracked files only, so run it after `git add`, not before. Every `test:e2e*` npm script runs it first.
- **Isolated runs**: `script/pro-max/run-isolated.sh <command>` runs preflight, creates a temp directory, sets a fake
  `HOME`, `XDG_CONFIG_HOME`, an empty `PROMAX_IMPORT_SOURCE`, `PROMAX_ISOLATED=1`, `PROMAX_ISOLATED_DIR`, and refuses to
  run if any of them is inside the real Application Support folder. Electron ignores `HOME`, so
  `app/src/main-process/enforce-isolation.ts` (first import of `main.ts`) calls `getIsolationViolation`
  (`app/src/lib/pro-max/isolation.ts`) and exits when `PROMAX_ISOLATED=1` and no `--user-data-dir=<dir>` was given.
- **Coexistence**: `script/pro-max/verify-coexistence.sh` (run from your own shell, never inside the wrapper) snapshots and
  compares Launch Services registrations, keychain item attributes (never secrets), the real app's processes, a
  metadata-only fingerprint of its profile, and a net-log's hosts and user agent. Exit 3 means inconclusive.
- **URL schemes**: `app/src/lib/pro-max/protocols.ts` (`ClientProtocol`, `AuthProtocol`, `AllProtocols`) are the only
  schemes registered (`main.ts`), parsed (`app/src/lib/parse-app-url.ts`) and used for the OAuth redirect
  (`app/src/lib/api.ts`). `script/build.ts` mirrors the literals for the bundle; a unit test keeps them in sync.
- **Keychain**: `app/src/lib/pro-max/keychain.ts` (`getKeychainAppName()`: `GitHub Desktop Pro Max`, plus ` Dev` in
  development) is the prefix of every service name (`app/src/lib/auth.ts`, `app/src/lib/ssh/ssh-credential-storage.ts`,
  `app/src/lib/copilot/byok.ts`), so the real app's saved sign-ins are never read or overwritten.
- **OAuth**: `app/oauth-env.ts` reads the client id and secret from the git-ignored `.env.local` or the environment at
  build time (no defaults; `app/app-info.ts` turns them into webpack defines). `app/src/lib/short-lived-token-rollout.ts`
  always answers false: sign-in asks for long-lived tokens.
- **User agent**: `app/src/lib/pro-max/user-agent.ts` (`ProductToken = 'GitHubDesktopProMax'`, `withProductToken`) sets
  `app.userAgentFallback` in `main.ts`; `getUserAgent` in `app/src/lib/http.ts` sends the same token for API requests.
- **Restricted importer**: `app/src/main-process/profile-import.ts` (pure, no Electron) and `profile-import-glue.ts`
  (menu item, dialogs, relaunch). Never writes to its source; copies only `IndexedDB/file__0.indexeddb.leveldb` (the
  repositories database) from the profile named by `PROMAX_IMPORT_SOURCE`, or, only in a packaged production build with
  no `--user-data-dir`, from the real GitHub Desktop profile (which must then not be running). The automatic import
  runs once per profile, into a profile with no repositories database; File > Import Repositories from GitHub Desktop
  replaces the list only after a confirmation, moving the old database to `import-backup-<time>` first. Marker files in
  the user data folder (`.promax-import-done`, `-pending`, `-state-reset`) drive the first-run and relaunch flow.
  Accounts, tokens and preferences are never copied.
- **No auto-update or telemetry**: no updater module exists; `app/src/ui/lib/update-store.ts` is a stub whose state never
  leaves `UpdateNotChecked`; `defaultPostImplementation` in `app/src/lib/stats/stats-store.ts` posts nothing (stats stay
  in the local database); `app/src/main-process/exception-reporting.ts` only logs. `app/test/unit/pro-max/no-network-test.ts`
  fails if any of these makes a request.

## 8. Test layout

Runner: Node's built-in test runner through `script/test.mjs` (`node:test`, `node:assert`, tsx; files end in `-test.ts`
or `-test.tsx`). Focused runs accept files or directories:

```sh
npm run test:unit -- app/test/unit/workspace
npm run test:unit -- app/test/unit/main-process/tab-move-coordinator-test.ts
```

| Area | Directory or files under `app/test/` |
| --- | --- |
| Workspace pure logic | `unit/workspace/` (reducers, selectors, persistence, sync, pane layout and resize, window slot, session, routing, placement, tab move, shared-state sync, menu state, menu update, context menus, shortcuts, view, title, open mode, foldouts) |
| Main process | `unit/main-process/` (`tab-move-coordinator-test.ts`, `window-restore-test.ts`, `window-session-file-test.ts`, `window-session-freeze-test.ts`, `menu-test.ts`) |
| Store behaviour | `unit/stores/app-store-workspace-test.ts`, `app-store-workspace-services-test.ts`, `app-store-tab-move-test.ts`, `app-store-window-launch-test.ts`, `pull-request-coordinator-sync-test.ts`; `unit/accounts-store-window-sync-test.ts`; `unit/repositories-store-test.ts` |
| Live refresh | `unit/repository-live-refresher-test.ts` (fake clock and watcher), `unit/repository-fs-watch-test.ts` |
| UI | `unit/ui/` (`pane-area`, `pane-header`, `pane-activity`, `workspace-tab-strip`, `workspace-drop`, `app-tab-menu`, `app-pane-popups`, `push-pull-button`, `dropdown-foldout`, `side-by-side-diff-pane-gate`, `repositories-list`) |
| IPC contract | `unit/ipc-contract-test.ts` |
| Identity and isolation | `unit/pro-max/` (preflight, preflight-run, isolation, protocols, keychain, user-agent, oauth-config, profile-import, import-fixture, no-network, icon-assets, repository-keyed-state, shell-tools) |
| Helpers | `helpers/app-store-workspace-harness.ts` (`createWorkspaceAppStore({ workspaceSlot, restoreMode, restored })`), `helpers/workspace-invariants.ts` (`assertInvariants` after every reducer call) |
| End to end | `e2e/` (see `app/test/e2e/README.md`) |

End-to-end rules (real Electron through Playwright, `app/test/e2e/playwright.config.ts`, one worker, 120 s timeout):

- **Build outside the wrapper**, behind the preflight: `npm run test:e2e:build:unpackaged` (writes `out/`, which no one
  reads or opens).
- **Run through the wrapper**: `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/<spec>`.
- Every launch passes `--user-data-dir` inside the system temp directory (`launchIsolatedApp` in `e2e-fixtures.ts` checks
  it is not a symlink and does not overlap the import source), a fake Git home, and an empty `PROMAX_IMPORT_SOURCE`.
- Specs: `app-launch.e2e.ts` (3 tests), `workspace.e2e.ts` (11 tests). `windows.e2e.ts` (Task 19k) does not exist yet.
- Opt-in: `PROMAX_E2E_VIDEO=1` (video breaks `tracing.start` otherwise), `PROMAX_E2E_NET_LOG=<file>`.

## 9. Key data flows

**(1) Click a repository, get a tab, get a pane.**
1. `RepositoriesList.onItemClick` calls `onSelectionChanged`, or `onOpenInSplit` for Cmd+click when `canOpenInSplit`.
2. `App.onSelectionChanged` calls `dispatcher.selectRepository`, which reaches `AppStore._selectRepository`
   (`App.onOpenInSplit` calls `openRowInSplit`, then `dispatcher.openRepositoryInSplit`, then `_openRepositoryInSplit`).
3. `openSelectedRepositoryInWorkspace` runs `openRepository(workspace, id, 'tab', newId)`: an existing tab is focused (if
   shown) or shown in the active pane; a new repository gets a tab at the end, shown in the active pane.
4. `applyWorkspace` saves `promax.workspace.<slot>` and, when the visible or hidden repository set changed, calls
   `syncVisibleRepositoryServices` (fetchers, pull request updaters, live refresher).
5. `selectedRepository` is set and the store emits. `App.renderWorkspace` shows the strip (2 or more tabs, or 1 tab with 2
   or more windows) and `PaneArea` from 2 panes; `computePaneLayout` decides how many fit.

**(2) Launch restore of every window.**
1. `main.ts` `ready`: `readWindowSession` then `planWindowRestore({ importPending })`, then saves the plan.
2. `restoreWindows` creates the launch window (`wsmode=launch`, `keep=` all planned slots); the other slots are reserved.
3. Its renderer parses the hash, removes stale `promax.workspace.<n>` keys, builds the store with `(slot, 'launch')`;
   `restoreWorkspace` reads its slot and the store selects the active pane's repository.
4. After the launch window loaded, each other slot opens with `wsmode=restore` at its own saved bounds.
5. When every one has loaded or closed, the window of `focusSlot` is revealed and focused.
6. A window the user closed was removed from the session and stays closed; a quit, crash or relaunch freezes the session
   so those closes are not recorded.

**(3) Move a tab to another window (two-phase).** Section 5.4, steps 1 to 5. Entry points: tab context menu, Window >
Move Tab to New Window, drag-out. A failure shows an error, the tab stays, a window opened for the move is closed.

**(4) A repository added in one window shows in another.**
1. Window A adds the repository: `RepositoriesStore.emitUpdatedRepositories` emits and fires `did-change-locally`.
2. `ui/index.tsx` feeds the 250 ms notifier, which sends `notify-shared-state-changed('repositories')`.
3. The main process sends `shared-state-changed('repositories')` to every other window.
4. Window B runs `repositoriesStore.reload()`, which re-reads the database and emits without a local-change report.
Accounts follow the same path with `'accounts'` and `reloadFromStorage` (5.6).

**(5) Drag a tab out of the strip.**
1. The strip starts a drag with `TabDragMimeType`; the tab id is the only payload.
2. A drop on the strip reorders and a drop on the split zone splits (`placement: 'end'`); both mark the drop handled.
3. On `dragend` without a handled drop, `Workspace.onTabDragEnd` calls `App.onTabDraggedOut`.
4. `resolveTabDrop()` asks the main process where the cursor is (5.7); `moveTargetForDrop` makes the target.
5. `App.moveTab` runs the two-phase move (flow 3). Best effort: real cross-window dragging cannot be automated and is
   not verified in an automated run (listed in `HANDOVER.md` section 11; ruling R78 decision 7 in `RULINGS.md`).

## 10. Invariants and gotchas

- A repository has at most one tab per window and a tab is in at most one pane; different windows may show the same
  repository. `assertInvariants` (test helper) and `deserializeWorkspace` enforce this.
- The selected repository is the active pane's repository; selecting a stale instance leaves the selection on the active pane.
- Windows are told apart by **slot** (`ws=` in the hash), never by `BrowserWindow.id` (reused within a session) or by the
  order of window events (windows of a restored session load concurrently).
- Slots above 99 do not survive the hash (`ws=100` reads back as 0): `nextWindowSlot` returns `null` instead.
- The launch window opens first and alone, because it removes stale saved workspaces from the shared Local Storage.
- The emptied window closes exactly once: `_releaseWorkspaceTab` decides `emptied` before it awaits, sets
  `suppressFallbackSelection`, and closes only if no tab was adopted meanwhile. A tab that is itself moving is never
  also released by an incoming `focused` (the swap case answers `'failed'`).
- `suppressFallbackSelection` is true in `restore` and `empty` windows until a repository is first selected there: no
  automatic upstream-style selection meanwhile.
- The test harness trap: `createWorkspaceAppStore()` runs `restoreWorkspace` with no repositories by default, which wipes
  an earlier-saved workspace (the valid-id set is empty). Save the workspace after adding repositories, or pass
  `restored: false`.
- The live refresher is not re-entrant: dependencies must settle, and must not call `setVisible` or `setBackground`
  synchronously. The store always calls in from a promise.
- A tab of a cloning or missing repository cannot move (`canMoveTab`); the only tab cannot move to a new window
  (`canMoveTabToNewWindow`) but can move into another window, which then closes the emptied window.
- Duplicate DOM ids across panes: use `getElementByIdInPane` and `queryInActivePane`; only the active pane listens on
  `window` or `document`.
- Unsaved commit drafts do not move with a tab (a move carries only the repository id and path); preferences do not sync
  between windows (only the `repositories` and `accounts` kinds exist).
- `main.ts` and `app.tsx` are very large; prefer a new module (a deferred triage item).
- Rulings behind these rules: `RULINGS.md` (Phase 2 and Phase 3 sections); open limits: `DEFERRED.md`.

## 11. Doc/code mismatches found while writing this

- The 250 ms relay is in the **renderer**, not the main process. `TASKS.md` (Phase 3 ruling 8) says "250 ms main-process
  relay"; in code `createCoalescedNotifier` runs in `app/src/ui/index.tsx` and `main.ts` relays `notify-shared-state-changed`
  to the other windows immediately.
- `RequestChannels` in `ipc-shared.ts` also holds main-to-renderer channels (`shared-state-changed`, `window-count-changed`,
  `adopt-tab`); the comment on `RequestChannels` says "from the renderer process". Direction comes from the senders, not the type.
- The doc comment of `get-move-tab-targets` says "loaded, visible windows"; the handler also includes minimized windows
  (`w.isVisible() || w.isMinimized()`). `resolve-tab-drop` excludes minimized windows.
- `resolve-tab-drop` is a channel with an inline handler in `main.ts` plus the pure `tabDropTarget` and `moveTargetForDrop`
  in `tab-move.ts`; there is no file of that name.
- `TASK-LOG.md` and the `DEFERRED.md` Phase 3 heading say 19i is in progress and 19j is not started; HEAD contains the 19i
  commits (`035a80c5d`, `ab19f51bc`) and the 19j commit (`122bae837`).
- `HANDOVER.md` section 5 names `windows.e2e.ts` "once Task 19k is complete"; the file does not exist at HEAD, and
  `app/test/e2e/` has no helper that tells windows apart by slot yet (the rule is stated in `HANDOVER.md` section 12).
- `TASKS.md` (Phase 2 ruling 4) says the tab strip is hidden with one tab; Phase 3 ruling 6 supersedes it: the strip also
  shows with one tab while 2 or more windows are open (`shouldShowTabStrip(workspace, windowCount)`). Read the two together.
