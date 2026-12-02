# GitHub Desktop Pro Max

A personal fork of [GitHub Desktop](https://github.com/desktop/desktop), merged with
[Desktop Plus](https://github.com/desktop-plus/desktop-plus), for people who work in
**several repositories at the same time**.

> [!IMPORTANT]
> This is an unofficial, personal project. It is **not** affiliated with, endorsed by or
> supported by GitHub, and it is not an official release of GitHub Desktop. Nothing in this
> repository has been built or launched yet (see [Status](#status)), so there is nothing to
> download.

## Why

GitHub Desktop shows one repository at a time. Pro Max is meant to let you keep many open:
tabs for repositories, one to three split panes side by side in a window, and several windows,
with the visible panes kept up to date while you edit in a terminal or an editor. It has to
coexist with the real GitHub Desktop on the same Mac: both installed, both running, neither one
touching the other's links, sign-ins or data.

## Status

Phases 2 to 4 are **planned and not built**. The workspace features below do not exist in the
code yet. The tooling of Task 11 (the isolated-launch gate) is written, but its live runs have
not happened, so the app has never been started, signed in to GitHub or checked on a device.

| Phase | What | Status |
| --- | --- | --- |
| 0. Base | Desktop Plus merged onto GitHub Desktop 3.7.1; type checks, lint and unit tests recorded in [`docs/pro-max/BASES.md`](docs/pro-max/BASES.md) | Merged and baseline recorded |
| 1. Identity and isolation | Own name, bundle ID, URL schemes, keychain names, OAuth App, original icon, no auto-update or telemetry, restricted repository import, macOS only | Done in source; the preflight guard, the isolated-launch wrapper and the coexistence verifier are written but have not been run, so the first isolated launch and the coexistence checks (Task 11) are pending |
| 2. Workspace | Tabs, one to three split panes, live refresh of visible repositories, background badges | Planned |
| 3. Multi-window | A repository open in several windows, moving tabs between windows | Planned |
| 4. Design pass | Visual design of the new surfaces (tab bar, pane header), checked against reference apps | Planned |
| 5. Verification and install | End-to-end tests, performance check, ad-hoc signed install in `/Applications` next to GitHub Desktop | Planned |

### Planned: what Pro Max will add

These are the goals, not features you can use today.

- **Tabs.** One tab per repository, per window. A repository is open in at most one tab of a
  window; opening it again focuses the existing tab.
- **Split panes.** One to three resizable columns, each showing a tab's repository, with a
  minimum pane width of 480 px and the layout remembered across launches.
- **Live panes.** Visible panes watch their working tree (debounced by 600 ms); background
  tabs refresh their badges about every 60 seconds and fully refresh when activated.
- **Multiple windows.** A repository may be open in different windows. Tabs can be moved to a
  new window.
- **Design.** New surfaces are designed after Fork and Arc / Safari tabs; everything else keeps
  GitHub Desktop's look.

The full decision table, architecture and phase list are in
[`docs/pro-max/PLAN.md`](docs/pro-max/PLAN.md), which is the original plan: where it differs from
[`docs/pro-max/TASKS.md`](docs/pro-max/TASKS.md) (the task-by-task implementation plan) or from
this README, TASKS.md and this README win.

### What is in the source tree today

The tree is GitHub Desktop 3.7.1 with Desktop Plus's changes merged in (Desktop Plus is itself
GitHub Desktop plus a patch set, for example sign-in to several Git hosts and a commit graph; see
its repository for its feature list). That inherited code has not been run in this fork. On top of
it, Phase 1 changed:

- the identity (name, bundle ID, executable and CLI shim names), see
  [Coexisting with GitHub Desktop](#coexisting-with-github-desktop);
- the URL schemes, keychain names, OAuth credentials and token lifetime;
- removal of auto-update, release notes fetching, usage-data upload and all Linux and Windows
  packaging and release workflows;
- the one-time repository import from GitHub Desktop;
- an original application icon, drawn for this project (`docs/pro-max/ICON.svg`, regenerated
  with `node script/pro-max/make-icons.mjs`).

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
> **Nothing has been built or launched yet, and the first launch has not been cleared.** A stock
> Desktop Plus build registers GitHub Desktop's own URL schemes and would take over its links. The
> Pro Max source no longer does, but that has not been confirmed on a running app.
>
> - `start`, `start:prod`, `build:dev`, `build:prod`, `package` and every `test:e2e*` script in
>   `package.json` now run `npm run preflight` first and stop if it fails.
> - A launch for testing goes through `script/pro-max/run-isolated.sh <command>`: it runs the
>   preflight, then runs the command with `HOME` and `XDG_CONFIG_HOME` in a fresh temporary
>   directory and `PROMAX_IMPORT_SOURCE` pointing at a copy of the fake profile in
>   `script/pro-max/fixtures`, and removes the directory afterwards (`PROMAX_KEEP_TMP=1` keeps it).
>   It launches nothing by itself, and a launch still needs its own temporary `--user-data-dir`
>   (the end-to-end fixtures set one). Where Electron puts its files under the temporary `HOME`
>   is one of the things the first isolated launch has to confirm.
> - `script/pro-max/verify-coexistence.sh` checks the result against the real machine (URL scheme
>   registrations, net-log, keychain item attributes, running processes, and the metadata of GitHub
>   Desktop's profile while it is closed). It reads only, and it must be run from your own shell.
>   A result that is empty (no registration for the legacy schemes, no keychain item parsed, no
>   request in the net-log) is reported as INCONCLUSIVE with exit status 3, never as a pass;
>   `PROMAX_ALLOW_EMPTY=1` accepts it with a loud note, for a machine without the real app.
>
> **The wrapper and the verifier are written and unit-tested only (shell syntax, and their parsers
> and verdicts against made-up data, in `app/test/unit/pro-max/shell-tools-test.ts`). Neither has
> been run against the real machine, and no launch has been made through the wrapper.** Task 11's
> live part does that; until it reports, launch nothing.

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

These commands exist in `package.json`, each guarded by the preflight. Nothing has been run with
them yet; the first run goes through `script/pro-max/run-isolated.sh` (for example
`script/pro-max/run-isolated.sh npm run test:e2e:unpackaged`), and so does every later launch:

1. **Development:** `npm ci`, then `npm run build:dev` (webpack plus `script/build.ts`, into `out/`
   and `dist/`), then `npm start` (launches the built development app and compiles renderer
   changes in the background; it stops with "Run `npm run build:dev`" if there is no build). Run
   `build:dev` again after changing main-process code.
2. **Production:** `npm run build:prod`, then `npm run start:prod` to launch it, or
   `npm run package` to zip the built app into `dist/`.
3. **End-to-end tests:** `npm run test:e2e` builds a packaged production app and launches it
   (`test:e2e:unpackaged` skips packaging).

A production build is named
`GitHub Desktop Pro Max`; a development build is named `GitHub Desktop Pro Max-dev` and has its own
bundle ID (`com.shakobatiashvili.GitHubDesktopProMaxDev`) so the two can run side by side. The
built output goes to `out/` and `dist/` (both git-ignored). Phase 5 plans to install the
production build as `/Applications/GitHub Desktop Pro Max.app`, ad-hoc signed.

Updating is manual: pull and rebuild. There is no auto-update.

## Coexisting with GitHub Desktop

Everything below is set in the source and covered by unit tests and the preflight scan. None of
it has been observed in a running app yet; the live part of Task 11 does that.

| Concern | How Pro Max keeps its own |
| --- | --- |
| Identity | Product name `GitHub Desktop Pro Max`, bundle ID `com.shakobatiashvili.GitHubDesktopProMax` (development builds append `Dev`), executable named after the product (`GitHub Desktop Pro Max`, so `CFBundleDisplayName` shows the product name; development builds append `-dev`), command-line shim `github-desktop-pro-max-cli`. |
| URL schemes | Registers and accepts only `x-github-desktop-pro-max-client` and `x-github-desktop-pro-max-auth`, the same two in development and production builds. It never registers GitHub Desktop's `x-github-client` or `github-mac`, so "Open in GitHub Desktop" links stay with GitHub Desktop. |
| Keychain | Service names start with `GitHub Desktop Pro Max` (development builds: `GitHub Desktop Pro Max Dev`), and chunked secure-store entries use the prefix `promax-chunked:`. Signing out in one app does not remove the other's tokens. |
| User data | Electron derives the user-data directory from the product name, so Pro Max has its own folder next to GitHub Desktop's in `~/Library/Application Support`. |
| Updates | No auto-update, no update feed, no release-notes download. |
| Usage data | The app still records usage statistics in a local database, but nothing is uploaded. |
| Sign-in | Own GitHub OAuth App (see below). OAuth sign-in for Bitbucket, GitLab, Codeberg and Gitea is shown as unavailable because there are no OAuth apps registered for them; personal access token sign-in remains available. |
| Tests | Unit tests use fixture profiles, and the importer does not resolve GitHub Desktop's real data folder in test launches. |

### Importing your repository list from GitHub Desktop

Pro Max can copy your repository list from GitHub Desktop, so you do not have to add each
repository again. It only reads GitHub Desktop's data and never writes to it. This is what the
code does; none of it (the dialogs, the relaunch, reading a real GitHub Desktop profile) has been
observed in a real launch yet.

- **Automatic import at the first launch.** Only the installed (packaged) app does this, and only
  when it was not started with `--user-data-dir`. It happens at most once per profile, before any
  window opens, and it fills an **empty** profile only: if Pro Max already has a repository
  database, the import is skipped, the skip is recorded and nothing is replaced.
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
  `import-backup-<timestamp>/` inside Pro Max's own data folder; there is no restore command,
  the backup is a raw copy of the database folder. If GitHub Desktop is running again when Pro Max
  relaunches, the import is cancelled with a notice and nothing changes; a failed import shows a
  notice. Outside the installed app, without `PROMAX_IMPORT_SOURCE`, the menu item reports that
  there is nothing to import from.
- **Development, unpackaged, test and `--user-data-dir` launches** never use GitHub Desktop's real
  data folder unless `PROMAX_IMPORT_SOURCE` names a profile folder explicitly (that is how the
  tests and `script/pro-max/run-isolated.sh` use a fixture). A `PROMAX_IMPORT_SOURCE` that is the
  real GitHub Desktop profile in any spelling (different letter case, a symlink) counts as the real
  profile, so GitHub Desktop must be closed for it. A fixture elsewhere is imported even while
  GitHub Desktop is open, but it must not overlap the app's own user-data folder: the importer
  refuses to import between overlapping folders.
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
  other preferences are kept. This reset is covered by unit tests only; running it against a real
  profile is part of Task 11.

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

Live sign-in against GitHub has not been tried yet.

## Keeping up with upstream and Desktop Plus

Remotes (the last two are read-only references; never push to them):

| Remote | Repository | Purpose |
| --- | --- | --- |
| `origin` | `ShakoBatiashvili/github-desktop-pro-max` | this fork |
| `upstream` | `desktop/desktop` | GitHub Desktop |
| `plus` | `desktop-plus/desktop-plus` | Desktop Plus, a source of features |

To make an accidental push impossible, you can disable their push URLs:
`git remote set-url --push upstream DISABLE` and `git remote set-url --push plus DISABLE`.

Branches: `pro-max/main` is the trunk where all work happens; `development` mirrors upstream and
only ever fast-forwards.

```sh
git fetch upstream plus
git switch development && git merge --ff-only upstream/development   # keep the mirror current
git switch pro-max/main
git merge upstream/development          # then, separately:
git merge plus/main
npm run preflight                       # catches re-introduced identifiers
```

At the Phase 0 base, `upstream/development` was already an ancestor of `pro-max/main` (see
[`docs/pro-max/BASES.md`](docs/pro-max/BASES.md)), so a merge only has something to bring in once
upstream or Plus moves on. The plan keeps new behavior in new files and edits `app-store.ts` and `app.tsx` only
through small hooks, so that a conflicting merge is resolved in those hooks. Expect conflicts in
the renamed identity files and deleted packaging or workflow files, and expect `npm run preflight`
to flag anything Plus re-adds under its own name. This recipe has not been dry-run yet (planned for
Phase 5).

## Documentation

- [`docs/pro-max/PLAN.md`](docs/pro-max/PLAN.md): decisions, findings, strategy, phases, risks.
- [`docs/pro-max/TASKS.md`](docs/pro-max/TASKS.md): the implementation task list.
- [`docs/pro-max/BASES.md`](docs/pro-max/BASES.md): base commits and the test baseline.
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
