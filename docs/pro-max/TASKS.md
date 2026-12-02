# GitHub Desktop Pro Max Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A macOS-only fork of GitHub Desktop (merged with Desktop Plus) that shows several repositories at once through tabs, 1-3 resizable split panes and multiple windows, and runs next to the real GitHub Desktop without touching it.

**Architecture:** Per window, one `AppStore` gains a pure `IWorkspaceState` (tabs, panes, widths). `selectedRepository` / `selectedState` keep their names and mean "the focused pane's repository", so upstream and Plus code keep working. New behavior lives in new files; edits to `app-store.ts` and `app.tsx` are small hooks. A new `RepositoryLiveRefresher` watches visible repositories and polls background ones. Windows come from Plus's multi-window code (one renderer and one `AppStore` per window).

**Tech Stack:** Electron, TypeScript, React, SCSS, Node's built-in test runner (`node:test`, run through `script/test.mjs` with `tsx`), Playwright e2e (`app/test/e2e`), npm 11 (`package-lock.json`), Node 24.22.2.

**Spec:** `docs/pro-max/PLAN.md` (decisions, hard safety rule, acceptance). Executors read both. Where this file and the spec disagree, this file wins (it corrects one spec statement about token lifetimes, see Task 5).

## Global Constraints

- Platform: macOS, Apple Silicon only. Node `24.22.2` (`.node-version`).
- Display name `GitHub Desktop Pro Max`; npm/app package name `github-desktop-pro-max`; bundle ID `com.shakobatiashvili.GitHubDesktopProMax`; CLI shim `github-desktop-pro-max-cli`; macOS executable named after the product (`GitHub Desktop Pro Max`, changed in Task 11 so the Dock shows the product name).
- URL schemes: exactly `x-github-desktop-pro-max-client` and `x-github-desktop-pro-max-auth` (one auth scheme for dev and production builds). OAuth callback is `x-github-desktop-pro-max-auth://oauth`.
- Keychain service prefix `GitHub Desktop Pro Max` (dev builds: `GitHub Desktop Pro Max Dev`).
- **Forbidden strings** anywhere in tracked source outside `docs/`, `NOTICE.md`, `README.md`, `LICENSE*` and the preflight allowlist: `x-github-client`, `github-mac`, `x-github-desktop-auth`, `x-github-desktop-dev-auth`, `com.github.GitHubClient`, `central.github.com`, `desktop-plus.org`, `org.desktop-plus`, `GitHub Desktop Plus`, `Desktop Plus`, `desktop-plus`, `pol-rivero`.
- **Hard safety rule:** no `npm start`, `build:dev`, `build:prod`, Electron launch or e2e run, and no `.app` on disk, until Task 11 (`preflight` passes). After that every launch is isolated: temp `--user-data-dir`, fake `HOME` and `XDG_CONFIG_HOME`, importer pointed at a fixture. Tests never read `~/Library/Application Support/GitHub Desktop`.
- Secrets: OAuth client ID and secret live only in `.env.local` (git-ignored). Never print, log, commit or paste them. No hardcoded third-party client IDs or secrets may remain.
- **Tests use Node's built-in runner, not Jest:** `import { describe, it } from 'node:test'` and `import assert from 'node:assert'`; files are `app/test/unit/**/<name>-test.ts` (must end in `-test.ts`); run one with `npm run test:unit -- <path>`, all with `npm run test:unit`. Test env comes from `.test.env`. e2e specs are `app/test/e2e/*.e2e.ts` (Playwright).
- Workspace limits: at most **3** panes; a repository appears in **at most one tab per window**; minimum pane width `480` px.
- Timings: working-tree watcher debounce `600` ms; background badge poll `60_000` ms.
- Commits: small and frequent; end every commit message with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Work on branch `pro-max/main`. Never modify `development` or the original GitHub Desktop install.
- Licensing: keep upstream `LICENSE`; add `NOTICE.md` crediting GitHub Desktop and Desktop Plus (MIT). No GitHub or Plus logos in assets.

## Review Focus

1. A tab's repository folder is deleted, moved or unreadable while open: the pane shows the existing missing-repository view, watchers stop, nothing crashes. (Task 15)
2. A saved workspace references repository ids that no longer exist, has duplicates, more than 3 panes, or mismatched widths (corrupt JSON): restore drops the bad parts and falls back to a valid state. (Task 12)
3. The window is narrower than 3 panes at minimum width: fewer panes are shown, never overlapping or below minimum width. (Task 13)
4. A file watcher cannot start (EMFILE, permission denied, network volume) or fires in a storm (a checkout touching 50k files): that repo falls back to polling, refreshes coalesce, the UI stays responsive. (Task 14)
5. A repository that is still cloning, the tutorial repository, or the same repository reached through a different path spelling or symlink: handled by repository id, no duplicate tab, clone progress visible in the tab. (Tasks 12, 15)

---

## Phase 0: Base (no build, no launch)

### Task 0: Base verification and push

**Files:** Modify: `docs/pro-max/BASES.md` (create).

**Interfaces:** Produces: `pro-max/main` containing upstream and Plus history, installed `node_modules`, a recorded test baseline.

- [x] **Step 1:** Merge `plus/main` into `pro-max/main` (done: merge commit `6cba9e984`, no conflicts, tree equals Plus plus our docs, `.gitignore` and `.env.example`).
- [ ] **Step 2:** `npm ci` completes (running at plan time).
- [ ] **Step 3:** Allowed commands only: `npx tsc --noEmit -p app/tsconfig.json` and `npx tsc --noEmit -p script/tsconfig.json` (use the tsconfig names that exist), `npm run lint:src`, `npm run test:unit`. **Forbidden:** `compile:*` (webpack bundle), `build:*`, `start*`, `test:e2e*`, `package`. Record pass/fail counts and the list of failing tests in `docs/pro-max/BASES.md` together with the SHAs of `upstream/development`, `plus/main` and our merge commit. Failures that are not ours are listed, not fixed.
- [ ] **Step 4:** Commit; `git push -u origin pro-max/main`; `gh repo edit ShakoBatiashvili/github-desktop-pro-max --default-branch pro-max/main`.

---

## Phase 1: Identity, isolation and de-Plus

**Execution order: Tasks 1, 9, 2, 3, 4, 5, 6, 7, 8, 10, 11** (Task 9 deletes files that Task 2 would otherwise rename, so it goes first after the preflight).

Phase 1 is test-first at project level: Task 1 writes a static preflight that fails on today's tree; Tasks 2-10 make it pass; Task 11 is the gate.

### Task 1: Preflight guard (fails first)

**Files:**
- Create: `script/pro-max/preflight.ts` (CLI, exit code 1 on any hit), `script/pro-max/preflight-rules.ts`, `script/pro-max/preflight-allowlist.json`
- Test: `app/test/unit/pro-max/preflight-test.ts`

**Interfaces:**
- Produces: `findForbiddenStrings(files: ReadonlyArray<{path: string; content: string}>, rules: ReadonlyArray<IPreflightRule>, allowlist: ReadonlyArray<string>): ReadonlyArray<IPreflightHit>` where `IPreflightRule = {id: string; pattern: RegExp; description: string}` and `IPreflightHit = {rule: string; path: string; line: number}`.
- Produces: `npm run preflight` script in root `package.json` running `ts-node -P script/tsconfig.json script/pro-max/preflight.ts`; it scans `git ls-files` (tracked files only, skipping binaries and lockfiles) and, if present, the built `Info.plist` files under `dist/`.
- Produces: default allowlist (the only entries ever allowed, Task 11 may not add more): `docs/**`, `NOTICE.md`, `README.md`, `LICENSE*`, `script/pro-max/preflight-rules.ts`, `script/pro-max/preflight-allowlist.json`, `app/test/unit/pro-max/**`, `script/pro-max/fixtures/**`.
- Produces: rules = the Global Constraints forbidden strings, plus: any `x-scheme-handler`/`CFBundleURLSchemes` other than the two allowed schemes, and any 20-40 character hex or `Ov23li`-style string assigned to a `devClientId*`/`devClientSecret*` variable.

- [ ] **Step 1: Write failing tests** in `preflight-test.ts`: `reports a hit with rule id, path and 1-based line`, `ignores allowlisted paths (docs/, NOTICE.md, README.md, LICENSE)`, `matches x-github-client but not x-github-desktop-pro-max-client`, `flags a hardcoded client secret assigned to devClientSecret`, `returns no hits for clean content`.
- [ ] **Step 2:** Run `npm run test:unit -- app/test/unit/pro-max/preflight-test.ts`; expect FAIL (module missing).
- [ ] **Step 3:** Implement `findForbiddenStrings` and the CLI. The CLI prints `path:line rule` per hit and a summary.
- [ ] **Step 4:** Run the tests; expect PASS. Run `npm run preflight` on the current tree and save the output to `docs/pro-max/preflight-baseline.txt` (expected: many hits). Do not launch anything.
- [ ] **Step 5:** Commit `feat: add Pro Max preflight guard`.

### Task 2: Identity strings and package metadata

**Files:** Modify: `app/package.json`, `package.json`, `script/dist-info.ts`, `app/src/cli/main.ts`, every `app/src/**` file containing `Desktop Plus` (92 occurrences; list with `git grep -n "Desktop Plus" -- app/src`), `app/src/ui/acknowledgements/acknowledgements.tsx`, `app/src/main-process/squirrel-updater.ts` (Windows shim names), `app/static/linux/*`.

**Also owns:** renaming tracked files whose names contain the old product name (for example `app/static/darwin/desktop-plus-cli.sh`) together with every reference to them. Leave to later tasks the lines they own: schemes (Task 3), keychain/secure-store prefixes (Task 4), OAuth/api.ts (Task 5), updater/release notes/`changelog.json`/update URLs (Task 6), `migrate-config-dir.ts` (Task 7), logos (Task 8), README/NOTICE/`.github/**` (Task 10).

**Interfaces:** Consumes: Task 1 preflight. Produces: `productName` `GitHub Desktop Pro Max`, `bundleID`, package `name` `github-desktop-pro-max`, `desktopName` removed (Linux only), `author` `{name: "Shako Batiashvili"}` with no email and no URL pointing at Plus, repository URL `https://github.com/ShakoBatiashvili/github-desktop-pro-max.git`.

