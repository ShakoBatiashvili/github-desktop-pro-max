# GitHub Desktop Pro Max: plan

Status: **awaiting approval** (nothing below has been built yet; only the fork and this document exist).

A personal fork of [GitHub Desktop](https://github.com/desktop/desktop) that lets you work in
**several repositories at once** (tabs, split panes and multiple windows) and carries over the features of
[Desktop Plus](https://github.com/desktop-plus/desktop-plus). It must run side by side with the real
GitHub Desktop without either app affecting the other.

## 1. Decisions (from the grill)

| # | Decision | Choice |
|---|----------|--------|
| 1 | Multi-repo UX | **Tabs + split panes** in one window, and the ability to put tabs in **multiple windows** |
| 2 | Base code | Official `desktop/desktop` (fork created, 3.7.1, worktrees included) |
| 3 | Remote | Real GitHub fork, **public**: `ShakoBatiashvili/github-desktop-pro-max` |
| 4 | UI scope | Multi-repo + a design pass on the **new** surfaces only; everything else keeps GitHub Desktop's look |
| 5 | Plus features | **Merge Plus once as the base** (it sits on the same upstream commit, so the merge is conflict-free today) |
| 6 | Same repo twice | Once per window; the same repo may be open in different windows |
| 7 | GitHub sign-in | **Own OAuth App** (secrets in a git-ignored local env file, never committed) |
| 8 | App name | **GitHub Desktop Pro Max** (display name; slug `github-desktop-pro-max`) |
| 9 | Liveness | Visible panes: file watcher, near-instant. Background tabs: badge refresh about every 60s, full refresh on activation |
| 10 | Split layout | 1-3 resizable columns, remembered across launches |
| 11 | Opening repos | Click = tab (or focus the existing one); Cmd+click or drag a tab to the right edge = split; right-click = open in new window |
| 12 | Design references | **Fork** (git client) and **Arc / Safari tabs** |

### Defaults I assumed (tell me if any is wrong)

- macOS only (Apple Silicon). Plus's Windows/Linux packaging (flatpak, aur, rpm, Windows workflows) is removed.
- Auto-update is **off**; you update by pulling and rebuilding. Telemetry is off (Plus already removes it).
- First launch **copies** your repository list from GitHub Desktop; it never writes to GitHub Desktop's data.
- Final build is installed as `/Applications/GitHub Desktop Pro Max.app`, ad-hoc signed, next to the original.
- Trunk branch is `pro-max/main` (set as the fork's default branch). `development` stays a clean mirror of upstream.
- The name includes "GitHub", which is GitHub's trademark and is not covered by the MIT license. The app uses its **own icon**
  and no GitHub logos. The name is a one-line change if the project is ever shared more widely.

## 2. Findings that shape the work

- **Plus is upstream plus a patch set.** Its merge-base is upstream `development` HEAD (`20877b8e4`): 1,354 commits, 662 files
  (about +45k / -4k lines), 0 commits behind. It already renamed itself and has a Playwright end-to-end suite.
- **One window = one renderer = one `AppStore`.** Plus's multi-window gives each window its own store and adds cross-window
  sync for accounts, OAuth credential renewal and preferences. Our tabs and splits therefore live inside a window's store (no
  sync problem); windows reuse Plus's sync.
- **Per-repo data is already cached for every repo** (`RepositoryStateCache`), and `RepositoryView` is almost purely
  prop-driven (`repository`, `state`, `dispatcher`, display settings). Rendering N of them is easy. The hard parts are
  everything that assumes one selected repo: about 25 `this.selectedRepository` sites in the 13k-line `app-store.ts`, the single
  `currentBackgroundFetcher`, the single pull-request updater, the global toolbar in `app.tsx`, menu actions routed through one
  `repositoryViewRef`, and modal and foldout state.
- **Nothing watches working trees.** Upstream and Plus refresh on window focus, after actions, and every 15 minutes for list
  badges (only `lib/tailer.ts` uses `fs.watch`, for logs). Live panes need a new refresh layer.
- **Plus conflicts with "keep GitHub Desktop working" in two ways**: it registers GitHub Desktop's own URL schemes
  (`x-github-client`, `github-mac`) and copies GitHub Desktop's whole profile on first launch. Phase 1 fixes both.
- **Plus's OAuth redirect is `https://desktop-plus.org/oauth`** and its Bitbucket, GitLab, Gitea and Codeberg sign-ins use
  OAuth apps registered by Plus's maintainer. We replace the GitHub path with our own app. The other hosts stay in the code but
  their OAuth buttons are inactive until we register apps for them; personal-access-token sign-in remains.

## 3. Strategy

- **Remotes**: `origin` = our fork; `upstream` = `desktop/desktop`; `plus` = `desktop-plus/desktop-plus` (read-only source of features).
- **Branches**: `development` mirrors upstream (fast-forward only). `pro-max/main` is our trunk.
- **Merge Plus first, rebrand second.** The merge is trivially clean only while we have made no changes, so it is Phase 0.
- **Minimize the diff in hot files.** New behavior goes in new files (`app/src/ui/workspace/*`, `app/src/lib/workspace/*`). Edits to
  `app-store.ts` and `app.tsx` are small hooks. `selectedRepository` / `selectedState` keep their names and mean
  **"the focused pane's repository"**, so upstream and Plus code keeps working unchanged.
- **Sync recipe** (documented in `docs/pro-max/SYNC.md`): merge `upstream` and `plus` periodically; a failing merge is
  resolved in the hooks, not in the new files.

## 4. Workspace architecture (the headline feature)

```
Window
 └─ Workspace            (per window; persisted to localStorage; restored at launch)
     ├─ TabBar           tabs = repositories; badge = changes / ahead-behind; reorder + tear-off
     └─ PaneArea         1-3 resizable columns
         └─ Pane         header toolbar (repo, worktree, branch, fetch/push) + <RepositoryView> (Changes | History)
```

- **State**: `IWorkspaceState { tabs: {id, repositoryId}[]; panes: {id, tabId}[] (max 3); activePaneId; paneWidths: number[] }`,
  kept in `AppStore` and emitted with `IAppState`. Invariant: a repository appears in at most one tab per window.
- **Focus model**: exactly one pane is active. Menu items, keyboard shortcuts, `repositoryViewRef` and the window title all
  follow the active pane. Modals and foldouts anchor to the pane that opened them.
- **Live refresh service** (`RepositoryLiveRefresher`, new file): for each visible pane, a debounced (about 600 ms) recursive
  `fs.watch` over the working tree and `.git` (HEAD, index, refs), with ignore rules (`node_modules`, `.git/objects`, build
  output) and protection against feedback loops (git's own index writes, `index.lock`). Background tabs poll a cheap
  `git status --porcelain=v2 --branch` about every 60 s and do a full refresh on activation. If a watch fails or a tree is huge,
  it falls back to polling for that repo only.
- **Per-pane services**: `currentBackgroundFetcher` and the pull-request updater become one instance per visible repository.

## 5. Phases and tasks

Each phase ends with a commit tagged `promax-pN`, a push, and its acceptance checks run and recorded in `docs/pro-max/PROGRESS.md`.

### Phase 0: Base and green build

- **T0.1** Create `pro-max/main`; add the `plus` remote; merge `plus/main` (expected fast-forward). Record base SHAs in `docs/pro-max/BASES.md`.
  *Accept*: history of both upstream and Plus is present; the tree equals Plus's tree at that commit.
- **T0.2** `yarn install` (Node 24.22.2 per `.node-version`), `yarn build:dev`, `yarn test:unit`. Record the baseline (any failing tests are listed, not "fixed" unless related to our work).
- **T0.3** Launch the unpackaged app through Plus's Playwright harness (`app/test/e2e`) and get its launch test passing.
- **T0.4** Push `pro-max/main` and make it the fork's default branch.

### Phase 1: Identity, isolation and de-Plus

- **T1.1** Rename: `productName` "GitHub Desktop Pro Max", `bundleID` `com.shakobatiashvili.GitHubDesktopProMax`, package name `github-desktop-pro-max`, author, CLI shim names.
- **T1.2** Own icon set (generated SVG to `.icns` via `iconutil`); remove every GitHub or Plus logo and image asset.
- **T1.3** URL schemes: drop `x-github-client`, `github-mac`, `x-github-desktop-auth` and `x-github-desktop-dev-auth`; register `x-github-desktop-pro-max-client` and `x-github-desktop-pro-max-auth`.
- **T1.4** Keychain service prefix "GitHub Desktop Pro Max" (so signing out in one app never removes the other's tokens).
- **T1.5** OAuth: replace the `desktop-plus.org` redirect with our own app. Client ID and secret come from `.env.local` (git-ignored), injected at build time; add a pre-commit guard that rejects them. Non-GitHub OAuth buttons are disabled; PAT sign-in stays.
- **T1.6** Updates and network: disable the auto-updater entirely, and remove or neutralize every call to `central.github.com` (update feed, short-lived-token feature flag) and any Plus or `desktop-plus.org` call other than what T1.5 replaces.
- **T1.7** Restricted first-run import: copy only what we need from GitHub Desktop's profile (repositories, groups, pins), never accounts, tokens, GUIDs or preferences, and never write to the source. If GitHub Desktop is running, defer the import and offer File > "Import repositories from GitHub Desktop...".
- **T1.8** Remove non-Mac packaging and release workflows; add `README` (what this is, how to build, how to sync) and `NOTICE` crediting GitHub Desktop and Desktop Plus (MIT).
- *Accept (coexistence proof, scripted in `script/pro-max/verify-coexistence.sh`)*:
  (a) GitHub Desktop's `~/Library/Application Support/GitHub Desktop` is byte-identical before and after launching Pro Max (directory hash);
  (b) `lsregister` shows `x-github-client` still handled by GitHub Desktop;
  (c) a net-log of a full launch shows no request to `central.github.com` or `desktop-plus.org`;
  (d) both apps run at the same time; (e) no GitHub or Plus keychain item is created or modified.

### Phase 2: Workspace core

- **T2.1** `IWorkspaceState` model + pure reducers (open, focus, close, reorder, split, resize, move) with unit tests, including the once-per-window rule and the 3-pane cap.
- **T2.2** Persistence and restore (per window), validating that repositories still exist; migrate cleanly when empty.
- **T2.3** Audit every `this.selectedRepository` site in `app-store.ts` and classify it: active pane, every visible pane, or unrelated. Write the table to `docs/pro-max/SELECTION-AUDIT.md` before editing.
- **T2.4** Store changes: `selectedRepository` becomes "active pane's repository"; per-pane background fetcher and pull-request updater; `_selectRepository` becomes "open or focus in the active pane".
- **T2.5** Split `renderToolbar()` into a per-pane header (repository, worktree, branch, push/pull take `(repository, state)`), keeping the global toolbar for window-level controls.
- **T2.6** `Workspace`, `TabBar` and `PaneArea` components: the tab bar and pane layout, resizable columns, focus ring, empty and one-pane states. `renderRepository()` delegates to `Workspace`.
- **T2.7** `RepositoryLiveRefresher` plus the 60 s background badge poll; tests with fake timers and a temp git repo; feedback-loop test.
- **T2.8** Interaction layer: click = tab, Cmd+click = split, drag tab to right edge, tab context menu, shortcuts (Cmd+1..9, Cmd+W, Ctrl+Tab, Cmd+\), menu items follow the active pane.
- **T2.9** Modals, foldouts, popovers and the window title anchored to the right pane; badges on tabs (change count, ahead/behind).
- *Accept*: three repos open in three panes, edits made in each from a terminal appear in the right pane within about 1.5 s; a commit in pane B leaves A and C untouched; background tab badge updates within about 70 s; closing and relaunching restores tabs, panes and widths.

### Phase 3: Multiple windows

- **T3.1** Confirm Plus's multi-window works unchanged with the workspace (each window has its own workspace state and restore).
- **T3.2** Tab context menu "Move to new window"; dragging a tab out of the strip opens a new window with that repo; the repo leaves the source window's tabs.
- **T3.3** Check what Plus syncs between windows (accounts, preferences) and add the repository list if it is missing.
- *Accept*: a repo can be open in two windows (separate workspaces); moving a tab works both ways; accounts and the repository list stay consistent across windows.

### Phase 4: Design pass on the new surfaces

- **T4.1** Study Fork and Arc / Safari (their sites and screenshots): measure tab height, radius, density, spacing, motion. Write `docs/pro-max/DESIGN.md` (tokens, tab bar, pane header, badges, drag and drop, motion, dark and light, reduced motion).
- **T4.2** Implement it: soft rounded tab styling, smooth reorder and tear-off animation, calm pane focus indication, tuned for GitHub Desktop's existing light and dark themes.
- **T4.3** Capture Playwright screenshots (light and dark) of the tab bar, 1/2/3-pane layouts and drag states.
- *Accept*: screenshots reviewed against the design doc; honest expectation: this phase needs **your eyes** before it counts as done.

### Phase 5: Hardening and install

- **T5.1** End-to-end tests (Plus's Playwright harness) for the Phase 2 and 3 acceptance scenarios.
- **T5.2** Performance check with 10 repositories open: idle CPU and file-handle use within sensible bounds; a large-repo fallback test.
- **T5.3** `yarn build:prod`; ad-hoc sign; install `/Applications/GitHub Desktop Pro Max.app`; run it beside the original; re-run `verify-coexistence.sh` against the packaged app.
- **T5.4** `SYNC.md`, a "How to use" section in the README, and a dry-run merge of `upstream` and `plus` to prove the recipe.
- **T5.5** Final review (code review pass over the whole diff) and a push; open a draft PR for `pro-max/main`.

## 6. Verification strategy

- Unit tests (Jest, existing `script/test.mjs`) for reducers, persistence, refresher logic.
- End-to-end via Plus's Playwright harness: real Electron app, real temp git repos, screenshots.
- Scripted coexistence proof (Phase 1) re-run at the end against the packaged app.
- Anything I cannot see or verify myself (visual taste, OAuth against GitHub) is reported as such, not claimed.

## 7. Risks

1. **`app-store.ts` coupling and merge friction.** Mitigation: the compat shim, new files, tiny hooks, the selection audit, periodic dry-run merges.
2. **Plus's toolbar and multi-window changes overlap our toolbar and focus refactor.** Mitigation: do the audit (T2.3) after the Plus merge so we design against the merged code.
3. **Live refresh loops or load.** Mitigation: ignore rules, debounce, ignoring our own git writes, per-repo polling fallback.
4. **Importing a profile while GitHub Desktop is running** can copy an inconsistent IndexedDB. Mitigation: defer and offer a manual import (T1.7).
5. **Third-party host sign-ins** (GitLab, Bitbucket, Gitea, Codeberg) depend on OAuth apps we do not own. They stay inactive in v1.
6. **Scale.** This is a multi-session project. The plan targets Phases 0-3 and 5 working and tested; Phase 4's visual quality needs a review round.
7. **Public repo and the "GitHub" name.** See the note under defaults.

## 8. What I need from you (everything else is autonomous)

1. **A GitHub OAuth App**, created whenever you like (about 2 minutes): GitHub > Settings > Developer settings > OAuth Apps > New.
   Homepage URL: `https://github.com/ShakoBatiashvili/github-desktop-pro-max`. Authorization callback URL:
   `x-github-desktop-pro-max-auth://oauth`. Then put `DESKTOP_OAUTH_CLIENT_ID` and `DESKTOP_OAUTH_CLIENT_SECRET` in
   `github-desktop-pro-max/.env.local`. Without them everything else is built and tested; only live GitHub sign-in is unverified.
2. **Review of Phase 4's screenshots** once they exist.
3. Keep the original GitHub Desktop installed; I never modify it.

## 9. Execution

On approval: expand this into a bite-sized task plan (`superpowers:writing-plans`), then run it autonomously with
subagent-driven development: implementer and reviewer per task, independent tasks in parallel, one final multi-way review.
No questions after approval; blockers are reported at the end.
