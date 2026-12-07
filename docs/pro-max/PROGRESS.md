# Progress

## Task 11: first build, first isolated launches and coexistence (2026-12-02)

Machine: macOS 27.0 (Darwin 27.0.0) on Apple Silicon, with the real GitHub Desktop installed in
`/Applications` and running the whole time (one process, started days earlier). None of these
runs started, quit or opened it.

Every launch was the **unpackaged** app (`out/main.js` with the repository's Electron, through
Playwright), started through `script/pro-max/run-isolated.sh`, with a temporary `--user-data-dir`
and an explicit `PROMAX_IMPORT_SOURCE` inside a scratch directory. The builds ran outside the
wrapper (`npm run build:dev`, `npm run build:prod`, both behind the preflight). The packaged
`.app` was built and inspected but **never launched**, nothing was installed in `/Applications`,
`npm run package` was not run and no URL scheme was registered by hand. Net-logs, `lsregister`
extracts and keychain listings stayed in a temporary directory; only summaries are here.

**Fix round 1** (after review): a development build no longer uses GitHub Desktop's real data
folder (only a packaged production build may, see below); under the wrapper the app refuses to
start without its own `--user-data-dir`; the wrapper's default import source is an empty
directory; e2e video recording is opt-in. After a rebuild, the stock end-to-end tests passed (3 of
3) through the wrapper, the app refused a wrapper launch without `--user-data-dir=<dir>`, and the
coexistence checks passed again ((f) still skipped: GitHub Desktop was running).

### Coexistence checks (`script/pro-max/verify-coexistence.sh`)

The snapshot was taken before the first launch; the compare ran while the last launch was still
up (with its user-data directory as the process pattern), and once more after it had quit.

| Check | Verdict | Exit | Evidence |
| --- | --- | --- | --- |
| (a) unit | PASS | 0 | 156 tests (import, protocols, keychain), 0 failed; 157 after fix round 1 |
| (b) lsregister | PASS | 0 | 4 registrations and 2 default-handler choices for the two legacy schemes (GitHub Desktop's own), identical before and after |
| (c) netlog | PASS | 0 | gate log: the first launch after the user-agent fix, 8 requests, hosts `avatars.githubusercontent.com` (6) and `github.com` (2), no request to `central.github.com` or `desktop-plus.org`, token `GitHubDesktopProMax/3.7.1` |
| (d) together | PASS | 0 | the same GitHub Desktop process before and after; 4 Pro Max processes running next to it during the compare |
| (e) keychain | PASS | 0 | 159 items parsed before and after; 3 matching items (services `GitHub - https://api.github.com` ×1, the real app's token, and `gh:github.com` ×2, the GitHub CLI's), none created, modified or removed |
| (f) profile | SKIPPED | 0 | GitHub Desktop was running at the snapshot and at the compare, so its profile was not fingerprinted. **Not verified.** |

All 12 net-logs of the first pass (one per launch) were checked: no line named `central.github.com` or
`desktop-plus.org`, and the only hosts were `avatars.githubusercontent.com` and `github.com`. Five
logs recorded no request at all (exit 3, INCONCLUSIVE, not counted as passes): the first two stock
end-to-end runs, which never got to a test (see below), the fixture-import launch and the two
tracing probes. The log of the first launch before the user-agent fix had 8 requests whose user
agent carried no `GitHubDesktopProMax` token. The logs of B2 and B3 had requests but no captured
User-Agent header (exit 0 with a NOTE), so the token was not checked there. The two launches of
fix round 1 (the stock end-to-end run and one driver launch) passed (c) with exit 0, requests
recorded and the token present.

### First build

- **Production bundle:** `GitHub Desktop Pro Max.app`, executable `GitHub Desktop Pro Max`,
  `CFBundleName` and `CFBundleDisplayName` `GitHub Desktop Pro Max`, bundle ID
  `com.shakobatiashvili.GitHubDesktopProMax`, ad-hoc signed, helper apps named
  `GitHub Desktop Pro Max Helper…`. `CFBundleURLSchemes`: exactly `x-github-desktop-pro-max-client`
  and `x-github-desktop-pro-max-auth` (one URL type). No GitHub Desktop identifier in any of the 9
  `Info.plist` files.
- **Development bundle:** `GitHub Desktop Pro Max-dev.app`, bundle ID
  `com.shakobatiashvili.GitHubDesktopProMaxDev`, executable `GitHub Desktop Pro Max-dev`.
- Fixed on the way: the first development build was named `GitHub Desktop Pro Max-dev-dev`
  (`script/build.ts` changed the cached `app/package.json` object in place), and the bundle showed
  the lower-case executable name `github-desktop-pro-max-dev` as `CFBundleDisplayName`, so the
  executable is now named after the product (this changes the plan's executable name
  `github-desktop-pro-max`; the CLI shim keeps `github-desktop-pro-max-cli`).
- **Icon:** the bundle's `electron.icns` and `Assets.car` are byte-identical to
  `app/static/logos/{prod,dev}`. Rendered by the system: production is a blue rounded square with
  stacked windows, development an orange one with a "DEV" badge; original artwork, no GitHub or
  Desktop Plus artwork. Seen in the default (light) appearance on macOS 27; the dark and tinted
  appearances, and the Dock and Finder of a real install, were **not** judged.

### Isolated launches

- **User agent:** the unpackaged app sent Electron's default user agent without any app token, so
  `main.ts` now sets `GitHubDesktopProMax/<version>` explicitly. Seen afterwards in the session
  user agent and in the request headers. The packaged app's user agent was not observed (no
  packaged launch).
- **Importer round trip in real Chromium profiles:** launch A (empty import source) added one
  throwaway repository; launch B1 (into a second profile B, source missing) added another one and
  seeded `automatic-commit-push-1=true` and the accounts key `users`; launch B2 with
  `PROMAX_IMPORT_SOURCE` = A's profile recorded **`skipped-destination-has-data`** for the
  automatic import (B already had a database), then File > Import Repositories from GitHub
  Desktop… (confirmation stubbed) wrote the pending marker and asked to relaunch; launch B3
  imported (**`imported`**, the old list moved to `import-backup-<timestamp>/`), showed only A's
  repository, and the one-launch state reset **cleared `automatic-commit-push-1` and kept
  `users`**; launch B4 changed nothing (the done marker stayed `imported`). No page errors in
  any of these launches.
