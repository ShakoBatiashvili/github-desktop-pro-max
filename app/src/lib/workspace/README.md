# Workspace library (Pro Max)

Pure logic for tabs, split panes and multiple windows. No React, no store, no Electron: the main process imports
several of these files, and the unit tests need no window. The React surfaces are in `app/src/ui/workspace/`, the
window code in `app/src/main-process/`.

## Files

| File | What it holds |
| --- | --- |
| `workspace-state.ts` | `IWorkspaceState` (tabs, panes, activePaneId, paneWidths), `MaxPanes` = 3, `MinPaneFraction`, `emptyWorkspace` |
| `workspace-reducers.ts` | the pure reducers: open, focus, show, close, reorder, split, close pane, resize, remove, replace |
| `workspace-selectors.ts` | read-only questions: active tab, next hidden tab, cycle, shortcut digit |
| `workspace-persistence.ts` | `serializeWorkspace`, `deserializeWorkspace` (repairs, never throws) |
| `workspace-sync.ts` | `pruneWorkspaceRepositories`: drop tabs of repositories that are gone, hand a finished clone's tab on |
| `pane-layout.ts` | `MinPaneWidth` = 480, `PaneHeaderCompactWidthPx` = 704, `computePaneLayout` (how many panes fit, their pixels) |
| `workspace-menu-state.ts` | enabled state of the tab menu items, `splitFitsWindow`, `isSelectionMovable` |
| `window-slot.ts` | window slot, launch hash (`ws=`, `wsmode=`, `keep=`), storage key `promax.workspace.<slot>`, stale-key picker |
| `window-session.ts` | the set of open window slots, `planWindowRestore` |
| `window-routing.ts` | which window opens a repository path; the per-window workspace summary and its validator |
| `tab-move.ts` | move request and result types, validators, failure messages, move-target labels, drag-out drop rules |
| `window-placement.ts` | `placeNewWindow`: cascade or drop-point bounds kept inside the work area |
| `shared-state-sync.ts` | `SharedStateKind` (`repositories`, `accounts`), the 250 ms `createCoalescedNotifier` |

## Invariants

- Reducers return a new state, or the very same object when nothing changes; they never mutate. Ids come from an injected
  `newId`.
- A repository has at most one tab per window; a tab is in at most one pane; 0 panes only without tabs, else 1 to 3;
  `paneWidths` has one fraction per pane and sums to 1.
- Panes that do not fit at 480 px are hidden from the right by the layout, never removed from the state.
- Anything a renderer sends to the main process is parsed here first (`parseWindowWorkspaceSummary`, `isMoveTabRequest`,
  `isSharedStateKind`); the main process does not trust the shape.
- Keep Electron and React out of `window-slot.ts`, `window-session.ts`, `window-routing.ts` (and keep `Repository` a
  type-only import there), `window-placement.ts`, `tab-move.ts` and `shared-state-sync.ts`: the main process imports them.
- A window is identified by its slot, not by `BrowserWindow.id`.

## How it is tested

One test file per source file in `app/test/unit/workspace/` (`<name>-test.ts`), run for example with
`npm run test:unit -- app/test/unit/workspace`. `app/test/helpers/workspace-invariants.ts` (`assertInvariants`) is called
after every reducer call. The store-level behaviour is tested in `app/test/unit/stores/app-store-workspace-test.ts`,
`app-store-tab-move-test.ts` and `app-store-window-launch-test.ts`.

## Links

[`docs/pro-max/ARCHITECTURE.md`](../../../../docs/pro-max/ARCHITECTURE.md) (sections 2 and 5),
[`docs/pro-max/HANDOVER.md`](../../../../docs/pro-max/HANDOVER.md).
