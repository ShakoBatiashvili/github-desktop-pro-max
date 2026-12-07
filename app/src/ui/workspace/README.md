# Workspace UI (Pro Max)

The React surfaces and pure view helpers for the tab strip and the split panes of one window. State and rules are in
`app/src/lib/workspace/`; `app/src/ui/app.tsx` and `app/src/lib/stores/app-store.ts` connect the two. Styles:
`app/styles/ui/_workspace.scss`; the visual spec is `docs/pro-max/design/DESIGN.md`.

## Files

| File | What it holds |
| --- | --- |
| `workspace.tsx` | `Workspace`: strip plus body, measures the body width, the split drop zone, drag-out hand-off to `App` |
| `workspace-tab-strip.tsx` | `WorkspaceTabStrip`: tabs, close button, drag reorder, keyboard, `TabDragMimeType` |
| `pane-area.tsx` | `PaneArea`: lays out the visible panes, divider preview, reports a hidden active pane |
| `pane-divider.tsx` | `PaneDivider`: drag and arrow-key resize, context menu |
| `pane.tsx` | `Pane`: one column (header plus body), active and inactive classes, focus on mouse down |
| `pane-header.tsx` | `PaneHeader`: title, branch, badge, live indicator; the active header hosts the toolbar controls |
| `workspace-view.ts` | pure view models: `buildTabViews`, `shouldShowTabStrip`, `isMultiPane`, per-pane props and actions |
| `workspace-context-menu.ts` | pure native menus for a tab and for a divider |
| `open-mode.ts` | Cmd+click means split; `canSplitNow`; `openRowInSplit` |
| `pane-activity.ts` | which pane an element is in; id and selector lookups scoped to a pane |
| `pane-foldouts.ts` | which foldouts belong to the active pane's header and when to close one |
| `pane-resize.ts` | pixel arithmetic for dividers (`resizeAtDivider`, `pixelsToFractions`) |
| `workspace-shortcuts.ts` | Ctrl+Tab cycling and Cmd+Opt+digit tab selection (not menu items) |
| `window-title.ts` | `windowTitleFor`: repository name then the product name |

## Invariants

- The strip shows from 2 tabs, or from 1 tab while 2 or more windows are open; with 1 tab and 1 window the upstream
  single-repository view renders unchanged. Panes render from 2 panes.
- With 2 or more panes several copies of a component are mounted: only the active pane may listen on `window` or
  `document`, and DOM ids repeat across panes. Use `isInsideInactivePane`, `getElementByIdInPane`, `queryInActivePane`.
- A divider drag previews in local state and writes the store once, on release; the preview stays until the store
  holds the new widths.
- A split needs room: `splitFitsWindow` (floor(width / 480) at least panes + 1). The width is the one `Workspace` measured.
- Menus here are data (`IMenuItem[]`); `App` shows them. A tab's menu is built after asking the main process for the other
  windows, and the only tab cannot be closed or moved to a new window from it.
- Not built yet (Task 21, see `docs/pro-max/DEFERRED.md`): Home, End and Delete keys on tabs, drag auto-scroll, split ghost.

## How it is tested

`app/test/unit/ui/` (`pane-area-test.tsx`, `pane-header-test.tsx`, `pane-activity-test.tsx`, `workspace-tab-strip-test.tsx`,
`workspace-drop-test.tsx`, `app-tab-menu-test.tsx`, `app-pane-popups-test.tsx`) and the pure helpers in
`app/test/unit/workspace/` (`workspace-view`, `workspace-context-menu`, `open-mode`, `pane-resize`, `pane-foldouts`,
`workspace-shortcuts`, `window-title`). End to end: `app/test/e2e/workspace.e2e.ts`.

## Links

[`docs/pro-max/ARCHITECTURE.md`](../../../../docs/pro-max/ARCHITECTURE.md) (section 3),
[`docs/pro-max/HANDOVER.md`](../../../../docs/pro-max/HANDOVER.md).
