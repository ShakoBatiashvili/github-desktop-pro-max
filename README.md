# GitHub Desktop Pro Max

A personal fork of [GitHub Desktop](https://github.com/desktop/desktop), merged with
[Desktop Plus](https://github.com/desktop-plus/desktop-plus), for people who work in
**several repositories at the same time**.

[Website, screenshots and feature guides](https://shakobatiashvili.github.io/github-desktop-pro-max/)

> [!IMPORTANT]
> This unofficial personal project is distributed as source. Build and install it locally on
> an Apple Silicon Mac. Keep the resulting bundle private because it embeds the OAuth
> client secret configured for that build.

## Why

GitHub Desktop shows one repository at a time. Pro Max is meant to let you keep many open:
tabs for repositories, one to three split panes side by side in a window, and several windows,
with the visible panes kept up to date while you edit in a terminal or an editor. It has to
coexist with the real GitHub Desktop on the same Mac: both installed, both running, neither one
touching the other's links, sign-ins or data.

## Status

The workspace, multiple windows, hardening and performance checks passed in isolated
unpackaged and packaged launches. The signed build was installed and imported the
repository list from the owner's GitHub Desktop profile. Its file metadata,
keychain attributes and URL scheme handlers matched the baseline taken before
that import. See the [approved workspace captures](docs/pro-max/screenshots/) and
[verification record](docs/pro-max/PROGRESS.md#installed-app) for the measured results and owner acceptance.

The detailed, always-current record is in `docs/pro-max/`: [`HANDOVER.md`](docs/pro-max/HANDOVER.md)
(start here), [`TASK-LOG.md`](docs/pro-max/TASK-LOG.md) (status of every task),
[`ARCHITECTURE.md`](docs/pro-max/ARCHITECTURE.md) (code map), [`RULINGS.md`](docs/pro-max/RULINGS.md)
(decisions) and [`DEFERRED.md`](docs/pro-max/DEFERRED.md) (open findings).

| Phase | What | Status |
| --- | --- | --- |
| 0. Base | Desktop Plus merged onto GitHub Desktop 3.7.1; type checks, lint and unit tests recorded in [`docs/pro-max/BASES.md`](docs/pro-max/BASES.md) | Merged and baseline recorded |
| 1. Identity and isolation | Own name, bundle ID, URL schemes, keychain names, OAuth App, original icon, no auto-update or telemetry, restricted repository import, macOS only | Done; first build and isolated unpackaged launches checked (Task 11): GitHub Desktop's URL scheme registrations and keychain items unchanged, no request to its update host. The original profile fingerprint later passed across the manual import |
| 2. Workspace | Tabs, one to three split panes, live refresh of visible repositories, background badges | Done; end-to-end 11 of 11 in isolated launches (`promax-p2`) |
| 3. Multi-window | A repository open in several windows, session restore, shared repository list and accounts, moving tabs between windows (context menu, Window menu, drag out) | Done; end-to-end 11 of 11 in isolated launches. Native cross-window dragging is best effort |
| 4. Design pass | Visual design of the new surfaces (tab bar, pane header), checked against reference apps | Captured in both themes, reviewed by the owner and tagged `promax-p4`. |
| 5. Verification and install | Hardening end-to-end tests, performance checks, final review, ad-hoc signed install in `/Applications` next to GitHub Desktop | Packaged checks passed, the signed app is installed, and the owner accepted the manual checks. The original profile stayed unchanged during repository import. |

### What Pro Max adds

- **Tabs.** One tab per repository, per window. A repository is open in at most one tab of a
  window; opening it again focuses the existing tab.
- **Split panes.** One to three resizable columns, each showing a tab's repository, with a
  minimum pane width of 480 px and the layout remembered across launches.
- **Live panes.** Visible panes watch their working tree (debounced by 600 ms); background
  tabs refresh their badges about every 60 seconds and fully refresh when activated.
- **Multiple windows.** A repository may be open in different windows. Every window restores
  with its tabs and panes at the next launch. A tab can be moved to another or a new window from
  its context menu, from Window > Move Tab to New Window, or by dragging it out of the strip. The
  repository list and the signed-in accounts follow along between windows.
- **Workspace design.** The tab strip, pane headers and controls have light and dark
  themes, compact layouts and keyboard navigation. See the approved workspace captures.

The full decision table, architecture and phase list are in
[`docs/pro-max/PLAN.md`](docs/pro-max/PLAN.md), which is the original plan: where it differs from
[`docs/pro-max/TASKS.md`](docs/pro-max/TASKS.md) (the task-by-task implementation plan) or from
this README, TASKS.md and this README win.

### What is in the source tree today

The tree is GitHub Desktop 3.7.1 with Desktop Plus's changes merged in (Desktop Plus is itself
GitHub Desktop plus a patch set, for example sign-in to several Git hosts and a commit graph; see
its repository and the website's guides for the inherited workflows). The inherited
integrations have varying levels of verification in Pro Max. On top of that base, Phase 1 changed:

- the identity (name, bundle ID, executable and CLI shim names), see
  [Coexisting with GitHub Desktop](#coexisting-with-github-desktop);
- the URL schemes, keychain names, OAuth credentials and token lifetime;
- removal of auto-update, release notes fetching, usage-data upload and all Linux and Windows
  packaging and release workflows;
- the one-time repository import from GitHub Desktop;
- an original application icon, drawn for this project (`docs/pro-max/ICON.svg`, regenerated
  with `node script/pro-max/make-icons.mjs`).

Phases 2 and 3 then added the workspace and multi-window code: pure logic in
`app/src/lib/workspace/`, the React surfaces in `app/src/ui/workspace/`, window lifecycle,
restore, routing and tab moves in `app/src/main-process/`, and the end-to-end specs in
`app/test/e2e/`. [`docs/pro-max/ARCHITECTURE.md`](docs/pro-max/ARCHITECTURE.md) maps all of it.

## Requirements

- **macOS on Apple Silicon (arm64).** Other platforms and Intel Macs are not supported.
- **Node.js 24.22.2**, as pinned in [`.node-version`](.node-version) (`.nvmrc` and
  `.tool-versions` say the same). `package.json` declares `node >= 22.12.0` and
  `npm >= 11.17.0`; this repository uses npm and `package-lock.json`.
- **Python 3** (`.python-version` says 3.9) and the **Xcode Command Line Tools**, as for upstream
  GitHub Desktop: see [`docs/contributing/setup-macos.md`](docs/contributing/setup-macos.md).
  Regenerating the icon's `Assets.car` additionally needs Xcode 26 or newer (`actool`).

## Build and run on macOS

> [!WARNING]
> **Both packaged and unpackaged checks used isolated profiles.** The packaged
> app declares its own two URL schemes and preserves registered handlers when
> launched with `--user-data-dir`. The owner session covers the first installed
> launch. See the [production verification record](docs/pro-max/PROGRESS.md#production-build).
>
> - `start`, `start:prod`, `build:dev`, `build:prod`, `package` and every `test:e2e*` script in
>   `package.json` run `npm run preflight` first and stop if it fails.
> - A test launch goes through `script/pro-max/run-isolated.sh <command>`: it runs the preflight,
>   then runs the command with `HOME` and `XDG_CONFIG_HOME` in a fresh temporary directory,
>   `PROMAX_IMPORT_SOURCE` pointing at an empty directory there (so the launch imports nothing) and
>   `PROMAX_ISOLATED=1`, and removes the directory afterwards (`PROMAX_KEEP_TMP=1` keeps it). It
>   launches nothing by itself.
> - **The temporary `HOME` does not isolate the app.** Electron ignores `$HOME`: the app's home,
>   `~/Library/Application Support` and log folder stay the real ones; only Git, npm and other
>   tools that read `$HOME` use the temporary one. **`--user-data-dir` is the only profile
>   isolation**, so a test launch passes its own temporary `--user-data-dir` (the end-to-end
>   fixtures do). With `PROMAX_ISOLATED=1` the app refuses to start without one: it prints why and
>   exits before it touches anything. `npm start` and `npm run start:prod` pass none, so they do not
>   run under the wrapper.
> - **Outside the wrapper,** `npm start` runs the development build with Pro Max's own real
>   development profile, `~/Library/Application Support/GitHub Desktop Pro Max-dev`. A development
>   build never imports from, or offers to import, GitHub Desktop's data folder unless
>   `PROMAX_IMPORT_SOURCE` is set. `npm run start:prod` runs the production build like the
>   installed app: its own `~/Library/Application Support/GitHub Desktop Pro Max`, and at its first
>   launch the one-time import that reads GitHub Desktop's data folder (see
>   [Importing your repository list](#importing-your-repository-list-from-github-desktop)).
> - `script/pro-max/verify-coexistence.sh` checks the result against the real machine (URL scheme
>   registrations, net-log, keychain item attributes, running processes, and the metadata of GitHub
>   Desktop's profile while it is closed). It reads only, and it must be run from your own shell.
>   A result that is empty (no registration for the legacy schemes, no keychain item parsed, no
>   request in the net-log, no file in GitHub Desktop's profile) is reported as INCONCLUSIVE with
>   exit status 3, never as a pass; `PROMAX_ALLOW_EMPTY=1` accepts it with a loud note, for a
>   machine without the real app.

Static checks that never start the app:

```sh
npm ci                                  # install dependencies
npx tsc --noEmit -p tsconfig.json       # type-check the app
npx tsc --noEmit -p script/tsconfig.json # type-check the build scripts
npm run lint:src                        # ESLint
npm run test:unit                       # unit tests (Node's built-in test runner)
npm run test:script                     # build-script tests
npm run preflight                       # scan tracked files for GitHub Desktop / Desktop Plus identifiers
```

`npm run preflight` fails when the tree contains a URL scheme, bundle ID, host, name or hardcoded
OAuth credential belonging to GitHub Desktop or Desktop Plus. It only reads files.

These commands exist in `package.json`, each guarded by the preflight. `build:dev` and
`build:prod` have been run (outside the wrapper, which hides the Electron download cache);
`start`, `start:prod` and `package` have not. Test launches go through
`script/pro-max/run-isolated.sh` with their own `--user-data-dir`; `start` and `start:prod` are
for use outside it (see the warning above):

1. **Development:** `npm ci`, then `npm run build:dev` (webpack plus `script/build.ts`, into `out/`
   and `dist/`), then `npm start` (launches the built development app and compiles renderer
   changes in the background; it stops with "Run `npm run build:dev`" if there is no build). Run
   `build:dev` again after changing main-process code. The development app keeps its data in its
   own `~/Library/Application Support/GitHub Desktop Pro Max-dev` and leaves GitHub Desktop's
   alone, so this needs no wrapper.
2. **Production:** follow [Install or update](#install-or-update) to build and install locally.
3. **End-to-end tests:** `npm run test:e2e` builds a packaged production app and launches it
   (`test:e2e:unpackaged` skips packaging). Run them through the wrapper, for example
   `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged` after a build.
   `PROMAX_E2E_NET_LOG=<file>` writes a net-log; `PROMAX_E2E_VIDEO=1` records videos, which is
   off by default because, with Playwright 1.65 and Electron 44, recording kept the tests from
   starting.

A production build is named
`GitHub Desktop Pro Max`; a development build is named `GitHub Desktop Pro Max-dev` and has its own
bundle ID (`com.shakobatiashvili.GitHubDesktopProMaxDev`) so the two can run side by side. The
built output goes to `out/` and `dist/` (both git-ignored). Phase 5 plans to install the
production build as `/Applications/GitHub Desktop Pro Max.app`, ad-hoc signed.

Updating is manual: pull and rebuild. There is no auto-update.

## Coexisting with GitHub Desktop

Everything below is set in the source and covered by unit tests and the preflight scan. In
Task 11, reading the built bundle's `Info.plist` (without launching it) confirmed the identity and
the two URL schemes. The user agent token `GitHubDesktopProMax/<version>` was seen in unpackaged
test launches only, and across those launches GitHub Desktop's URL scheme registrations and
keychain items did not change. Sign-in, the keychain names in use and a packaged launch have not
been observed yet.

| Concern | How Pro Max keeps its own |
| --- | --- |
| Identity | Product name `GitHub Desktop Pro Max`, bundle ID `com.shakobatiashvili.GitHubDesktopProMax` (development builds append `Dev`), executable named after the product (`GitHub Desktop Pro Max`, so `CFBundleDisplayName` shows the product name; development builds append `-dev`), command-line shim `github-desktop-pro-max-cli`. |
| URL schemes | Registers and accepts only `x-github-desktop-pro-max-client` and `x-github-desktop-pro-max-auth`, the same two in development and production builds. It never registers GitHub Desktop's `x-github-client` or `github-mac`, so "Open in GitHub Desktop" links stay with GitHub Desktop. |
| Keychain | Service names start with `GitHub Desktop Pro Max` (development builds: `GitHub Desktop Pro Max Dev`), and chunked secure-store entries use the prefix `promax-chunked:`. Signing out in one app does not remove the other's tokens. |
| User data | Electron derives the user-data directory from the product name, so Pro Max has its own folder next to GitHub Desktop's in `~/Library/Application Support`. |
| Updates | No auto-update, no update feed, no release-notes download. |
| Usage data | The app still records usage statistics in a local database, but nothing is uploaded. |
| Sign-in | Own GitHub OAuth App (see below). OAuth sign-in for Bitbucket, GitLab, Codeberg and Gitea is shown as unavailable because there are no OAuth apps registered for them; personal access token sign-in remains available. |
| Tests | Unit tests use fixture profiles, and the importer does not resolve GitHub Desktop's real data folder in test launches or development builds. Under `script/pro-max/run-isolated.sh` the app refuses to start without its own `--user-data-dir`. |

### Importing your repository list from GitHub Desktop

Pro Max can copy your repository list from GitHub Desktop, so you do not have to add each
repository again. It only reads GitHub Desktop's data and never writes to it. Task 11's isolated
launches ran the import between two real Chromium profiles made by Pro Max (the menu item with its
confirmation answered by the test, the skip of a profile that has data, the backup and the
per-repository reset); the relaunch, the other dialogs and reading a real GitHub Desktop profile
have not been observed yet.

- **Automatic import at the first launch.** From GitHub Desktop's real data folder, only a
  packaged **production** build does this (the installed app, or `npm run start:prod`), and only
  when it was not started with `--user-data-dir`. With an explicit `PROMAX_IMPORT_SOURCE`, any
  launch does it, `--user-data-dir` included. It
  completes once per profile, before any window opens, and fills an **empty** profile.
  If Pro Max already has a repository database, it records the skip and keeps that database.
  - If GitHub Desktop is running at that first launch (or the app cannot tell), nothing is
    imported. The app shows a one-time notice pointing at the menu item below, and the import is
    not retried automatically.
  - If GitHub Desktop has no data on this Mac, nothing is imported and that is recorded too.
  - If the automatic import fails, the first failure shows a one-time notice. It is tried again at
    a later launch only while the profile is still empty.
- **Importing later: File > Import Repositories from GitHub Desktop….** This is the way to import
  after the first launch, and the only way an existing repository list is replaced. It asks for
  confirmation and needs GitHub Desktop to be closed (otherwise it says so and changes nothing),
  then relaunches Pro Max and imports at startup. An existing list is first moved to
  `import-backup-<timestamp>/` inside Pro Max's own data folder. The backup contains the original
  database directory. If GitHub Desktop is running again when Pro Max
  relaunches, the import is cancelled with a notice and nothing changes; a failed import shows a
  notice. Outside a packaged production build, without `PROMAX_IMPORT_SOURCE`, the menu item
  reports that there is nothing to import from.
- **Development builds (`npm start` included) and unpackaged, test and `--user-data-dir`
  launches** never use GitHub Desktop's real data folder, neither at the first launch nor from the
  menu, unless `PROMAX_IMPORT_SOURCE` names a profile folder explicitly (the unit tests use a
  fixture there; `script/pro-max/run-isolated.sh` and the end-to-end tests use an empty folder). A
  `PROMAX_IMPORT_SOURCE` that is the real GitHub Desktop profile in any spelling (different letter
  case, a symlink) counts as the real profile, so GitHub Desktop must be closed for it. A fixture
  elsewhere is imported even while GitHub Desktop is open, but it must not overlap the app's own
  user-data folder: the importer refuses to import between overlapping folders.
- **What is imported.** Only the repository list, together with which group each repository is in.
  It is copied as GitHub Desktop's repository database folder, so the pull request, issue and user
  caches and the local statistics stored in the same database come along.
- **What is not imported.** Pinned repositories, the order of groups, collapsed groups, accounts,
  tokens and other preferences. Accounts and tokens are never touched: sign in again in Pro Max.
- **Per-repository settings are reset after an import.** The imported list restarts repository
  numbering, so after any import that copies a list (the first-launch one included) the next
  launch clears the settings Pro Max keeps per repository (such as pins, the last selected and
  recent repositories, snoozed repositories, push-after-commit, commit mode, tags to push and
  commit-graph view state), so they cannot end up applied to a different repository. Accounts and
  other preferences are kept. In Task 11's round trip the reset cleared a seeded push-after-commit
  setting and kept the accounts entry.

## Signing in to GitHub (own OAuth App)

GitHub sign-in uses an OAuth App that you register yourself; no client ID or secret is committed.

1. On GitHub, go to Settings > Developer settings > OAuth Apps > New OAuth App.
2. Set the homepage URL to this repository's URL and the **Authorization callback URL** to
   `x-github-desktop-pro-max-auth://oauth`. Leave "Allow wildcard matching" and "Enable Device
   Flow" unchecked, and leave **"Expire user access tokens" unchecked**: the build requests plain
   long-lived tokens to match.
3. Copy [`.env.example`](.env.example) to `.env.local` in the repository root (it is git-ignored)
   and fill in the two keys:

   ```sh
   DESKTOP_OAUTH_CLIENT_ID=
   DESKTOP_OAUTH_CLIENT_SECRET=
   ```

   Values already set in the environment take precedence over the file. Without them the app still
   builds, but it logs a warning at startup and GitHub OAuth sign-in cannot work; personal access
   token sign-in remains available.

> [!WARNING]
> **A built app contains your OAuth client secret.** The build inlines both values into the
> JavaScript bundles through webpack defines (`__OAUTH_CLIENT_ID__` and `__OAUTH_SECRET__`), so
> the secret is readable by anyone who has the build. Never distribute, upload or attach a build:
> that covers `out/`, `dist/` (including the zip that `npm run package` creates) and any `.app`
> built from this tree. They are git-ignored and must stay on your machine. If a build ever leaves
> your machine, delete the OAuth App's secret on GitHub and generate a new one.

Live GitHub sign-in passed in the installed app. For an organization that restricts OAuth
apps, ask an organization owner to approve your OAuth app before fetching private
repositories. GitHub can report a repository as unavailable when the signed-in app
lacks organization approval. [GitHub's approval instructions](https://docs.github.com/en/account-and-profile/how-tos/organization-membership/requesting-organization-approval-for-oauth-apps)

## How to use

### Install or update

Use an Apple Silicon Mac and quit Pro Max before replacing the app. Configure
your own OAuth App if you want to sign in. Then build and install locally.

```sh
npm ci
npm run build:prod
script/pro-max/install-app.sh --dry-run
script/pro-max/install-app.sh
```

Open **GitHub Desktop Pro Max** from Applications. Updates use the same commands
after pulling the new source. There is no auto-update. Keep the locally built
bundle and your OAuth configuration private. After a rebuild, macOS may ask for
access to Pro Max's Keychain items because each ad-hoc build has a new signature.
Choose **Always Allow** for this Pro Max build if you want to retain sign-in.

### First launch and workspaces

When GitHub Desktop is quit, Pro Max can import its repository list once. If
GitHub Desktop is running, quit it before choosing **File > Import Repositories
from GitHub Desktop…** later. Sign in separately from **Settings > Accounts**.

Click a repository to open or focus its tab. Command-click another tab to open
it beside the first. A window can show up to three panes of at least 480 CSS
pixels each. The pane header shows a dot for live refresh and a ring when the
repository refreshes on the polling interval.

Use **Open in New Window** to keep working with a repository in a second window.
Use **Move Tab to New Window** from the tab context menu or the Window menu to
transfer a tab. The tab context menu also moves tabs between existing windows.

| Action | Shortcut |
| --- | --- |
| Close Tab | Command–W |
| Split Tab Right | Command–Backslash |
| Show Next Tab | Command–Shift–] |
| Show Previous Tab | Command–Shift–[ |
| Close Window | Command–Option–Shift–W |

### Known limits

- Notifications follow the focused repository.
- Unsaved commit drafts stay in their original window when a tab moves.
- Opening one repository in two windows gives it a separate set of background services in each window.
- `npm start` can claim the Pro Max sign-in callback until you open the installed app again.
- The install path supports Apple Silicon Macs.

### Uninstall

Quit Pro Max and move its app from Applications to the Trash. Its profile is
`~/Library/Application Support/GitHub Desktop Pro Max`. Its Keychain items start
with `GitHub Desktop Pro Max`. GitHub Desktop uses its own app, profile and
Keychain items.

## Keeping up with upstream and Desktop Plus

Use the [sync playbook](docs/pro-max/SYNC.md) to preview and merge updates on a
temporary branch. The December 7 dry run found 17 conflicts with Plus and 16
with upstream. Both previews matched their rehearsals, and the trunk fingerprint
stayed the same. See [the dry-run report](docs/pro-max/PROGRESS.md#sync-dry-run)
for the source commits and conflict paths.

## Documentation

- [`docs/pro-max/HANDOVER.md`](docs/pro-max/HANDOVER.md): **start here** to continue the project
  (state, safety rules, how to resume, what is left); [`HANDOVER-PROMPT.md`](docs/pro-max/HANDOVER-PROMPT.md)
  is a prompt that starts a new agent on it.
- [`docs/pro-max/ARCHITECTURE.md`](docs/pro-max/ARCHITECTURE.md): a code map of everything Pro Max added.
- [`docs/pro-max/TASK-LOG.md`](docs/pro-max/TASK-LOG.md): status, commits and review outcome of every task.
- [`docs/pro-max/RULINGS.md`](docs/pro-max/RULINGS.md): standing rules and every decision made.
- [`docs/pro-max/DEFERRED.md`](docs/pro-max/DEFERRED.md): open findings, limits and unverified items.
- [`docs/pro-max/PROGRESS.md`](docs/pro-max/PROGRESS.md): measured results of the real launches.
- [`docs/pro-max/PLAN.md`](docs/pro-max/PLAN.md): decisions, findings, strategy, phases, risks.
- [`docs/pro-max/TASKS.md`](docs/pro-max/TASKS.md): the implementation task list.
- [`docs/pro-max/BASES.md`](docs/pro-max/BASES.md): base commits and the test baseline.
- [`docs/pro-max/SYNC.md`](docs/pro-max/SYNC.md): the sync and conflict-resolution playbook.
- [`docs/pro-max/LARGE-REPO-TEST.md`](docs/pro-max/LARGE-REPO-TEST.md): the large-repository walkthrough.
- [`docs/`](docs/README.md): upstream GitHub Desktop's developer documentation. Much of it
  describes the original project, its process and its Windows and Linux support, and has not been
  adapted.

## Trademarks

"GitHub", "GitHub Desktop" and the GitHub logos are trademarks of GitHub, Inc. and are **not**
covered by this project's MIT license. This is an unofficial personal fork, not affiliated with or
endorsed by GitHub. The name "GitHub Desktop Pro Max" is the owner's choice and a one-line change
if the project is ever shared more widely. The application icon is original artwork and uses no
GitHub artwork.

## License

[MIT](LICENSE). The upstream license file is kept unchanged. See [NOTICE.md](NOTICE.md) for credits
to GitHub Desktop and Desktop Plus.
