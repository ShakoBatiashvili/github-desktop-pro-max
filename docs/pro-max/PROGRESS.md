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
empty import source and a fake Git home. No sign-in, no network: the repositories were temporary
local ones with a fake identity, and repo-e's remote a bare repository next to it. Workspace spec
(`app/test/e2e/workspace.e2e.ts`): five runs. Runs 1-3 each stopped at a failure (two test bugs and
one app defect, below); after the fix, **runs 4 and 5 passed 9 of 9**. Stock spec
(`app-launch.e2e.ts`, through the refactored fixture): **3 of 3**.

| # | Scenario | Result (runs 4, 5) | Measured |
| --- | --- | --- | --- |
| 1 | three repositories in three panes | pass, pass | pane focus (R3): 2.6-13.2 ms, 6 samples |
| 2 | terminal edits in the right pane within 1.5 s | pass, pass | 655, 677, 687 ms; 677, 669, 668 ms |
| 3 | a commit in pane B leaves A and C untouched (R1) | pass, pass | A and C held `not-a` / `not-c` with enabled commit buttons; only B committed |
| 4 | opening an open repository focuses it (Enter, Cmd+click) | pass, pass | one tab each time, the pane is focused |
| 5 | a background tab badge updates within 70 s | pass, pass | 60 068 ms, 60 053 ms (the 60 s poll) |
| 6 | relaunch restores tabs, panes and widths | pass, pass | saved workspace deep-equal after relaunch, active pane 2 of 3, widths [0.366875, 0.3, 0.333125] |
| 7 | a deleted folder shows the missing-repository view | pass, pass | 1555 ms, 1552 ms; view top below the header |
| 8 | header buttons keep their accessible names in a narrow pane | pass, pass | same three names at 1600 and 1000 CSS px (500px compact panes) |
| 9 | activating an inactive pane does not move its body | pass, pass | body top 171 and header 50px before and while held; a relaunch with pane 3 of 3 active kept it |

- **R3 / ruling (8):** the time is measured in the renderer, from the mousedown on an inactive
  pane's header to the pane carrying `.workspace-pane--active` (a MutationObserver). The class moves
  only when the store emits after `_selectRepository` starts, so this is the delay a user sees; it
  does not include the refresh work that `_selectRepository` goes on to do. 2.6-13.2 ms in both
  runs, far under the 200 ms threshold.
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