- [ ] **Step 1:** Update package metadata as above, including the root `name` and `packages[""].name` fields in `package-lock.json` and `app/package-lock.json` (edit by hand; do not run `npm install`); `getExecutableName()` returns `github-desktop-pro-max` on macOS.
- [ ] **Step 2:** Replace user-facing `Desktop Plus` strings with `GitHub Desktop Pro Max` (keep sentence grammar; the acknowledgements link to Plus's website becomes plain credit text pointing at the repository `NOTICE.md`). Rename CLI shim references to `github-desktop-pro-max-cli`.
- [ ] **Step 3:** Run `npm run preflight`; the identity-related rules (`Desktop Plus`, `desktop-plus`, `org.desktop-plus`, `pol-rivero`) must report zero hits outside files owned by Tasks 3-10 (Linux/Windows packaging, which Task 9 deletes). Run `npm run test:unit` for the touched areas.
- [ ] **Step 4:** Commit `chore: rename app to GitHub Desktop Pro Max`.

### Task 3: URL schemes

**Files:** Modify: `app/src/main-process/main.ts` (the `possibleProtocols` set near line 140, the `app.on('ready')` `setAsDefaultProtocolClient` loop, the protocol launcher parsing near line 408), `script/build.ts` (`protocols` block near line 261).

**Interfaces:** Produces: `possibleProtocols = new Set(['x-github-desktop-pro-max-client', 'x-github-desktop-pro-max-auth'])` for dev and production alike; handler code that previously matched `x-github-client://openRepo/...` and `x-github-desktop-auth://oauth` is rewritten to the new schemes. No `github-mac`, no `github-windows`, no `x-github-client`.

- [ ] **Step 1: Write a failing test** `app/test/unit/pro-max/protocols-test.ts` that imports the scheme list from a new small module `app/src/lib/pro-max/protocols.ts` (`export const ClientProtocol: string; export const AuthProtocol: string; export const AllProtocols: ReadonlyArray<string>`) and asserts the exact two values and that `AllProtocols` has length 2.
- [ ] **Step 2:** Run it; expect FAIL.
- [ ] **Step 3:** Create the module; make `main.ts` and `script/build.ts` import or mirror it (build scripts cannot import app code if tsconfigs forbid it; mirror with a comment and add an assertion in the test that the literal strings in `script/build.ts` equal the module values).
- [ ] **Step 4:** Run the test; expect PASS. `npm run preflight` shows zero scheme hits in these files.
- [ ] **Step 5:** Commit `feat: use Pro Max URL schemes only`.

### Task 4: Keychain and secure-store prefixes

**Files:** Modify: `app/src/lib/auth.ts` (`getKeyForEndpoint`), `app/src/lib/stores/chunked-secure-store.ts` (`pointerPrefix`), any test that asserts the old strings. Task 2 already renamed the Copilot BYOK keychain key in `app/src/lib/byok.ts` to the Pro Max prefix: confirm it matches the same prefix scheme and has a test.

**Interfaces:** Produces: `getKeyForEndpoint(endpoint, login)` returns `GitHub Desktop Pro Max - <endpoint> - <login>` (dev: `GitHub Desktop Pro Max Dev - ...`); `pointerPrefix = 'promax-chunked:'` with the regex updated to match.

- [ ] **Step 1:** Update the existing unit tests (find with `git grep -n "GitHub Desktop Plus\|desktop-plus-chunked" -- app/test`) to the new strings; run them; expect FAIL.
- [ ] **Step 2:** Make the source changes; run the tests; expect PASS.
- [ ] **Step 3:** Commit `feat: isolate keychain service names`.

### Task 5: OAuth credentials and token lifetime

**Files:** Modify: `app/app-info.ts`, `app/src/lib/api.ts` (`oauthRedirectUri`, third-party OAuth app lookup `getThirdPartyOAuthApp`), `app/src/lib/short-lived-token-rollout.ts`, `app/src/lib/feature-flag.ts` (`enableShortLivedTokens`), `app/src/lib/http.ts` (`getUserAgent`, line ~159) and `app/src/main-process/main.ts` (the `GitHubDesktop` user-agent rewrite, line ~90): send `GitHubDesktopProMax/<version> (<platform>)` instead of impersonating GitHub Desktop, with a unit test if a test for the user agent exists, `app/src/lib/stores/sign-in-store.ts` only if needed, `app/src/lib/globals.d.ts`, `.github/workflows/*` references are deleted in Task 9.

**Interfaces:**
- Produces: `app/app-info.ts` loads `<repo root>/.env.local` with `process.loadEnvFile` when present (ignore a missing file), then reads `DESKTOP_OAUTH_CLIENT_ID` / `DESKTOP_OAUTH_CLIENT_SECRET`. **No hardcoded fallbacks**: delete every `devClientId*` / `devClientSecret*` constant (GitHub Desktop's, GitLab's, Bitbucket's, Codeberg's and Gitea's). When a value is missing, the define is the empty string and sign-in shows the existing "cannot authenticate new users" message. `__DEV_SECRETS__` no longer selects schemes or redirects.
- Produces: GitHub sign-in sends no `redirect_uri`; GitHub uses the OAuth App's single registered callback `x-github-desktop-pro-max-auth://oauth`. `oauthRedirectUri` is removed or set to that callback; the `desktop-plus.org` URLs are gone.
- Produces: `shouldRequestShortLivedTokens(endpoint: string): Promise<boolean>` returns `false` without any network call (delete the `central.github.com` `FeatureEndpoint` constant and the fetch code behind it), and `enableShortLivedTokens()` returns `false`. **Why (corrects the spec):** upstream's `enableBetaFeatures()` returns `true` outside tests, so today's code already requests `offline_access` (expiring tokens) on github.com. Our OAuth App has "Expire user access tokens" **unchecked** (owner's choice), so we request plain long-lived tokens to match. The refresh code stays in the tree for a later switch.
- Produces: third-party hosts (Bitbucket, GitLab, Codeberg, Gitea) show OAuth sign-in as unavailable; token (PAT) sign-in keeps working.

- [ ] **Step 1: Write failing tests**: `app/test/unit/pro-max/oauth-config-test.ts` with `loads client id and secret from .env.local` (use a temp dir and a pure helper `loadOAuthEnv(rootDir: string, env: NodeJS.ProcessEnv): {clientId: string; clientSecret: string}` exported from `app/oauth-env.ts`), `returns empty strings when .env.local is missing`, `never falls back to a hardcoded id`; and `shouldRequestShortLivedTokens resolves false and calls no fetch` (spy on global `fetch`).
- [ ] **Step 2:** Run them; expect FAIL.
- [ ] **Step 3:** Implement `app/oauth-env.ts`, wire it into `app/app-info.ts`, remove the hardcoded constants, update `api.ts` and the token-lifetime files as specified. Disable the non-GitHub OAuth buttons through the existing sign-in UI capability checks (find where `getThirdPartyOAuthApp` results gate the buttons).
- [ ] **Step 4:** Run the new tests and all tests touching `api`, `sign-in-store`, `accounts-store`; expect PASS. Run `npm run preflight`: no `desktop-plus.org` and no hardcoded-credential hits. Run `git grep -nE "[0-9a-f]{40}" -- app/app-info.ts` and confirm nothing credential-like remains.
- [ ] **Step 5:** Commit `feat: use own OAuth app, no hardcoded credentials, long-lived tokens`.

### Task 6: Updates, telemetry and network calls

**Files:** Modify: `app/src/main-process/main.ts` (auto-updater setup near lines 733-762), `app/src/main-process/squirrel-updater.ts`, `app/src/ui/lib/update-store.ts`, `app/src/ui/banners/update-available.tsx` and callers, `script/dist-info.ts` (`getUpdatesURL`), `app/src/lib/release-notes.ts` (changelog fetch from `central.github.com`), `app/src/lib/stats/*` (confirm no network upload), menu items "Check for Updates".

**Also owns (Task 2 left these lines to you; each is a preflight hit):** `app/src/ui/banners/update-available.tsx`, `app/src/ui/installing-update/installing-update.tsx`, `app/src/ui/lib/releases.ts`, `app/src/ui/release-notes/release-notes-dialog.tsx`, the release-notes links and Linux "visit the release page" text in `app/src/ui/about/about.tsx`, the update specs in `app/test/e2e/app-launch.e2e.ts`, `script/dist-info.ts` (`getUpdatesURL`) and `app/test/unit/squirrel-error-parser-test.ts`. Acceptance: `npm run preflight` reports no hit in any of them.

**Also:** replace `changelog.json` with the smallest structure `script/validate-changelog.ts` and the app still accept (its upstream release notes credit Plus's author and would hit the preflight author rule); delete the now-orphaned `script/changelog/**`, `script/pr-api.ts` and `script/sh.ts` if nothing else uses them (check with `git grep`); remove `draft-release:format` and other npm scripts that only served release drafting.

**Also:** remove `DESKTOP_E2E_UPDATES_URL=http://127.0.0.1:51789/update` from the `test:e2e:*` scripts in `package.json`, delete `app/test/e2e/mock-update-server.ts` and any e2e or unit spec that exists only to test updating.

**Interfaces:** Produces: `UpdateStore.checkForUpdates(...)` resolves without any network request and the UI never shows update banners; the "Check for Updates" menu item is removed; `getUpdatesURL()` and `__UPDATES_URL__` are removed; the release-notes fetch returns an empty list without a request; stats are never posted (confirm by reading `stats-store.ts`; if an upload path exists, delete it).

- [ ] **Step 1: Write failing tests** in `app/test/unit/pro-max/no-network-test.ts`: `UpdateStore.checkForUpdates makes no fetch or autoUpdater call`, `fetchLatestRelease returns an empty result and makes no fetch`, `StatsStore never calls fetch when submitting`. Mock `fetch` and fail on any call.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement the removals. Keep type signatures stable where other code calls them (return empty or no-op) to keep upstream merges small.
- [ ] **Step 4:** Run the new tests and existing update-store and release-notes tests; expect PASS. `npm run preflight`: no `central.github.com`.
- [ ] **Step 5:** Commit `feat: remove auto-update, telemetry and GitHub central calls`.

### Task 7: Restricted profile importer

**Files:** Modify: `app/src/main-process/migrate-config-dir.ts` (replace), `app/src/main-process/main.ts` (call site near line 76), menu: add `File > Import repositories from GitHub Desktop...` (`app/src/main-process/menu/build-default-menu.ts`, `menu-event.ts`, handler in `app/src/ui/app.tsx` or a new `app/src/ui/import-from-github-desktop/` module).

**Interfaces:**
- Produces in a new pure-ish module `app/src/main-process/profile-import.ts`:
  - `export function resolveImportSource(env: NodeJS.ProcessEnv, appDataDir: string): string | null`: `PROMAX_IMPORT_SOURCE` if set, else `<appDataDir>/GitHub Desktop`, `null` if it is not a directory.
  - `export function isSourceAppRunning(runningProcessNames: ReadonlyArray<string>): boolean` (matches the process name `GitHub Desktop`).
  - `export function importRepositories(source: string, destination: string): IImportResult` where `IImportResult = {status: 'imported' | 'nothing-to-import' | 'source-missing'; copied: ReadonlyArray<string>}`. It copies only the repositories data (the IndexedDB `file__0.indexeddb.leveldb` directory under `IndexedDB/` and, if present, the localStorage keys for repository groups and pins as chosen in Step 3), never accounts, tokens, `.guid`, `.update-id`, preferences, caches or logs, and opens the source read-only (never `unlink`, `rename`, `chmod` or `write` under `source`).
  - A first-run marker `.promax-import-done` in the destination so it runs once; automatic import runs only when `isSourceAppRunning(...)` is false, otherwise it defers and the menu item is the way in.
- Consumes: Electron `app.getPath('appData')`; the running-process check uses `ps -axco comm` via `execFile`.

- [ ] **Step 1: Write failing tests** in `app/test/unit/pro-max/profile-import-test.ts` using a fixture profile built in a temp dir (create a fake `IndexedDB/file__0.indexeddb.leveldb/CURRENT`, a fake `Local Storage/leveldb`, a `.guid`, a `Cookies` file): `copies only the repositories database`, `does not copy .guid, tokens or preferences`, `never modifies the source (hash tree before and after, and the source is chmod 555)`, `returns source-missing for a missing directory`, `resolveImportSource prefers PROMAX_IMPORT_SOURCE`, `isSourceAppRunning is true only when GitHub Desktop is listed`, `does not run twice (marker present)`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. Before choosing which localStorage keys hold groups and pins, read `app/src/lib/stores/repositories-store.ts` and where groups and pins are stored (upstream `localStorage` keys vs IndexedDB). Document the decision in a comment. If accounts live in the same store as repositories (so a clean split is impossible), copy the repositories database and then clear the accounts key in the destination only, and state this in the test names and a comment.
- [ ] **Step 4:** Run the tests; expect PASS. Confirm no code path reads `~/Library/Application Support/GitHub Desktop` unless `PROMAX_IMPORT_SOURCE` is unset **and** the app is not under test (`process.env.TEST_ENV`).
- [ ] **Step 5:** Commit `feat: restricted one-time import of the GitHub Desktop repository list`.

### Task 8: Own icons

**Files:** Create: `script/pro-max/make-icons.mjs`, `app/static/logos/` replacements (find the real icon paths with `git ls-files | grep -iE "icon|logo|\.icns|\.ico"` and `script/build-icon-assets.sh`), `docs/pro-max/ICON.svg`. Modify: icon references in `script/build.ts`/`script/dist-info.ts` if paths change.

**Interfaces:** Produces: an original SVG mark (no GitHub octocat, no GitHub Desktop or Plus artwork; for example a rounded square holding three overlapping panes) rendered to the sizes the build needs (a macOS `.icns` and the PNGs used by the app UI for the about dialog and welcome screen). Provides `node script/pro-max/make-icons.mjs` that regenerates them from `docs/pro-max/ICON.svg`.

- [ ] **Step 1:** Draw the SVG; render PNGs (try `qlmanage -t -s 1024 -o <dir> <svg>`, `sips`, `rsvg-convert` if installed; otherwise add a small devDependency such as `@resvg/resvg-js` and say so in the commit). Build `.icns` with `iconutil`.
- [ ] **Step 2:** Replace every GitHub/Plus logo and icon asset referenced by the build and the UI (`git grep -n "octicons"` is not it; look for `logos`, `desktop-logo`, `icon-logo`). Delete unused ones.
- [ ] **Step 3:** Verify: file `app/static/**` contains no remaining upstream or Plus logo (compare checksums against `git show upstream/development:<path>` and `git show plus/main:<path>` for each replaced file; they must differ). Commit `feat: add original app icon`.

### Task 9: Remove non-macOS packaging, release workflows and Plus infrastructure

**Files:** Delete: `publish/**`, `script/package-debian.ts`, `script/package-redhat.ts`, `script/package-appimage.ts`, `script/linux-icon.ts`, `script/resources/deb/**`, `script/resources/rpm/**`, `script/testing-docker/**`, `script/windows-releases*.ts`, `script/draft-release/**`, `.github/workflows/**` that publish or use secrets (keep none; CI is out of scope), `app/static/linux/**`, Windows-only shims. Modify: `package.json` scripts that reference deleted files, `script/build.ts`/`script/package.ts` branches for Windows/Linux (leave the macOS branch; do not rewrite shared logic more than needed).

**Interfaces:** Produces: `npm run compile` / `npm run test:unit` still pass; `git ls-files` has no `publish/`, no `.github/workflows`, no debian/rpm/appimage scripts.

- [ ] **Step 1:** Delete files and fix scripts. **Step 2:** Run the TypeScript compile and `npm run test:unit`; expect the Task 0 baseline. **Step 3:** `npm run preflight` shows zero hits for packaging strings. **Step 4:** Commit `chore: macOS-only; remove Linux/Windows packaging and release workflows`.

### Task 10: README and NOTICE

**Files:** Create/replace: `README.md`, `NOTICE.md`; Modify: keep `LICENSE`; also clean the remaining `.github/**` (delete CI-only files such as `setup-ci-environment`, the codeql config, `aw` lock files and `dependabot.yml`; rewrite or delete issue templates so none names Desktop Plus), and update stale references to deleted files in README, `.github` agents and skills; delete `docs/assets/desktop-plus-demo-*.webp` (Plus's screenshots) and `docs/assets/flathub/*` (Linux packaging art) and any link to them. The README's line crediting Lucide for the icon is now untrue (Task 8 drew an original mark): remove it, and remove the `LICENSE-lucide` injection in `script/update-license-dump.ts` and the file itself if `git grep -n -i lucide` shows no remaining lucide asset. The README must also state the importer's limits: it copies only the repository list (and group membership); pins, group order, collapsed groups, accounts and tokens are not imported, and a repeat import via the menu can leave per-repository local settings pointing at different repositories (the previous list is backed up in the app's own data folder). The README must warn that a built app inlines the OAuth client secret (webpack defines, Task 5) and so must never be distributed or uploaded; only the git-ignored `out/` and local `.app` contain it.

**Interfaces:** Produces: README (what it is, requirements, how to build on macOS, how isolation works, how to sync with `upstream` and `plus`, link to `docs/pro-max/PLAN.md`); NOTICE crediting GitHub Desktop (Copyright GitHub, Inc., MIT) and Desktop Plus (MIT) and stating that GitHub's name and logos are not licensed under MIT.

- [ ] **Step 1:** Write both files. **Step 2:** Commit `docs: add README and NOTICE`.

### Task 11: Gate: preflight passes; isolated launch tooling; coexistence checks

**Files:** Create: `script/pro-max/run-isolated.sh`, `script/pro-max/verify-coexistence.sh`, `script/pro-max/fixtures/github-desktop-profile/` (small fake profile). Modify: `package.json` scripts `start`, `build:dev`, `build:prod`, `test:e2e*` to call `npm run preflight` first; `app/test/e2e/e2e-fixtures.ts` to set `PROMAX_IMPORT_SOURCE` to the fixture and keep temp userData/fake HOME.

**Interfaces:**
- Produces: `npm run preflight` exits 0 on the whole tree.
- Produces: `script/pro-max/run-isolated.sh <command...>` exports `HOME`, `XDG_CONFIG_HOME` to a fresh temp dir and `PROMAX_IMPORT_SOURCE` to the fixture, and refuses to run if `npm run preflight` fails.
- Produces: `script/pro-max/verify-coexistence.sh` implementing spec checks (a)-(f): (a) import unit tests pass; (b) `lsregister -dump` snapshot of the `x-github-client` and `github-mac` handlers taken before and after launch must be identical; (c) with `--log-net-log=<tmp>` a full launch shows no request to `central.github.com` or `desktop-plus.org`; (d) both apps can run together (skipped with a note if the real app is not running); (e) attribute-only `security find-generic-password -s "GitHub Desktop - ..."`-style checks show no new or modified GitHub or Plus items; (f) real-profile directory hash only if `GitHub Desktop` is not running, otherwise print `skipped: GitHub Desktop running`.

- [ ] **Step 0:** After the first build, inspect the built bundle's icon (Task 8: `Assets.car` was compiled with `actool` from the project's own `.icon` packages and its macOS 26 appearance is unverified): the prod and dev builds must show different original icons in the bundle (`sips`/`qlmanage` render of `Contents/Resources`), with no GitHub or Plus artwork. Exercise the importer in a real Chromium profile (Task 7 concern: its copy of `IndexedDB/file__0.indexeddb.leveldb` is only unit-tested against fixtures): launch the isolated app once into temp user-data dir A, add one repository, quit; then launch a second isolated instance into temp dir B with `PROMAX_IMPORT_SOURCE=<A>` and confirm the repository appears (startup auto-import is skipped whenever `--user-data-dir` is passed, `profile-import-glue.ts:55`, so a plain launch imports nothing: drive "File > Import Repositories from GitHub Desktop…" in instance B, which writes the pending marker and relaunches, then import runs at startup; the e2e fixture's placeholder LevelDB likewise reaches the user-data dir only through that menu item); before launch #2 seed `automatic-commit-push-1=true` in B's Local Storage (or equivalent) and check it is cleared by the one-launch state reset while the accounts key survives (Task 7 fix round: startup sync IPC, dialogs and leveldb open are unit-tested only). The fixture source must not overlap B's `--user-data-dir` (the importer refuses overlap in both directions). In the isolated first launch's net-log also confirm the user agent token the app sends (Task 5 deleted main.ts's `userAgentFallback` rewrite and relies on Electron's default token `GitHubDesktopProMax`; if it differs, set it explicitly). Harden the scanner: add a `legacy-keychain-name` rule for a bare `GitHub Desktop` / `GitHub Desktop Dev` string literal used as a keychain or secure-store service name in `app/src/**` (Task 4 found `ssh-credential-storage.ts` using GitHub Desktop's own names, which no rule caught; test with a fixture); also make the `plus-name` rule tolerate a name wrapped across lines or separated by any whitespace (`Desktop\s+Plus`, scanning the whole file text, not line by line, and reporting the first line), with a test; and check the first build's bundle: `GitHub Desktop Pro Max.app` with an executable named `github-desktop-pro-max`; if the Dock/`CFBundleDisplayName` shows `github-desktop-pro-max`, make `getExecutableName()` return the product name instead (Task 2 concern). Add a `test:script` test (`script/dist-info-test.ts`) pinning the naming contract: `getExecutableName()` is `github-desktop-pro-max`, `getDistPath()` ends with `<productName>-darwin-<arch>`. After the first build also read the built `Info.plist`: `CFBundleURLSchemes` must be exactly `x-github-desktop-pro-max-client` and `x-github-desktop-pro-max-auth` (Task 3 concern: the `script/build.ts` `protocols` block is unverified until a build exists).
- [ ] **Step 1:** First extend the preflight so it also applies its rules to each tracked file's **path** (file and directory names such as `desktop-plus-cli.sh`, `desktop-plus-logo.ts`), with a test; then `npm run preflight` must exit 0; fix any remaining hit by fixing the source or renaming the file, not the allowlist (the allowlist may only contain the entries listed in Task 1).
- [ ] **Step 2:** Write the wrapper scripts and wire the guard into the package scripts.
- [ ] **Step 3: First launch, isolated:** build OUTSIDE the wrapper (the fake HOME hides `@electron/packager`'s Electron download cache; the build runs behind the `npm run preflight` guard in the package scripts), then wrap only the launch step (`npm run test:e2e:run:unpackaged` or the narrowest equivalent) in `run-isolated.sh`. Before any comparison, check the parsers on real output: the first live `snapshot` must show at least one GitHub Desktop registration when GitHub Desktop is installed, and `verify-coexistence.sh` exit 3 (INCONCLUSIVE) is never recorded as a pass; fix the parsers first. Capture the `lsregister` before/after snapshots and the net-log.
- [ ] **Step 4:** Run `verify-coexistence.sh`; write results to `docs/pro-max/PROGRESS.md`. Commit `feat: preflight gate, isolated launch tooling and coexistence verification`; tag `promax-p1`; push.

---

## Phase 2: Workspace core

Tasks 12-14 are detailed below. Tasks 15-18 were re-planned from the merged code after Task 14 (the selection audit is Task 15a) and replace the earlier coarse text.

### Task 12: Workspace state, reducers and persistence (pure)

**Files:** Create: `app/src/lib/workspace/workspace-state.ts`, `app/src/lib/workspace/workspace-reducers.ts`, `app/src/lib/workspace/workspace-persistence.ts`. Test: `app/test/unit/workspace/workspace-reducers-test.ts`, `app/test/unit/workspace/workspace-persistence-test.ts`.

**Interfaces:**
```ts
export type TabId = string
export type PaneId = string
export interface IWorkspaceTab { readonly id: TabId; readonly repositoryId: number }
export interface IWorkspacePane { readonly id: PaneId; readonly tabId: TabId }
export interface IWorkspaceState {
  readonly tabs: ReadonlyArray<IWorkspaceTab>
  readonly panes: ReadonlyArray<IWorkspacePane>      // [] when no tabs, else 1..MaxPanes
  readonly activePaneId: PaneId | null
  readonly paneWidths: ReadonlyArray<number>          // fractions, sum 1, same length as panes
}
export const MaxPanes = 3
export const emptyWorkspace: IWorkspaceState
export function openRepository(s: IWorkspaceState, repositoryId: number, mode: 'tab' | 'split', newId: () => string): IWorkspaceState
export function focusPane(s, paneId: PaneId): IWorkspaceState
export function showTabInActivePane(s, tabId: TabId): IWorkspaceState
export function closeTab(s, tabId: TabId): IWorkspaceState
export function reorderTab(s, tabId: TabId, toIndex: number): IWorkspaceState
export function splitTab(s, tabId: TabId, newId: () => string): IWorkspaceState   // no-op at MaxPanes
export function closePane(s, paneId: PaneId): IWorkspaceState
export function resizePanes(s, widths: ReadonlyArray<number>): IWorkspaceState      // normalizes, enforces min fraction
export function removeRepository(s, repositoryId: number): IWorkspaceState
export function visibleRepositoryIds(s): ReadonlyArray<number>
export function activeRepositoryId(s): number | null
export function serializeWorkspace(s): string
export function deserializeWorkspace(json: string | null, validRepositoryIds: ReadonlySet<number>): IWorkspaceState   // never throws
```
Invariants asserted by tests: a repository has at most one tab; a tab appears in at most one pane; `panes.length <= 3`; `paneWidths` sums to 1 (within 1e-9); `activePaneId` is a pane id or `null` only when there are no panes.

- [ ] Tests first (names): `opening an already open repository focuses its tab and does not duplicate`, `split opens a new pane to the right up to 3 panes`, `split is a no-op at 3 panes`, `closing the last tab yields the empty workspace`, `closing a tab shown in a pane moves that pane to a neighbouring tab or closes it`, `resizePanes normalizes and keeps each pane above the minimum fraction`, `deserialize drops unknown repository ids`, `deserialize drops duplicate repositories`, `deserialize clamps to 3 panes and repairs widths`, `deserialize returns the empty workspace for malformed JSON or null`, `removeRepository removes its tab and pane`. Implement, run, commit.

### Task 13: Pane layout (pure)

**Files:** Create: `app/src/lib/workspace/pane-layout.ts`; Test: `app/test/unit/workspace/pane-layout-test.ts`.
**Interfaces:** `export const MinPaneWidth = 480`; `export function computePaneLayout(containerWidth: number, widths: ReadonlyArray<number>): {visibleCount: number; widthsPx: ReadonlyArray<number>}` (panes beyond what fits at `MinPaneWidth` are hidden from the right; widths re-normalized).
- [ ] Tests first: `shows all 3 when wide enough`, `shows 2 at 1000px with 3 panes`, `shows 1 below 960px`, `never returns a pane below MinPaneWidth`, `widths sum to the container width (within 1px)`. Implement, run, commit.

### Task 14: RepositoryLiveRefresher

**Files:** Create: `app/src/lib/stores/helpers/repository-live-refresher.ts`; Test: `app/test/unit/repository-live-refresher-test.ts` (fake timers, fake watch, temp git repo for one integration test).
**Interfaces:**
```ts
export interface IWatchHandle { close(): void }
export interface ILiveRefresherDeps {
  watch(path: string, onChange: () => void, onError: (e: Error) => void): IWatchHandle
  refreshFull(repositoryId: number): Promise<void>
  readBadge(repositoryId: number): Promise<{changedFiles: number; ahead: number; behind: number}>
  onBadge(repositoryId: number, badge: {changedFiles: number; ahead: number; behind: number}): void
  setTimeout/clearTimeout/setInterval/clearInterval (injectable)
}
export class RepositoryLiveRefresher {
  constructor(deps: ILiveRefresherDeps)
  setVisible(repos: ReadonlyArray<{id: number; path: string}>): void      // watch these (debounce 600ms)
  setBackground(repos: ReadonlyArray<{id: number; path: string}>): void   // poll badges every 60_000ms
  dispose(): void
}
```
Watch paths cover the working tree and `.git` (HEAD, index, refs) with ignore rules (`node_modules`, `.git/objects`, build output dirs) and ignore events caused by our own refresh (`.git/index.lock`, `.git/index` within a short suppression window after `refreshFull`).
- [ ] Tests first: `debounces a burst of 100 events into one refreshFull after 600ms`, `ignores node_modules and .git/objects events`, `ignores the index write caused by its own refresh`, `falls back to polling that repository when watch throws EMFILE`, `falls back to polling when onError fires`, `a repo moving from visible to background stops its watcher and starts polling`, `dispose closes every watcher and timer`, `a refresh storm does not run two refreshFull for one repository concurrently`. Implement, run, commit.

**Phase 2 integration rulings (controller, 2 December 2026).** Tasks 15-18 below were planned from the merged code (7 tasks: 15a, 15b, 15c, 16a, 16b, 17, 18, run in that order). Decisions: (1) tab shortcuts Cmd+Opt+1..8 = tab 1..8, Cmd+Opt+9 = last tab; (2) Ctrl+Tab / Ctrl+Shift+Tab cycle tabs with 2+ tabs, with one tab it keeps upstream's Changes/History toggle; (3) Cmd+W becomes File > Close Tab and closes the window with 0-1 tabs, Window > Close moves to Cmd+Opt+Shift+W; (4) the tab strip is hidden with one tab; (5) with 2+ panes the toolbar keeps the repository dropdown and the active pane's header hosts the worktree, branch and push/pull controls (one instance); (6) at 3 panes split controls are disabled and Cmd+click acts like a click; (7) window workspace slot = lowest free integer, passed as `ws=` in the URL hash, only slot 0 restores in Phase 2; (8) focusing a pane runs the full `_selectRepository` path, measured in Task 18 (above 200 ms the controller rules a lighter path); (9-17) adopted as listed in the plan section 5. G1 (`getMode`/`onModeChange` on the refresher) is added in Task 15c Step 1. Task 18 may run `npm run test:e2e:build:unpackaged` outside the wrapper (behind the preflight guard) and e2e only through `script/pro-max/run-isolated.sh`.

### Task 15a: Selection audit and pure workspace helpers

**Files:** Create: `docs/pro-max/SELECTION-AUDIT.md`, `app/src/lib/workspace/workspace-selectors.ts`, `app/src/lib/workspace/workspace-sync.ts`, `app/src/lib/workspace/window-slot.ts`, `app/test/helpers/workspace-invariants.ts`. Modify: `app/src/lib/workspace/workspace-reducers.ts` (add `replaceRepository`), `app/src/lib/pro-max/repository-keyed-state.ts`, `app/test/unit/workspace/workspace-reducers-test.ts` (import `assertInvariants` from the new helper instead of the local copy; add tests). Test: `app/test/unit/workspace/workspace-selectors-test.ts`, `app/test/unit/workspace/workspace-sync-test.ts`, `app/test/unit/workspace/window-slot-test.ts`, `app/test/unit/pro-max/repository-keyed-state-test.ts`.

**Interfaces:**
```ts
// workspace-reducers.ts
/** Points the tab of `fromRepositoryId` at `toRepositoryId`, keeping the tab id, its strip position, its pane and focus.
 *  When `toRepositoryId` already has a tab: closes the `from` tab (closeTab rules) and, if `from` was shown in the
 *  active pane, shows the `to` tab there (focusing its pane if it is visible elsewhere).
 *  Unknown `fromRepositoryId` or from === to: returns `s` unchanged (same object). */
export function replaceRepository(s: IWorkspaceState, fromRepositoryId: number, toRepositoryId: number): IWorkspaceState

// workspace-selectors.ts (imports workspace-state only)
export function activeTabId(s: IWorkspaceState): TabId | null
export function tabIdForRepository(s: IWorkspaceState, repositoryId: number): TabId | null
export function paneIdForTab(s: IWorkspaceState, tabId: TabId): PaneId | null
/** First tab not shown in any pane, searching right of the active tab and wrapping; null when every tab is visible. */
export function nextHiddenTabId(s: IWorkspaceState): TabId | null
/** The tab after (1) or before (-1) the active tab in the strip, wrapping; null with fewer than 2 tabs. */
export function cycleTabId(s: IWorkspaceState, direction: 1 | -1): TabId | null
/** digit 1..8 = that strip position, 9 = last tab; null when out of range or digit not in 1..9. */
export function tabIdForShortcutIndex(s: IWorkspaceState, digit: number): TabId | null

// workspace-sync.ts
/** Drops tabs whose repository is unknown, with the closeTab rules. Exception: a tab whose id is in `cloneTabPaths`
 *  and whose path maps (exact string) to a known repository is replaced in place (`replaceRepository`).
 *  Returns `s` (same object) when every tab is known. */
export function pruneWorkspaceRepositories(
  s: IWorkspaceState,
  knownRepositoryIds: ReadonlySet<number>,
  cloneTabPaths: ReadonlyMap<number, string>,
  repositoryIdByPath: ReadonlyMap<string, number>
): IWorkspaceState

// window-slot.ts
export const WorkspaceStorageKeyPrefix = 'promax.workspace.'
export function workspaceStorageKey(slot: number): string            // `${WorkspaceStorageKeyPrefix}${slot}`
export function parseWorkspaceSlot(hash: string): number             // /(?:^#|&)ws=(\d{1,2})(?:&|$)/ -> 0..99, else 0
export function lowestFreeSlot(used: Iterable<number>): number        // smallest non-negative integer not in `used`

// app/test/helpers/workspace-invariants.ts
export function assertInvariants(s: IWorkspaceState): void           // moved verbatim from workspace-reducers-test.ts
```
`repository-keyed-state.ts`: add a list `ValueKeyPrefixes: ReadonlyArray<string> = [WorkspaceStorageKeyPrefix]` (comment: "keys whose value stores repository ids") and include it in `isRepositoryIdKeyedStorageKey`.

- [ ] **Step 1: Audit.** Copy `.superpowers/sdd/TASKS/selection-sites-prelim.md` into `docs/pro-max/SELECTION-AUDIT.md`; re-run the greps it lists against the current tree; correct every line number; resolve the `UNCLASSIFIED` row (`app-store.ts` ~1058: read the assisted-commit config; getter -> `active pane`, value -> record as a bug to fix in 15b) and both assisted-commit rows; add a "Task" column naming 15b/15c/16a/17 or "none" per row. **Check:** no `UNCLASSIFIED` left; per-file counts equal `grep -c` output; every `MIXED` row names its split.
- [ ] **Step 2: Tests first.** Write:
  - `workspace-reducers-test.ts`: `replaceRepository keeps the tab id, position, pane and focus` (open 1, split 2; replace 1 -> 9: `tabs[0].id` unchanged, `tabs[0].repositoryId === 9`, panes and `activePaneId` deep-equal before/after except the repository); `replaceRepository closes the old tab when the new repository already has a tab` (tabs 1 visible-active, 2 hidden; replace 1 -> 2: no tab of 1, exactly one tab of 2, active pane shows 2); `replaceRepository focuses the existing pane when the new repository is visible elsewhere`; `replaceRepository returns the same state for an unknown repository or onto itself` (`===`); each result passes `assertInvariants`.
  - `workspace-selectors-test.ts`: `activeTabId is the active pane's tab and null when empty`; `nextHiddenTabId searches right of the active tab and wraps` (tabs [a,b,c,d], panes show b and d: active b -> c; active d -> a; all visible -> null); `cycleTabId wraps both ways and is null below two tabs`; `tabIdForShortcutIndex maps 1..8 to positions and 9 to the last tab` (3 tabs: 1 -> t0, 3 -> t2, 4 -> null, 9 -> t2, 0 -> null, 10 -> null); `tabIdForRepository and paneIdForTab return null for unknown ids`.
  - `workspace-sync-test.ts`: `prune returns the same state when every repository is known` (`===`); `prune removes unknown repositories with the closeTab rules` (deep-equal to `removeRepository` applied in tab order); `prune replaces a finished clone in place by path`; `prune removes a finished clone whose path matches no repository`; `prune of a clone whose repository already has a tab closes the clone tab and shows the existing one`; `prune keeps the invariants for random inputs` (seeded mulberry32, 300 runs, seed in the message).
  - `window-slot-test.ts`: `workspaceStorageKey(0) is promax.workspace.0`; `parseWorkspaceSlot reads ws from the hash` (`#lc=US&ws=2` -> 2, `#ws=1&lc=US` -> 1, `#lc=US` -> 0, `#lc=US&ws=-1` -> 0, `#lc=US&ws=abc` -> 0, `#lc=US&ws=100` -> 0, `''` -> 0); `lowestFreeSlot picks the smallest unused slot` ([] -> 0, [0,1,3] -> 2, [1] -> 0); `the locale regex still reads lc when ws follows it` (`'#lc=US&ws=1'.match(/lc=([A-Z]{2})/)?.[1] === 'US'`, guards `models/formatting-preferences.ts:4`).
  - `repository-keyed-state-test.ts`: add `promax.workspace.0`, `promax.workspace.3` to `prefixFamilyKeys`; add `promax.workspace`, `promax.workspaces.0` to `unrelatedKeys`.
  **Check:** `npm run test:unit -- <each file>` fails only on the new tests, with assertion or "not a function" errors.
- [ ] **Step 3: Implement** the four modules and the keyed-state list. **Check:** every file above passes.
- [ ] **Step 4: Verify.** `npx tsc --noEmit -p tsconfig.json`, `npx tsc --noEmit -p script/tsconfig.json`, `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0; full-suite pass count = previous count + new tests.
- [ ] **Step 5: Commit** `feat(workspace): add the selection audit and pure helpers for store integration` (body: audit, replaceRepository, selectors, prune, window slot, keyed-state family; trailer).

### Task 15b: Workspace in the AppStore (state, persistence, selection hooks, dispatcher, window slot)

**Added after the 15a review (controller, 3 December 2026; the audit rows are amended in a 15a fix round, read `docs/pro-max/SELECTION-AUDIT.md` at its final state):** (1) `cachedRepoRulesets` (`app-store.ts` ~2915-2923, 1865, 1889, 1912) is also a staleness token: `refreshBranchProtectionState` drops its result when the Map was replaced. `_selectRepository` replaces the Map on every repository change, so focusing pane A would silently drop pane B's in-flight branch-protection result. Reset it only on an account or endpoint change, not on a focus change, and test it. (2) `recoverMissingRepository` has two more callers than the plan's hook list: `_selectRepository` (~2973) and `_refreshOrRecoverRepository` (~5022, reached by the window-focus refresh and the missing-repository retry). `recoverMissingWorktree`/`switchWorktree` can return a row with a different id (`repositories-store.ts` ~676-700): at every call site, when the ids differ, `replaceRepository(missing, recovered)` the tab, otherwise the tab stays on the missing id and the next select opens a second tab. (3) `_selectRepository` does not update the menu labels itself; they arrive via `_selectRepositoryRefreshTasks` -> `_refreshRepository` -> `refreshRepositoryCore` (so the Decision 8 "light focus path", if ever needed, must keep the label update). (4) `_clearBanner()` on every focus change (`app-store.ts` ~2951) is the upstream behaviour of a window-wide banner slot: keep it, no per-pane banners.

**Files:** Modify: `app/src/lib/app-state.ts`, `app/src/lib/stores/app-store.ts`, `app/src/ui/dispatcher/dispatcher.ts`, `app/src/main-process/app-window.ts`, `app/src/main-process/main.ts`, `app/src/ui/index.tsx`. Create: `app/test/helpers/app-store-workspace-harness.ts`, `app/test/unit/stores/app-store-workspace-test.ts`.

**Interfaces:**
```ts
// app-state.ts, IAppState
readonly workspace: IWorkspaceState
/** Per pane, what it shows; built like selectedState. The active pane's entry equals selectedState. */
readonly workspacePaneSelections: ReadonlyMap<PaneId, PossibleSelections | null>

// app-store.ts
constructor(/* 12 existing parameters unchanged */, workspaceSlot: number = 0)
private workspace: IWorkspaceState = emptyWorkspace
private readonly workspaceSlot: number
private readonly cloneTabPaths = new Map<number, string>()          // cloning repository id -> normalizePath(path) (lib/helpers/path)
private workspaceIdFactory: () => string = () => crypto.randomUUID()  // tests may replace
private findWorkspaceRepository(id: number): Repository | CloningRepository | null  // this.repositories, then cloning store
private getSelectionFor(repository: Repository | CloningRepository | null): PossibleSelections | null  // body of getSelectedState
private getWorkspacePaneSelections(): ReadonlyMap<PaneId, PossibleSelections | null>
/** Sets the workspace; when it changed (reference): persists it under workspaceStorageKey(slot). No emit, no select. Returns whether it changed. */
private applyWorkspace(next: IWorkspaceState): boolean
/** applyWorkspace; then if the active repository differs (constructor + id) from selectedRepository, `_selectRepository(it)`; else emitUpdate. */
private async commitWorkspace(next: IWorkspaceState): Promise<void>
private restoreWorkspace(repositories: ReadonlyArray<Repository>): void
/** applyWorkspace(pruneWorkspaceRepositories(...)) with known = repositories + cloning repositories, repositoryIdByPath keyed by normalizePath(path); drops cloneTabPaths entries no tab uses. */
private reconcileWorkspace(): void
public getVisibleRepositories(): ReadonlyArray<Repository>   // Repository instances of visibleRepositoryIds; [selectedRepository] when there are no panes and it is a Repository; else []
public _openRepositoryInSplit(repository: Repository | CloningRepository): Promise<Repository | null>
public _activateWorkspaceTab(tabId: TabId): Promise<void>      // showTabInActivePane
public _closeWorkspaceTab(tabId: TabId): Promise<void>         // closeTab; no-op when it is the only tab
public _reorderWorkspaceTab(tabId: TabId, toIndex: number): Promise<void>
public _splitWorkspaceTab(tabId: TabId): Promise<void>
public _focusWorkspacePane(paneId: PaneId): Promise<void>
public _closeWorkspacePane(paneId: PaneId): Promise<void>
public _resizeWorkspacePanes(widths: ReadonlyArray<number>): Promise<void>

// dispatcher.ts
public openRepositoryInTab(repository: Repository | CloningRepository): Promise<Repository | null>   // = this.selectRepository(repository)
public openRepositoryInSplit(repository: Repository | CloningRepository): Promise<Repository | null>
public activateTab(tabId: TabId): Promise<void>
public closeTab(tabId: TabId): Promise<void>
public reorderTab(tabId: TabId, toIndex: number): Promise<void>
public splitTab(tabId: TabId): Promise<void>
public focusPane(paneId: PaneId): Promise<void>
public closePane(paneId: PaneId): Promise<void>
public resizePanes(widths: ReadonlyArray<number>): Promise<void>

// app-window.ts
public constructor(public readonly workspaceSlot: number = 0)   // loadURL hash: `#lc=${encodeURIComponent(localeCountryCode)}&ws=${workspaceSlot}`

// app-store-workspace-harness.ts
export interface IWorkspaceHarness {
  readonly appStore: AppStore
  readonly repositoriesStore: RepositoriesStore
  readonly cloningRepositoriesStore: CloningRepositoriesStore
  addRepository(t: TestContext, name: string): Promise<Repository>   // setupEmptyRepository + repositoriesStore.addRepository; resolves after the store saw it
  dispose(): void
}
export function createWorkspaceAppStore(options?: { readonly workspaceSlot?: number }): Promise<IWorkspaceHarness>
```

Hook placement in `app-store.ts` (search by symbol):
- `_selectRepository`: just before `this.selectedRepository = repository` and only for a non-null repository: if it is a `CloningRepository`, `this.cloneTabPaths.set(id, path)`; then `this.applyWorkspace(openRepository(this.workspace, repository.id, 'tab', this.workspaceIdFactory))`. `null` leaves the workspace alone.
- `getSelectedState()` returns `this.getSelectionFor(this.selectedRepository)`; `getState()` adds `workspace` and `workspacePaneSelections`.
- `loadInitialState`: call `this.restoreWorkspace(repositories)` right before `this.updateRepositorySelectionAfterRepositoriesChanged()`. `restoreWorkspace`: slot != 0 -> `localStorage.removeItem(key)`, workspace stays empty. Slot 0 -> `deserializeWorkspace(localStorage.getItem(key), ids of repositories not snoozed)`; if it has panes, `resizePanes(restored, restored.paneWidths)`; assign directly (no persist).
- `updateRepositorySelectionAfterRepositoriesChanged` (keep the name): first `this.reconcileWorkspace()`. Match the current selection against `this.repositories` and the cloning repositories (upstream searched only `this.repositories`, so the selection jumped off a clone in progress on any repository change; with tabs that would replace the clone's tab). When no match: take the workspace's active repository if it is found; only then the upstream fallback (LastSelected, first, first unsnoozed).
- `_clone`: wrap the returned promise: on `false`, `this.reconcileWorkspace()` and `emitUpdate()` (the clone is already gone from the cloning store; its tab is removed or replaced back by path). On `true` do nothing: the following `addRepositories` triggers the repositories update, where `reconcileWorkspace` replaces the clone tab in place.
- `_removeCloningRepository`: after the existing call, `await this.commitWorkspace(removeRepository(this.workspace, repository.id))`, delete its `cloneTabPaths` entry.
- `_cloneAgain`: before `_selectRepository(repository)` (the cloning one): when a repository with `path` has a tab, `applyWorkspace(replaceRepository(ws, thatId, cloning.id))` and record `cloneTabPaths`.
- `switchWorktreeCore` and `moveCurrentWorktree`: before `_selectRepository(result.repository)`: if `result.repository.id` has no tab and the source repository has one, `applyWorkspace(replaceRepository(ws, source.id, result.repository.id))`.
- `refreshRepositoryCore` (recovered worktree, ~5152): when the recovered repository replaces one that is not `selectedRepository` but has a tab, `applyWorkspace(replaceRepository(...))` and `emitUpdate()` instead of selecting.
- `_snoozeRepository`: after `refreshSnoozedRepositories()`: `await this.commitWorkspace(removeRepository(this.workspace, repository.id))`; keep the upstream `_selectRepository(getFirstUnsnoozedRepository())` only when the workspace is now empty.
- Workspace methods: each computes the reducer result and `await this.commitWorkspace(next)`. `_openRepositoryInSplit(r)`: record `cloneTabPaths` if cloning, `applyWorkspace(openRepository(ws, r.id, 'split', newId))`, then `return this._selectRepository(r)` (its `'tab'` open is then a no-op).
- `main.ts` `createWindow`: `const window = new AppWindow(lowestFreeSlot([...windows.values()].map(w => w.workspaceSlot)))`. `ui/index.tsx`: pass `parseWorkspaceSlot(location.hash)` as the 13th `AppStore` argument.

- [ ] **Step 1: Harness.** Create `app-store-workspace-harness.ts` from the construction in `app-store-indicators-test.ts` `before()` (`mock.module('../../../src/ui/main-process-proxy', …)`, `mock.method(window, 'setTimeout', () => 0)`, `mock.method(window, 'addEventListener', () => {})`, `createTestStores()`, stats store). The module mock, the window mocks and the dynamic imports run ONCE per process (memoized in a module-level promise); every `createWorkspaceAppStore()` call builds fresh stores and a fresh `AppStore` with its slot; `dispose()` releases only that instance (stats DB close, `liveRefresher?.dispose()`), never `mock.restoreAll()`. Export `restoreWorkspaceHarnessMocks()` for the test file's top-level `after()`. The indicators test is not changed. **Check:** a smoke test constructs slot 0 then slot 2 in one file and both have `getState().workspace === emptyWorkspace`.
- [ ] **Step 2: Tests first** in `app-store-workspace-test.ts` (`localStorage.clear()` in `beforeEach`; `appStore['workspaceIdFactory']` = a counter factory):
  - `selectedRepository follows the focused pane` (select A, `_openRepositoryInSplit(B)`, `_focusWorkspacePane(paneOfA)`: `appStore['selectedRepository'].id === A.id` and `getState().selectedState.repository.id === A.id`; focus B's pane: B).
  - `selecting repositories one after another adds tabs in one pane` (A, B, C: 3 tabs, 1 pane showing C).
  - `opening a repository already open focuses it and does not add a tab` (A | B split, select A: 2 tabs, active pane shows A).
  - `split at three panes shows the repository in the active pane` (A | B | C, split D: 3 panes, 4 tabs, active pane shows D).
  - `the active pane selection equals selectedState` (`workspacePaneSelections.get(activePaneId)` deep-equals `selectedState`).
  - `removing a repository removes its tab and pane` (A | B, remove B through `repositoriesStore.removeRepository`: no tab of B, 1 pane, selected A).
  - `a missing repository folder shows the missing selection in its pane` (A | B, `_updateRepositoryMissing(B, true)`: B's pane selection `type === SelectionType.MissingRepository`, A's pane `SelectionType.Repository`).
  - `a cloning repository gets a tab and its pane shows clone progress` (stub `cloningRepositoriesStore.repositories` with `mock.method(..., { getter: true })` and `getRepositoryState`; `_selectRepository(cloning)`: a tab with the cloning id; pane selection `type === SelectionType.CloningRepository`, `progress` is the stub's).
  - `a finished clone is replaced in place by the added repository` (A | clone; remove the stub clone, add a real repository at the clone path: same tab id, same pane, repository id = the added one).
  - `removing a cloning repository removes its tab`.
  - `the workspace is saved under promax.workspace.<slot> on every change` (slot 0 and a harness with slot 2: `JSON.parse(localStorage.getItem(key)).tabs` matches).
  - `the workspace restores at startup and drops invalid entries` (seed JSON with an unknown id 999, a duplicate repository, 4 panes; call `restoreWorkspace` then `updateRepositorySelectionAfterRepositoriesChanged`: only valid tabs, at most 3 panes, `assertInvariants`, selected = active repository).
  - `restore keeps every pane at or above the minimum fraction` (saved widths [0.98, 0.01, 0.01]: each >= `MinPaneFraction`).
  - `a window slot other than 0 starts empty and clears its saved workspace`.
  - `snoozing a repository closes its tab`.
  - `closing the only tab changes nothing`.
  **Check:** the new file fails (TypeError on missing methods or assertion errors); other suites unchanged.
- [ ] **Step 3: State and selection hooks** (`app-state.ts`, `getSelectionFor`, `getState`, `_selectRepository` hook, `commitWorkspace`, `applyWorkspace` with persistence). **Check:** the first five tests pass.
- [ ] **Step 4: Restore, reconcile, clone, snooze, worktree hooks** as listed. **Check:** all tests in the file pass.
- [ ] **Step 5: Store workspace methods and dispatcher methods** (dispatcher methods are one-line delegations; no separate test). **Check:** `npx tsc --noEmit -p tsconfig.json` exit 0.
- [ ] **Step 6: Window slot plumbing** (`app-window.ts`, `main.ts`, `ui/index.tsx`). **Check:** tsc exit 0; a file search of `app-window.ts` finds `&ws=${` in the `loadURL` hash.
- [ ] **Step 7: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit -- app/test/unit/stores/app-store-workspace-test.ts`, `npm run test:unit -- app/test/unit/stores/app-store-indicators-test.ts`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0; the 13 `appStore['selectedRepository'] = …` test sites still pass.
- [ ] **Step 8: Commit** `feat(workspace): keep the workspace in the AppStore and persist it per window slot` (trailer).

### Task 15c: Services for every visible repository and the live refresher

**Added after the 15a audit (controller, 3 December 2026; see `docs/pro-max/SELECTION-AUDIT.md`):** (1) BUG to fix here: `refreshRepositoryCore` calls `updateCurrentTutorialStep(repository)` for ANY refreshed repository and overwrites the global onboarding-tutorial step once unfocused panes are refreshed; guard it with `isSelectedRepository(repository)` and add a test. (2) Task 14 carry-overs: call `setVisible` BEFORE `setBackground` when a tab moves from background to a pane (or always pass every tab repository to `setBackground`, visible wins); `refreshFull` and `readBadge` must always settle (a hung `refreshFull` disables live refresh for that repository); the store must not call `setVisible`/`setBackground` synchronously from inside a refresher callback. (3) `onPullRequestChanged` needs no change (audit). (4) `currentMergeTreePromise` (`app-store.ts` ~884, 2314-2335) is a single in-flight promise shared by all repositories: `updateCompareToBranch` sets `mergeStatus: Loading` for its repository and then returns the other repository's promise, leaving its `mergeStatus` Loading forever. `refreshRepositoryCore` reaches it through `_initializeCompare`, and the window-focus refresh of every visible pane makes two Compare-mode panes hit it. Key the promise by repository id and add a test with two repositories. `currentCommitFilterPromise` (~885, 2720-2755) has the same shape but only serializes: note it, fix only if the test shows a problem.

**Files:** Modify: `app/src/lib/stores/helpers/repository-live-refresher.ts` (G1), `app/test/unit/repository-live-refresher-test.ts`, `app/src/lib/stores/pull-request-coordinator.ts`, `app/src/lib/stores/app-store.ts`, `app/src/lib/app-state.ts`, `app/src/ui/index.tsx`. Create: `app/test/unit/stores/pull-request-coordinator-sync-test.ts`, `app/test/unit/stores/app-store-workspace-services-test.ts`.

**Interfaces:**
```ts
// repository-live-refresher.ts (G1)
export type LiveRefreshMode = 'live' | 'polling' | 'background'
// ILiveRefresherDeps: onModeChange?(repositoryId: number, mode: LiveRefreshMode | null): void
// RepositoryLiveRefresher: public getMode(repositoryId: number): LiveRefreshMode | null

// pull-request-coordinator.ts
export interface IPullRequestUpdaterTarget { readonly repository: RepositoryWithGitHubRepository; readonly account: Account }
/** Keeps exactly one started updater per target repository id. Restarts one whose repository.hash or account
 *  (`${endpoint}\n${login}`) changed; stops those not in `targets`. */
public syncPullRequestUpdaters(targets: ReadonlyArray<IPullRequestUpdaterTarget>): void
private createUpdater: (repository: RepositoryWithGitHubRepository, account: Account) => Pick<PullRequestUpdater, 'start' | 'stop'>  // seam for tests
// startPullRequestUpdater(r, a) becomes syncPullRequestUpdaters([{ repository: r, account: a }]); stopPullRequestUpdater() becomes syncPullRequestUpdaters([])

// app-state.ts, IAppState
readonly workspaceLiveModes: ReadonlyMap<number, LiveRefreshMode>

// app-store.ts
private readonly backgroundFetchers = new Map<number, { readonly hash: string; readonly fetcher: Pick<BackgroundFetcher, 'start' | 'stop'> }>()
private hasStartedBackgroundFetching = false        // first start uses withInitialSkew = false (upstream: !previouslySelectedRepository)
private createBackgroundFetcher: (repository: Repository) => Pick<BackgroundFetcher, 'start' | 'stop'>   // seam; default = the upstream construction
private liveRefresher: Pick<RepositoryLiveRefresher, 'setVisible' | 'setBackground' | 'dispose'> | null = null
private readonly liveModes = new Map<number, LiveRefreshMode>()
private isVisibleRepository(repository: Repository): boolean   // id in visibleRepositoryIds(workspace) or isSelectedRepository
private syncVisibleRepositoryServices(): void                  // fetchers + PR updaters + live refresher
private syncLiveRefresher(): void                              // setVisible(visible, non-missing) THEN setBackground(hidden tabs' Repository, non-missing)
private async readRepositoryBadge(repositoryId: number): Promise<IRepositoryBadge>   // getStatus(repository, true); throws when unknown, missing or null
private applyRepositoryBadge(repositoryId: number, badge: IRepositoryBadge): void    // merge changedFilesCount + aheadBehind into an existing localRepositoryStateLookup entry; emit only on change; skip when no entry
private liveRefresherFactory: (deps: ILiveRefresherDeps) => Pick<RepositoryLiveRefresher, 'setVisible' | 'setBackground' | 'dispose'> = deps => new RepositoryLiveRefresher(deps)  // seam for tests
private startLiveRefresher(): void    // once, at the end of loadInitialState; this.liveRefresher = this.liveRefresherFactory(deps) with deps: createFsWatch({ log }),
                                      // refreshFull = _refreshRepository for a known non-missing Repository, window timers, onModeChange updates liveModes + emitUpdate;
                                      // ENDS WITH this.syncLiveRefresher(): the restored panes were selected while liveRefresher was still null
```

Replacements in `app-store.ts`:
- `_selectRepository` lines calling `stopBackgroundFetching()` / `stopPullRequestUpdater()`, and `_selectRepositoryRefreshTasks` lines stopping/starting the fetcher and PR updater -> one `this.syncVisibleRepositoryServices()` in each place. `applyWorkspace` calls it when `visibleRepositoryIds` or the hidden tab set changed. Remove `currentBackgroundFetcher`, `startBackgroundFetching`, `stopBackgroundFetching` (grep: no other callers).
- `_setAppFocusState`: PR updaters for every visible repository on focus, none on blur.
- `refreshSelectedRepositoryAfterAccountChange` (name kept): for every visible repository; restart PR updaters with `syncPullRequestUpdaters([])` then `syncVisibleRepositoryServices()`.
- `isSelectedRepository(r)` -> `isVisibleRepository(r)` in: `updateCheckoutProgress`, `updatePushPullFetchProgress`, `updateRevertProgress`, `_updateRepositoryAccount`, `onPullRequestChanged` (re-render only; menu labels stay active), `_updateCommitIdentitySettings` (refresh author of every visible repository).
- `getRepositoriesForIndicatorRefresh`: exclude every visible repository id and the selected id.
- Repository missing / removed / cloning: excluded from `syncLiveRefresher` and fetchers; `updateRepositorySelectionAfterRepositoriesChanged` calls `syncVisibleRepositoryServices()` after reconciling.
- `ui/index.tsx` `ipcRenderer.on('focus')`: `for (const r of appStore.getVisibleRepositories()) dispatcher.refreshRepository(r)` (replaces the single `selectedState` refresh), then `setAppFocusState(true)` as now.

- [ ] **Step 1: G1 in the refresher, tests first** in `repository-live-refresher-test.ts`: `getMode is live for a watched visible repository`, `getMode is polling after the watch fails`, `getMode is background for a background repository`, `getMode is null after the repository leaves both lists`, `onModeChange fires once per change` (live -> polling -> background -> null; no repeat on an idempotent `setVisible`), `a rejected readBadge is logged and polling continues` (skip if an equivalent test exists; name it in the report). Implement (mode derived from the tracked entry: `mode === 'visible'` and no fallback timer -> live; fallback timer -> polling). **Check:** `npm run test:unit -- app/test/unit/repository-live-refresher-test.ts` passes.
- [ ] **Step 2: Coordinator, tests first** in `pull-request-coordinator-sync-test.ts` (construct `PullRequestCoordinator` as `app-store-indicators-test.ts` does; replace `createUpdater` with a recording fake): `sync starts one updater per target`, `sync stops updaters no longer targeted`, `sync keeps an unchanged updater running` (no stop/start), `sync restarts an updater whose account changed`, `startPullRequestUpdater and stopPullRequestUpdater keep their single-updater behavior`. **Check:** file passes.
- [ ] **Step 3: Store services, tests first** in `app-store-workspace-services-test.ts` (harness from 15b; repositories built with `gitHubRepoFixture` from `app/test/helpers/github-repo-builder.ts`; fake fetcher factory, fake coordinator `createUpdater`, fake `liveRefresher` assigned to `appStore['liveRefresher']` recording calls; `appStore['appIsFocused'] = true`; a matching account in `appStore['accounts']`):
  - `starts one background fetcher per visible GitHub repository` (A | B: two fakes started; select C into A's pane: A's stopped, C's started).
  - `the first fetcher starts without skew and later ones with skew`.
  - `starts pull request updaters only for visible repositories while the app is focused` (blur: all stopped; focus: started again).
  - `the live refresher gets visible and background repositories, visible first` (call order `setVisible` then `setBackground`; sets disjoint; hidden tab in background).
  - `missing and cloning repositories are not watched or polled`.
  - `removing a visible repository leaves the refresher and stops its fetcher`.
  - `a badge updates the repository indicator and emits` (`applyRepositoryBadge` on an existing lookup entry: `changedFilesCount` and `aheadBehind` replaced, other fields kept; an equal badge does not emit).
  - `indicator refresh skips visible repositories and the selected one` (keep the existing indicators test passing unchanged).
  - `progress of a visible, not focused repository re-renders` (`updatePushPullFetchProgress` for B while A is focused emits).
  - `getVisibleRepositories lists the panes' repositories in pane order`.
  - `starting the live refresher syncs the panes that were restored before it existed` (A | B selected with `liveRefresher` null; set `appStore['liveRefresherFactory']` to return the recording fake; call `appStore['startLiveRefresher']()`: the fake's first calls are `setVisible([A, B])` then `setBackground([])`).
  **Check:** file fails first, then passes after implementation.
- [ ] **Step 4: Implement** the store changes and `ui/index.tsx`; read `refreshRepositoryCore` and list in the report every git command it runs that writes under the working tree or `.git` other than `index`/`index.lock` (each would retrigger the watcher, Task 14 carry-over e). **Check:** Step 3 file passes; a code search for `currentBackgroundFetcher` in `app/src` finds nothing.
- [ ] **Step 5: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit -- app/test/unit/stores/app-store-indicators-test.ts`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0; no test run hangs after completion (a hang = a leaked watcher or timer; fix before committing).
- [ ] **Step 6: Commit** `feat(workspace): run fetchers, pull request updaters and live refresh for every visible repository` (trailer).

### Task 16a: Workspace UI structure (tab strip, panes, dividers, headers, pane gating)

**Added after the 15a audit (controller, 3 December 2026):** `onOpenInExternalEditor` (`app.tsx` ~3920) and `onViewCommitOnGitHub` (`app.tsx` ~4656) are handed to every pane's `RepositoryView` but resolve the repository from the ACTIVE selection, so an unfocused pane would open or link the focused repository's file. Bind both to the pane's own repository in `renderRepository` and add a test. Two more global values are passed to every pane's `RepositoryView` and must be scoped to the pane (each with a test): `focusCommitMessage={state.focusCommitMessage}` (`app.tsx` ~4515; `goToCommitMessage` flips the global flag and every mounted `CommitMessage` grabs focus, the last pane in DOM order wins): pass `focusCommitMessage && isActivePane`; and `currentTutorialStep={state.currentOnboardingTutorialStep}` (`app.tsx` ~4540; `repository.tsx` acts on it with no repository check, so a non-tutorial pane would show `TutorialPanel`/`TutorialWelcome`): pass `NotApplicable` to panes whose repository is not the tutorial repository. Also record in the audit that Cmd+Enter commits in the first pane whose commit button is enabled (not simply the first mounted pane); the gating fix is unchanged. The Ctrl+Tab row of the audit moved to 16b. The design contract for classes, tokens and states is `docs/pro-max/DESIGN.md` once Task 20 is committed (a design study runs in parallel); until then use the class names in this task and keep styling minimal and token-based so Task 21 can restyle.

**Files:** Create: `app/src/ui/workspace/workspace-view.ts`, `app/src/ui/workspace/pane-resize.ts`, `app/src/ui/workspace/pane-activity.ts`, `app/src/ui/workspace/workspace.tsx`, `app/src/ui/workspace/workspace-tab-strip.tsx`, `app/src/ui/workspace/pane-area.tsx`, `app/src/ui/workspace/pane.tsx`, `app/src/ui/workspace/pane-divider.tsx`, `app/src/ui/workspace/pane-header.tsx`, `app/styles/ui/_workspace.scss`. Modify: `app/src/ui/app.tsx` (`renderToolbar`, `renderRepository`), `app/src/ui/changes/commit-message.tsx`, `app/src/ui/diff/side-by-side-diff.tsx`, `app/styles/_ui.scss` (`@import 'ui/workspace';`). Test: `app/test/unit/workspace/workspace-view-test.ts`, `app/test/unit/workspace/pane-resize-test.ts`, `app/test/unit/ui/pane-activity-test.tsx`, `app/test/unit/ui/workspace-tab-strip-test.tsx`, `app/test/unit/ui/pane-area-test.tsx`, `app/test/unit/ui/pane-header-test.tsx`.

**Interfaces:**
```ts
// workspace-view.ts (pure)
export interface IWorkspaceTabView {
  readonly tabId: TabId; readonly repositoryId: number; readonly title: string   // alias ?? name
  readonly isActive: boolean          // shown in the active pane
  readonly isVisible: boolean         // shown in some pane
  readonly changedFiles: number; readonly ahead: number; readonly behind: number   // 0 when unknown
  readonly isCloning: boolean; readonly isMissing: boolean
  readonly liveMode: LiveRefreshMode | null
}
export function buildTabViews(workspace: IWorkspaceState, repositories: ReadonlyArray<Repository | CloningRepository>,
  lookup: ReadonlyMap<number, ILocalRepositoryState>, liveModes: ReadonlyMap<number, LiveRefreshMode>): ReadonlyArray<IWorkspaceTabView>  // tabs with an unknown repository are skipped
export function shouldShowTabStrip(workspace: IWorkspaceState): boolean   // tabs.length >= 2 (Decision 4)
export function isMultiPane(workspace: IWorkspaceState): boolean         // panes.length >= 2

// pane-resize.ts (pure)
export const KeyboardResizeStepPx = 16
/** Moves divider `dividerIndex` (between pane i and i+1) by deltaPx; only those two change; both stay >= minPx; sum unchanged. */
export function resizeAtDivider(widthsPx: ReadonlyArray<number>, dividerIndex: number, deltaPx: number, minPx: number): ReadonlyArray<number>
/** Fractions for the full pane list: the first widthsPx.length panes share their current total fraction in
 *  proportion to widthsPx; layout-hidden panes keep theirs. */
export function pixelsToFractions(widthsPx: ReadonlyArray<number>, fractions: ReadonlyArray<number>): ReadonlyArray<number>
export function dividerOffsetsPx(widthsPx: ReadonlyArray<number>): ReadonlyArray<number>   // cumulative left edges of panes 1..n-1

// pane-activity.ts
export const PaneClassName = 'workspace-pane'
export const ActivePaneClassName = 'workspace-pane--active'
export const InactivePaneClassName = 'workspace-pane--inactive'
export function isInsideInactivePane(element: Element | null): boolean          // element?.closest(`.${InactivePaneClassName}`) != null
export function queryInActivePane<T extends Element>(selector: string): T | null // `.${ActivePaneClassName} ${selector}`, else document.querySelector(selector)

// components (props)
interface IWorkspaceTabStripProps { readonly tabs: ReadonlyArray<IWorkspaceTabView>; readonly canSplit: boolean
  readonly onActivate: (tabId: TabId) => void; readonly onSplit: (tabId: TabId) => void; readonly onClose: (tabId: TabId) => void }
interface IWorkspaceProps { readonly tabs: ReadonlyArray<IWorkspaceTabView>; readonly showTabStrip: boolean; readonly canSplit: boolean
  readonly dispatcher: Dispatcher; readonly children: React.ReactNode }
interface IPaneAreaProps { readonly workspace: IWorkspaceState; readonly containerWidth: number
  readonly renderPane: (pane: IWorkspacePane, widthPx: number, isActive: boolean) => React.ReactNode
  readonly onResize: (fractions: ReadonlyArray<number>) => void
  readonly onActivePaneHidden: (rightmostVisiblePaneId: PaneId) => void }
// MeasuredPaneArea: IPaneAreaProps minus containerWidth; measures its own div with ResizeObserver. Until the first
// measurement arrives it renders the empty container (no panes) and never calls onActivePaneHidden: a width of 0
// would give one visible pane and refocus pane 1, which applyWorkspace would persist over the restored active pane.
interface IPaneDividerProps { readonly index: number; readonly offsetPx: number; readonly leftFraction: number
  readonly onDrag: (index: number, deltaPx: number) => void; readonly onDragEnd: () => void
  readonly onKeyboardResize: (index: number, deltaPx: number) => void }
// Drag uses the pattern of app/src/ui/resizable/resizable.tsx (mousedown on the divider, then document
// mousemove/mouseup listeners), not pointer capture: jsdom has no setPointerCapture.
interface IPaneProps { readonly paneId: PaneId; readonly repositoryName: string; readonly isActive: boolean; readonly widthPx: number
  readonly header: React.ReactNode; readonly children: React.ReactNode; readonly onFocus: (paneId: PaneId) => void }
interface IPaneHeaderProps { readonly paneId: PaneId; readonly title: string; readonly branchName: string | null
  readonly ahead: number; readonly behind: number; readonly liveMode: LiveRefreshMode | null; readonly isActive: boolean
  readonly canClose: boolean; readonly controls: React.ReactNode | null; readonly onFocus: (paneId: PaneId) => void; readonly onClose: (paneId: PaneId) => void }
```

DOM contract (Phase 4 restyles through these names only; e2e uses them):
- `.workspace` > `.workspace-tab-strip[role=tablist]` > `.workspace-tab[role=tab][data-repository-name][aria-selected]` (`--active`, `--visible`, `--cloning`, `--missing`) with `.workspace-tab__title`, `.workspace-tab__badge` (changed count; hidden at 0), `.workspace-tab__ahead-behind`, `.workspace-tab__close[aria-label="Close <title>"]`.
- `.workspace__body` > `.workspace-pane-area` (position relative, display flex) > `.workspace-pane` + `--active`/`--inactive` `[data-pane-id][data-repository-name]` (inline `width`); `.workspace-pane-divider[role=separator][aria-orientation=vertical][tabindex=0][aria-valuenow=<left pane percent>]` absolutely positioned at `dividerOffsetsPx`, `transform: translateX(-50%)`.
- `.workspace-pane-header` + `--active`/`--inactive` > `.workspace-pane-header__title`, `.workspace-pane-header__controls` (active) or `.workspace-pane-header__summary` (inactive), `.workspace-pane-header__live[data-mode=live|polling]` (title "Live" / "Checking every 10 seconds"), `.workspace-pane-header__close[aria-label="Close pane"]`.
- Tokens in `_workspace.scss` on `:root`, derived only from existing variables: `--workspace-tab-height: var(--tab-bar-height)`, `--workspace-tab-background: var(--tab-bar-background-color)`, `--workspace-tab-hover-background: var(--tab-bar-hover-background-color)`, `--workspace-tab-active-color: var(--tab-bar-active-color)`, `--workspace-tab-radius: var(--border-radius)`, `--workspace-tab-gap: var(--spacing-half)`, `--workspace-tab-min-width: 120px`, `--workspace-tab-max-width: 220px`, `--workspace-badge-background: var(--tab-bar-count-background-color)`, `--workspace-badge-color: var(--tab-bar-count-color)`, `--workspace-divider-color: var(--box-border-color)`, `--workspace-divider-hit-width: 6px`, `--workspace-pane-active-outline: var(--focus-color)`, `--workspace-live-color: var(--color-new)`, `--workspace-polling-color: var(--text-secondary-color)`. No literal colors; no new dark-theme rules needed because every source variable already has a dark value.

App changes:
- Extract the body of `renderRepository()` after the no-repositories check into `private renderSelection(selection: PossibleSelections | null, isActivePane: boolean, paneWidthPx: number | null)`: `ref={this.repositoryViewRef}`, `focusCommitMessage` and `currentTutorialStep` only when `isActivePane`; `key` = `selection.repository.hash`; when `paneWidthPx !== null`, `sidebarWidth={{ ...state.sidebarWidth, max: Math.max(state.sidebarWidth.min, Math.floor(paneWidthPx / 2)) }}`. Called as `renderSelection(this.state.selectedState, true, null)` on the one-pane path: same props as upstream.
- `renderRepository()`: no-repositories view unchanged; body = `isMultiPane(ws) ? <MeasuredPaneArea …/> : this.renderSelection(selectedState, true, null)`; `shouldShowTabStrip(ws) ? <Workspace …>{body}</Workspace> : body`.
- `renderPane` callback: `<Pane …header={<PaneHeader … controls={isActive ? <>{this.renderWorktreeToolbarButton()}{this.renderBranchToolbarButton()}{this.renderPushPullToolbarButton()}</> : null}/>}>{this.renderSelection(workspacePaneSelections.get(pane.id) ?? null, isActive, widthPx)}</Pane>`. `onFocus` -> `dispatcher.focusPane` only when not active. `onClose` -> `dispatcher.closePane`. `onActivePaneHidden` -> `dispatcher.focusPane`.
- `renderToolbar()`: when `isMultiPane(ws)`, only the `sidebar-section` with the repository button; else unchanged.
- Gates: `commit-message.tsx` `canExcecuteCommitShortcut` returns false when `isInsideInactivePane(this.wrapperRef.current)`; `side-by-side-diff.tsx` `onWindowKeyDown` and `showSearch` return when `isInsideInactivePane(this.containerRef.current)`. One-pane path: no pane ancestor, so the gate never fires.

- [ ] **Step 1: Pure tests first.** `workspace-view-test.ts`: `buildTabViews maps tabs in strip order with titles and flags`, `buildTabViews uses the alias when set`, `buildTabViews reads changed files and ahead/behind from the lookup, 0 when absent`, `buildTabViews marks cloning and missing repositories`, `buildTabViews skips tabs of unknown repositories`, `the tab strip shows from two tabs`. `pane-resize-test.ts`: `resizeAtDivider moves only the two neighbours`, `resizeAtDivider clamps both neighbours at the minimum`, `resizeAtDivider keeps the total`, `pixelsToFractions keeps hidden panes' fractions and sums to 1`, `dividerOffsetsPx returns the cumulative edges`. `pane-activity-test.tsx`: `isInsideInactivePane is true only inside an inactive pane`, `queryInActivePane prefers the active pane and falls back to the document`. **Check:** fail, then pass after implementing the three pure modules.
- [ ] **Step 2: Component tests first.** `workspace-tab-strip-test.tsx`: `renders one tab per view with role tab and aria-selected on the active one`, `click activates`, `Cmd+click splits when canSplit`, `Cmd+click activates when canSplit is false`, `the close button closes without activating`, `the badge shows the changed count and is absent at 0`, `arrow keys move focus between tabs and Enter activates`. `pane-area-test.tsx` (render `PaneArea` with `containerWidth`): `renders every pane at 1600px with widths from computePaneLayout`, `renders two of three panes at 1000px`, `calls onActivePaneHidden with the rightmost visible pane when the active pane is hidden`, `renders n-1 dividers at the pane edges`, `ArrowRight on a divider resizes by KeyboardResizeStepPx` (onResize fractions match `pixelsToFractions(resizeAtDivider(...))`), `a mouse drag previews and resizes once on release` (one `onResize` call). Render `MeasuredPaneArea` with a stubbed `ResizeObserver` (assign `globalThis.ResizeObserver` in the test, restore after): `does not render panes or report a hidden active pane before the first measurement`. `pane-header-test.tsx`: `the active header renders the controls`, `an inactive header renders the summary and focuses on click`, `the live indicator shows the mode`, `the close button is absent when canClose is false`. **Check:** fail, then pass.
- [ ] **Step 3: Implement** components, styles and the App changes and gates. **Check:** Step 1-2 files pass; tsc exit 0.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0. (No launch in this task; the visual check is Task 18.)
- [ ] **Step 5: Commit** `feat(workspace): add the tab strip, pane area, pane headers and active-pane keyboard gates` (trailer).

### Task 16b: Interactions (menus, shortcuts, drag, context menu, repository list)

**Files:** Create: `app/src/lib/workspace/workspace-menu-state.ts`, `app/src/ui/workspace/workspace-shortcuts.ts`, `app/src/ui/workspace/workspace-context-menu.ts`, `app/src/ui/workspace/open-mode.ts`. Modify: `app/src/models/menu-ids.ts`, `app/src/main-process/menu/menu-event.ts`, `app/src/main-process/menu/build-default-menu.ts`, `app/src/lib/menu-update.ts`, `app/src/ui/app.tsx`, `app/src/ui/workspace/workspace.tsx`, `app/src/ui/workspace/workspace-tab-strip.tsx`, `app/src/ui/repositories-list/repositories-list.tsx`. Test: `app/test/unit/workspace/workspace-menu-state-test.ts`, `app/test/unit/workspace/workspace-shortcuts-test.ts`, `app/test/unit/workspace/workspace-context-menu-test.ts`, `app/test/unit/workspace/open-mode-test.ts`, `app/test/unit/menu-test.ts`, `app/test/unit/ui/workspace-tab-strip-test.tsx`, `app/test/unit/ui/workspace-drop-test.tsx`.

**Interfaces:**
```ts
// menu ids and events (both unions): 'close-tab' | 'split-tab-right' | 'show-next-tab' | 'show-previous-tab'
// build-default-menu.ts
//   File, after 'new-window':  { label: __DARWIN__ ? 'Close Tab' : 'Close tab', id: 'close-tab', accelerator: 'CmdOrCtrl+W', click: emit('close-tab') }
//   View, new group at the end: 'Split Tab Right' (id 'split-tab-right', 'CmdOrCtrl+\\'), 'Show Next Tab' ('show-next-tab', 'CmdOrCtrl+Shift+]'),
//                               'Show Previous Tab' ('show-previous-tab', 'CmdOrCtrl+Shift+[')
//   Window: { role: 'close', accelerator: 'CmdOrCtrl+Alt+Shift+W' }

// workspace-menu-state.ts
export interface IWorkspaceMenuState { readonly closeTab: boolean; readonly splitTabRight: boolean; readonly showNextTab: boolean; readonly showPreviousTab: boolean }
export function getWorkspaceMenuState(s: IWorkspaceState): IWorkspaceMenuState
// closeTab: always true; splitTabRight: panes < MaxPanes && nextHiddenTabId(s) !== null; next/previous: tabs >= 2
// menu-update.ts: add the 4 ids to allMenuIds; getMenuState merges getWorkspaceMenuBuilder(state.workspace) after getRepositoryMenuBuilder (popups still disable all)

// workspace-shortcuts.ts
export type WorkspaceShortcut = { readonly kind: 'cycle'; readonly direction: 1 | -1 } | { readonly kind: 'tab-index'; readonly digit: number }
export function workspaceShortcutFor(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, tabCount: number): WorkspaceShortcut | null
// Ctrl+Tab (no meta/alt) with tabCount >= 2 -> cycle (shift = -1); Meta+Alt+Digit1..9 (event.code, Alt changes event.key) -> tab-index; else null

// workspace-context-menu.ts
export function buildTabContextMenu(view: IWorkspaceTabView, tabCount: number,
  actions: { readonly openInNewWindow: () => void; readonly close: () => void }): ReadonlyArray<IMenuItem>
// [ 'Open in New Window' (enabled: !isCloning && !isMissing), separator, 'Close Tab' (enabled: tabCount >= 2) ]

// open-mode.ts
export function openModeFromClick(event: { readonly metaKey: boolean } | null | undefined, canSplit: boolean): 'tab' | 'split'

// Workspace / WorkspaceTabStrip additions
export const TabDragMimeType = 'application/x-promax-workspace-tab'
// IWorkspaceTabStripProps += onReorder(tabId, toIndex), onContextMenu(tabId), onDragStateChange(isDragging: boolean)
// Workspace renders `.workspace__split-zone` (absolute, right edge, width 64px) only while a tab is dragged and canSplit; drop -> dispatcher.splitTab
// RepositoriesList props += onOpenInSplit?: (repository: Repository | CloningRepository) => void
```
App: `onMenuEvent` cases: `close-tab` (2+ tabs: `closeTab(activeTabId)`; else `closeWindow()` from `main-process-proxy`), `split-tab-right` (`splitTab(nextHiddenTabId)` when enabled), `show-next-tab` / `show-previous-tab` (`activateTab(cycleTabId(ws, ±1))`). A capture-phase listener `window.addEventListener('keydown', this.onWorkspaceKeyDown, true)` (added in `componentDidMount`, removed in `componentWillUnmount`) applies `workspaceShortcutFor` when no popup and no foldout is open, then calls `preventDefault()` (RepositoryView's Ctrl+Tab handler already returns on `defaultPrevented`). Tab context menu via `showContextualMenu(buildTabContextMenu(...))`; "Open in New Window" calls the existing `openRepositoryInNewWindow`. `renderRepositoryList` passes `onOpenInSplit` -> `dispatcher.openRepositoryInSplit(r)` + `closeFoldout(FoldoutType.Repository)`. `RepositoriesList.onItemClick` receives the `ClickSource`; when `openModeFromClick(source.event, true) === 'split'`, `onOpenInSplit` is set and the row is not a worktree switch, it calls `onOpenInSplit` instead of the selection change.

- [ ] **Step 1: Pure tests first.** `workspace-menu-state-test.ts`: `close tab is always enabled`, `split right is disabled at three panes`, `split right is disabled when every tab is visible`, `next and previous need two tabs`. `workspace-shortcuts-test.ts`: `Ctrl+Tab cycles forward with two tabs`, `Ctrl+Shift+Tab cycles backward`, `Ctrl+Tab with one tab is not a workspace shortcut`, `Cmd+Opt+Digit3 selects tab 3`, `Cmd+3 is left to the View menu`, `Cmd+Opt+Digit0 is not a shortcut`. `workspace-context-menu-test.ts`: `has Open in New Window and Close Tab`, `Open in New Window is disabled for cloning and missing repositories`, `Close Tab is disabled for the only tab`, `actions call the callbacks`. `open-mode-test.ts`: `meta click splits when allowed`, `meta click is a tab at three panes`, `plain click and keyboard without meta are tabs`. `menu-test.ts`: `the File menu has Close Tab on CmdOrCtrl+W`, `the window close item is on CmdOrCtrl+Alt+Shift+W`, `the View menu has Split Tab Right, Show Next Tab and Show Previous Tab`, `each workspace accelerator is used exactly once` (recursive over the built template: `CmdOrCtrl+W`, `CmdOrCtrl+\\`, `CmdOrCtrl+Shift+]`, `CmdOrCtrl+Shift+[`, `CmdOrCtrl+Alt+Shift+W` each occur once; not a global uniqueness test, because the template already repeats `CmdOrCtrl+,` and `CmdOrCtrl+Shift+,` in two places). **Check:** fail, then pass.
- [ ] **Step 2: Component tests first.** `workspace-tab-strip-test.tsx`: `dragging a tab onto another reorders it` (`fireEvent.dragStart` with a `dataTransfer` stub; `drop` on the third tab -> `onReorder(id, 2)`), `right-click opens the context menu for that tab`. `workspace-drop-test.tsx` (render `Workspace`): `the split zone appears while a tab is dragged`, `dropping on the split zone splits the dragged tab`, `the split zone is absent when canSplit is false`. **Check:** fail, then pass.
- [ ] **Step 3: Implement** menu items, menu state, App handlers and listener, drag and context menu, repository list split. **Check:** Steps 1-2 pass; tsc exit 0.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 5: Commit** `feat(workspace): add tab menus, shortcuts, drag to split and the tab context menu` (trailer).

### Task 17: Popups, foldouts and title follow the right pane

**Added after the 15a audit (controller, 3 December 2026):** the `StartPullRequest` popup (`app.tsx` ~2976-3032 via `getPullRequestState`) carries its `repository` but takes its pull-request state from the focused selection: render it from `popup.repository` like the other popups of this task, with a test. Also scope the undo-commit focus lookup: `changeRepositorySectionReadCore` (`app-store.ts` ~4342, reached only from undo commit ~8355) calls `getElementById('repository-sidebar')` and `forceButtonFocus`, which hits the first pane in the DOM; scope it to the pane of the repository that was undone. Recorded for Phase 5, not Phase 2: the extra duplicate DOM ids (`#changes-tab`, `#history-tab`, `#compare-tab` as `aria-labelledby` targets, `StashDiffViewerId` `aria-controls`, `#commit-list`, `#expandable-commit-summary`, `#undo-commit`, `#continue-rebase`; accessibility only), `_createPushProtectionBypass` and `openBypassPushProtection`/`bypassPushProtection` use the selection at click time (the popup carries no repository), and `NotificationsStore` follows the focused repository only (product decision).

**Files:** Create: `app/src/ui/workspace/window-title.ts`, `app/src/ui/workspace/pane-foldouts.ts`. Modify: `app/src/ui/app.tsx`, `app/src/models/popup.ts` (UnreachableCommits gets `repository: Repository`), `app/src/ui/dispatcher/dispatcher.ts` (`showUnreachableCommits(repository: Repository, selectedTab: UnreachableCommitsTab)`), `app/src/ui/history/selected-commits.tsx` (pass its repository), `app/src/ui/diff/side-by-side-diff-row.tsx`, `app/src/ui/workspace/pane-activity.ts`. Test: `app/test/unit/workspace/window-title-test.ts`, `app/test/unit/workspace/pane-foldouts-test.ts`, `app/test/unit/ui/pane-activity-test.tsx`, `app/test/unit/ui/workspace-tab-strip-test.tsx`.

**Interfaces:**
```ts
// window-title.ts
export function windowTitleFor(repository: Repository | CloningRepository | null | undefined): string
// `${alias ?? name} - GitHub Desktop Pro Max`, or 'GitHub Desktop Pro Max'; App.getWindowTitle delegates to it

// pane-foldouts.ts
export const PaneHeaderFoldouts: ReadonlyArray<FoldoutType>   // [FoldoutType.Branch, FoldoutType.PushPull, FoldoutType.Worktree]
export function foldoutToCloseOnPaneChange(previousActivePaneId: PaneId | null, activePaneId: PaneId | null,
  currentFoldout: FoldoutType | null): FoldoutType | null   // the open header foldout when the active pane changed, else null

// pane-activity.ts
/** Looks up an id inside the pane that contains `from` (or the document when there is none). */
export function getElementByIdInPane(from: Element | null, id: string): HTMLElement | null
```
App changes: `popupContent` cases `MultiCommitOperation`, `UnreachableCommits`, `AddWorktree` read `this.props.repositoryStateManager.get(popup.repository)` instead of `this.state.selectedState` (a missing-state guard returns null as now); `componentDidUpdate` closes `foldoutToCloseOnPaneChange(prevState.workspace.activePaneId, this.state.workspace.activePaneId, this.state.currentFoldout?.type ?? null)`; `onPopupDismissed` uses `queryInActivePane('#repository-sidebar button.commit-button')`. `side-by-side-diff-row.tsx` whitespace hint uses `getElementByIdInPane(<row root element>, elementID)` (add a root ref to the row if it has none).

- [ ] **Step 1: Tests first.** `window-title-test.ts`: `title shows the alias when set`, `title shows the name of a cloning repository`, `title without a repository is the product name`. `pane-foldouts-test.ts`: `closes the branch foldout when the active pane changes`, `keeps the repository foldout open`, `does nothing when the active pane is unchanged`. `pane-activity-test.tsx`: `getElementByIdInPane finds the id in its own pane when two panes repeat it`. `workspace-tab-strip-test.tsx`: `badges update when the views change` (rerender with a new count). **Check:** fail, then pass.
- [ ] **Step 2: Implement** the modules and the App, popup, dispatcher, selected-commits and diff-row changes. **Check:** Step 1 passes; tsc exit 0; the three popup cases in `app.tsx` no longer read `selectedState` (code search).
- [ ] **Step 3: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 4: Update `docs/pro-max/SELECTION-AUDIT.md`**: mark the rows fixed in 15b-17 with their commit, and list the remaining duplicate ids as Phase 5 items. **Check:** no row without a Task or "none".
- [ ] **Step 5: Commit** `feat(workspace): anchor popups, foldouts and the window title to the right pane` (trailer).

### Task 18: Phase 2 end-to-end tests

**Files:** Create: `app/test/e2e/workspace.e2e.ts`, `app/test/e2e/workspace-helpers.ts`. Modify: `app/test/e2e/e2e-fixtures.ts` (exported launcher; the existing fixture behaves the same), `docs/pro-max/PROGRESS.md` (acceptance record).

**Interfaces:**
```ts
// e2e-fixtures.ts
function getE2ELaunchOptions(userDataDir: string, cliOpen: string | undefined)   // was argument-less; fixture passes (userDataDir, smokeRepoPath)
function getE2EEnv(): NodeJS.ProcessEnv                                            // the env block now inline in the fixture
export async function launchIsolatedApp(options: { readonly userDataDir: string; readonly cliOpen?: string; readonly freshUserData: boolean }):
  Promise<{ readonly app: ElectronApplication; readonly window: Page }>
// freshUserData: rm + mkdir userDataDir and the fake home; always assertSeparateDirectories(userDataDir, importSourceDir);
// always passes --user-data-dir (PROMAX_ISOLATED=1 requires it); firstWindow(); dismissMoveToApplicationsDialog

// workspace-helpers.ts
export const WorkspaceUserDataDir: string             // os.tmpdir()/github-desktop-pw-e2e-workspace (not the fixture's dir)
export function createTempRepository(root: string, name: string): string   // git init -b main + one commit; env GIT_CONFIG_GLOBAL=/dev/null, GIT_CONFIG_NOSYSTEM=1, -c user.name/-c user.email
export function commitCount(repositoryPath: string): number
export async function completeWelcomeFlow(page: Page): Promise<void>       // selectors copied from app-launch.e2e.ts (a.skip-button, name/email placeholders, Finish)
export async function addLocalRepository(page: Page, path: string): Promise<void>   // emit 'add-local-repository'; dialog#add-existing-repository; input[placeholder="repository path"]; Add repository
export async function emitMenuEvent(page: Page, name: string): Promise<void>        // page.evaluate: require('electron').ipcRenderer.emit('menu-event', {}, name)
export async function ensureContainerWidth(app: ElectronApplication, page: Page, minCssPx: number): Promise<void>
// setSize(1600, 1000); if innerWidth < minCssPx: webContents.setZoomFactor(floor(innerWidth / minCssPx * 100) / 100); then assert innerWidth >= 1440
export function paneFor(page: Page, name: string): Locator                 // .workspace-pane[data-repository-name="<name>"]
export function tabFor(page: Page, name: string): Locator                  // .workspace-tab[data-repository-name="<name>"]
export async function savedWorkspace(page: Page): Promise<unknown>         // JSON.parse(localStorage.getItem('promax.workspace.0'))
```

Scenarios (one `test.describe.serial`, `test` from `@playwright/test`, repositories `repo-a`..`repo-d` under a fresh temp root, `beforeAll` launches with `freshUserData: true` and no `cliOpen`):
1. `opens three repositories in three panes`: welcome flow; add repo-a, repo-b, repo-c (each becomes the active tab); `ensureContainerWidth(1500)`; `emitMenuEvent('split-tab-right')` twice. Expect 3 `.workspace-pane`, names {repo-a, repo-b, repo-c}, exactly one `.workspace-pane--active`.
2. `shows terminal edits in the right pane within 1.5 s`: for each repository, `writeFileSync(<repo>/edit-<name>.txt)`, then `expect(paneFor(name).getByText('edit-<name>.txt')).toBeVisible({ timeout: 1500 })` and the other two panes do not show it.
3. `a commit in pane B leaves A and C untouched`: first fill the summary inputs of repo-a and repo-c (inside `paneFor(...)`, selector copied from app-launch.e2e.ts) with `not-a` / `not-c`, so that a stray Cmd+Enter in those panes WOULD commit; then click into repo-b's summary, fill it, press `Meta+Enter`. Expect `commitCount(repo-b)` +1, `commitCount(repo-a)` and `commitCount(repo-c)` unchanged, their edit files still listed. This is the only end-to-end proof of the 16a Cmd+Enter gate (R1).
4. `opening an open repository focuses it instead of adding a tab`: `emitMenuEvent('choose-repository')`, type repo-a in the filter, Enter. Expect `tabFor('repo-a')` count 1 and `paneFor('repo-a')` has class `workspace-pane--active`. Repeat with Cmd+click on the row: same counts.
5. `a background tab badge updates within 70 s` (`test.setTimeout(150_000)`): click repo-a's pane header; add repo-d (replaces repo-a in that pane; repo-a becomes a background tab); read `tabFor('repo-a') .workspace-tab__badge` text n; write a second file in repo-a; `expect(badge).toHaveText(String(n + 1), { timeout: 70_000 })`.
6. `relaunch restores tabs, panes and widths`: focus a divider, press ArrowRight 5 times; `const before = await savedWorkspace(page)`; close the app; relaunch with `freshUserData: false`; `ensureContainerWidth(1500)`. Expect `savedWorkspace` deep-equals `before` (tabs, panes, activePaneId, widths) and the pane names in DOM order match `before`.
7. `a deleted repository folder shows the missing-repository view` (`test.setTimeout(120_000)`): `rmSync(repo-c, { recursive: true })`; `expect(paneFor('repo-c').locator('#missing-repository-view')).toBeVisible({ timeout: 70_000 })`; other panes still render `.workspace-pane-header__title`.

- [ ] **Step 1: Launcher refactor.** Change `e2e-fixtures.ts` as specified. **Check:** `npx tsc --noEmit -p tsconfig.json` exit 0 (the root `tsconfig.json` includes `app/**/*.ts`, so it type-checks `app/test/e2e`).
- [ ] **Step 2: Helpers and spec** as specified. **Check:** `npm run lint:src` exit 0.
- [ ] **Step 3: Build** outside the wrapper: `npm run test:e2e:build:unpackaged`. **Check:** exit 0 (the e2e fixture itself fails with "E2E app not found" if `out/main.js` is missing; do not open `out/`).
- [ ] **Step 4: Run** `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/workspace.e2e.ts`, then `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/app-launch.e2e.ts`. **Check:** both report all tests passed; a failure in scenario 2 or 5 is investigated (timing log in the report), not retried blindly. Scenario 1 also logs the time from a pane-header click to `.workspace-pane--active` moving (R3).
- [ ] **Step 5: Full checks.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 6: Record** the acceptance results (per scenario: pass, measured time for 2 and 5, the pane focus time) in `docs/pro-max/PROGRESS.md`. **Check:** entry present.
- [ ] **Step 7: Commit** `test(workspace): add the Phase 2 end-to-end scenarios` (trailer). Tag `promax-p2` and push when the controller confirms the phase gate (as TASKS.md Task 18 states).

---

## Phase 3: Multiple windows

### Task 19: Windows and workspaces

Plus's window code is already merged (`windows` map in `main.ts`, IPC `open-repository-in-new-window`). Confirm each window has its own workspace state and restore key (`promax.workspace.<windowId>`); add "Move to new window" to the tab context menu and drag-out-of-strip; the repository leaves the source window's tabs; check what Plus syncs across windows (accounts, preferences) and add the repository list if missing. E2E: repository open in two windows; move a tab both ways; accounts and repository list consistent. Tag `promax-p3`.

---

## Phase 4: Design pass on the new surfaces

### Task 20: Design study and spec

Study Fork and Arc / Safari (websites and screenshots; use the `brand-design-dna`, `apple-design` and `emil-design-eng` skills as guides). Write `docs/pro-max/DESIGN.md`: tokens (tab height, radius, density, spacing, motion durations and easing), tab bar, pane header, badges, drag and drop, dark and light themes, reduced motion.

### Task 21: Implement and capture

Implement the design in `_workspace.scss` and the workspace components; capture Playwright screenshots (light and dark) of the tab bar, 1/2/3-pane layouts and drag states into `docs/pro-max/screenshots/`. Mark in `PROGRESS.md` that the owner's review is pending.

---

## Phase 5: Hardening and install

### Task 22: E2E, performance and large-repository fallback
Complete e2e coverage of Phase 2-3 acceptance; open 10 repositories and record idle CPU and open file handles (`lsof`) in `PROGRESS.md`; test a repository with 100k files to confirm the polling fallback.

### Task 23: Production build and install
Run `npm run preflight`, then the production build (ad-hoc signed, macOS only); install `/Applications/GitHub Desktop Pro Max.app`; run beside the original; run `verify-coexistence.sh` against the packaged app. Never modify the original.

### Task 24: Docs and sync proof
`docs/pro-max/SYNC.md` (how to merge `upstream` and `plus`), README "How to use"; a dry-run `git merge --no-commit upstream/development` and `plus/main` recorded in `PROGRESS.md`.

### Task 25: Final review and PR
Whole-branch review (code review skill, three independent reviewers), fix findings, push, open a draft PR into the default branch; list owner actions in `PROGRESS.md`.

---

## Parallel track: Website (Tasks S1-S3)

A one-page demo site on GitHub Pages, requested after the plan was approved and decided in a grill round on 2026-12-02. It runs in its own git worktree (`../github-desktop-pro-max-site`, orphan branch `gh-pages`, no history shared with the trunk) so it never shares an index with trunk work: one trunk implementer and one site implementer may run at the same time, never two of either. The site implementer never pushes and never changes repository settings; the controller reviews, scans for secrets and identity leaks, pushes `gh-pages` and enables Pages (`gh api`). URL: `https://shakobatiashvili.github.io/github-desktop-pro-max/`.

**Site constraints (every site task):**
- Plain HTML, CSS and JS in the branch root. No build step, no package manager, no framework, no CDN, no web fonts from a third party (system font stack, or self-hosted woff2), no analytics, no cookies, no third-party requests at all.
- Light and dark via `prefers-color-scheme` plus a manual toggle (remembered in `localStorage`, wrapped in try/catch); `prefers-reduced-motion` respected; keyboard-accessible and screen-reader-sensible (landmarks, one `h1`, visible focus, contrast AA); phone width with a 16px side gutter and no horizontal scroll at 320px; total weight under 400 KB.
- Honest: says it is an unofficial personal fork, not affiliated with or endorsed by GitHub; no GitHub or Desktop Plus logos, names used only factually (credits, "based on"); credits the upstream MIT licences (GitHub Desktop, Desktop Plus); uses the project's own icon (`docs/pro-max/ICON.svg`); no claim that a feature works unless `docs/pro-max/PROGRESS.md` says it was verified; the demo is labelled "Illustrative mock, not a screenshot".
- No email address, no OAuth id or secret, no home-directory paths anywhere. Nothing is copied from desktop-plus.org (text, images, CSS): its structure and techniques are studied, the look and the copy are original.
- Section order mirrors the studied site (nav, hero, feature grid, demo, download, FAQ, footer); the exact list comes from the study at `.superpowers/sdd/TASKS/` scratchpad `desktop-plus-site-study.md` and the design brief.
- Download section = "build from source" steps (matching the README) and a link to the repository. No binary is offered: a built app inlines the owner's OAuth secret and is only ad-hoc signed; macOS Apple Silicon only.

### Task S1: Design brief and the page (opus)

**Files:** in the `gh-pages` worktree: `index.html`, `assets/site.css`, `assets/site.js`, `assets/icon.svg`, `assets/favicon.svg`, `assets/og.png` (1200x630), `404.html`, `robots.txt`, `.nojekyll`. The design brief goes to `.superpowers/sdd/TASKS/site-design-brief.md` (not on the branch).

- [ ] **Step 1: Design pass first.** Read the study of desktop-plus.org; open the references (Fork's site, Arc's site, Safari's tab UI, plus anything the study recommends) with Playwright screenshots and extract palette, type scale, spacing, radii, shadows and motion; write the brief (tokens in both themes, section list with the content of each, demo spec). The owner has called a first-pass UI "too dry": the page needs a deliberate visual system (accent colour from the app icon, hierarchy, depth, motion) from the first version. Use the `frontend-design`, `ui-pattern-playbook` and `emil-design-eng` skills as guides.
- [ ] **Step 2: Build the page** from the brief. Hero (headline about several repositories in one window, one subline, two calls to action, status chip "In development - unofficial fork"), feature grid (tabs; 1-3 resizable split panes; multiple windows; live refresh of visible panes, background polling; Desktop Plus features included; runs beside GitHub Desktop with its own identity, URL schemes and keychain names; one-time repository import; no telemetry, no auto-update), the interactive demo, a roadmap strip with the five phases and their state taken from `docs/pro-max/PROGRESS.md`, "Build from source", FAQ (unofficial? alongside GitHub Desktop? why no download? platforms? licence), footer (licences and trademark disclaimer, repository link).
- [ ] **Step 3: The demo.** An original mock window in HTML/CSS/JS: tab strip with four invented repositories (generic names), badges (changes count, a live dot on watched panes, a polling indicator on background tabs), 1-3 panes, a "Split right" control and Cmd/Ctrl+click to split, draggable splitters with a minimum pane width and arrow-key resizing (`role="separator"`, `aria-valuenow`), a changes list and a diff per pane, tab focus with arrow keys (`role="tablist"`). No-JS fallback: a static two-pane layout. Reduced motion: no animation.
- [ ] **Step 4: Verify** by serving the branch locally (`python3 -m http.server`) and taking Playwright screenshots at 390px and 1280px in light and dark; zero console errors; zero requests to any host other than localhost; no horizontal scroll at 320px; keyboard walk-through of the demo; Lighthouse performance, accessibility, best-practices and SEO at 95 or better where a tool is available (record the scores or say it was not run). Commit on `gh-pages` (`feat: one-page site with an interactive demo`), trailer as everywhere. Do not push.

### Task S2: Publish and verify (controller)

After the review is clean: run the secret and identity scan over the branch (no `.env*`, no OAuth ids, no email, no home paths), push `gh-pages` to `origin`, enable Pages for the branch (`gh api` on the owner's own repository, as requested), fetch the live URL and check that it serves, HTTPS is enforced, and the page matches the local screenshots. Add the site link to the README on the trunk.

### Task S3: Refresh after the app exists (after Tasks 21 and 23)

Replace the mock's "illustrative" role with real light and dark screenshots from `docs/pro-max/screenshots/` where they exist (keep the interactive mock as a secondary demo), update the roadmap strip and the feature claims to match `PROGRESS.md`, and re-run Task S1 Step 4 and Task S2's checks. Owner's visual review is pending.