- **Fixture profile:** imported into an empty profile, the e2e fixture's placeholder LevelDB is not
  a database Chromium can open ("Internal error opening backing store"); Chromium did not repair
  it, the window stayed blank and the renderer logged about 1.76 million page errors. The e2e and
  `run-isolated.sh` now default to an empty import source (fix round 1); the fixture is left to
  the unit tests that read it.
- **An explicit `PROMAX_IMPORT_SOURCE` imports at the first launch into an empty profile even with
  `--user-data-dir`.** Only the default location (GitHub Desktop's real folder) is limited: since
  fix round 1, to a packaged **production** build without `--user-data-dir` that is not a test
  build. Before it, a development build started by `npm start` (a packaged bundle without
  `--user-data-dir`) would also have used it.

### What the fake HOME does and does not isolate

Electron does not read `$HOME`: under the wrapper, `app.getPath('home')`, `appData` and `logs` were
the real ones (`~`, `~/Library/Application Support`, `~/Library/Logs/Electron`). Only processes
that read `$HOME` (Git, npm, shells) use the temporary one; after the launches it held only npm's
own log files. **`--user-data-dir` is the only profile isolation**: `run-isolated.sh npm start`
(no `--user-data-dir`) would have put the development app's data in the real
`~/Library/Application Support/GitHub Desktop Pro Max-dev`. Since fix round 1 the wrapper exports
`PROMAX_ISOLATED=1` and the app exits at once, before loading anything else, when that is set and
no `--user-data-dir=<dir>` was given. Unit-tested, and tried once with the built app: launched
under the wrapper with only `-user-data-dir=<temp>` (a single-dash form that Chromium honors, as a
probe showed, but the check does not accept, so the launch was isolated either way), it exited
with status 1 and the message, and the temporary profile stayed empty.

Keychain under the fake HOME: not exercised. No launch signed in, the app does not read the
keychain at startup without an account, and Playwright launches with `--use-mock-keychain`. A
sign-in under the wrapper is untested.

Left on the real machine by the launches (Pro Max's or Electron's own, nothing of GitHub
Desktop's):

- `~/Library/Preferences/com.github.Electron.plist` (four system keys of the unpackaged Electron)
  and an empty `~/Library/Logs/Electron`.
- Launch Services registered the built bundles in `dist/` for Pro Max's own two schemes on its own,
  without a launch (also stale entries for the `-dev-dev` and `-dev` bundles, since removed from
  `dist/`), and the unpackaged launches made `com.github.electron` the default handler for Pro Max's
  two schemes. The legacy schemes' registrations and handlers did not change (check (b)).

### End-to-end tests

`npm run test:e2e:run:unpackaged`, through the wrapper:

- **Run 1** had the fake profile as its import source: the placeholder database was copied into
  the e2e profile (the same import that gave the driver's fixture launch a blank window and the
  page-error flood). It also recorded video, and it stopped at the same `tracing.start` timeout as
  run 2, before any test.
- **Run 2** (empty import source) stopped before its first test too: with the fixtures'
  `recordVideo` option, Playwright 1.65 with Electron 44 gets a first window without a URL and
  `tracing.start` never returns (reproduced alone: pending after 25 s with `recordVideo`, 49 ms
  without).
- **Fix round 1:** video recording is opt-in (`PROMAX_E2E_VIDEO=1`). After a rebuild, **run 4 passed
  all 3 tests** (launch, welcome flow, commit and branch switch; the About dialog twice) with
  `PROMAX_ISOLATED=1` set; the import marker was `nothing-to-import`, and its net-log check (c)
  passed with exit 0: 8 requests (`avatars.githubusercontent.com` 6, `github.com` 2), no
  `central.github.com` or `desktop-plus.org`, token `GitHubDesktopProMax/3.7.1`. (Run 3 was the
  same suite with `recordVideo` removed by hand for one run: 3 passed.) A coexistence compare
  after these launches, against the snapshot taken before the first one, still passed (b), (d),
  (e) with (f) skipped, exit 0.

### Not verified

The real profile fingerprint (f); a packaged launch, its user agent and its Dock and Finder
appearance; the user agent in B2's and B3's requests (no header captured); the icon's dark and
tinted appearances; sign-in and keychain use; the automatic import from GitHub Desktop's real data
folder (only isolated sources were used); the relaunch itself (it was stubbed, and the next launch
was started by the test driver); the other import dialogs (GitHub Desktop running, the first-launch
notice, a failed or cancelled import).

## Task 18: Phase 2 end-to-end acceptance (2026-12-05)

Machine: macOS 27.0 (Darwin 27.0.0) on Apple Silicon; primary display work area 2056x1290 points
(scale 2), so the 1500 CSS px the three-pane scenarios ask for needed no zoom (zoom factor 1 in
every run).

**Build.** `npm run test:e2e:build:unpackaged`, outside the wrapper, behind the preflight: exit 0.
This was the first real compile of `app/styles/ui/_workspace.scss`; it compiled without an error
or a Sass warning, and the stylesheet check passed (the build's four webpack warnings are
upstream's, from `@github/copilot-sdk` and `koffi`). Rebuilt once after the fix below.

**Runs.** Every launch went through `script/pro-max/run-isolated.sh` and the e2e launcher, with a
temporary `--user-data-dir` (`$TMPDIR/github-desktop-pw-e2e-workspace` for the workspace spec), an
empty import source and a fake Git home. The tests sign in nowhere, and their own Git traffic is
local: the repositories were temporary local ones with a fake identity, and repo-e's remote a bare
repository next to them. The app's own background traffic was not measured in these runs (no
net-log was taken). Workspace spec (`app/test/e2e/workspace.e2e.ts`): seven runs. Runs 1-3 each
stopped at a failure (two test bugs and one app defect, below); after the fix, **runs 4 and 5
passed 9 of 9**; after the review's follow-up (stricter checks, scenarios 10 and 11), **runs 6 and
7 passed 11 of 11**. Stock spec (`app-launch.e2e.ts`, through the refactored fixture): **3 of 3**,
twice.

| # | Scenario | Result (runs 4-7) | Measured |
| --- | --- | --- | --- |
| 1 | three repositories in three panes | pass x4 | pane focus (R3): 2.0-13.2 ms, 12 samples |
| 2 | terminal edits in the right pane within 1.5 s | pass x4 | 652-687 ms (12 samples); each file only in its own pane, also at the end |
| 3 | a commit in pane B leaves A and C untouched (R1) | pass x4 | A and C held `not-a` / `not-c` with enabled commit buttons; only B committed |
| 4 | opening an open repository focuses it (Enter, Cmd+click) | pass x4 | one tab each time, the pane is focused |
| 5 | a background tab badge updates within 70 s | pass x4 | badge 1 -> 2 after 60 068, 60 053, 60 087, 60 131 ms (the 60 s poll) |
| 6 | relaunch restores tabs, panes and widths | pass x4 | saved workspace deep-equal, active pane 2 of 3, widths [0.366875, 0.3, 0.333125]; drawn [587, 480, 533] px before and after (runs 6, 7) |
| 7 | a deleted folder shows the missing-repository view | pass x4 | 1552-1560 ms; view top below the header |
| 8 | header buttons keep their accessible names in a narrow pane | pass x4 | same three names at 1600 and 1000 CSS px (500px compact panes) |
| 9 | activating an inactive pane does not move its body | pass x4 | body top 171 and header 50px before and while held; a relaunch with pane 3 of 3 active kept it |
| 10 | Cmd+Enter on a focused tab commits nothing (checklist 59) | pass x2 (6, 7) | a draft in the active pane, focus on its tab: no commit in any of 4 repositories, no page error |
| 11 | divider drag frame time (DESIGN 4.6), recorded | pass x2 (6, 7) | median 8.3 ms, worst 10.3 / 10.1 ms, 0 frames over 16.7 ms |

- **R3 / ruling (8):** the time is measured in the renderer, from the mousedown on an inactive
  pane's header to the pane carrying `.workspace-pane--active` (a MutationObserver). The class moves
  only when the store emits after `_selectRepository` starts, so this is the delay a user sees; it
  does not include the refresh work that `_selectRepository` goes on to do. 2.0-13.2 ms over four
  runs, far under the 200 ms threshold.
- **Divider drag (DESIGN 4.6, 16 ms per frame):** a Playwright mouse drag of the first divider by
  45 px in 30 steps (each step re-lays out the three panes; widths [534, 533, 533] -> [579, 488,
  533]), sampled with `requestAnimationFrame` in the page. Drag: 64 and 61 frames, median 8.3 ms,
  worst 10.3 and 10.1 ms, none over 16.7 ms. Idle before it: median 8.3 ms (the display's 120 Hz
  refresh), worst 10.0 and 17.1 ms. No frame was dropped during the drag, so the ghost-line
  fallback is not called for on this machine.
- **Scenario 8 names:** worktree `Current Worktree repo-e`, branch `Current Branch main`, push/pull
  `Push origin Last fetched just now 1`. Repo-e got a linked worktree, because the worktree button
  only shows with more than one worktree. The current stylesheet hides no label yet (that is Task
  21), so equal names are expected today; the `display: none` check is what will guard Task 21's
  visually-hidden rules.

**Defect found and fixed:** in a pane, `#missing-repository-view` kept upstream's
`margin-top: -60px` and slid over the pane header, so the Close button of a missing repository's
pane could not be clicked (Playwright: the view "intercepts pointer events"). Fixed with DESIGN
4.8's `margin-top: 0` for the missing and cloning views (`e16faadd0`, the 16a review's deferred item
(c) of Task 21, done early because it blocks a control).

**Test-side findings (not app defects):** Enter in the repository filter before the store has the
filter text is ignored (upstream; the spec waits for the filtered row). A window that sticks out of
its display is not restored at the next launch: electron-window-state resets it to 960x660, so the
spec places the window inside the work area. The "Move to Applications" dialog appears once the
relaunched app is idle, after the launcher's first check, so the spec dismisses it after a relaunch.

**Left for Task 21 (seen, not fixed):** at 500px the header's controls overflow: the worktree button
showed 230 of 230 px, the branch 213 of 230 and **push/pull 0 of 197 px** (clipped by the header's
`overflow: hidden`; Push stays reachable from the menu and Cmd+P). In the screenshots the title of
an active header is cut to a few letters, and upstream's "No local changes" blank slate wraps into a
narrow column in a 500px pane. All are DESIGN 4.2 / 4.8 work that Task 21 implements.

**Not done / for the owner:**

- (a) Scenario 8 checks names, not visibility: its `toBeVisible()` on the header's push/pull button
  passes with 0 px of it on screen (Playwright ignores clipping by an ancestor's overflow). In a
  two-pane window under about 1408 CSS px (compact headers) push/pull is clipped to 0 of 197 px and
  the branch button to 213 of 230 (measured at 500px with all three buttons; a 533px pane without a
  worktree showed a partly visible "Publish repository" under the pane's Close button, screenshot
  only). Push stays reachable from the menu and Cmd+P. Task 21 must fix the header layout, and its
  e2e must assert a nonzero visible width (for example `toBeInViewport({ ratio })`, which accounts
  for clipping).
- (b) The app's own network traffic during these runs was not measured (no net-log); only the
  tests' own Git traffic is known to be local.
- (c) The zoom fallback of `ensureContainerWidth` (a screen under 1500 CSS px) was never exercised:
  the display took 1600x1000 and the zoom stayed 1.
- (d) R3 times only the move of the active-pane class, not the whole `_selectRepository` path.
- (e) The drag measurement shows dropped frames, not the work done per frame: one machine (Apple
  Silicon, 120 Hz), small repositories, synthetic Playwright moves about 13 ms apart. A real drag on
  a large diff, or on a 60 Hz display, was not measured.

## Task 19k: Phase 3 end-to-end acceptance (2026-12-06)

Machine: macOS 27.0 (Darwin 27.0.0) on Apple Silicon; primary display work area 2056x1290 points
(scale 2). Nothing in these specs or their helpers starts, quits or opens the real GitHub Desktop (checked by
reading the code); the runs did not take a process list of it.

**Build.** `npm run test:e2e:build:unpackaged`, outside the wrapper, behind the preflight. The app
source is that of `122bae837` (Task 19j); this task changed only test files. The first build exited
1: the build's type check also covers `app/test/**`, and it ran while the new spec still imported
three helpers it did not use yet (TS6133). Rebuilt with the spec finished: exit 0, with the four
upstream webpack warnings (`@github/copilot-sdk`, `koffi`) and the bundle analyzer's non-fatal note
that it could not parse one chunk (`import.meta`).

**Runs.** Every launch went through `script/pro-max/run-isolated.sh` and the e2e launcher, with a
temporary `--user-data-dir` (`$TMPDIR/github-desktop-pw-e2e-windows` for the windows spec), an empty
import source and a fake Git home. Nothing signed in; the repositories were temporary local ones with
a fake identity, and nothing was pushed. The app's own background traffic was not measured (no
net-log). After every run `pgrep` found no Electron process of the runs left.

- Windows spec (`app/test/e2e/windows.e2e.ts`, new): **11 of 11, twice** (43.9 s and 42.5 s): the
  plan's eight scenarios and three more (9-11). Between the two runs only two log lines changed.
- Workspace spec (`workspace.e2e.ts`): **11 of 11**. Its numbers match Task 18's: pane focus
  3.6-12.5 ms, terminal edits shown after 647-656 ms, background badge after 60 356 ms, pane widths
  [587, 480, 533] px before and after the relaunch, missing-repository view after 1543 ms, divider
  drag median 8.3 ms and worst 9.2 ms per frame.
- Stock spec (`app-launch.e2e.ts`): **3 of 3**.

Windows are told apart by their workspace slot (`ws=` in the URL hash). Slot 0 is the launch window.

| # | Scenario | Result (runs 1, 2) | Measured |
| --- | --- | --- | --- |
| 1 | Open in New Window opens a window with only that repository | pass x2 | slot 1 showed only `repo-a` 980 / 998 ms after the menu event; its strip showed the one tab (two windows open); no "Not Now" in slot 1 within 3 s; slot 0 kept its 3 tabs |
| 2 | Move Tab to New Window moves the tab | pass x2 | slot 2 showed only `repo-b` and slot 0 `repo-a`, `repo-c` after 980 / 1027 ms |
| 3 | moving the only tab back closes the emptied window | pass x2 | the patched popup reached `MenuItem.click`; the submenu offered `Window 1: repo-c and 1 more`, `Window 2: repo-a`; slot 2 closed 82 / 92 ms after the right-click; slot 0 had `repo-a`, `repo-c`, `repo-b`; 2 windows |
| 4 | a repository added in one window appears in the other | pass x2 | `repo-d`, added in slot 1, listed in slot 0's repository list 117 / 112 ms after the add returned |
| 5 | removing a repository in one window closes its tab in the other | pass x2 | `repo-c`'s tab gone from slot 0 290 / 256 ms after Remove in slot 1; its folder stayed |
| 6 | a repository open in another window is routed there | pass x2 | slot 1 had the focus (macOS let it take it); a `second-instance` event with `--cli-open=<repo-b>` selected `repo-b` in slot 0 after 44 / 64 ms; slot 1's tabs did not change; the focus moved to slot 0 |
| 7 | relaunch restores every window with its tabs, panes and widths | pass x2 | session at quit: open slots 0 and 1, focused slot 0. **R8:** slot 0 showed its tabs 1189 / 1176 ms after the launch call, slot 1 2051 / 1981 ms. Saved workspaces deep-equal and tab names equal per slot; bounds and focus logged, not asserted |
| 8 | a window closed before quitting is not restored and its saved workspace is removed | pass x2 | session at quit: open slot 0 only; one window, slot 0, after 3 s more; workspace keys `promax.workspace.0` only (both slots before the close) |
| 9 | (extra) a reloaded window keeps its one-tab strip while another window is open | pass x2 | slot 0 with one tab, slot 1 open: after `webContents.reload()` the app mounted in 875 / 880 ms and the strip showed its tab at 903 / 898 ms, still there 1 s later (the 19h re-send of the window count) |
| 10 | (extra) idle windows send nothing to each other; an added repository reaches the other window | pass x2 | 0 `shared-state-changed` messages in 4 s idle; after Add Repository in slot 0, the first message (`repositories`) reached slot 1 after 588 / 571 ms; 2 / 1 messages to slot 1 in all, none to slot 0 (no echo), none in the following 4 s (R6) |
| 11 | (extra) a tab moved into a minimized window reveals it | pass x2 | Move to Window > Window 2 with slot 1 minimized: slot 1 restored 614 / 584 ms after the right-click, with the tab; no error dialog |

How the spec reaches what it cannot click (test code only, all in `windows-helpers.ts`):

- **Native menus.** Menu events go straight to the renderer, as in Task 18. For the tab's context
  menu, the spec patches `Menu.prototype.popup` once in the main process: the next popup calls
  `click()` on the item reached through the given labels, refuses a disabled one, and restores the
  original. The menus' contents and wiring are proven; their native drawing and a real mouse click are
  not.
- **Routing.** `second-instance` is emitted on `app` in the main process, so the app's own handler
  runs; no second process is started.
- **Relay.** Scenario 10 wraps each window's `webContents.send` in the main process to record the
  `shared-state-changed` messages with their slot and time, and puts it back afterwards.

**Finding (development path only, not fixed; for the controller).** A renderer reload applies the
launch window's `keep=` list again: `ui/index.tsx` removes stale workspace keys at every load of a
window whose hash carries one. With slot 1 opened after the launch, reloading slot 0 removed
`promax.workspace.1` while slot 1 was still open (both runs: keys 0 and 1 before, 0 after). Slot 1
writes its key again at its next workspace change (by code reading; no scenario checks the keys after
the reload). By code reading, not run: the store saves the workspace only when it changes (`applyWorkspace`) or is restored, never at
unload or quit, so a quit before that change would reopen slot 1 empty, since `restore` mode never
falls back. By the same code (not run),
reloading a window opened for a repository (`wsmode=empty`) removes its own saved workspace and
starts empty. Reload is in the View menu of development builds only; whether its Cmd+Alt+R
accelerator still fires in a production build was not checked.

**Seen, expected:** in the workspace spec's deleted-folder scenario the renderer logged "Could not
resolve the main worktree path" (ENOENT): the test deletes that repository's folder.

**Not verified:**

- (a) The native drawing of the tab context menu and the Window menu, and real mouse clicks on them
  (the spec calls the items' `click()` or emits the menu event).
- (b) Restore of windows with split panes: in scenario 7 each window had one pane (`paneWidths`
  [1]); Task 18 covered a three-pane restore of one window. Bounds were logged, not asserted, and no
  window had been moved or resized by hand.
- (c) Restore after a crash or a forced exit (Decision 2), and after an import relaunch (slot 0
  only).
- (d) Real cross-window tab drag (19j), which cannot be automated, and the items below.
- (e) The app's own network traffic during these runs (no net-log).

**For the owner (manual checks):**

1. Drag a tab onto another window of the app: it joins that window and leaves the first one.
2. Drag a tab onto the empty desktop: a new window opens with its tab strip under the pointer.
3. Drag a tab within its own window: reordering and splitting work as before, and nothing else
   happens.
4. Drag a window's only tab onto the empty desktop: nothing moves.
5. Drop a tab on Finder, Terminal or an editor: the drop is refused.
6. Press Escape during a drag with the pointer inside the window: the drag is cancelled. With the
   pointer outside the window, Escape moves the tab (known limit, Decision 7).
7. Drag a tab between two displays with different scale factors.
8. Cmd+` cycles through the app's windows, and the Window menu lists each of them.
9. Sign in to GitHub in one window: the other window shows the account without a relaunch; sign out
   likewise (Task 19e is unit-tested only).
10. Use the tab context menu (Move to Window, Move to New Window) and Window > Move Tab to New Window
    with the mouse.

**Known limits (Phase 3 Decisions 7-10):**

- **7:** dragging a tab out is best-effort: the main process reads the pointer position after the
  drag has ended, and Escape outside the window cannot be told apart from a drop.
- **8:** the repository list and the accounts sync between windows through a 250 ms main-process
  relay that carries only the kind of change, never data; preferences do not sync between windows.
- **9:** unsaved commit drafts do not move with a tab.
- **10:** a repository open in two windows does double background work (two file watchers, two
  background fetches, two pull-request updaters).

## Task 21 workspace design (2026-12-06)

**Owner visual review pending.** The [workspace screenshots](screenshots/) contain
18 states in light and dark. The capture spec uses an isolated unpackaged app,
temporary repositories and a loopback clone fixture. It uses Chromium media
emulation for increased contrast and reduced transparency. Screenshot 03 is
1439 CSS px wide so it can include an actual width-hidden pane. Screenshot 07
shows the hidden-pane chip. Playwright located its tooltip inside the viewport,
but the tooltip did not appear in the exported PNG.

| Check | Result |
| --- | --- |
| Type checks, source lint, preflight | Both TypeScript projects and lint pass. Preflight found 0 prohibited strings. |
| Unit tests | 5248 total, 5246 passed, 2 pre-existing skips. |
| Workspace design captures | 2 of 2 passed. Verified 18 PNGs per theme, the 640 px split preview, both refusal states, overflow, divider keys, and the branch foldout's right edge at 1432 px in a 1440 px window. |
| Workspace, multiple windows, app launch | 11 of 11, 11 of 11, and 3 of 3 passed through the isolation wrapper. |
| 480 px compact header | Worktree 52 of 52 px, branch 162 of 162 px, push/pull 71 of 71 px. The branch and push/pull assertions use viewport visibility. The full toolbar and compact header exposed the same accessible names. |

The pane body stayed at the same vertical position during activation. The
header measured 36 px in all tested states. This run exercised keyboard and
pointer layout in Electron with test-generated drag events. The visual
acceptance and Phase 4 tag were pending at that checkpoint.

On 2026-12-07 the owner approved the light and dark captures. The annotated
`promax-p4` tag was scanned, pushed and verified at `ee503ffce`, which includes
the design implementation and its verification record.

## Task 22a Phase 5 entry and failed-push routing (2026-12-06)

The tags promax-p1 through promax-p3, the live refresher APIs, the pane mode
attribute, and all four named e2e helpers were present. Task 21 is verified and
promax-p4 awaits the owner under R107 and R108.

GitStore.performFailableOperation attaches the failed push repository to
ErrorWithMetadata in app/src/lib/stores/git-store.ts at lines 1174–1177.
The error dialog and store now carry that repository through the existing user
action, even when workspace focus changes. The five regression tests use
synthetic errors and mocked account lookup. Type checks, source lint and
preflight passed. Unit tests ran 5253 cases with 5251 passing and two
pre-existing skips.

## Phase 5 acceptance matrix

The full unpackaged suite ran in isolation on 2026-12-06. The hardening
scenarios use a separate temporary profile.

| Criterion | Test | Mode | Result |
| --- | --- | --- | --- |
| Three panes show terminal edits in the corresponding repository within about 1.5 s | workspace.e2e.ts › opens three repositories in three panes; shows terminal edits in the right pane within 1.5 s | Isolated Electron | Passed in Task 21. |
| A commit in pane B leaves A and C untouched | workspace.e2e.ts › a commit in pane B leaves A and C untouched | Isolated Electron | Passed in Task 21. |
| A background badge updates within about 70 s | workspace.e2e.ts › a background tab badge updates within 70 s | Isolated Electron | Passed in Task 21. |
| Quitting and relaunching preserves tabs, panes and widths | workspace.e2e.ts › relaunch restores tabs, panes and widths | Isolated Electron | Passed in Task 21. |
| One repository can appear in separate workspaces | windows.e2e.ts › Open in New Window opens a window with only that repository | Isolated Electron | Passed in Task 21. |
| A tab can move in both directions between windows | windows.e2e.ts › Move Tab to New Window moves the tab; moving the only tab back closes the emptied window | Isolated Electron; manual (23c) for native dragging | Menu moves passed in Task 21. Native dragging awaits the owner. |
| Repository list and account changes reach other windows | windows.e2e.ts › a repository added in one window appears in the other; removing a repository in one window closes its tab in the other; accounts-store-window-sync-test.ts › adopts an account another window signed in; an adopted account removed in this window disappears from the other | Isolated Electron and unit; manual (23c) for GitHub sign-in | Repository changes passed in Task 21 and account unit tests passed in Task 22a. Live sign-in awaits the owner. |
| A missing repository shows its missing view and releases its services | workspace.e2e.ts › a deleted repository folder shows the missing-repository view; app-store-workspace-services-test.ts › a visible repository that turns missing in place loses its services | Isolated Electron and unit | Passed. The deletion fixture can log a worktree lookup error while the view transitions. |
| Malformed or stale saved workspaces restore a valid layout | hardening.e2e.ts › an unreadable saved workspace starts with one pane; a saved workspace with unknown, duplicate and extra entries restores a valid layout | Isolated Electron | Both restored valid layouts in the Task 22b run. |
| Narrow windows show fewer panes without overlap or width below 480 px | hardening.e2e.ts › a narrow window shows fewer panes, never overlapping or narrower than 480 px | Isolated Electron | Passed. Two panes at 1000 CSS px, one at 899 CSS px, and all three restored at 1600 CSS px with the saved widths preserved. |
| Watcher failures fall back to polling and refresh storms coalesce | repository-live-refresher-test.ts › falls back to polling that repository when watch throws EMFILE; a refresh storm does not run two refreshFull for one repository concurrently; repository-fs-watch-emfile-test.ts › a repository whose watcher fails with EMFILE falls back to polling every 10 s; large-repository-watch-test.ts › a 10k-file storm coalesces into a bounded number of refreshes | Unit and macOS integration | Passed. The real watcher failure triggered a polling refresh. The 10,000-file checkout triggered one refresh. |
| Symlinks use the same tab, a clone keeps its tab, and the tutorial stays scoped | hardening.e2e.ts › the same repository added through a symlink focuses its existing tab; a finished clone replaces its tab in place; workspace-view-test.ts › the tutorial step reaches only the active pane of the tutorial repository | Isolated Electron and unit | Both hardening scenarios passed on 2026-12-06 after the symlink fix. The clone kept tab index 3. The tutorial test passed in Task 22a. |

### Task 22b hardening and symlink regression

The first hardening run used an unpackaged build and passed three scenarios.
It restored one pane from malformed JSON, recovered three unique panes from
the invalid-entry fixture, and preserved saved widths across a transition from
three panes to two, to one, and back to three.

Scenario H3 failed. Adding the temporary symlink `link-a` to the already open
`repo-a` retained the original tab and created a second `link-a` tab. The
[reproduction](../../app/test/e2e/hardening.e2e.ts) expects zero alias tabs.
The Add Existing Repository path uses lexical path resolution. The regular
Git repository path in `app/src/lib/git/rev-parse.ts` retains that spelling,
and matching in `app/src/lib/repository-matching.ts` compares normalized
strings. The subsequent database lookup uses the supplied path as well.

The first serial run reported three passes, one failure, and one scenario that
did not run. On resumption, Add Existing Repository was updated to resolve
symlinks before finding the repository root and to reuse the existing repository
ID when an older database entry uses an alias. The regression test for the
older entry failed before the fix and passed afterward.

On 2026-12-06, both TypeScript projects, source lint, the unpackaged build and
preflight passed. The full unit suite passed 5,252 of 5,254 tests with two
existing skips. The isolated hardening run passed all five scenarios in 59.4 s.
The full unpackaged suite passed 30 tests in 2.6 min, with the two opt-in design
capture tests skipped. Terminal edits appeared in the matching panes in
657–677 ms, the background badge updated in 60.0 s, and both windows restored
in 2.1 s.

## Large repositories

On 2026-12-06 the fixture generator created 100,000 tracked files in 1,000
directories and a separate branch changing 10,000 files. Generation took
136.318 s. The generator isolates Git configuration and verifies the fixture
marker before reusing an existing directory.

The macOS child with `ulimit -n 256` opened 228 descriptors before receiving
`EMFILE`. A recursive `fs.watch` then threw synchronously with `code=EMFILE`,
`errno=-24`, `syscall=watch` and the message
`EMFILE: too many open files, watch '<temporary path>'`. The control watcher
stayed live. The second repository entered polling mode and ran one scheduled
refresh in 10.5 s.

The proof follows the real OS failure through the store and into the pane:

- `repository-fs-watch-emfile-test.ts` › `a repository whose watcher fails with EMFILE falls back to polling every 10 s`
- `app-store-workspace-services-test.ts` › `a mode change updates workspaceLiveModes and emits only from a promise`
- `pane-header-test.tsx` › `the live indicator shows the mode`

The opt-in watcher suite passed all three checks. The recursive watcher added
zero descriptors, reported a file write in 611 ms, and coalesced the 4.099 s
checkout into one refresh. The isolated unpackaged suite passed all four
checks. Both panes went live in 751 ms, the renderer added 15 descriptor
entries, a write appeared in 217 ms, and pane focus moved in 175 ms while the
checkout was still running. All measurements were within their ceilings.

The full unit suite passed 5,262 out of 5,264 tests with two existing skips.
The opt-in watcher suite reported skipped in the default unit run. The
[installed-app walkthrough](LARGE-REPO-TEST.md) lists the equivalent owner checks.

## Performance (unpackaged)

The first run on 2026-12-06 measured the one-repository baseline. A delayed
Move to Applications dialog then intercepted tab clicks after relaunch. The
benchmark now uses the shared relaunch helper to dismiss the dialog after
recording the time to restored panes. The restarted run used the full sampling
intervals and passed all seven scenarios in 16.3 min. Every measured threshold
passed.

Host: Apple M1 Pro, macOS 27.0. The rerun started at 14:54 local time after
7 days and 14 hours of uptime, with load averages of 8.21, 22.04 and 29.39.
CPU readings came from Electron's `cumulativeCPUUsage`.

| Metric | Value | Target | Ceiling | Result |
| --- | ---: | ---: | ---: | --- |
| Ten repositories idle CPU, higher of two 120 s samples (0.34%, 0.21%) | 0.34% | 2% | 10% | Pass |
| App descriptor entries, ten repositories minus one (260 vs. 262) | −2 | 30 | 200 | Pass |
| Renderer memory difference, one to three panes (284.85 MB to 243.09 MB) | −41.76 MB | 200 MB | 400 MB | Pass |
| Total app memory with ten repositories and three panes | 0.59 GB | 1 GB | 2 GB | Pass |
| App descriptor drift over five minutes | 0 | 5 | 10 | Pass |
| Pane focus median across 15 clicks | 38.13 ms | 200 ms | 2,000 ms | Pass |
| Pane focus maximum across 15 clicks | 44.77 ms | 2,000 ms | 2,000 ms | Pass |
| Relaunch to three panes | 1,230 ms | 2,841 ms | 8,681 ms | Pass |
| Estimated CPU for seven background Git status calls a minute | 0% at `time -p` resolution | 0.5% | — | Recorded |
| Idle CPU with the same repository open in two windows | 0.52% | 2% | 10% | Pass |
| Two-window CPU difference from the ten-repository peak | +0.18 percentage points | — | — | Recorded |
| Two-window app descriptor difference | +46 | — | — | Recorded |

The renderer snapshot with one pane followed the repository adds. The
three-pane snapshot followed a 60 s settle, so the difference also includes
memory released as the app settled. The one-repository baseline was 0.14%
idle CPU, 212.84 MB renderer memory and 1.227 s to restore its pane.
Both TypeScript checks, source lint and preflight passed. The full unit run
passed 5,267 of 5,269 tests with two existing skips.

## Installer and scheme registration

The main process leaves URL scheme handlers alone when launched with
`--user-data-dir`. The two registration tests passed, covering launches with
and without the switch.

The install script checks the source bundle name, identity, URL schemes and
signature. It also checks for a running Pro Max process and verifies the
identity of a bundle already at the install path. Before replacing an existing
install, it stages the copy on the destination filesystem and checks its
signature, CDHash and quarantine state. It checks the placed bundle again and
restores the backup if that verification fails.

All eleven installer tests passed with temporary bundles. They cover a
successful copy, backup of the previous bundle, refusal paths, dry-run
behavior and rollback on an installed CDHash mismatch.

Both TypeScript checks, source lint, all 40 script tests and preflight passed.
The rebuilt unpackaged app passed all three isolated launch tests. Its log
confirmed that the registration gate ran for `--user-data-dir`. Both opt-in
suites stayed skipped in the default smoke run (11 tests).
The full unit suite passed 5,280 of 5,282 tests with two existing skips.

## Sync dry run

On 2026-12-07 the two source branches were fetched and previewed independently
against Pro Max `daa64c20fc95619e58cc11cfafbaee4d953882bf`.
The fetched upstream tip was outside the history of the fetched Plus tip.

| Source | Fetched commit | Commits beyond Pro Max | Preview / rehearsal exit | Conflicts | Rehearsal status counts |
| --- | --- | ---: | --- | ---: | --- |
| `plus/main` | `e75bfcda5e62a07cf8cd51c5b9b581e8a5c19a23` | 60 | 1 / 1 | 17 | 3 A, 54 M, 6 DU, 11 UU |
| `upstream/development` | `0e84d87ae9abfdb9319d1c62f962fef95cefd083` | 75 | 1 / 1 | 16 | 4 A, 67 M, 3 DU, 13 UU |

Each rehearsal returned the exact conflict paths printed by its preview.
Both merges were aborted and the temporary detached worktree was removed.
HEAD, status, local branches, tags, the stash count and the worktree list
matched the post-fetch fingerprint. Resolving the conflicts and building
the merged tree remain steps for an actual sync.

### Plus conflicts

- `.github/desktop-plus-release-notes.md`
- `.github/workflows/ci.yml`
- `README.md`
- `app/app-info.ts`
- `app/package-lock.json`
- `app/package.json`
- `app/src/lib/globals.d.ts`
- `app/src/lib/release-notes.ts`
- `app/src/lib/stores/app-store.ts`
- `app/src/ui/banners/update-available.tsx`
- `app/src/ui/lib/test-ui-components/test-ui-components.ts`
- `app/src/ui/lib/update-store.ts`
- `app/test/e2e/mock-update-server.ts`
- `app/test/globals.mts`
- `changelog.json`
- `docs/technical/e2e-smoke-tests.md`
- `publish/flatpak/org.desktop_plus.desktop-plus.metainfo.xml`

### Upstream conflicts

- `app/app-info.ts`
- `app/package-lock.json`
- `app/package.json`
- `app/src/lib/globals.d.ts`
- `app/src/lib/release-notes.ts`
- `app/src/lib/stores/app-store.ts`
- `app/src/ui/banners/update-available.tsx`
- `app/src/ui/lib/test-ui-components/test-ui-components.ts`
- `app/src/ui/lib/update-store.ts`
- `app/src/ui/publish-repository/publish.tsx`
- `app/src/ui/repository-settings/repository-settings.tsx`
- `app/test/e2e/mock-update-server.ts`
- `app/test/globals.mts`
- `changelog.json`
- `docs/technical/e2e-smoke-tests.md`
- `package-lock.json`

## Final review

On 2026-12-07, two read-only Codex reviewers examined `6cba9e984..53ac66ebe`
separately for correctness and security. The plan named Opus. The review used
the available Codex reviewers. The controller recorded all 36 rulings in the
local review ledger. Four Important findings entered the fix wave. They
concerned cross-window credential replacement, renderer reloads, installer
replacement and validation of isolated profile arguments.

The targeted regressions failed before their fixes. The isolated window test
now retains both workspaces through reloads. Two isolated renderers also
proved they share the same exclusive Web Lock. Temporary-bundle tests verified
safe rejection of competing installs and of a foreign destination that
appeared during staging.

The scoped follow-up review cleared the logic that preserves a newer sign-in
during automatic invalidation and legacy metadata migration. All 153 focused
credential tests passed. The final reviewed source head was
`44a58229d84797edd09b773d50ae83993c9b27ee`. Both TypeScript projects, lint and
preflight passed. Full verification passed 5,294 unit tests with two existing
skips, 40 script tests, and 31 isolated unpackaged end-to-end tests with 13
opt-in skips.

## Production build

On 2026-12-07 the signed production build used the reviewed arm64 source
commit `44a58229d84797edd09b773d50ae83993c9b27ee` and Node 24.22.2. The
631 MB bundle was named **GitHub Desktop Pro Max**, version 3.7.1, and had
identifier `com.shakobatiashvili.GitHubDesktopProMax`. Its minimum system
version was 13.0. The copyright field preserved `Copyright © 2026 GitHub,
Inc.` The bundle declared only `x-github-desktop-pro-max-client` and
`x-github-desktop-pro-max-auth`. Preflight passed with nine built plists.

macOS verified the bundle and its designated requirement. The signature
was ad-hoc with the runtime flag, TeamIdentifier was unset, the entitlement
keys matched the development entitlement file, and the binary was arm64.
The CDHash was `4b6087c8b3e01e594e11c355f3aa7cf35c9a5777`. The bundle had
no quarantine attribute. The packager reported that it skipped its `.icon`
lookup. The owner's session covers the icon's Dock and Finder appearance.

The first packaged launch passed all three smoke tests. The isolated profile
log recorded the fixture's `nothing-to-import` status and the guarded URL
registration branch. A nonempty log contained zero missing-OAuth warnings and
no original profile path. The full packaged suite passed 31 tests with 13
opt-in skips. Both Pro Max handlers and both legacy handlers were unchanged.
The original GitHub Desktop process and its keychain attributes were unchanged.
The metadata fingerprint was skipped while GitHub Desktop was running and
remains part of the owner session. The net-log recorded eight requests to
`avatars.githubusercontent.com` and `github.com`. The user agent included
`GitHubDesktopProMax/3.7.1`. Neither forbidden update host appeared.

The packaged benchmark passed all seven scenarios in 16.3 minutes. It ran on an
Apple M1 Pro with macOS 27.0, about eight days of uptime and load averages of
4.61, 9.47 and 10.43 at startup. CPU came from Electron's `cumulativeCPUUsage`.

| Metric | Value | Target | Ceiling | Result |
| --- | ---: | ---: | ---: | --- |
| Idle CPU, one repository | 0.14% | — | — | Recorded |
| Idle CPU, ten repositories | 0.25% | 2% | 10% | Pass |
| Descriptor difference, one to ten repositories | −1 | 30 | 200 | Pass |
| Descriptor drift over five minutes | 0 | 5 | 10 | Pass |
| Renderer memory difference, one to three panes | −35.14 MB | 200 MB | 400 MB | Pass |
| Total app memory, ten repositories and three panes | 0.58 GB | 1 GB | 2 GB | Pass |
| Three-pane relaunch against a 1,235 ms baseline | 1,275 ms | 2,853 ms | 8,705 ms | Pass |
| Pane focus median | 50.07 ms | 200 ms | — | Pass |
| Pane focus maximum | 59.56 ms | — | 2,000 ms | Pass |
| Estimated background Git CPU | 0% at `time -p` resolution | 0.5% | — | Recorded |
| Idle CPU with the same repository in two windows | 0.34% | 2% | 10% | Pass |
| Two-window CPU difference | +0.09 percentage points | — | — | Recorded |
| Two-window descriptor growth | +46 | — | — | Recorded |

The installer dry run verified the source bundle and approved destination.
It reported that it would copy the build to
`/Applications/GitHub Desktop Pro Max.app` and verify the installed signature,
CDHash and quarantine state.

## Installed app

On 2026-12-07 the owner approved installing GitHub Desktop Pro Max 3.7.1 in
`/Applications`. Strict signature verification passed, the CDHash matched the
production bundle, and the installed bundle had no quarantine attribute. The
temporary packaged copy left the worktree via macOS Trash after the command
runner declined permanent deletion.

The owner first opened the installed app while the original GitHub Desktop
was running. Pro Max's first-launch marker records that the automatic import
was deferred. The verification baseline was captured after that initial
launch, with GitHub Desktop closed and before the manual import. The owner
then used the import menu and Pro Max relaunched with the `imported` marker.

The before and after checks confirmed identical legacy LaunchServices
registrations and handler choices, no changes to non-Pro-Max GitHub Keychain
attributes, and an identical metadata fingerprint for the original profile
(1,297 files). The two Pro Max URL schemes resolve to the installed bundle.
The concurrent-process comparison was skipped during this import because the
original app was closed.

The owner confirmed that split panes work. The installed app recorded a
successful GitHub sign-in, and both Pro Max URL schemes resolve to the
installed bundle. The owner accepted the manual checks for closeout.

GitHub returned a generic repository access error when fetching imported
private repositories. For the second report, an authenticated GitHub API
lookup and read-only HTTPS Git check confirmed that the exact remote exists
and is accessible through the same user's existing CLI authorization. Pro Max
logs recorded organization OAuth app access restrictions for that repository
after sign-in. The owner asked to treat private fetch as complete for Phase 5
and accepted the manual checks. The earlier error is the last recorded fetch
result from Pro Max. No later fetch result or instrumented side-by-side
sign-in comparison was collected.

## Website refresh

GitHub Pages deployed the refresh from `gh-pages` at `d3aef56a1` on
2026-12-07. The HTML served over HTTPS matched the branch byte for byte, and
HTTP redirected to HTTPS. The site includes the current Phase 4 and Phase 5
status, eight app screenshots and short tutorials for Pro Max and inherited
Desktop Plus features. The commit graph and named-stash captures came from
a fresh isolated launch with sample Git history. The browser demo remains
interactive.

Local browser checks passed at widths of 320, 390, 860, 960 and 1280 pixels
in both color schemes. They covered mobile navigation, keyboard operation,
guide deep links, no-JavaScript fallbacks, and all images. There were zero
console errors and off-site requests. Lighthouse desktop scored 100 in each
category. Mobile scored 98 for performance and 100 for accessibility,
best practices and SEO. The published files total 396,302 bytes.
The owner accepted the refreshed website for Phase 5 closeout.


## Owner actions

1. Keep `.env.local`, the locally built app, and `out/` and `dist/` private. If
   a copy leaves the machine, rotate the client secret under **Settings >
   Developer settings > OAuth Apps**.
2. Leave **Expire user access tokens** unchecked for the OAuth app used by
   this build. The application requests long-lived tokens.
3. Enable private vulnerability reporting under the fork’s **Settings >
   Code security** and provide an appropriate contact for the Code of Conduct.
   Private reporting was off at closeout.
4. Update the repository description from the fork’s **About** settings if
   desired. The website is linked in the README, and the Phase 4 visuals and
   Phase 5 roadmap have owner acceptance.
5. Update locally by pulling `pro-max/main`, rebuilding and running
   `script/pro-max/install-app.sh`. Auto-update is disabled.
6. Optional maintenance includes installing the CLI shim, assigning `DISABLE`
   push URLs to `upstream` and `plus`, and closing the draft review PR once
   its review purpose has been served.


## Phase 5 closeout

The owner accepted private fetch and the manual checklist for closeout. The
release scan passed, and `promax-p5` was published at `ee02c3a23`. The
installed build came from reviewed source `44a58229d`. The post-build trunk
changes are Markdown only.

[draft PR #1](https://github.com/ShakoBatiashvili/github-desktop-pro-max/pull/1) compares
`pro-max/main` with the frozen fork baseline `pro-max/review-base` at
`6cba9e984`. The approved website roadmap is published from `gh-pages` at
`df49cdc44`. The local Phase 5 report contains the verification and owner
acceptance records, benchmark totals, evidence limits and maintenance actions.
