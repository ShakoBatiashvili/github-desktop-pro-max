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

**Added after the 15a audit (controller, 3 December 2026; see `docs/pro-max/SELECTION-AUDIT.md`):** (1) BUG to fix here: `refreshRepositoryCore` calls `updateCurrentTutorialStep(repository)` for ANY refreshed repository and overwrites the global onboarding-tutorial step once unfocused panes are refreshed; guard it with `isSelectedRepository(repository)` and add a test. (2) Task 14 carry-overs: call `setVisible` BEFORE `setBackground` when a tab moves from background to a pane (or always pass every tab repository to `setBackground`, visible wins); `refreshFull` and `readBadge` must always settle (a hung `refreshFull` disables live refresh for that repository); the store must not call `setVisible`/`setBackground` synchronously from inside a refresher callback. (3) `onPullRequestChanged` needs no change (audit). (4) `currentMergeTreePromise` (`app-store.ts` ~884, 2314-2335) is a single in-flight promise shared by all repositories: `updateCompareToBranch` sets `mergeStatus: Loading` for its repository and then returns the other repository's promise, leaving its `mergeStatus` Loading forever. `refreshRepositoryCore` reaches it through `_initializeCompare`, and the window-focus refresh of every visible pane makes two Compare-mode panes hit it. Key the promise by repository id and add a test with two repositories. `currentCommitFilterPromise` (~885, 2720-2755) has the same shape but only serializes: note it, fix only if the test shows a problem. (5) Upstream race found in 15b, made likelier by refreshing many repositories: `updateStashEntryCountMetric` can reach a `fatalError` when a repository is removed while its refresh is in flight; guard it (return when the repository is gone from the state cache) with a test. (6) 15b made the branch-protection rulesets cache per account and dropped it only on sign-out, so an edited ruleset is not re-fetched until sign-out or restart; consider a short TTL (about 10 minutes) here if it is cheap, otherwise leave it in the ledger.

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
private backgroundFetchLaunchDone = false          // set after the launch selection in loadInitialState; fetcher.start(!backgroundFetchLaunchDone) (upstream: !previouslySelectedRepository: the launch is skewed, later selections fetch at once; controller ruling after the 15c review)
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
  - `fetchers started during the launch are skewed and later ones start immediately` (restored A|B|C all skewed; a later split immediate; a launch with no GitHub repository still ends the launch).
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

**Added after the 15a audit (controller, 3 December 2026):** `onOpenInExternalEditor` (`app.tsx` ~3920) and `onViewCommitOnGitHub` (`app.tsx` ~4656) are handed to every pane's `RepositoryView` but resolve the repository from the ACTIVE selection, so an unfocused pane would open or link the focused repository's file. Bind both to the pane's own repository in `renderRepository` and add a test. Two more global values are passed to every pane's `RepositoryView` and must be scoped to the pane (each with a test): `focusCommitMessage={state.focusCommitMessage}` (`app.tsx` ~4515; `goToCommitMessage` flips the global flag and every mounted `CommitMessage` grabs focus, the last pane in DOM order wins): pass `focusCommitMessage && isActivePane`; and `currentTutorialStep={state.currentOnboardingTutorialStep}` (`app.tsx` ~4540; `repository.tsx` acts on it with no repository check, so a non-tutorial pane would show `TutorialPanel`/`TutorialWelcome`): pass `NotApplicable` to panes whose repository is not the tutorial repository. Also record in the audit that Cmd+Enter commits in the first pane whose commit button is enabled (not simply the first mounted pane); the gating fix is unchanged. The Ctrl+Tab row of the audit moved to 16b. The design contract for classes, tokens and states is `docs/pro-max/design/DESIGN.md` (written; Task 20). Its section 10.4 changes are folded into this task below, each marked `DESIGN 10.4 item N`, and they override any older wording here. Keep styling minimal and token-based so Task 21 can restyle.

**Files:** Create: `app/src/ui/workspace/workspace-view.ts`, `app/src/ui/workspace/pane-resize.ts`, `app/src/ui/workspace/pane-activity.ts`, `app/src/ui/workspace/workspace.tsx`, `app/src/ui/workspace/workspace-tab-strip.tsx`, `app/src/ui/workspace/pane-area.tsx`, `app/src/ui/workspace/pane.tsx`, `app/src/ui/workspace/pane-divider.tsx`, `app/src/ui/workspace/pane-header.tsx`, `app/styles/ui/_workspace.scss`. Modify: `app/src/ui/app.tsx` (`renderToolbar`, `renderRepository`), `app/src/ui/changes/commit-message.tsx`, `app/src/ui/diff/side-by-side-diff.tsx`, `app/styles/_ui.scss` (`@import 'ui/workspace';`), `app/src/lib/workspace/pane-layout.ts` (`PaneHeaderCompactWidthPx`), `app/src/ui/toolbar/push-pull-button.tsx` (tooltips and foldout width; DESIGN 10.4 item 19). Test: `app/test/unit/workspace/workspace-view-test.ts`, `app/test/unit/workspace/pane-resize-test.ts`, `app/test/unit/ui/pane-activity-test.tsx`, `app/test/unit/ui/workspace-tab-strip-test.tsx`, `app/test/unit/ui/pane-area-test.tsx`, `app/test/unit/ui/pane-header-test.tsx`, `app/test/unit/ui/push-pull-button-test.tsx` (new).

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
  readonly onActivePaneHidden: (rightmostVisiblePaneId: PaneId) => void
  readonly onDividerContextMenu: (index: number, widthsPx: ReadonlyArray<number>) => void }   // 16b builds the menu (DESIGN 10.4 item 13)
// MeasuredPaneArea: IPaneAreaProps minus containerWidth; measures its own div with ResizeObserver. Until the first
// measurement arrives it renders the empty container (no panes) and never calls onActivePaneHidden: a width of 0
// would give one visible pane and refocus pane 1, which applyWorkspace would persist over the restored active pane.
interface IPaneDividerProps { readonly index: number; readonly offsetPx: number
  readonly leftFraction: number        // left px / (left px + right px) of the two panes next to this divider, NOT of the window (DESIGN 9.5, 10.4 item 4)
  readonly onDrag: (index: number, deltaPx: number) => void; readonly onDragEnd: () => void
  readonly onKeyboardResize: (index: number, deltaPx: number) => void
  readonly onContextMenu: (index: number) => void }                // 10.4 item 13
// Drag uses the pattern of app/src/ui/resizable/resizable.tsx (mousedown on the divider, then document
// mousemove/mouseup listeners), not pointer capture: jsdom has no setPointerCapture.
interface IPaneProps { readonly paneId: PaneId; readonly repositoryName: string; readonly isActive: boolean; readonly widthPx: number
  readonly header: React.ReactNode; readonly children: React.ReactNode; readonly onFocus: (paneId: PaneId) => void }
interface IPaneHeaderProps { readonly paneId: PaneId; readonly title: string; readonly branchName: string | null
  readonly ahead: number; readonly behind: number; readonly liveMode: LiveRefreshMode | null; readonly isActive: boolean
  readonly canClose: boolean; readonly controls: React.ReactNode | null; readonly onFocus: (paneId: PaneId) => void; readonly onClose: (paneId: PaneId) => void
  readonly changedFiles: number        // for `.workspace-pane-header__badge` (10.4 item 8)
  readonly isMissing: boolean; readonly isCloning: boolean   // an active header of such a repository shows the summary instead of `controls` (10.4 item 8)
  readonly isCompact: boolean }        // widthPx < PaneHeaderCompactWidthPx (10.4 item 7)
// pane-layout.ts (beside MinPaneWidth): export const PaneHeaderCompactWidthPx = 704   // not 600: with per-control flex and the glyph, 600px leaves the branch button 4px of text (DESIGN 4.2)
```

DOM contract (Phase 4 restyles through these names only; e2e uses them):
- `.workspace` > `.workspace-tab-strip` (no role) > `.workspace-tab-strip__tabs[role=tablist][aria-label="Open repositories"][aria-orientation=horizontal]` > `.workspace-tab[role=tab][data-repository-name][aria-selected]` (`--active`, `--visible`, `--cloning`, `--missing`) with `.workspace-tab__title`, `.workspace-tab__badge` (changed count; hidden at 0), `.workspace-tab__ahead-behind`, `.workspace-tab__close[aria-label="Close <title>"]` (`aria-hidden="true"`, `tabindex="-1"`: tests find it by class or `aria-label`, never by role; 10.4 item 5). The tablist role moved here from `.workspace-tab-strip`; an overflow button, when there is one, is a sibling of the tablist, not a child (DESIGN 9.1, 10.4 item 2). The divider class is `.workspace-pane-divider`; `.workspace-divider` is never defined or shipped (10.4 item 1).
- `.workspace__body` > `.workspace-pane-area` (position relative, display flex) > `.workspace-pane` + `--active`/`--inactive` `[data-pane-id][data-repository-name]` (inline `width`; the pane's body is a new `.workspace-pane__body` container inside `.workspace-pane`, 10.4 item 8); `.workspace-pane-divider[role=separator][aria-orientation=vertical][tabindex=0][aria-valuenow=<round(100 x left px / (left px + right px))>]` (the left pane's share of the two panes next to the divider, not a window percentage; DESIGN 9.5, 10.4 item 4) absolutely positioned at `dividerOffsetsPx`, `transform: translateX(-50%)`.
- `.workspace-pane-header` + `--active`/`--inactive` (+ `--compact` when `isCompact`) > `.workspace-pane-header__glyph` (new empty `aria-hidden="true"` container; the icon source is a Task 21 view-model addition, DESIGN 10.3), `.workspace-pane-header__title`, `.workspace-pane-header__controls` (active) or `.workspace-pane-header__summary` (inactive, and active when `isMissing` or `isCloning`), `.workspace-pane-header__badge` (new; `role="img"`, `aria-label="<n> changed file"` / `files`; absent at 0), `.workspace-pane-header__live[data-mode=live|polling]` (title "Live" / "Checking every 10 seconds"), `.workspace-pane-header__close[aria-label="Close pane"]`.
- Tokens in `_workspace.scss`, derived only from existing variables (DESIGN 10.4 item 3). Geometry on `:root`: `--workspace-tab-height: var(--tab-bar-height)`, `--workspace-tab-radius: var(--border-radius)`, `--workspace-tab-gap: var(--spacing-half)`, `--workspace-tab-min-width: 120px`, `--workspace-tab-max-width: 220px`, `--workspace-divider-hit-width: 6px`. Every colour token on `body`, NOT `:root` (a `var()` resolves where it is declared, so on `:root` these would stay light in the dark theme; DESIGN 2): `--workspace-badge-background: var(--tab-bar-count-background-color)`, `--workspace-badge-color: var(--tab-bar-count-color)`, `--workspace-live-color: var(--color-new)`, `--workspace-polling-color: var(--text-secondary-color)`, and the replacements, with the light expressions of DESIGN 2.2: `--workspace-accent` (replaces `--workspace-pane-active-outline`), `--workspace-hover-overlay` (replaces `--workspace-tab-hover-background`), `--workspace-border-color` (replaces `--workspace-divider-color`), `--workspace-chrome-background` (a background tab has no fill of its own and shows it; replaces `--workspace-tab-background`). `--workspace-tab-active-color` is retired outright (the active tab is shown by surface, ring and shadow). A rule of this task that read a retired token reads its replacement. No literal colors. No dark-theme rules in this task: the forwarding tokens are right in dark because they are declared on `body`, and the dark overrides of DESIGN 2.10 and the re-valued geometry of Appendix B (28px, 8px radius, 4px gap, 8px hit width) are Task 21's.

App changes:
- Extract the body of `renderRepository()` after the no-repositories check into `private renderSelection(selection: PossibleSelections | null, isActivePane: boolean, paneWidthPx: number | null)`: `ref={this.repositoryViewRef}`, `focusCommitMessage` and `currentTutorialStep` only when `isActivePane`; `key` = `selection.repository.hash`; when `paneWidthPx !== null`, `sidebarWidth={{ ...state.sidebarWidth, max: Math.max(state.sidebarWidth.min, Math.floor(paneWidthPx / 2)) }}`. Called as `renderSelection(this.state.selectedState, true, null)` on the one-pane path: same props as upstream.
- `renderRepository()`: no-repositories view unchanged; body = `isMultiPane(ws) ? <MeasuredPaneArea …/> : this.renderSelection(selectedState, true, null)`; `shouldShowTabStrip(ws) ? <Workspace …>{body}</Workspace> : body`.
- `renderPane` callback: `<Pane …header={<PaneHeader … controls={isActive ? <>{this.renderWorktreeToolbarButton()}{this.renderBranchToolbarButton()}{this.renderPushPullToolbarButton()}</> : null}/>}>{this.renderSelection(workspacePaneSelections.get(pane.id) ?? null, isActive, widthPx)}</Pane>`. `onFocus` -> `dispatcher.focusPane` only when not active. `onClose` -> `dispatcher.closePane`. `onActivePaneHidden` -> `dispatcher.focusPane`. `PaneHeader` also gets `isCompact={widthPx < PaneHeaderCompactWidthPx}`, and `isMissing`, `isCloning` and `changedFiles` from the pane's tab view (10.4 items 7 and 8). `PaneArea` gets `onDividerContextMenu` (16b builds the menu).
- `renderToolbar()`: when `isMultiPane(ws)`, only the `sidebar-section` with the repository button; else unchanged.
- Gates: `commit-message.tsx` `canExcecuteCommitShortcut` returns false when `isInsideInactivePane(this.wrapperRef.current)`; `side-by-side-diff.tsx` `onWindowKeyDown` and `showSearch` return when `isInsideInactivePane(this.containerRef.current)`. One-pane path: no pane ancestor, so the gate never fires.
- Header buttons (DESIGN 10.4 item 19, `push-pull-button.tsx`): (a) **NEW** `export const PushPullFoldoutMinWidth = 230`, and `defaultDropdownProps()` (~276) gains `foldoutStyleOverrides: { minWidth: PushPullFoldoutMinWidth }` (a MultiOption foldout is as wide as its button, 94-160px in a header; 230 is upstream's default width; it also applies in the one-pane toolbar). (b) Every main button passes `tooltip`: `<title> · Last fetched <relative time>` (`getRelativeTimeInfoFromDate(lastFetched).relativeText`, `relative-time.tsx`) or `<title> · Never fetched`, and `undefined` while the foldout is open (the `isOpen ? undefined : ...` pattern of the other two dropdowns); example `Pull origin · Last fetched 2 minutes ago`. The buttons: the `fetchButton` `ToolbarButton` (~676) and the pull, push, force-push and publish-branch `ToolbarDropdown`s (~631, ~710, ~735, ~758). No `ariaLabel` is added to a main button (`ToolbarDropdown` forwards it only to the MultiOption arrow, `dropdown.tsx` ~299; on a `ToolbarButton` it would replace the content name and drop 'Last fetched' and the ahead/behind text). `worktree-dropdown.tsx` needs no change: it already passes `Current worktree is <name>` (~189) and keeps its accessible name through its visually hidden title and description. `dropdown.tsx` is not changed by this item (the clamp is Task 17's; the accessible-name comparison, checklist 64, is Task 18's).

- [ ] **Step 1: Pure tests first.** `workspace-view-test.ts`: `buildTabViews maps tabs in strip order with titles and flags`, `buildTabViews uses the alias when set`, `buildTabViews reads changed files and ahead/behind from the lookup, 0 when absent`, `buildTabViews marks cloning and missing repositories`, `buildTabViews skips tabs of unknown repositories`, `the tab strip shows from two tabs`. `pane-resize-test.ts`: `resizeAtDivider moves only the two neighbours`, `resizeAtDivider clamps both neighbours at the minimum`, `resizeAtDivider keeps the total`, `pixelsToFractions keeps hidden panes' fractions and sums to 1`, `dividerOffsetsPx returns the cumulative edges`. `pane-activity-test.tsx`: `isInsideInactivePane is true only inside an inactive pane`, `queryInActivePane prefers the active pane and falls back to the document`. **Check:** fail, then pass after implementing the three pure modules.
- [ ] **Step 2: Component tests first.** `workspace-tab-strip-test.tsx`: `renders one tab per view with role tab and aria-selected on the active one` (also: `role="tablist"` is on `.workspace-tab-strip__tabs` and the strip itself has no role), `click activates`, `Cmd+click splits when canSplit`, `Cmd+click activates when canSplit is false`, `the close button closes without activating` (the close button is `aria-hidden`: query it by class or `aria-label`, not role; a pointer close is delayed by 120ms, so advance fake timers by 120ms before asserting `onClose`; DESIGN 10.4 items 5 and 6), `the badge shows the changed count and is absent at 0`, `arrow keys move focus between tabs and Enter activates`. `pane-area-test.tsx` (render `PaneArea` with `containerWidth`): `renders every pane at 1600px with widths from computePaneLayout`, `renders two of three panes at 1000px`, `calls onActivePaneHidden with the rightmost visible pane when the active pane is hidden`, `renders n-1 dividers at the pane edges`, `ArrowRight on a divider resizes by KeyboardResizeStepPx` (onResize fractions match `pixelsToFractions(resizeAtDivider(...))`), `a mouse drag previews and resizes once on release` (one `onResize` call), `every pane root carries data-repository-name` (`.workspace-pane[data-repository-name]` equals the pane's `repositoryName`; DESIGN 10.2, and Task 18's `paneFor` and Task 17's pane lookups depend on it), `the divider's aria-valuenow is the left pane's share of its two neighbours` (widths 800, 400, 400: divider 1 is 67, divider 2 is 50; not a window percentage, DESIGN 10.4 item 4), `right-clicking a divider reports its index and the visible widths` (`onDividerContextMenu`). Render `MeasuredPaneArea` with a stubbed `ResizeObserver` (assign `globalThis.ResizeObserver` in the test, restore after): `does not render panes or report a hidden active pane before the first measurement`. `pane-header-test.tsx`: `the active header renders the controls`, `an inactive header renders the summary and focuses on click`, `the live indicator shows the mode`, `the close button is absent when canClose is false`, `the header is compact below 704px and not at 704px` (`--compact` follows `isCompact`; `PaneHeaderCompactWidthPx` is 704), `an active header of a missing or cloning repository shows the summary instead of the controls`, `the header has the glyph container and a changed-files badge that is absent at 0` (10.4 item 8). `push-pull-button-test.tsx` (new; DESIGN 4.2, checklist 65): `the pull, push, force-push, publish-branch and fetch buttons show "<title> · Last fetched <relative time>"`, `the tooltip reads "<title> · Never fetched" when there was no fetch`, `there is no tooltip while the foldout is open`, `no main button has an ariaLabel`, `the dropdown buttons set foldoutStyleOverrides.minWidth to PushPullFoldoutMinWidth (230)`. **Check:** fail, then pass.
- [ ] **Step 3: Implement** components, styles and the App changes and gates. **Check:** Step 1-2 files pass; tsc exit 0.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0. (No launch in this task; the visual check is Task 18.)
- [ ] **Step 5: Commit** `feat(workspace): add the tab strip, pane area, pane headers and active-pane keyboard gates` (trailer).

### Task 16b: Interactions (menus, shortcuts, drag, context menu, repository list)

**Files:** Create: `app/src/lib/workspace/workspace-menu-state.ts`, `app/src/ui/workspace/workspace-shortcuts.ts`, `app/src/ui/workspace/workspace-context-menu.ts`, `app/src/ui/workspace/open-mode.ts`. Modify: `app/src/models/menu-ids.ts`, `app/src/main-process/menu/menu-event.ts`, `app/src/main-process/menu/build-default-menu.ts`, `app/src/lib/menu-update.ts`, `app/src/ui/app.tsx`, `app/src/ui/workspace/workspace.tsx`, `app/src/ui/workspace/workspace-tab-strip.tsx`, `app/src/ui/repositories-list/repositories-list.tsx`, `app/src/lib/workspace/workspace-reducers.ts` (`splitTab` option `placement`), `app/src/ui/dispatcher/dispatcher.ts` and `app/src/lib/stores/app-store.ts` (forward it). Test: `app/test/unit/workspace/workspace-menu-state-test.ts`, `app/test/unit/workspace/workspace-shortcuts-test.ts`, `app/test/unit/workspace/workspace-context-menu-test.ts`, `app/test/unit/workspace/open-mode-test.ts`, `app/test/unit/workspace/workspace-reducers-test.ts`, `app/test/unit/menu-test.ts`, `app/test/unit/ui/workspace-tab-strip-test.tsx`, `app/test/unit/ui/workspace-drop-test.tsx`.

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
export function getWorkspaceMenuState(s: IWorkspaceState, containerWidth: number | null): IWorkspaceMenuState
/** The new pane would be visible: floor(containerWidth / MinPaneWidth) >= max(paneCount, 1) + 1. null (not measured yet) never refuses. */
export function splitFitsWindow(paneCount: number, containerWidth: number | null): boolean
// closeTab: always true; splitTabRight: panes < MaxPanes && nextHiddenTabId(s) !== null && splitFitsWindow(s.panes.length, containerWidth); next/previous: tabs >= 2
// menu-update.ts: add the 4 ids to allMenuIds; getMenuState merges getWorkspaceMenuBuilder(state.workspace, window.innerWidth) after getRepositoryMenuBuilder (popups still disable all). The width source is provisional: see "Split rule and window width" below.

// workspace-shortcuts.ts
export type WorkspaceShortcut = { readonly kind: 'cycle'; readonly direction: 1 | -1 } | { readonly kind: 'tab-index'; readonly digit: number }
export function workspaceShortcutFor(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, tabCount: number): WorkspaceShortcut | null
// Ctrl+Tab (no meta/alt) with tabCount >= 2 -> cycle (shift = -1); Meta+Alt+Digit1..9 (event.code, Alt changes event.key) -> tab-index; else null

// workspace-context-menu.ts
export function buildTabContextMenu(view: IWorkspaceTabView, index: number, tabCount: number,
  actions: { readonly openInNewWindow: () => void; readonly moveLeft: () => void; readonly moveRight: () => void; readonly close: () => void }): ReadonlyArray<IMenuItem>
// [ 'Open in New Window' (enabled: !isCloning && !isMissing), separator,
//   'Move Tab Left' (enabled: index > 0), 'Move Tab Right' (enabled: index < tabCount - 1), separator,   // DESIGN 10.4 item 12
//   'Close Tab' (enabled: tabCount >= 2) ]
// moveLeft / moveRight: dispatcher.reorderTab(tabId, index - 1 | index + 1)

/** The divider's native menu (DESIGN 4.6, 10.4 item 13). widthsPx = the visible panes' widths; the divider sits between pane dividerIndex and dividerIndex + 1. L, R = those two widths, T = L + R. */
export function buildDividerContextMenu(widthsPx: ReadonlyArray<number>, dividerIndex: number,
  actions: { readonly makeEqual: () => void; readonly leftTwoThirds: () => void; readonly rightTwoThirds: () => void
             readonly widenLeft: () => void; readonly widenRight: () => void }): ReadonlyArray<IMenuItem>
// [ 'Make Panes Equal Width' (enabled: the visible widths differ by more than 1px), 'Make Left Pane Two Thirds' (T >= 1440), 'Make Right Pane Two Thirds' (T >= 1440),
//   separator, 'Widen Left Pane' (R > MinPaneWidth), 'Widen Right Pane' (L > MinPaneWidth) ]
// Each action writes the store once, through the path of a keyboard step (resizeAtDivider, then pixelsToFractions, then dispatcher.resizePanes); the 64px steps and two thirds follow DESIGN 4.6.

// open-mode.ts
export function openModeFromClick(event: { readonly metaKey: boolean } | null | undefined, canSplit: boolean): 'tab' | 'split'

// Workspace / WorkspaceTabStrip additions
export const TabDragMimeType = 'application/x-promax-workspace-tab'
// IWorkspaceTabStripProps += onReorder(tabId, toIndex), onContextMenu(tabId), onDragStateChange(draggedTabId: TabId | null)   // was (isDragging: boolean); DESIGN 10.4 item 9
// IWorkspaceProps += paneCount: number (App passes ws.panes.length); Workspace measures the width of its `.workspace__body` (see "Split rule and window width")
// Workspace renders `.workspace__split-zone` (absolute, right edge, width 64px) only while a tab that is shown in NO pane is dragged (`findPaneShowing`; DESIGN 5.2):
//   ready when canSplit && splitFitsWindow(paneCount, containerWidth); else `.workspace__split-zone--refused` with data-reason="panes" (canSplit false; wins) or "width" (DESIGN 5.3).
//   Drop on the ready zone -> dispatcher.splitTab(tabId, { placement: 'end' }); the refused zone does not call preventDefault on dragover, so no drop fires.
// splitTab(s, tabId, newId, options?: { readonly placement?: 'active' | 'end' }) in workspace-reducers.ts (NEW option, default 'active' = today's behaviour):
//   'end' inserts the new pane after the last pane instead of right of the active one; as today, the new pane becomes the active pane. dispatcher.splitTab(tabId, options?) and AppStore._splitWorkspaceTab(tabId, options?) forward it.
// RepositoriesList props += onOpenInSplit?: (repository: Repository | CloningRepository) => void
```
App: `onMenuEvent` cases: `close-tab` (2+ tabs: `closeTab(activeTabId)`; else `closeWindow()` from `main-process-proxy`), `split-tab-right` (`splitTab(nextHiddenTabId)` when enabled and `splitFitsWindow(ws.panes.length, window.innerWidth)`; a stale enabled item does nothing), `show-next-tab` / `show-previous-tab` (`activateTab(cycleTabId(ws, ±1))`). A capture-phase listener `window.addEventListener('keydown', this.onWorkspaceKeyDown, true)` (added in `componentDidMount`, removed in `componentWillUnmount`) applies `workspaceShortcutFor` when no popup and no foldout is open, then calls `preventDefault()` (RepositoryView's Ctrl+Tab handler already returns on `defaultPrevented`). Tab context menu via `showContextualMenu(buildTabContextMenu(...))`; "Open in New Window" calls the existing `openRepositoryInNewWindow`. `renderRepositoryList` passes `onOpenInSplit` -> `dispatcher.openRepositoryInSplit(r)` + `closeFoldout(FoldoutType.Repository)`, but only while a split is allowed (`ws.panes.length < MaxPanes && splitFitsWindow(ws.panes.length, window.innerWidth)`); otherwise it is left undefined, so the "only when `onOpenInSplit` is set" rule below turns Cmd+click into a plain click (the `canSplit` argument of `openModeFromClick` below stays `true`). `RepositoriesList.onItemClick` receives the `ClickSource`; when `openModeFromClick(source.event, true) === 'split'`, `onOpenInSplit` is set and the row is not a worktree switch, it calls `onOpenInSplit` instead of the selection change.

Design contract (DESIGN.md 10.4; items 9, 10, 12 and 13 are in the interfaces above):
- **Split rule and window width (controller addition, not in 10.4; it also closes the gap DESIGN 4.7 records for the keyboard and Cmd+click splits).** Every split command obeys the rule of the drop zone: it is refused at 3 panes (`canSplit` false) and when `floor(W / MinPaneWidth) < max(paneCount, 1) + 1`, where W is the window width in CSS px (= the pane-area width, DESIGN 4.7). Refused means: the View item "Split Tab Right" and its accelerator Cmd+\ are disabled (`splitTabRight` false); Cmd+click on a tab (strip `canSplit`), on a repository row (`onOpenInSplit` undefined) and Cmd+Enter in the strip behave exactly as at 3 panes (plain activate / plain click / activate; Cmd+\ does nothing). Who supplies W: in 16a, `MeasuredPaneArea` measures the width and `PaneArea` passes it to `computePaneLayout`; neither exists at one pane and neither is a parent of `Workspace`. So `Workspace` measures its own `.workspace__body` (same guarded `ResizeObserver` pattern as `MeasuredPaneArea`: `null` until the first measurement, and `null` never refuses), uses it for the zone, and passes the strip `canSplit && splitFitsWindow(paneCount, containerWidth)`. App-side decisions (menu state, repository list, `split-tab-right`) read `window.innerWidth` for now. **Open point for the controller:** how the store and the menu learn a measured width (`IAppState` carries none); `window.innerWidth` is current only at the moment of a store emit, which is why the handler re-checks.
- **Cmd+Enter in the strip (item 11):** the strip's `keydown` handler (on `.workspace-tab-strip__tabs`) calls `preventDefault()` and `stopPropagation()` on every Cmd+Enter before anything else (`CommitMessage` listens on `window` and would otherwise commit in the active pane; DESIGN 9.2). Cmd+Enter then opens the focused tab in a split when `canSplit`, else activates it.
- **Keyboard reorder (item 12):** Alt+Left / Alt+Right on a focused `.workspace-tab` call `onReorder(tabId, index - 1 | index + 1)` (focus stays on the tab; nothing at the first / last tab); the context-menu items above do the same through `dispatcher.reorderTab`.
- **Reorder mechanics (item 14):** slide and bar modes (`data-drag` on `.workspace-tab-strip__tabs`), the shift classes and the drag preview follow DESIGN 5.1 and 5.4. `dragging a tab onto another reorders it` keeps passing through the fallback index (no layout in jsdom: a drop on the third tab calls `onReorder(id, 2)`). The mode tests are DESIGN 11.1 items 43, 68 and 69.
- **Divider context menu (item 13):** App wires `onDividerContextMenu(index, widthsPx)` (16a) to `showContextualMenu(buildDividerContextMenu(...))`.

- [ ] **Step 1: Pure tests first.** `workspace-menu-state-test.ts`: `close tab is always enabled`, `split right is disabled at three panes`, `split right is disabled when every tab is visible`, `split right is disabled when the window has no room for another pane` (`floor(width / 480) < panes + 1`: 2 panes at 1280 disabled, at 1440 enabled; 1 pane at 960 enabled; `null` width enabled; also `splitFitsWindow` directly), `next and previous need two tabs`. `workspace-reducers-test.ts`: `split with placement end inserts the pane after the last one and activates it` (panes A, B with A active, tab C in no pane: `'end'` gives panes A, B, C with C active; the default still gives A, C, B; widths sum to 1 either way). `workspace-shortcuts-test.ts`: `Ctrl+Tab cycles forward with two tabs`, `Ctrl+Shift+Tab cycles backward`, `Ctrl+Tab with one tab is not a workspace shortcut`, `Cmd+Opt+Digit3 selects tab 3`, `Cmd+3 is left to the View menu`, `Cmd+Opt+Digit0 is not a shortcut`. `workspace-context-menu-test.ts`: `has Open in New Window and Close Tab` (still passes; the Move Tab items sit between the two separators), `Open in New Window is disabled for cloning and missing repositories`, `Close Tab is disabled for the only tab`, `Move Tab Left is disabled on the first tab and Move Tab Right on the last`, `actions call the callbacks` (including `moveLeft` and `moveRight`), and for the divider menu (DESIGN 4.6): `the divider menu lists six items with a separator after the third`, `Make Panes Equal Width is enabled only when the visible widths differ by more than 1px`, `the two-thirds items need the two neighbours to total at least 1440`, `Widen Left Pane needs the right neighbour above 480 and Widen Right Pane the left`. `open-mode-test.ts`: `meta click splits when allowed`, `meta click is a tab at three panes`, `plain click and keyboard without meta are tabs`. `menu-test.ts`: `the File menu has Close Tab on CmdOrCtrl+W`, `the window close item is on CmdOrCtrl+Alt+Shift+W`, `the View menu has Split Tab Right, Show Next Tab and Show Previous Tab`, `each workspace accelerator is used exactly once` (recursive over the built template: `CmdOrCtrl+W`, `CmdOrCtrl+\\`, `CmdOrCtrl+Shift+]`, `CmdOrCtrl+Shift+[`, `CmdOrCtrl+Alt+Shift+W` each occur once; not a global uniqueness test, because the template already repeats `CmdOrCtrl+,` and `CmdOrCtrl+Shift+,` in two places). **Check:** fail, then pass.
- [ ] **Step 2: Component tests first.** `workspace-tab-strip-test.tsx`: `dragging a tab onto another reorders it` (`fireEvent.dragStart` with a `dataTransfer` stub; `drop` on the third tab -> `onReorder(id, 2)`), `right-click opens the context menu for that tab`, `Cmd+Enter on a focused tab calls onSplit, stops propagation and is default-prevented` (DESIGN 10.4 item 11 and 11.1 item 59: add a `window` `keydown` listener that mimics `CommitMessage.onKeyDown` (`if (e.defaultPrevented) return; commit()`); `onSplit` is called, `commit` is not), `Alt+Right moves the focused tab one place right and Alt+Left one left, and nothing at the ends` (`onReorder(id, index + 1 | index - 1)`). `workspace-drop-test.tsx` (render `Workspace`; drag a tab that is shown in NO pane, `onDragStateChange` is called with its id): `the split zone appears while a tab is dragged`, `dropping on the split zone splits the dragged tab` (`splitTab(tabId, { placement: 'end' })`), `dragging a tab shown in a pane shows no split zone` (also no refused zone), `the split zone is refused when canSplit is false` (was `absent`; `data-reason="panes"`, no drop), `the split zone is refused when the window has no room for another pane` (two panes, a 1280px container through the stubbed `ResizeObserver`; `data-reason="width"`). **Check:** fail, then pass.
- [ ] **Step 3: Implement** menu items, menu state, App handlers and listener, drag and context menu, repository list split, the `placement` reducer option and its forwarding, the divider menu and the split rule. **Check:** Steps 1-2 pass; tsc exit 0.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 5: Commit** `feat(workspace): add tab menus, shortcuts, drag to split and the tab context menu` (trailer).

### Task 17: Popups, foldouts and title follow the right pane

**Added after the 15a audit (controller, 3 December 2026):** the `StartPullRequest` popup (`app.tsx` ~2976-3032 via `getPullRequestState`) carries its `repository` but takes its pull-request state from the focused selection: render it from `popup.repository` like the other popups of this task, with a test. Also scope the undo-commit focus lookup: `changeRepositorySectionReadCore` (`app-store.ts` ~4342, reached only from undo commit ~8355) calls `getElementById('repository-sidebar')` and `forceButtonFocus`, which hits the first pane in the DOM; scope it to the pane of the repository that was undone. Recorded for Phase 5, not Phase 2: the extra duplicate DOM ids (`#changes-tab`, `#history-tab`, `#compare-tab` as `aria-labelledby` targets, `StashDiffViewerId` `aria-controls`, `#commit-list`, `#expandable-commit-summary`, `#undo-commit`, `#continue-rebase`; accessibility only), `_createPushProtectionBypass` and `openBypassPushProtection`/`bypassPushProtection` use the selection at click time (the popup carries no repository), and `NotificationsStore` follows the focused repository only (product decision).

**Files:** Create: `app/src/ui/workspace/window-title.ts`, `app/src/ui/workspace/pane-foldouts.ts`. Modify: `app/src/ui/app.tsx`, `app/src/models/popup.ts` (UnreachableCommits gets `repository: Repository`), `app/src/ui/dispatcher/dispatcher.ts` (`showUnreachableCommits(repository: Repository, selectedTab: UnreachableCommitsTab)`), `app/src/ui/history/selected-commits.tsx` (pass its repository), `app/src/ui/diff/side-by-side-diff-row.tsx`, `app/src/ui/workspace/pane-activity.ts`, `app/src/lib/stores/app-store.ts` (the undo-commit focus lookup, audit row X09), `app/src/ui/toolbar/dropdown.tsx` (foldout clamp in `getFoldoutStyle`, DESIGN 10.4 item 15). Test: `app/test/unit/workspace/window-title-test.ts`, `app/test/unit/workspace/pane-foldouts-test.ts`, `app/test/unit/ui/pane-activity-test.tsx`, `app/test/unit/ui/workspace-tab-strip-test.tsx`, `app/test/unit/stores/app-store-workspace-test.ts` (X09; the 15b harness), `app/test/unit/ui/dropdown-foldout-test.tsx` (new; the clamp), `app/test/unit/ui/app-pane-popups-test.tsx` (new; A19 and the popup-dismiss focus).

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
App changes: `popupContent` cases `MultiCommitOperation`, `UnreachableCommits`, `AddWorktree` read `this.props.repositoryStateManager.get(popup.repository)` instead of `this.state.selectedState` (a missing-state guard returns null as now); `componentDidUpdate` closes `foldoutToCloseOnPaneChange(prevState.workspace.activePaneId, this.state.workspace.activePaneId, this.state.currentFoldout?.type ?? null)`; `onPopupDismissed` uses `queryInActivePane('#repository-sidebar button.commit-button')`. `side-by-side-diff-row.tsx` whitespace hint uses `getElementByIdInPane(<row root element>, elementID)` (add a root ref to the row if it has none). `app-store.ts`: `changeRepositorySectionReadCore` finds the `#repository-sidebar` of the pane showing the undone repository (not `document.getElementById`).

Design contract (DESIGN.md 10.4 items 15 and 17):
- **Foldout clamp (item 15):** `getFoldoutStyle` in `dropdown.tsx` keeps the foldout inside the window: `foldoutWidth = Math.max(minWidth ?? 0, Math.min(width ?? rect.width, maxWidth ?? Infinity))` from `foldoutStyleOverrides` (numeric values only), then `marginLeft = Math.max(0, Math.min(rect.left, window.innerWidth - foldoutWidth - 8))`. Code and numbers: DESIGN 4.2, "Foldout clamp". A foldout that fits keeps `marginLeft === rect.left`, so the one-pane toolbar is unchanged. `getFoldoutContainerStyle` is not changed.
- **Repeated ids (item 17):** with 2+ panes every pane renders upstream's `#repository` and `#repository-sidebar`, so those ids repeat; styles still apply, nothing changes in 16a. `onPopupDismissed` (above) is the one lookup that matters in `app.tsx`; the store's is X09. Task 16a's `Pane.onFocus` activates a pane whenever focus lands inside it, so the same test must also assert that the ACTIVE PANE is unchanged after the dismissal (a lookup that hits the first pane's commit button would otherwise flip the active pane; 16a review, Minor 8).

- [ ] **Step 1: Tests first.** `window-title-test.ts`: `title shows the alias when set`, `title shows the name of a cloning repository`, `title without a repository is the product name`. `pane-foldouts-test.ts`: `closes the branch foldout when the active pane changes`, `keeps the repository foldout open`, `does nothing when the active pane is unchanged`. `pane-activity-test.tsx`: `getElementByIdInPane finds the id in its own pane when two panes repeat it`. `workspace-tab-strip-test.tsx`: `badges update when the views change` (rerender with a new count). `app-store-workspace-test.ts` (15b harness; one test per audit row in `docs/pro-max/SELECTION-AUDIT.md`): `X09: undo commit focuses the selected tab button of the undone repository's pane, not the first pane's` (two `.workspace-pane` roots in the test document, each with a `#repository-sidebar` holding a `.tab-bar-item.selected` button; run the store's undo-commit focus path, `changeRepositorySectionReadCore` with `forceButtonFocus`, for the second pane's repository: `document.activeElement` is the second pane's button). `app-pane-popups-test.tsx` (the narrowest harness that reaches the code; if `App` cannot be constructed in a unit test, move the step under test into an exported function and test that): `A19: the StartPullRequest popup reads its pull request state from popup.repository, not the focused selection` (selection B focused, popup carries A: the state used is A's) and `onPopupDismissed returns focus to the active pane's commit button` (DESIGN 10.4 item 17: two panes, the second active, open and dismiss a popup, focus is on the second pane's `button.commit-button`). `dropdown-foldout-test.tsx` (DESIGN 4.2 gives the numbers; dropdown width set to 300 so the 365px minimum applies, `getBoundingClientRect` stubbed): `a foldout in pane 2 of a 960px window ends at 952` (worktree-style button at x 606 and branch-style at x 662: `marginLeft` 587 for both), `a foldout in pane 3 of a 1440px window ends at 1432` (buttons at x 1086 and 1142: `marginLeft` 1067), `a foldout that fits keeps marginLeft equal to rect.left` (the one-pane toolbar at 1280px), `the push/pull foldout is 230px wide and ends at 952 and 1432` (MultiOption, branch ahead; two panes at 960 with pane 2 active, button at about x 804, and three panes at 1440 with pane 3 active, button at about x 1284; the `minWidth` comes from 16a). **Check:** fail, then pass.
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
export function createAheadRepository(root: string, name: string): string  // scenario 8: createTempRepository + a bare <name>-origin.git as origin (pushed, upstream set) + one more local commit, so the branch is 1 ahead
```

Scenarios (one `test.describe.serial`, `test` from `@playwright/test`, repositories `repo-a`..`repo-d` (and `repo-e` in scenario 8) under a fresh temp root, `beforeAll` launches with `freshUserData: true` and no `cliOpen`):
1. `opens three repositories in three panes`: welcome flow; add repo-a, repo-b, repo-c (each becomes the active tab); `ensureContainerWidth(1500)`; `emitMenuEvent('split-tab-right')` twice. Expect 3 `.workspace-pane`, names {repo-a, repo-b, repo-c}, exactly one `.workspace-pane--active`.
2. `shows terminal edits in the right pane within 1.5 s`: for each repository, `writeFileSync(<repo>/edit-<name>.txt)`, then `expect(paneFor(name).getByText('edit-<name>.txt')).toBeVisible({ timeout: 1500 })` and the other two panes do not show it.
3. `a commit in pane B leaves A and C untouched`: first fill the summary inputs of repo-a and repo-c (inside `paneFor(...)`, selector copied from app-launch.e2e.ts) with `not-a` / `not-c`, so that a stray Cmd+Enter in those panes WOULD commit; then click into repo-b's summary, fill it, press `Meta+Enter`. Expect `commitCount(repo-b)` +1, `commitCount(repo-a)` and `commitCount(repo-c)` unchanged, their edit files still listed. This is the only end-to-end proof of the 16a Cmd+Enter gate (R1).
4. `opening an open repository focuses it instead of adding a tab`: `emitMenuEvent('choose-repository')`, type repo-a in the filter, Enter. Expect `tabFor('repo-a')` count 1 and `paneFor('repo-a')` has class `workspace-pane--active`. Repeat with Cmd+click on the row: same counts.
5. `a background tab badge updates within 70 s` (`test.setTimeout(150_000)`): click repo-a's pane header; add repo-d (replaces repo-a in that pane; repo-a becomes a background tab); read `tabFor('repo-a') .workspace-tab__badge` text n; write a second file in repo-a; `expect(badge).toHaveText(String(n + 1), { timeout: 70_000 })`.
6. `relaunch restores tabs, panes and widths`: focus a divider, press ArrowRight 5 times; `const before = await savedWorkspace(page)`; close the app; relaunch with `freshUserData: false`; `ensureContainerWidth(1500)`. Expect `savedWorkspace` deep-equals `before` (tabs, panes, activePaneId, widths) and the pane names in DOM order match `before`.
7. `a deleted repository folder shows the missing-repository view` (`test.setTimeout(120_000)`): `rmSync(repo-c, { recursive: true })`; `expect(paneFor('repo-c').locator('#missing-repository-view')).toBeVisible({ timeout: 70_000 })`; other panes still render `.workspace-pane-header__title`.
8. `the header buttons keep their accessible names in a narrow pane` (DESIGN 10.4 item 19, checklist 64; the jsdom tests of 16a load no stylesheet, so only the running app can tell `display: none` from visually hidden): create `repo-e` with `createAheadRepository` and add it (it becomes the active tab); close panes with `.workspace-pane-header__close` until one pane shows, so the toolbar carries the worktree, branch and push/pull buttons; fetch once (emit the Fetch menu event) until the push/pull button's description reads `Last fetched`, and read the accessible names of the three buttons at the full window width. Then open repo-a in a split, make the window about 1000 CSS px wide (two panes under 704px, so `.workspace-pane-header--compact`; `setSize` as `ensureContainerWidth` does, then assert `innerWidth`), focus repo-e's pane and read the names of the three buttons in its header. Expect the same three names (title, description and ahead/behind text). No `.text` or `.description` in the header may compute `display: none`.
9. `activating an inactive pane does not move its body` (16a review, Important 1): with two panes open and the first active, record the second pane's `.workspace-pane__body` `getBoundingClientRect().top` and the `.workspace-pane-header` height, press the mouse down on the second pane's body and hold it, read both again before releasing: the body top and the header height are unchanged and the second pane is now active (`.workspace-pane--active`); release the mouse. Also confirm that restoring three panes keeps the saved active pane (16a report concern: no mount-time focus should move it).

- [ ] **Step 1: Launcher refactor.** Change `e2e-fixtures.ts` as specified. **Check:** `npx tsc --noEmit -p tsconfig.json` exit 0 (the root `tsconfig.json` includes `app/**/*.ts`, so it type-checks `app/test/e2e`).
- [ ] **Step 2: Helpers and spec** as specified. **Check:** `npm run lint:src` exit 0.
- [ ] **Step 3: Build** outside the wrapper: `npm run test:e2e:build:unpackaged`. **Check:** exit 0 (the e2e fixture itself fails with "E2E app not found" if `out/main.js` is missing; do not open `out/`).
- [ ] **Step 4: Run** `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/workspace.e2e.ts`, then `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/app-launch.e2e.ts`. **Check:** both report all tests passed; a failure in scenario 2 or 5 is investigated (timing log in the report), not retried blindly. Scenario 1 also logs the time from a pane-header click to `.workspace-pane--active` moving (R3).
- [ ] **Step 5: Full checks.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 6: Record** the acceptance results (per scenario: pass, measured time for 2 and 5, the pane focus time) in `docs/pro-max/PROGRESS.md`. **Check:** entry present.
- [ ] **Step 7: Commit** `test(workspace): add the Phase 2 end-to-end scenarios` (trailer). Tag `promax-p2` and push when the controller confirms the phase gate (as TASKS.md Task 18 states).

---

## Phase 3: Multiple windows

**Phase 3 integration rulings (controller, 3 December 2026).** Task 19 was re-planned in detail from the merged code (11 tasks 19a-19k, all after Task 18; interface assumptions about Tasks 15b-18 are marked "re-verify after Task 18"). Decisions: (1) relaunch restores every window that was open at quit, with tabs, panes, bounds and focus; a window the user closed stays closed; (2) crash or forced exit restore like a quit, no crash-loop guard; after an import relaunch only slot 0 opens; (3) a window opened for a repository starts with only that repository; (4) a tab move is two-phase: the target takes the tab first and the source drops it only on "opened" or "focused"; on failure the tab stays and an error shows; (5) the only tab of a window can move into another existing window, which then closes the emptied window; "Move to New Window" is disabled for it; (6) while 2+ windows are open the tab strip shows even with one tab and its close button closes the window; (7) drag-out (19j, the LAST task) uses the cursor position from the main process and is best-effort: if e2e cannot reach it, ship the context-menu moves and list drag-out as owner-verified; (8) the repository list and accounts sync live through a 250 ms main-process relay that carries only a notification kind (no tokens or data through IPC; each window re-reads its own storage); preferences do not sync; (9) unsaved commit drafts do not move with a tab; (10) double background work for a repository open in two windows is accepted. Task 19e is security-sensitive: the final review gives it an explicit security pass.

### Task 19a: Pure helpers for windows, sessions, routing and tab moves

Goal: every rule Phase 3 needs in the main process and the renderer, as pure, tested functions. No wiring.

**Files:**
- Modify: `app/src/lib/workspace/window-slot.ts`, `app/test/unit/workspace/window-slot-test.ts`.
- Create: `app/src/lib/workspace/window-session.ts`, `app/src/lib/workspace/window-routing.ts`, `app/src/lib/workspace/tab-move.ts`, `app/src/lib/workspace/window-placement.ts`.
- Test: `app/test/unit/workspace/window-session-test.ts`, `app/test/unit/workspace/window-routing-test.ts`, `app/test/unit/workspace/tab-move-test.ts`, `app/test/unit/workspace/window-placement-test.ts`.

**Interfaces:**
```ts
// window-slot.ts (additions; existing exports unchanged)
export const MaxWorkspaceSlot = 99
/** How a window starts its workspace.
 *  'launch'  = the first window of a launch: restores its slot; when that is empty, falls back like upstream (last selected, first, first unsnoozed).
 *  'restore' = another window of the last session: restores its slot; never falls back.
 *  'empty'   = a window opened for a repository: removes its slot's saved workspace and starts empty; never falls back. */
export type WorkspaceRestoreMode = 'launch' | 'restore' | 'empty'
export interface IWindowLaunchOptions {
  readonly slot: number
  readonly mode: WorkspaceRestoreMode
  /** Only for the launch window: the slots whose saved workspaces survive; every other `promax.workspace.<0..99>` is removed. Null otherwise. */
  readonly keepSlots: ReadonlyArray<number> | null
}
/** `ws=<slot>&wsmode=<mode>`, then `&keep=<a>.<b>...` (ascending, unique) when keepSlots is not null. No leading `#` or `&`. */
export function windowLaunchHashParameters(options: IWindowLaunchOptions): string
/** Reads a whole hash such as `#lc=US&ws=1&wsmode=restore`. Slot as parseWorkspaceSlot. wsmode absent or not one of the three: 'launch' for slot 0, else 'empty' (the Phase 2 behaviour).
 *  keep: /(?:^#|&)keep=(\d{1,2}(?:\.\d{1,2})*)(?:&|$)/, read only when mode is 'launch'; absent or invalid -> null. */
export function parseWindowLaunchOptions(hash: string): IWindowLaunchOptions
/** The keys among `keys` of the form `promax.workspace.<one or two digits>` whose slot is not in keepSlots. Other keys are never returned. */
export function staleWorkspaceKeys(keys: Iterable<string>, keepSlots: ReadonlyArray<number>): ReadonlyArray<string>

// window-session.ts
export interface IWindowSession {
  /** Slots of the windows that are open (or were open when the app last stopped), ascending, unique, 0..MaxWorkspaceSlot. */
  readonly openSlots: ReadonlyArray<number>
  /** The slot of the window that had focus when the app last quit, or null. Always one of openSlots. */
  readonly focusedSlot: number | null
}
export const emptyWindowSession: IWindowSession                       // frozen { openSlots: [], focusedSlot: null }
/** Never throws. Accepts only { version: 1, openSlots: number[], focusedSlot?: number | null }; drops slots that are not integers in 0..99, duplicates; sorts; drops a focusedSlot that is not open. Anything else -> emptyWindowSession. */
export function parseWindowSession(json: string | null): IWindowSession
export function serializeWindowSession(s: IWindowSession): string     // JSON.stringify({ version: 1, openSlots, focusedSlot })
export function withWindowOpened(s: IWindowSession, slot: number): IWindowSession   // same object when already listed
export function withWindowClosed(s: IWindowSession, slot: number): IWindowSession   // same object when not listed; focusedSlot -> null if it was that slot
export function withFocusedSlot(s: IWindowSession, slot: number | null): IWindowSession  // null when slot is not open; same object when unchanged
export interface IWindowRestorePlan {
  /** Slots to open, ascending; the first is the launch window. Never empty. */
  readonly slots: ReadonlyArray<number>
  /** Slot to focus once every restored window has loaded, or null. */
  readonly focusSlot: number | null
}
/** importPending -> { slots: [0], focusSlot: null }. No open slots -> { slots: [0], focusSlot: null }. Else { slots: openSlots, focusSlot: focusedSlot }. */
export function planWindowRestore(s: IWindowSession, options: { readonly importPending: boolean }): IWindowRestorePlan

// window-routing.ts
export interface IWindowRoutingCandidate {
  readonly windowId: number
  /** The focused pane's repository path (the window's selected repository), or null. */
  readonly activePath: string | null
  /** The repository paths of every tab of the window. */
  readonly tabPaths: ReadonlyArray<string>
}
/** The window to handle "open the repository at targetPath", or null when none has it (the caller then keeps the upstream behaviour).
 *  A path matches when, after `normalize`, the target equals it or starts with `<path><separator>`.
 *  Rank: a matching activePath beats a matching tab; then the longest matching path; then candidate order (the caller lists the most recently focused window first). */
export function pickWindowForRepositoryPath(candidates: ReadonlyArray<IWindowRoutingCandidate>, targetPath: string,
  normalize: (path: string) => string, separator: string): number | null

// window-placement.ts
export interface IRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export const CascadeOffsetPx = 28
/** Bounds for a new window, with the opener's size. With `at` (a drop point) the top-left is at (at.x - 120, at.y - 12); without it the opener moved by CascadeOffsetPx right and down.
 *  Then moved back inside workArea; a window larger than the work area goes to the work area's top-left. */
export function placeNewWindow(opener: IRect, at: { readonly x: number; readonly y: number } | null, workArea: IRect): IRect

// tab-move.ts (imports IRect)
export type MoveTabTarget =
  | { readonly kind: 'new-window'; readonly at: { readonly x: number; readonly y: number } | null }
  | { readonly kind: 'window'; readonly windowId: number }
export interface IMoveTabRequest { readonly repositoryId: number; readonly path: string; readonly target: MoveTabTarget }
/** What the target window did with a tab it was asked to adopt. */
export type AdoptTabResult = 'opened' | 'focused' | 'failed'
/** What the source window learns. */
export type MoveTabResult = AdoptTabResult | 'target-gone' | 'timed-out'
export function isAdoptTabResult(value: unknown): value is AdoptTabResult
/** Only 'opened' and 'focused' remove the tab from the source window. */
export function shouldReleaseSourceTab(result: MoveTabResult): boolean
/** null for 'opened' and 'focused'; otherwise the error text shown to the user:
 *  'target-gone' -> 'The other window closed before it could take the tab. The tab stays here.'
 *  'timed-out'   -> 'The other window did not respond. The tab stays here.'
 *  'failed'      -> 'The tab could not be moved. It stays here.' */
export function moveTabFailureMessage(result: MoveTabResult): string | null
/** Another window, as the main process lists it for "Move to Window". */
export interface IMoveTabTargetWindow { readonly windowId: number; readonly slot: number; readonly activeRepositoryName: string | null; readonly tabCount: number }
/** Sorted by slot. `Window <slot+1>: <name>` + ` and <tabCount-1> more` when tabCount > 1; `Window <slot+1>` when name is null. */
export function moveTargetLabels(targets: ReadonlyArray<IMoveTabTargetWindow>): ReadonlyArray<{ readonly windowId: number; readonly label: string }>
/** Where a tab dragged out of the strip was released, as resolved by the main process. */
export type TabDropTarget =
  | { readonly kind: 'source' }
  | { readonly kind: 'window'; readonly windowId: number }
  | { readonly kind: 'outside'; readonly x: number; readonly y: number }
export interface IDropWindow { readonly windowId: number; readonly bounds: IRect; readonly isVisible: boolean }
/** `windows` front to back (the caller lists the most recently focused first). The first visible window whose bounds contain the cursor
 *  (left/top edge inside, right/bottom edge outside) decides: the source -> 'source', another -> 'window'; none -> 'outside' with the cursor. */
export function tabDropTarget(cursor: { readonly x: number; readonly y: number }, sourceWindowId: number,
  windows: ReadonlyArray<IDropWindow>): TabDropTarget
/** 'source' -> null; 'outside' -> { kind: 'new-window', at: cursor } unless tabCount < 2 (null); 'window' -> { kind: 'window', windowId }. */
export function moveTargetForDrop(drop: TabDropTarget, tabCount: number): MoveTabTarget | null
/** A tab whose repository is cloning or missing cannot move (same rule as 16b's "Open in New Window"). */
export function canMoveTab(view: { readonly isCloning: boolean; readonly isMissing: boolean }): boolean
/** canMoveTab and at least two tabs (Decision 5). */
export function canMoveTabToNewWindow(tabCount: number, view: { readonly isCloning: boolean; readonly isMissing: boolean }): boolean
```

- [ ] **Step 1: Tests first.**
  - `window-slot-test.ts` (add):
    - `windowLaunchHashParameters writes the slot, the mode and the kept slots`: `{ slot: 0, mode: 'launch', keepSlots: [2, 0, 2] }` -> `'ws=0&wsmode=launch&keep=0.2'`; `{ slot: 3, mode: 'empty', keepSlots: null }` -> `'ws=3&wsmode=empty'`.
    - `parseWindowLaunchOptions reads what windowLaunchHashParameters writes`: for each mode, `parse('#lc=US&' + write(o))` deep-equals `o` (with `keepSlots: null` for the non-launch modes).
    - `parseWindowLaunchOptions keeps the Phase 2 behaviour without wsmode`: `'#lc=US&ws=0'` -> `{ slot: 0, mode: 'launch', keepSlots: null }`; `'#lc=US&ws=2'` -> `{ slot: 2, mode: 'empty', keepSlots: null }`; `'#ws=1&wsmode=bogus'` -> `{ slot: 1, mode: 'empty', keepSlots: null }`.
    - `keep is read only for the launch window`: `'#ws=1&wsmode=restore&keep=0.1'` -> keepSlots `null`; `'#ws=0&wsmode=launch&keep=0.1'` -> `[0, 1]`; `'#ws=0&wsmode=launch&keep=0.x'` -> `null`; `'#ws=0&wsmode=launch&keep=100'` -> `null`.
    - `the locale regex still reads lc with the new parameters`: `'#lc=US&ws=1&wsmode=restore&keep=0.1'.match(/lc=([A-Z]{2})/)?.[1] === 'US'`.
    - `staleWorkspaceKeys keeps listed slots and ignores other keys`: keys `['promax.workspace.0', 'promax.workspace.1', 'promax.workspace.7', 'promax.workspace.x', 'promax.workspace.100', 'pinned-repositories']`, keep `[0, 7]` -> `['promax.workspace.1']`.
  - `window-session-test.ts`:
    - `parse returns the empty session for null, malformed JSON, another version or a wrong shape`: `null`, `'{'`, `'{"version":2,"openSlots":[0]}'`, `'{"version":1,"openSlots":"0"}'` each deep-equal `emptyWindowSession`.
    - `parse drops invalid slots and duplicates and sorts`: `'{"version":1,"openSlots":[3,1,1,-1,100,2.5,"4"],"focusedSlot":3}'` -> `{ openSlots: [1, 3], focusedSlot: 3 }`.
    - `parse drops a focused slot that is not open`: `focusedSlot: 5` with `openSlots: [0]` -> `null`.
    - `serialize round-trips`: `{ openSlots: [0, 2], focusedSlot: 2 }`.
    - `withWindowOpened adds a slot once and keeps the order`: `[0, 2]` + 1 -> `[0, 1, 2]`; + 2 -> the same object.
    - `withWindowClosed removes the slot and its focus`: `{ [0, 1], 1 }` close 1 -> `{ [0], null }`; close 5 -> the same object.
    - `withFocusedSlot ignores a slot that is not open`.
    - `the plan restores every open slot and the saved focus`: `{ [0, 2], 2 }` -> `{ slots: [0, 2], focusSlot: 2 }`.
    - `the plan opens slot 0 alone for an empty session`: -> `{ slots: [0], focusSlot: null }`.
    - `the plan opens slot 0 alone after an import`: `{ [1, 2], 2 }` with `importPending: true` -> `{ slots: [0], focusSlot: null }`.
    - `the plan keeps a session without slot 0`: `{ [1, 3], null }` -> `{ slots: [1, 3], focusSlot: null }`. (The launch window then takes slot 1; slot 0 is not opened.)
  - `window-routing-test.ts` (normalize `p => p.replace(/\/+$/, '')`, separator `'/'`):
    - `an active path wins over a background tab`: w1 `{ activePath: '/r/a', tabPaths: ['/r/a'] }`, w2 `{ activePath: '/r/b', tabPaths: ['/r/b', '/r/a'] }`, target `/r/a` -> 1, whichever order the candidates come in.
    - `a background tab routes to its window`: target `/r/c` with w2 tabs `['/r/b', '/r/c']` -> 2.
    - `a folder inside a repository routes to that repository`: `/r/c/src` -> 2.
    - `the most specific repository wins`: w1 tabs `['/r']`, w2 tabs `['/r/nested']`, target `/r/nested/x` -> 2.
    - `the first candidate wins a tie`.
    - `a path that only shares a prefix does not match`: `/r/ab` against tab `/r/a` -> null.
    - `no candidates or no match gives null`.
  - `window-placement-test.ts` (work area `{ x: 0, y: 25, width: 2560, height: 1415 }`):
    - `cascades from the opener`: opener `{ 100, 100, 1200, 800 }` -> `{ 128, 128, 1200, 800 }`.
    - `places the window under the drop point`: opener `{ 100, 100, 1200, 800 }`, at `{ 1300, 400 }` -> `{ x: 1180, y: 388, width: 1200, height: 800 }`.
    - `a drop near the right edge keeps the window on screen`: same opener, at `{ 2500, 400 }` -> `{ x: 1360, y: 388, width: 1200, height: 800 }`.
    - `moves the window back into the work area`: opener `{ 1400, 700, 1200, 800 }` -> `{ x: 1360, y: 640, width: 1200, height: 800 }`.
    - `a window larger than the work area goes to its top-left`: opener `{ 0, 0, 3000, 2000 }` -> `{ x: 0, y: 25, width: 3000, height: 2000 }`.
  - `tab-move-test.ts`:
    - `only opened and focused release the source tab`: all five results.
    - `failure messages`: `moveTabFailureMessage('opened') === null`, and the three texts above exactly.
    - `isAdoptTabResult accepts only the three results`: `'opened'`, `'focused'`, `'failed'` -> true; `'timed-out'`, `1`, `null` -> false.
    - `labels name the window, its repository and the other tabs`: `[{ windowId: 7, slot: 1, activeRepositoryName: 'repo-a', tabCount: 3 }, { windowId: 4, slot: 0, activeRepositoryName: 'repo-b', tabCount: 1 }, { windowId: 9, slot: 2, activeRepositoryName: null, tabCount: 0 }]` -> `[{ 4, 'Window 1: repo-b' }, { 7, 'Window 2: repo-a and 2 more' }, { 9, 'Window 3' }]`.
    - `the drop goes to the first visible window under the cursor`: source 1 `{ 0, 0, 800, 600 }`, window 2 `{ 700, 0, 800, 600 }`, cursor `{ 750, 10 }`. Order `[1, 2]` -> `{ kind: 'source' }`; order `[2, 1]` -> `{ kind: 'window', windowId: 2 }`.
    - `a hidden window does not take the drop`: window 2 invisible, cursor `{ 1000, 10 }` -> `{ kind: 'outside', x: 1000, y: 10 }`.
    - `the right and bottom edges are outside`: cursor `{ 800, 600 }`, only the source -> outside.
    - `moveTargetForDrop`: source -> null; outside with 1 tab -> null; outside with 2 tabs -> `{ kind: 'new-window', at: { x, y } }`; window 5 with 1 tab -> `{ kind: 'window', windowId: 5 }`.
    - `canMoveTabToNewWindow needs two tabs and a movable repository`.

  **Check:** `npm run test:unit -- <each file>` fails only on the new tests ("not a function" or assertion errors).
- [ ] **Step 2: Implement** the four new modules and the `window-slot.ts` additions. **Check:** every file above passes.
- [ ] **Step 3: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0; the full-suite pass count is the previous count plus the new tests.
- [ ] **Step 4: Commit** `feat(workspace): add pure helpers for windows, sessions, routing and tab moves` (trailer).

### Task 19b: Each window starts its workspace by its launch mode (renderer)

Goal:
- The renderer reads its launch mode from the hash.
- A window that is not the launch window never selects a repository by itself.
- The launch window removes stale workspace keys and is the only one to show launch prompts.

With no `wsmode` in the hash (the main process before 19c), slot 0 behaves as in Phase 2. A slot ≠ 0 defaults to `'empty'`: it clears its key as in Phase 2, and it also no longer falls back to the last selected repository. This is the fix for conflict 5.

**Files:**
- Modify: `app/src/lib/stores/app-store.ts`, `app/src/lib/app-state.ts`, `app/src/ui/index.tsx`, `app/src/ui/app.tsx`, `app/test/helpers/app-store-workspace-harness.ts` (RV, 15b).
- Create: `app/test/unit/stores/app-store-window-launch-test.ts`.

**Interfaces:**
```ts
// app-store.ts (RV: 15b constructor, restoreWorkspace, updateRepositorySelectionAfterRepositoriesChanged)
constructor(/* 12 upstream parameters */, workspaceSlot: number = 0,
  restoreMode: WorkspaceRestoreMode = workspaceSlot === 0 ? 'launch' : 'empty')
private readonly restoreMode: WorkspaceRestoreMode
/** True in a 'restore' or 'empty' window until a repository is first selected there: no automatic selection meanwhile. */
private suppressFallbackSelection: boolean
// app-state.ts, IAppState
/** Whether this window is the first window of the launch (restoreMode 'launch'). */
readonly isLaunchWindow: boolean
// harness (RV): createWorkspaceAppStore(options?: { readonly workspaceSlot?: number; readonly restoreMode?: WorkspaceRestoreMode })
```
Changes:
- `restoreWorkspace`: `'empty'` -> `localStorage.removeItem(workspaceStorageKey(slot))`, and the workspace stays empty. `'launch'` and `'restore'` -> the 15b slot 0 path (deserialize, then `resizePanes`), for any slot.
- `updateRepositorySelectionAfterRepositoriesChanged`: after the 15b match and the workspace's active repository, run the upstream fallback only when `!this.suppressFallbackSelection`.
- `_selectRepository`: for a non-null repository, set `this.suppressFallbackSelection = false` before the 15b workspace hook.
- `getState()`: `isLaunchWindow: this.restoreMode === 'launch'`.
- `ui/index.tsx`:
  - `const windowLaunch = parseWindowLaunchOptions(location.hash)` replaces 15b's `parseWorkspaceSlot(location.hash)`.
  - Right after the import-reset `try` block: when `windowLaunch.keepSlots !== null`, remove every `staleWorkspaceKeys(<all localStorage keys>, windowLaunch.keepSlots)` key, in its own `try`/`catch` with `log.error('Could not remove stale workspace keys', e)`.
  - Pass `windowLaunch.slot, windowLaunch.mode` as the 13th and 14th `AppStore` arguments.
- `app.tsx` `performDeferredLaunchActions`: show the `MoveToApplicationsFolder` popup and call `setOnOpenBanner()` only when `this.state.isLaunchWindow`. Emoji, stats and LFS filters run as now.

- [ ] **Step 1: Harness option** `restoreMode`, passed as the 14th argument when given (RV). **Check:** the 15b tests in `app-store-workspace-test.ts` still pass unchanged. That includes "a window slot other than 0 starts empty and clears its saved workspace": the default mode for slot ≠ 0 is `'empty'`.
- [ ] **Step 2: Tests first** in `app-store-window-launch-test.ts`.

  Setup:
  - `localStorage.clear()` in `beforeEach`.
  - A local helper `simulateLaunch(h)` replays startup:
    1. `await h.appStore._selectRepository(null)`
    2. `h.appStore['workspace'] = emptyWorkspace`
    3. `h.appStore['restoreWorkspace'](await h.repositoriesStore.getAll())`
    4. `h.appStore['updateRepositorySelectionAfterRepositoriesChanged']()`
    5. Settle the un-awaited select. Use the same wait the 15b test file uses after `updateRepositorySelectionAfterRepositoriesChanged` (RV).

  Tests:
  - `the launch window falls back to the last selected repository when nothing is saved`: slot 0 `'launch'`; add A and B; `localStorage.removeItem('promax.workspace.0')`; `localStorage.setItem('last-selected-repository-id', String(B.id))`; `simulateLaunch`. Then `getState().selectedState?.repository.id === B.id` and the tabs are `[B]`.
  - `a restored window restores its own slot`: slot 2 `'restore'`; save `serializeWorkspace(<tabs A, B, active B>)` under `promax.workspace.2`; `simulateLaunch`. Then 2 tabs, selected B.
  - `a restored window with nothing saved stays empty`: slot 2 `'restore'`; last selected = A; `simulateLaunch`. Then `selectedState === null` and `workspace === emptyWorkspace`.
  - `a window opened for a repository removes its saved workspace and stays empty`: slot 1 `'empty'`; `promax.workspace.1` holds a workspace; `simulateLaunch`. Then `localStorage.getItem('promax.workspace.1') === null` and `selectedState === null`.
  - `adding repositories does not select one in a window opened for a repository`: slot 1 `'empty'`; add A and B through the harness. Then `selectedState === null`.
  - `a window opened for a repository shows only what is opened in it`: slot 1 `'empty'`; last selected = A; `_selectRepository(B, false)`. Then the tabs are `[B]`.
  - `after its first repository a window falls back like upstream`: slot 1 `'empty'`; add A and B; `_selectRepository(B)`; `repositoriesStore.removeRepository(B)`. Then selected `A.id` (last selected B is gone, so the first repository) and the tabs are `[A]`.
  - `isLaunchWindow is true only in the launch window`: modes launch / restore / empty -> true / false / false.

  **Check:** the file fails (assertion errors); all other suites are unchanged.
- [ ] **Step 3: Implement** the store, the state, `ui/index.tsx` and `app.tsx`. **Check:** the Step 2 file and `app-store-workspace-test.ts` pass; tsc exit 0.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit -- app/test/unit/stores/app-store-indicators-test.ts`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 5: Commit** `feat(workspace): start each window's workspace by its launch mode` (trailer).

### Task 19c: Window lifecycle in the main process (session, restore, bounds)

Goal: the main process remembers which window slots are open, restores all of them at launch (launch window first), places new windows sensibly, and gives every slot its own saved bounds.

**Files:**
- Create: `app/src/main-process/window-session-file.ts`, `app/src/main-process/window-restore.ts`.
- Test: `app/test/unit/main-process/window-session-file-test.ts`, `app/test/unit/main-process/window-restore-test.ts`.
- Modify: `app/src/main-process/app-window.ts` (RV, 15b), `app/src/main-process/main.ts` (RV, 15b).

**Interfaces:**
```ts
// window-session-file.ts (fs only, no electron import; the caller passes app.getPath('userData'))
export const WindowSessionFileName = '.promax-window-session.json'
/** Missing, unreadable or invalid -> emptyWindowSession. Never throws. */
export function readWindowSession(userDataDir: string): IWindowSession
/** Writes `<name>.tmp` with writeFileSync, then renameSync over the file. Logs (log.error) and swallows errors. */
export function writeWindowSession(userDataDir: string, s: IWindowSession): void

// window-restore.ts (no electron import)
export interface ICreateWindowOptions {
  readonly mode: WorkspaceRestoreMode
  readonly slot?: number                          // default: lowestFreeSlot(open slots and reserved slots)
  readonly keepSlots?: ReadonlyArray<number>      // launch window only
  readonly placement?: IRect | null               // 'empty' windows: explicit bounds (drop point)
}
export interface IRestorableWindow {
  readonly workspaceSlot: number
  onDidLoad(fn: () => void): void
  onClosed(fn: () => void): void
  revealAndFocus(): void
}
export interface IWindowRestoreDeps {
  createWindow(options: ICreateWindowOptions): IRestorableWindow
  /** Slots planned but not created yet; slot allocation for other new windows skips them. */
  readonly reservedSlots: Set<number>
}
/** Creates the launch window at once: { mode: 'launch', slot: plan.slots[0], keepSlots: plan.slots }; puts plan.slots[1..] in reservedSlots.
 *  When the launch window has loaded, creates each other slot in ascending order with { mode: 'restore', slot }, deleting it from reservedSlots first.
 *  When every one of them has loaded or closed, calls revealAndFocus on the window of plan.focusSlot if it is still open. Returns the launch window. */
export function restoreWindows(plan: IWindowRestorePlan, deps: IWindowRestoreDeps): IRestorableWindow

// app-window.ts (RV: 15b constructor)
public constructor(public readonly launch: IWindowLaunchOptions, placement: IRect | null = null)
public get workspaceSlot(): number                         // this.launch.slot
public getBounds(): Electron.Rectangle
// windowStateKeeper({ file: launch.slot === 0 ? 'window-state.json' : `window-state-${launch.slot}.json`, defaultWidth, defaultHeight, maximize: false })
// placement !== null: x/y/width/height come from placement, and shouldMaximizeOnShow = false; savedWindowState.manage(window) still runs
// loadURL hash: `#lc=${encodeURIComponent(localeCountryCode)}&${windowLaunchHashParameters(this.launch)}`

// main.ts
function createWindow(options: ICreateWindowOptions, onWindowDidLoad?: OnDidLoadFn): AppWindow
let windowSession: IWindowSession = emptyWindowSession
const reservedSlots = new Set<number>()
/** Set by before-quit, handleUncaughtException and restart-app; cleared by cancel-quitting. No session writes while set. */
let isSessionFrozen = false
function saveWindowSession(next: IWindowSession): void      // no-op when frozen or next === windowSession; else assign and writeWindowSession
```
Main-process behaviour:
- `ready`:
  1. Read `const session = readWindowSession(app.getPath('userData'))`.
  2. Plan with `planWindowRestore(session, { importPending: isImportStateResetPending() })`.
  3. Save `{ openSlots: plan.slots, focusedSlot: null }`.
  4. `restoreWindows(plan, { createWindow: o => createWindow(o), reservedSlots })` replaces the plain `createWindow()`.
- `createWindow`:
  - `slot = options.slot ?? lowestFreeSlot([...windows' slots, ...reservedSlots])`.
  - `launch = { slot, mode: options.mode, keepSlots: options.keepSlots ?? null }`.
  - For mode `'empty'` with no `placement`, the bounds are `placeNewWindow(opener.getBounds(), null, screen.getDisplayMatching(openerBounds).workArea)`, where `opener = getTargetWindow()`. With no opener there is no placement.
  - `saveWindowSession(withWindowOpened(windowSession, slot))`.
  - In `onClosed`: `saveWindowSession(withWindowClosed(windowSession, slot))`. Frozen sessions ignore it.
- `app.on('before-quit')`: first `saveWindowSession(withFocusedSlot(windowSession, <slot of lastFocusedWindowId's window> ?? null))`, then `isSessionFrozen = true`.
- `handleUncaughtException`: `isSessionFrozen = true` before it destroys the windows.
- `ipcMain.on('restart-app')`: `isSessionFrozen = true` before `app.relaunch()`.
- `ipcMain.on('cancel-quitting')`: also `isSessionFrozen = false`.
- Existing callers:
  - `open-repository-in-new-window` and `handleCLIAction` with `forceNewWindow` -> `createWindow({ mode: 'empty' }, ...)`.
  - `activate` with no windows -> `createWindow({ mode: 'launch' })` (no keepSlots, so no key removal).
- `pendingOnDidLoadFns` is unchanged. The launch window loads first, so it receives the queued CLI or URL actions, as today.

- [ ] **Step 1: Tests first.**
  - `window-session-file-test.ts` (a temp dir from `fs.mkdtempSync(path.join(os.tmpdir(), 'promax-session-'))`, removed in `afterEach`):
    - `reads the empty session when the file is missing`.
    - `writes and reads back a session` (`{ [0, 2], 2 }`).
    - `reads the empty session from a corrupt file` (file text `not json`).
    - `leaves no temporary file behind` (`readdirSync` lists only the session file).
    - `a failed write does not throw` (directory `<tmp>/missing/deeper`).
  - `window-restore-test.ts` (fake windows record `onDidLoad` and `onClosed` callbacks and count `revealAndFocus`):
    - `opens only the launch window until it has loaded`: plan `{ slots: [0, 2, 5], focusSlot: 2 }` -> one create with `{ mode: 'launch', slot: 0, keepSlots: [0, 2, 5] }`; `reservedSlots` is `{2, 5}`.
    - `opens the other windows after the launch window has loaded`: fire its load -> creates `{ mode: 'restore', slot: 2 }`, then `{ mode: 'restore', slot: 5 }`; `reservedSlots` is empty.
    - `focuses the saved window once every window has loaded`: no focus after slot 2 loads; one `revealAndFocus` on slot 2's window after slot 5 loads.
    - `a window that closes before it loads does not block the focus`: slot 5 closes instead -> slot 2 is focused.
    - `a focused slot whose window closed is not focused`.
    - `a single-window plan reserves nothing and focuses nothing`.
    - `the launch window can be a slot other than 0`: plan `{ slots: [1, 3], focusSlot: null }` -> first create `{ mode: 'launch', slot: 1, keepSlots: [1, 3] }`.

  **Check:** both files fail first.
- [ ] **Step 2: Implement** both modules. **Check:** both files pass.
- [ ] **Step 3: `AppWindow`** launch options, per-slot state file, placement, `getBounds`. **Check:** tsc exit 0; a code search of `app-window.ts` finds `window-state-${` and `windowLaunchHashParameters(`.
- [ ] **Step 4: `main.ts`** changes as listed. **Check:**
  - tsc exit 0.
  - A code search of `main.ts` finds no `createWindow()` without options and no `new AppWindow(` outside `createWindow`.
  - `isSessionFrozen = true` appears in `before-quit`, `handleUncaughtException` and the `restart-app` handler.
  - `git diff --stat` shows no change under `app/src/main-process/profile-import*`.
- [ ] **Step 5: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0. (No launch in this task; Task 19k scenarios 7-8 run it.)
- [ ] **Step 6: Commit** `feat(windows): restore every window of the last session and give each its own bounds` (trailer).

### Task 19d: Keep the repository list in step across windows

Goal: a repository added, removed, renamed or re-associated in one window appears in every other window within about a second. This goes through a coalesced relay in the main process, and a reload never echoes back.

**Files:**
- Create: `app/src/lib/workspace/shared-state-sync.ts`.
- Test: `app/test/unit/workspace/shared-state-sync-test.ts`.
- Modify: `app/src/lib/stores/repositories-store.ts`, `app/test/unit/repositories-store-test.ts`, `app/src/lib/ipc-shared.ts`, `app/test/unit/ipc-contract-test.ts`, `app/src/ui/main-process-proxy.ts`, `app/src/main-process/main.ts`, `app/src/ui/index.tsx`.

**Interfaces:**
```ts
// shared-state-sync.ts
export type SharedStateKind = 'repositories' | 'accounts'
export const SharedStateNotifyDelayMs = 250
export function isSharedStateKind(value: unknown): value is SharedStateKind
export interface INotifierTimers<H> { setTimeout(fn: () => void, ms: number): H; clearTimeout(handle: H): void }
export interface ICoalescedNotifier { notify(kind: SharedStateKind): void; dispose(): void }
/** The first notify of a kind starts a timer of delayMs; further notifies of that kind before it fires are merged; then send(kind) once. */
export function createCoalescedNotifier<H>(send: (kind: SharedStateKind) => void, delayMs: number, timers: INotifierTimers<H>): ICoalescedNotifier

// ipc-shared.ts, RequestChannels
'notify-shared-state-changed': (kind: SharedStateKind) => void   // renderer -> main
'shared-state-changed': (kind: SharedStateKind) => void          // main -> every other window

// repositories-store.ts
/** Re-reads every repository (another window changed the database) and emits them. Not a local change. */
public reload(): void
/** Called after this window changed the repositories database (every path that calls emitUpdatedRepositories). Never for reload(). */
public onDidChangeLocally(fn: () => void): Disposable
// implementation: the current body of emitUpdatedRepositories becomes private queueEmit(); emitUpdatedRepositories() = queueEmit() + emitter.emit('did-change-locally'); reload() = queueEmit()

// main-process-proxy.ts
export const notifySharedStateChanged = sendProxy('notify-shared-state-changed', 1)

// main.ts
ipcMain.on('notify-shared-state-changed', (event, kind) => {
  if (!isSharedStateKind(kind)) { return }
  for (const window of getAppWindows()) {
    if (window.webContents !== event.sender && !window.webContents.isDestroyed()) {
      ipcWebContents.send(window.webContents, 'shared-state-changed', kind)
    }
  }
})

// ui/index.tsx
const sharedStateNotifier = createCoalescedNotifier(notifySharedStateChanged, SharedStateNotifyDelayMs,
  { setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: handle => window.clearTimeout(handle) })
repositoriesStore.onDidChangeLocally(() => sharedStateNotifier.notify('repositories'))
ipcRenderer.on('shared-state-changed', (_, kind) => { if (kind === 'repositories') { repositoriesStore.reload() } })
```

- [ ] **Step 1: Tests first.**
  - `shared-state-sync-test.ts` (a recording fake for the timers):
    - `the first notify of a kind sends after the delay`: nothing is sent before the timer fires; then `['repositories']`.
    - `notifies within the delay are merged`: 3 notifies -> 1 send.
    - `each kind is sent on its own`: `repositories` and `accounts` -> 2 sends, one of each.
    - `a notify after the send starts a new delay`: 2 sends in total.
    - `dispose cancels a pending send`.
    - `isSharedStateKind accepts only the two kinds`: `'repositories'`, `'accounts'` -> true; `'preferences'`, `1`, `null` -> false.
  - `repositories-store-test.ts` (add). A second store `new RepositoriesStore(new TestRepositoriesDatabase())` without `reset()` shares the database, like a second window.
    - `local changes are reported`: `addRepository`, `updateRepositoryAlias`, `removeRepository` -> the `onDidChangeLocally` count is 3.
    - `reload emits what another store wrote`: the other store adds `/other/repo`; `repositoriesStore.reload()`; the next `onDidUpdate` list contains `/other/repo`.
    - `a reload is never a local change`: count 0 after `reload()`. This pins the no-echo rule: a broadcast reload can never broadcast again.
    - `upserting unchanged GitHub metadata is not a local change` (in the existing `updating a GitHub repository` describe, with its `endpoint` and `apiRepo`): first `upsertGitHubRepository(endpoint, apiRepo)` -> count 1; the same call again -> still 1. This pins R6: the background refresh in each window must not start a broadcast ping-pong.
  - `ipc-contract-test.ts`: add `'notify-shared-state-changed'` and `'shared-state-changed'` to the request channel list.

  **Check:** the new tests fail; the contract test fails to compile until the channels exist.
- [ ] **Step 2: Implement** the module, the store methods, the channels, the proxy, the main-process relay and the renderer wiring. **Check:** Step 1 files pass; tsc exit 0; a code search finds no `ipcRenderer` or `ipcMain` import from `electron` in the changed files.
- [ ] **Step 3: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 4: Commit** `feat(windows): keep the repository list in step across windows` (trailer).

### Task 19e: Adopt accounts signed in or out in other windows

Goal:
- A sign-in or sign-out in one window shows in every other window without a relaunch.
- Reloading never writes, so it never echoes.
- Reloading never disturbs live credential sessions.

**Files:**
- Modify: `app/src/lib/stores/accounts-store.ts`, `app/src/ui/index.tsx`.
- Create: `app/test/unit/accounts-store-window-sync-test.ts`.

**Interfaces:**
```ts
// accounts-store.ts
/**
 * Brings this window's accounts in line with what other windows persisted. Adopts `users` entries whose key this window
 * has not loaded: it reads their credential as loadFromStore does, then `credentials.restore`, and adds the key to `ownUserKeys`.
 * Forgets accounts this window knows that are gone from `users` (forgetAccountsRemovedElsewhere).
 * Never writes `users`, secure storage or `commit-identity-settings`; never calls `credentials.restore` for a key that is loaded;
 * never deletes an unreadable or unusable credential (that window owns it).
 * Skips entries that loadFromStore would migrate (legacy credential fields, no apiType, an old GHE endpoint) until the next launch.
 * Calls run one after another. Emits onDidUpdate only when the list of account keys or tokens changed.
 */
public reloadFromStorage(): Promise<void>
/** Called after this window wrote `users` (end of save()). Not called by reloadFromStorage. */
public onDidPersist(fn: () => void): Disposable

// ui/index.tsx (after 19d's wiring)
accountsStore.onDidPersist(() => sharedStateNotifier.notify('accounts'))
// in the 'shared-state-changed' listener:
//   kind === 'accounts' -> accountsStore.reloadFromStorage().catch(e => log.error('Could not reload the accounts changed in another window', e))
```

- [ ] **Step 1: Tests first** in `accounts-store-window-sync-test.ts`. Reuse the two-window setup of `account-token-lifecycle-test.ts`: `setup()` and `window(data, secure)` give two `AccountsStore` over one `InMemoryStore` and one `AsyncInMemoryStore`. Copy the helpers, or move them to `app/test/helpers/accounts-two-windows.ts` and import them in both files.
  - `adopts an account another window signed in`: first adds `account`; second opens; first adds `other`; `await second.reloadFromStorage()`. Then `second.getAll()` deep-equals `[account, other]` sorted as the store sorts, and `other`'s token is the one first stored.
  - `forgets an account another window removed`: first adds `account`; second opens; `first.removeAccount(account)`; `second.reloadFromStorage()`. Then `second.getAll()` is `[]`.
  - `reloading writes nothing`: spies on `data.setItem`, `secure.setItem` and `secure.deleteItem` show 0 calls during `reloadFromStorage()`.
  - `emits only when the accounts changed`: a reload with a new account -> 1 update; a second reload -> 0.
  - `skips an account whose credential cannot be read yet`: `secure.getItem` returns null for `other` -> not adopted, and nothing is deleted; once it is readable, the next reload adopts it.
  - `a reload started during another reload runs after it`: two calls without awaiting -> both resolve; `other` is in the list exactly once.
  - `an adopted account removed in this window disappears from the other`: second adopts `other`; `second.removeAccount(other)`; `first.reloadFromStorage()` -> first lacks `other`.
  - `saving notifies onDidPersist and reloading does not`: `addAccount` -> 1; `reloadFromStorage` -> still 1.

  **Check:** the file fails first (TypeError: not a function).
- [ ] **Step 2: Implement.** Factor the per-entry credential read of `loadFromStore` into a private helper that both use; `loadFromStore`'s behaviour is unchanged. **Check:**
  - The Step 1 file passes.
  - `npm run test:unit -- app/test/unit/account-token-lifecycle-test.ts`, `npm run test:unit -- app/test/unit/accounts-store-test.ts` and `npm run test:unit -- app/test/unit/credential-sessions-test.ts` pass unchanged.
- [ ] **Step 3: Wire** `ui/index.tsx`. **Check:** tsc exit 0.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 5: Commit** `feat(windows): adopt accounts signed in or out in other windows` (trailer).

### Task 19f: The main process knows every window's tabs (routing, window list, window count)

Goal:
- Each window reports its tabs to the main process.
- Opening a repository from the CLI, Finder or a second instance goes to the window that has it.
- The main process answers "which other windows exist" and tells every window how many windows are open.

**Files:**
- Modify: `app/src/lib/workspace/window-routing.ts`, `app/test/unit/workspace/window-routing-test.ts`, `app/src/lib/ipc-shared.ts`, `app/test/unit/ipc-contract-test.ts`, `app/src/ui/main-process-proxy.ts`, `app/src/main-process/app-window.ts`, `app/src/main-process/main.ts`, `app/src/ui/app.tsx`, `docs/pro-max/SELECTION-AUDIT.md`.

**Interfaces:**
```ts
// window-routing.ts (additions)
export interface IWindowWorkspaceSummary {
  /** alias ?? name of the focused pane's repository, or null. */
  readonly activeRepositoryName: string | null
  /** Paths of the repositories of every tab, strip order; tabs of unknown repositories are skipped; cloning repositories give their clone path. */
  readonly tabRepositoryPaths: ReadonlyArray<string>
}
export const emptyWindowWorkspaceSummary: IWindowWorkspaceSummary
/** With no tabs (the upstream one-repository path), the selected repository alone. */
export function buildWindowWorkspaceSummary(workspace: IWorkspaceState,
  repositories: ReadonlyArray<Repository | CloningRepository>, selected: Repository | CloningRepository | null): IWindowWorkspaceSummary
export function isSameWindowWorkspaceSummary(a: IWindowWorkspaceSummary, b: IWindowWorkspaceSummary): boolean

// ipc-shared.ts
// RequestChannels:
'set-window-workspace-summary': (summary: IWindowWorkspaceSummary) => void   // renderer -> main
'window-count-changed': (count: number) => void                               // main -> every loaded window
// RequestResponseChannels:
'get-move-tab-targets': () => Promise<ReadonlyArray<IMoveTabTargetWindow>>    // the other loaded, visible windows, ascending slot

// main-process-proxy.ts
export const setWindowWorkspaceSummary = sendProxy('set-window-workspace-summary', 1)
export const getMoveTabTargets = invokeProxy('get-move-tab-targets', 0)

// app-window.ts
public get workspaceSummary(): IWindowWorkspaceSummary          // emptyWindowWorkspaceSummary until set
public setWorkspaceSummary(summary: IWindowWorkspaceSummary): void

// main.ts
const focusOrder = new Array<number>()     // window ids, most recently focused first; 'browser-window-focus' moves an id to the front; onClosed removes it
function windowsByFocus(): ReadonlyArray<AppWindow>   // loaded windows: focusOrder first, then the rest in creation order
// findWindowForRepositoryPath(rawTargetPath) keeps its name and caller (handleCLIAction); body:
//   pickWindowForRepositoryPath(windowsByFocus().map(w => ({ windowId: w.id, activePath: w.selectedRepositoryPath,
//     tabPaths: w.workspaceSummary.tabRepositoryPaths })), rawTargetPath, normalizeRepositoryPath, Path.sep) -> windows.get(id) ?? null
function broadcastWindowCount(): void      // windows.size to every loaded window; called after each window's did-load and in onClosed
// handlers: 'set-window-workspace-summary' -> getAppWindowFromWebContents(event.sender)?.setWorkspaceSummary(summary)
//           'get-move-tab-targets' -> windowsByFocus().filter(w => w.webContents !== event.sender && w.isVisible())
//              .map(w => ({ windowId: w.id, slot: w.workspaceSlot, activeRepositoryName: w.workspaceSummary.activeRepositoryName,
//                           tabCount: w.workspaceSummary.tabRepositoryPaths.length })) sorted by slot
```
`app.tsx`: in `componentDidMount` and `componentDidUpdate`, compute `buildWindowWorkspaceSummary(this.state.workspace, this.state.repositories, this.state.selectedState?.repository ?? null)`. Send it with `setWindowWorkspaceSummary` when it differs (`isSameWindowWorkspaceSummary`) from the last one sent. The upstream `set-window-selected-repository` channel stays as it is: it remains the `activePath` source.

- [ ] **Step 1: Tests first** in `window-routing-test.ts` (add):
  - `the summary lists tab paths in strip order and names the active repository`: tabs A, B, selected B -> `{ activeRepositoryName: 'repo-b', tabRepositoryPaths: [A.path, B.path] }`.
  - `the summary uses the alias as the name`.
  - `without tabs the summary is the selected repository`: empty workspace, selected A -> `{ 'repo-a', [A.path] }`; nothing selected -> `emptyWindowWorkspaceSummary`.
  - `the summary skips tabs of unknown repositories`.
  - `summaries compare by value`.

  Then add the three channels to `ipc-contract-test.ts`. **Check:** the new tests fail first.
- [ ] **Step 2: Implement** the pure additions, the channels, the proxies, `AppWindow`, `main.ts` and `app.tsx`. **Check:**
  - Step 1 passes; tsc exit 0.
  - A code search of `main.ts` finds `pickWindowForRepositoryPath(` inside `findWindowForRepositoryPath`.
  - `broadcastWindowCount()` is called in `createWindow`'s did-load handler and in `onClosed`.
- [ ] **Step 3: Audit.** In `docs/pro-max/SELECTION-AUDIT.md`, set the Task column of rows A01, W01, W02, W03 and W04 to `19f` and add one line to each saying how it is resolved. **Check:** a search of the file finds no `none (Phase 3)` left.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 5: Commit** `feat(windows): route repositories to the window that has their tab` (trailer).

### Task 19g: Moving a tab between windows (protocol)

Goal:
- A tab moves to an existing or a new window. The target window adopts it first, and the source releases it only after the target has confirmed.
- Every failure leaves the tab where it was.

**Files:**
- Create: `app/src/main-process/tab-move-coordinator.ts`.
- Test: `app/test/unit/main-process/tab-move-coordinator-test.ts`, `app/test/unit/stores/app-store-tab-move-test.ts`.
- Modify: `app/src/lib/ipc-shared.ts`, `app/test/unit/ipc-contract-test.ts`, `app/src/ui/main-process-proxy.ts`, `app/src/main-process/main.ts`, `app/src/lib/stores/app-store.ts`, `app/src/ui/dispatcher/dispatcher.ts`, `app/src/ui/index.tsx`.

**Interfaces:**
```ts
// tab-move-coordinator.ts (type-only imports from electron, as authenticated-image-token-resolver.ts)
export const AdoptTabTimeoutMs = 15_000
export interface ITabMoveWindow { readonly id: number; readonly webContents: WebContents }
export interface ITabMoveCoordinatorDeps {
  /** A loaded window by id, or null. */
  findWindow(windowId: number): ITabMoveWindow | null
  /** Creates an 'empty' window (placed at `at` when given, next to the source otherwise) and resolves once it has loaded; null if it closed first. */
  openWindow(source: WebContents, at: { readonly x: number; readonly y: number } | null): Promise<ITabMoveWindow | null>
  /** Closes a window the coordinator opened for a move that did not succeed. */
  closeWindow(window: ITabMoveWindow): void
  readonly timeoutMs?: number      // default AdoptTabTimeoutMs
}
export function createTabMoveCoordinator(deps: ITabMoveCoordinatorDeps): {
  /** Never rejects. Window target equal to the source -> 'failed'. Unknown window, or a new one that closed before loading -> 'target-gone'.
   *  Sends 'adopt-tab'(requestId, repositoryId, path) to the target. Target 'destroyed' before answering -> 'target-gone';
   *  no answer within timeoutMs -> 'timed-out'. A window opened for the move is closed unless the result is 'opened' or 'focused'. */
  move(source: WebContents, request: IMoveTabRequest): Promise<MoveTabResult>
  /** The target's answer. Ignored unless it comes from the window that was asked, for a pending request. A value that fails isAdoptTabResult counts as 'failed'. */
  acceptAdoptResult(sender: WebContents, requestId: number, result: unknown): void
}

// ipc-shared.ts
// RequestChannels:
'adopt-tab': (requestId: number, repositoryId: number, path: string) => void     // main -> target renderer
'adopted-tab': (requestId: number, result: AdoptTabResult) => void                // target renderer -> main
// RequestResponseChannels:
'move-tab-to-window': (request: IMoveTabRequest) => Promise<MoveTabResult>        // source renderer -> main

// main-process-proxy.ts
export const moveTabToWindow = invokeProxy('move-tab-to-window', 1)
export const sendAdoptedTab = sendProxy('adopted-tab', 2)

// app-store.ts
private readonly movingTabIds = new Set<TabId>()
private moveTabToWindowProxy: (request: IMoveTabRequest) => Promise<MoveTabResult> = moveTabToWindow   // seam for tests
private closeWindowProxy: () => void = closeWindow                                                       // seam for tests
/** Target side. Finds the repository by id. When this.repositories lacks it, reads the database once:
 *  this.setRepositories(await this.repositoriesStore.getAll()); this.updateRepositorySelectionAfterRepositoriesChanged().
 *  'failed' when the id is still unknown or normalizePath(repository.path) !== normalizePath(path).
 *  If it already has a tab: _selectRepository(it) -> 'focused'. Else _selectRepository(it) -> 'opened' (the 15b hook opens a tab in the active pane). */
public async _adoptWorkspaceTab(repositoryId: number, path: string): Promise<AdoptTabResult>
/** Source side. 'failed' (proxy not called) when the tab is unknown, already moving, or its repository cannot move (canMoveTab).
 *  Otherwise asks the main process; on shouldReleaseSourceTab(result), _releaseWorkspaceTab(tabId). Returns the result. */
public async _moveWorkspaceTab(tabId: TabId, target: MoveTabTarget): Promise<MoveTabResult>
/** Like 15b _closeWorkspaceTab but allowed to close the last tab. When the workspace is then empty: _selectRepository(null), then this.closeWindowProxy(). */
private async _releaseWorkspaceTab(tabId: TabId): Promise<void>

// dispatcher.ts
public moveTabToWindow(tabId: TabId, target: MoveTabTarget): Promise<MoveTabResult>
public adoptTab(repositoryId: number, path: string): Promise<AdoptTabResult>

// ui/index.tsx
ipcRenderer.on('adopt-tab', (_, requestId, repositoryId, path) => {
  dispatcher.adoptTab(repositoryId, path)
    .catch(e => { log.error('Could not adopt a tab from another window', e); return 'failed' as const })
    .then(result => sendAdoptedTab(requestId, result))
})

// main.ts
const tabMoveCoordinator = createTabMoveCoordinator({
  findWindow: id => { const w = windows.get(id); return w !== undefined && w.isLoaded ? w : null },
  openWindow: (source, at) => new Promise(resolve => {
    // placement: at === null ? undefined (createWindow cascades) : placeNewWindow(<source window>.getBounds(), at, screen.getDisplayNearestPoint(at).workArea)
    // createWindow({ mode: 'empty', placement }, w => resolve(w)); onClosed before did-load -> resolve(null)
  }),
  closeWindow: w => windows.get(w.id)?.closeWindow(),
})
ipcMain.handle('move-tab-to-window', (event, request) => tabMoveCoordinator.move(event.sender, request))
ipcMain.on('adopted-tab', (event, requestId, result) => tabMoveCoordinator.acceptAdoptResult(event.sender, requestId, result))
```

- [ ] **Step 1: Coordinator tests first** in `tab-move-coordinator-test.ts`. Fake windows are `{ id, webContents }`, where the web contents is an `EventEmitter` with `send = mock.fn()` and `isDestroyed = () => false`, as in `authenticated-image-token-resolver-test.ts`.
  - `asks an existing window and resolves with its answer`: `send` gets `['adopt-tab', 0, 7, '/r/a']`; `acceptAdoptResult(target, 0, 'opened')` -> `'opened'`.
  - `ignores answers from other windows and for unknown requests`.
  - `an unknown target window resolves target-gone`.
  - `a target destroyed before answering resolves target-gone`: emit `'destroyed'`.
  - `no answer within the timeout resolves timed-out`: `timeoutMs: 1`.
  - `a late answer after the timeout is ignored`: no throw; a later move gets a fresh request id.
  - `moving to the source window fails`.
  - `a new window is opened and asked`: `openWindow` resolves a fake; answer `'opened'` -> `'opened'`; `closeWindow` not called.
  - `a new window that does not adopt is closed again`: answer `'failed'` -> `'failed'`; `closeWindow` called once with that window.
  - `a new window that closes before loading resolves target-gone`.
  - `an invalid answer counts as failed`: `acceptAdoptResult(target, 0, 'bogus')`.

  **Check:** fails first, then passes after implementing the module.
- [ ] **Step 2: Store tests first** in `app-store-tab-move-test.ts`. Use the 15b harness (RV). Add `moveTabToWindow` and `closeWindow` to the harness's `main-process-proxy` module mock if it lists its exports (RV). Set `appStore['moveTabToWindowProxy']` to a recording fake that returns a chosen result, and `appStore['closeWindowProxy']` to a counter.
  - `adopting opens a tab in the active pane`: A open; adopt `(B.id, B.path)` -> `'opened'`; tabs `[A, B]`; active pane shows B; selected B.
  - `adopting a repository that already has a tab focuses it`: tabs A, B with A active; adopt B -> `'focused'`; 2 tabs; selected B.
  - `adopting reads the database once for an id it does not know`: a second `new RepositoriesStore(new TestRepositoriesDatabase())` adds `/r/new` (another window). Adopt `(itsId, '/r/new')` -> `'opened'`, and that repository is in `getState().repositories`.
  - `adopting with another path or an unknown id fails`: `(B.id, '/elsewhere')` -> `'failed'`; `(999, '/r/x')` -> `'failed'`; tabs unchanged.
  - `a move the target accepted releases the source tab`: tabs A, B; move B with the fake answering `'opened'`. Then tabs `[A]`, and the request deep-equals `{ repositoryId: B.id, path: B.path, target: { kind: 'window', windowId: 3 } }`.
  - `a focused answer also releases the source tab`.
  - `a failed, gone or timed-out move keeps the tab`: each of the three answers -> tabs `[A, B]`.
  - `moving the only tab to another window closes this window`: tabs `[A]`, answer `'opened'` -> `workspace === emptyWorkspace`, `selectedState === null`, `closeWindowProxy` called once.
  - `a second move of the same tab while one runs fails`: the fake returns a pending promise; the second call returns `'failed'`; the fake was called once.
  - `cloning and missing repositories cannot move`: -> `'failed'`; fake not called.

  **Check:** fails first.
- [ ] **Step 3: Implement** the store methods, the dispatcher, the channels and proxies (and add the three channels to `ipc-contract-test.ts`), the `main.ts` coordinator and handlers, and the `ui/index.tsx` listener. **Check:** Steps 1-2 pass; tsc exit 0.
- [ ] **Step 4: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 5: Commit** `feat(windows): move a tab to another window once that window has taken it` (trailer).

### Task 19h: Move from the tab context menu; the strip with one tab when windows share tabs

Goal:
- The tab context menu offers "Move to New Window" and "Move to Window ▸ <other windows>".
- The strip shows a single tab while 2 or more windows are open; that tab's close button closes the window.
- A failed move shows its message.

**Files:**
- Modify: `app/src/ui/workspace/workspace-context-menu.ts` (RV, 16b), `app/test/unit/workspace/workspace-context-menu-test.ts`, `app/src/ui/workspace/workspace-view.ts` (RV, 16a), `app/test/unit/workspace/workspace-view-test.ts`, `app/test/unit/stores/app-store-tab-move-test.ts`, `app/src/lib/app-state.ts`, `app/src/lib/stores/app-store.ts`, `app/src/ui/dispatcher/dispatcher.ts`, `app/src/ui/index.tsx`, `app/src/ui/app.tsx`.

**Interfaces:**
```ts
// workspace-context-menu.ts (RV: 16b buildTabContextMenu(view, index, tabCount, actions: { openInNewWindow, moveLeft, moveRight, close }), DESIGN 10.4 item 12)
export interface ITabContextMenuActions {
  readonly openInNewWindow: () => void
  readonly moveToNewWindow: () => void
  readonly moveToWindow: (windowId: number) => void
  readonly moveLeft: () => void                      // 16b, through reorderTab
  readonly moveRight: () => void
  readonly close: () => void
}
export function buildTabContextMenu(view: IWorkspaceTabView, index: number, tabCount: number,
  moveTargets: ReadonlyArray<{ readonly windowId: number; readonly label: string }>, actions: ITabContextMenuActions): ReadonlyArray<IMenuItem>
// [ 'Open in New Window' (enabled: canMoveTab(view)),
//   'Move to New Window' (enabled: canMoveTabToNewWindow(tabCount, view)),
//   'Move to Window' (submenu: one item per target with its label; enabled: canMoveTab(view) && moveTargets.length > 0; no submenu when empty),
//   separator,
//   'Move Tab Left' (enabled: index > 0), 'Move Tab Right' (enabled: index < tabCount - 1),   // 16b items, DESIGN 9.5
//   separator,
//   'Close Tab' (enabled: tabCount >= 2) ]
// Labels are title case (macOS only). No menu item carries a MenuIDs id.

// workspace-view.ts (RV: 16a shouldShowTabStrip(workspace))
/** tabs >= 2, or tabs >= 1 while windowCount >= 2 (Decision 6). */
export function shouldShowTabStrip(workspace: IWorkspaceState, windowCount: number): boolean

// app-state.ts, IAppState
/** Open app windows, as told by the main process; 1 until told. */
readonly windowCount: number
// app-store.ts
public _setWindowCount(count: number): void          // ignores values that are not integers >= 1; emits only on change
// dispatcher.ts
public setWindowCount(count: number): void
// ui/index.tsx
ipcRenderer.on('window-count-changed', (_, count) => dispatcher.setWindowCount(count))
```
`app.tsx` changes:
- The tab strip's `onContextMenu(tabId)`:
  1. `const targets = moveTargetLabels(await getMoveTabTargets())`; `index` is the tab's position in `tabs` (strip order).
  2. `showContextualMenu(buildTabContextMenu(view, index, tabs.length, targets, { openInNewWindow: (16b), moveLeft: (16b), moveRight: (16b), moveToNewWindow: () => this.moveTab(tabId, { kind: 'new-window', at: null }), moveToWindow: id => this.moveTab(tabId, { kind: 'window', windowId: id }), close: (16b) }))`.
- `private async moveTab(tabId: TabId, target: MoveTabTarget)`: `const result = await this.props.dispatcher.moveTabToWindow(tabId, target)`; then `const message = moveTabFailureMessage(result)`; when it is not null, `this.props.dispatcher.postError(new Error(message))`.
- The strip's close action on the only tab calls `closeWindow()` from `main-process-proxy`. With 2 or more tabs it calls `dispatcher.closeTab` (16b).
- Every `shouldShowTabStrip(ws)` call becomes `shouldShowTabStrip(ws, this.state.windowCount)`.

- [ ] **Step 1: Tests first.**
  - `workspace-context-menu-test.ts`: update the 16b tests to the new signature, then add:
    - `lists Open in New Window, Move to New Window, Move to Window and Close Tab`: labels in this order, including the two Move Tab items and their separators (DESIGN 10.4 item 12): Open in New Window, Move to New Window, Move to Window, separator, Move Tab Left, Move Tab Right, separator, Close Tab.
    - `Move to New Window needs two tabs`.
    - `Move to Window lists the other windows and calls back with the window id`: targets `[{ 4, 'Window 1: repo-b' }, { 7, 'Window 2: repo-a and 2 more' }]`; the submenu labels equal those; the second item's action calls `moveToWindow(7)`.
    - `Move to Window is disabled when no other window is open`.
    - `the move items are disabled for cloning and missing repositories`.
  - `workspace-view-test.ts`: `the strip shows one tab while another window is open`: (1 tab, 2 windows) -> true; (1, 1) -> false; (0, 2) -> false; (2, 1) -> true.
  - `app-store-tab-move-test.ts` (add): `the window count is in the state and ignores invalid values`: 2 -> 2; then 0 -> still 2; then 1.5 -> still 2.

  **Check:** fail first.
- [ ] **Step 2: Implement** the menu, the view rule, state, store, dispatcher, `ui/index.tsx` and `app.tsx`. **Check:** Step 1 passes; tsc exit 0; a code search finds no `shouldShowTabStrip(` call with one argument.
- [ ] **Step 3: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 4: Commit** `feat(windows): move tabs from the tab context menu and show the strip while windows share tabs` (trailer).

### Task 19i: Window > Move Tab to New Window

Goal: the Window menu gains a "Move Tab to New Window" item for the active tab. It is enabled with two or more tabs and a movable repository, and it disables itself like every menu item while a dialog is open.

**Files:**
- Modify: `app/src/models/menu-ids.ts`, `app/src/main-process/menu/menu-event.ts`, `app/src/main-process/menu/build-default-menu.ts`, `app/src/lib/menu-update.ts`, `app/src/lib/workspace/workspace-menu-state.ts` (RV, 16b), `app/test/unit/workspace/workspace-menu-state-test.ts`, `app/test/unit/main-process/menu-test.ts`, `app/src/ui/app.tsx`.

**Interfaces:**
```ts
// menu-ids.ts and menu-event.ts: add 'move-tab-to-new-window' to both unions
// build-default-menu.ts, darwin Window menu, after the 16b close item:
//   [ minimize, zoom, close (CmdOrCtrl+Alt+Shift+W, 16b), separator,
//     { label: 'Move Tab to New Window', id: 'move-tab-to-new-window', click: emit('move-tab-to-new-window') },
//     separator, front ]
// workspace-menu-state.ts (RV: 16b getWorkspaceMenuState(s), IWorkspaceMenuState)
export interface IWorkspaceMenuState { /* 16b fields */ readonly moveTabToNewWindow: boolean }
export function getWorkspaceMenuState(s: IWorkspaceState, activeTabMovable: boolean): IWorkspaceMenuState
// moveTabToNewWindow: s.tabs.length >= 2 && activeTabMovable
// menu-update.ts: 'move-tab-to-new-window' in allMenuIds; activeTabMovable = the selected repository is a Repository and not missing
// app.tsx onMenuEvent: case 'move-tab-to-new-window': const id = activeTabId(ws); if (id !== null) this.moveTab(id, { kind: 'new-window', at: null })
```

- [ ] **Step 1: Tests first.**
  - `workspace-menu-state-test.ts`: `move tab to new window needs two tabs and a movable active repository`. Cases: (2 tabs, movable) -> true; (1 tab, movable) -> false; (2 tabs, not movable) -> false. Update the 16b calls to pass `true`.
  - `menu-test.ts`:
    - `the Window menu has Move Tab to New Window without an accelerator`: find id `move-tab-to-new-window` in the darwin template; `accelerator` is undefined. Skip off darwin, as the other darwin-only tests do.
    - The 16b test `each workspace accelerator is used exactly once` still passes.

  **Check:** fail first.
- [ ] **Step 2: Implement.** **Check:** Step 1 passes; tsc exit 0; `npm run test:unit -- app/test/unit/main-process/menu-test.ts` passes.
- [ ] **Step 3: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 4: Commit** `feat(windows): add Window > Move Tab to New Window` (trailer).

### Task 19j: Drag a tab out of the strip

Goal: a tab dropped outside its own window moves:
- over another app window, to that window;
- over empty space, to a new window at the drop point (not for the only tab).

Drops inside the source window keep the 16b behaviour (reorder, split).

**Files:**
- Modify: `app/src/ui/workspace/workspace-tab-strip.tsx` (RV, 16b), `app/src/ui/workspace/workspace.tsx` (RV, 16b), `app/test/unit/ui/workspace-tab-strip-test.tsx`, `app/test/unit/ui/workspace-drop-test.tsx`, `app/src/lib/ipc-shared.ts`, `app/test/unit/ipc-contract-test.ts`, `app/src/ui/main-process-proxy.ts`, `app/src/main-process/main.ts`, `app/src/ui/app.tsx`.

**Interfaces:**
```ts
// ipc-shared.ts, RequestResponseChannels
'resolve-tab-drop': () => Promise<TabDropTarget>
// main.ts: tabDropTarget(screen.getCursorScreenPoint(), <sender window id>,
//   windowsByFocus().map(w => ({ windowId: w.id, bounds: w.getBounds(), isVisible: w.isVisible() && !w.isMinimized() })))
//   (AppWindow gets isMinimized already; add nothing else)
// main-process-proxy.ts
export const resolveTabDrop = invokeProxy('resolve-tab-drop', 0)
// WorkspaceTabStrip props (RV: 16b) += onTabDragEnd: (tabId: TabId) => void   // from each tab's onDragEnd
//   dragstart: dataTransfer.setData(TabDragMimeType, tabId) is the ONLY setData call; effectAllowed = 'move'
//   (no text/plain or text/uri-list, so Finder, Terminal and editors refuse the drop and the gesture stays a tab move)
// Workspace props (RV: 16b) += onTabDraggedOut: (tabId: TabId) => void
//   Workspace keeps dropHandledHere: false on its strip's dragstart, true in its reorder drop and split-zone drop handlers;
//   on onTabDragEnd(tabId) it calls onTabDraggedOut(tabId) only when dropHandledHere is false.
//   It accepts tab drags from other windows: onDragOver on .workspace with TabDragMimeType in dataTransfer.types while no local
//   drag runs -> preventDefault and dropEffect = 'move'; onDrop then -> preventDefault only (the source window moves the tab).
//   The strip's reorder drop ignores tab ids it does not render.
// app.tsx
private onTabDraggedOut = async (tabId: TabId) => {
  const target = moveTargetForDrop(await resolveTabDrop(), this.state.workspace.tabs.length)
  if (target !== null) { await this.moveTab(tabId, target) }
}
```

- [ ] **Step 1: Tests first.** Use `fireEvent` with a `dataTransfer` stub that records `setData` and exposes `types`, as in the 16b tests.
  - `workspace-tab-strip-test.tsx`:
    - `dragstart sets only the tab type`: exactly one `setData` call, with `TabDragMimeType`.
    - `dragend reports the tab`: `onTabDragEnd` is called with its id.
  - `workspace-drop-test.tsx`:
    - `a drag that ends without a drop here is dragged out`: dragstart then dragend -> `onTabDraggedOut(id)`.
    - `a drag that ends after a reorder drop is not dragged out`.
    - `a drag that ends after a split-zone drop is not dragged out`.
    - `a tab dragged in from another window is accepted on dragover`: no local dragstart; dragover with `types: [TabDragMimeType]` -> `defaultPrevented` is true.
    - `a drop from another window neither reorders nor splits`: `onReorder` and `splitTab` are not called.
  - Add `'resolve-tab-drop'` to `ipc-contract-test.ts`.

  **Check:** fail first.
- [ ] **Step 2: Implement** the components, the channel, the proxy, the main-process handler and the `app.tsx` handler. **Check:** Step 1 passes; tsc exit 0.
- [ ] **Step 3: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0. Real cross-window dragging cannot be automated. 19k lists it for the owner's manual check.
- [ ] **Step 4: Commit** `feat(windows): drag a tab out of the strip to move it to another or a new window` (trailer).

### Task 19k: Phase 3 end-to-end tests and acceptance record

Goal: prove the Phase 3 acceptance in the real app, under the isolation wrapper:
- the same repository in two windows;
- a move to a new window and back;
- the repository list kept consistent;
- routing;
- restore of every window;
- a closed window not restored.

Then record the results.

**Files:**
- Create: `app/test/e2e/windows.e2e.ts`, `app/test/e2e/windows-helpers.ts`.
- Modify: `app/test/e2e/workspace-helpers.ts` (RV, Task 18: `savedWorkspace(page)` gets a `slot` parameter, default 0), `docs/pro-max/PROGRESS.md`.

**Interfaces:**
```ts
// workspace-helpers.ts (RV: 18)
export async function savedWorkspace(page: Page, slot: number = 0): Promise<unknown>   // JSON.parse(localStorage.getItem(`promax.workspace.${slot}`))

// windows-helpers.ts
export const WindowsUserDataDir: string      // path.join(os.tmpdir(), 'github-desktop-pw-e2e-windows'): not the fixture's dir, not Task 18's
/** parseWorkspaceSlot(new URL(page.url()).hash). Windows are told apart by slot, never by the order of 'window' events. */
export function windowSlotOf(page: Page): number
export function pageForSlot(app: ElectronApplication, slot: number): Page | undefined
/** Polls app.windows() until `count` pages are open (and app.evaluate counts as many visible BrowserWindows); fails after timeoutMs. */
export async function waitForWindowCount(app: ElectronApplication, count: number, timeoutMs?: number): Promise<void>   // default 30_000
/** Runs `action` and resolves with the window it opens, once `.workspace-tab` or `#desktop-app-container` content is visible. */
export async function nextWindow(app: ElectronApplication, action: () => Promise<void>): Promise<Page>
/** One-shot patch of Menu.prototype.popup in the main process (test code only): the next popup clicks the item reached through
 *  `labels` (exact label, or starts-with for the last one) and restores the original popup. With no match it calls the popup's callback. */
export async function chooseNextContextMenuItem(app: ElectronApplication, labels: ReadonlyArray<string>): Promise<void>
export async function tabNames(page: Page): Promise<ReadonlyArray<string>>   // .workspace-tab[data-repository-name] in DOM order
/** app.evaluate(({ app }, argv) => app.emit('second-instance', {}, argv, process.cwd()), ['electron', ...args]): the real handler, no second process. */
export async function emitSecondInstance(app: ElectronApplication, args: ReadonlyArray<string>): Promise<void>
export async function workspaceKeys(page: Page): Promise<ReadonlyArray<string>>   // localStorage keys starting with 'promax.workspace.', sorted
```
Use Task 18's `launchIsolatedApp`, `createTempRepository`, `completeWelcomeFlow`, `addLocalRepository`, `emitMenuEvent` and `tabFor` (RV) for the git identity, the welcome flow and repository creation. Do not write identities or addresses in this spec.

Scenarios: one `test.describe.serial`. Repositories `repo-a` to `repo-d` live under a fresh temp root. `beforeAll` launches with `launchIsolatedApp({ userDataDir: WindowsUserDataDir, freshUserData: true })` and no `cliOpen`. Window w1 is slot 0.
1. `Open in New Window opens a window with only that repository`:
   - Run the welcome flow; add repo-a, repo-b and repo-c in w1; click repo-a's tab.
   - `w2 = nextWindow(() => emitMenuEvent(w1, 'open-new-window'))`.
   - Expect `windowSlotOf(w2) === 1` and `tabNames(w2)` = `['repo-a']`. The strip is visible because 2 windows are open.
   - Expect `tabNames(w1)` = `['repo-a', 'repo-b', 'repo-c']`.
   - Expect no `button:has-text("Not Now")` in w2 within 3 s (19b).
2. `Move Tab to New Window moves the tab`:
   - Click repo-b's tab in w1; `w3 = nextWindow(() => emitMenuEvent(w1, 'move-tab-to-new-window'))`.
   - Expect slot 2 and `tabNames(w3)` = `['repo-b']`.
   - Expect `tabNames(w1)` = `['repo-a', 'repo-c']`, polled with `expect.poll` up to 5 s.
3. `moving the only tab back closes the emptied window`:
   - `chooseNextContextMenuItem(app, ['Move to Window', 'Window 1'])`; right-click `tabFor(w3, 'repo-b')`.
   - Expect w3's `close` event within 10 s, `tabNames(w1)` to contain `repo-b`, and `waitForWindowCount(app, 2)`.
4. `a repository added in one window appears in the other`:
   - `addLocalRepository(w2, repo-d)` -> `tabNames(w2)` = `['repo-a', 'repo-d']`.
   - `emitMenuEvent(w1, 'choose-repository')` -> `w1.locator('.repository-list-item').filter({ hasText: 'repo-d' })` visible within 5 s; press Escape.
5. `removing a repository in one window closes its tab in the other`:
   - In w2 open repo-c (choose-repository, filter `repo-c`, Enter).
   - `emitMenuEvent(w2, 'remove-repository')`; in `dialog#confirm-remove-repository` click the `Remove` button.
   - Expect `tabNames(w1)` without `repo-c` within 5 s.
6. `a repository open in another window is routed there`:
   - Click repo-a's tab in w1, so repo-b is a background tab there. Bring w2 to front.
   - `emitSecondInstance(app, ['--cli-open=' + <repo-b path>])`.
   - Expect `tabFor(w1, 'repo-b')` to have `aria-selected="true"` within 5 s, `tabNames(w2)` unchanged, and 2 windows.
7. `relaunch restores every window with its tabs, panes and widths`:
   - Record `savedWorkspace(page, slot)` and `tabNames(page)` for slots 0 and 1.
   - `app.close()` (this runs `app.quit()`).
   - Relaunch with `freshUserData: false`; `waitForWindowCount(app, 2)`.
   - Per slot: the saved workspace deep-equals the recorded one, and the tab names are equal.
   - Log the time from the launch call to both windows showing `.workspace-tab` (R8).
8. `a window closed before quitting is not restored and its saved workspace is removed`:
   - Close the slot 1 window through `app.evaluate(({ BrowserWindow }) => ...)`: close the window whose `webContents.getURL()` contains `ws=1&`. Then `waitForWindowCount(app, 1)`.
   - `app.close()`; relaunch.
   - Expect exactly 1 window, its slot is 0, and `workspaceKeys(w1)` = `['promax.workspace.0']`.

Not automated, listed for the owner in PROGRESS.md:
- dragging a tab onto another window and onto the desktop (19j);
- Cmd+` cycling and the Window menu list on macOS;
- a sign-in in one window showing in the other (19e is unit-tested only).

- [ ] **Step 1: Helpers.** `windows-helpers.ts` and the `savedWorkspace` slot parameter. **Check:** `npx tsc --noEmit -p tsconfig.json` exit 0.
- [ ] **Step 2: Spec** `windows.e2e.ts` as specified. **Check:** `npm run lint:src` exit 0.
- [ ] **Step 3: Build** outside the wrapper: `npm run test:e2e:build:unpackaged`. **Check:** exit 0. Do not open `out/`. The fixture fails with "E2E app not found" when the build is missing.
- [ ] **Step 4: Run** under the wrapper:
  1. `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/windows.e2e.ts`
  2. `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/workspace.e2e.ts`
  3. `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/app-launch.e2e.ts`

  **Check:** all report every test passed. A failure is investigated, not retried blindly; scenario 3 fails first if the popup patch does not reach `MenuItem.click`. In that case, report the Electron behaviour and do not change app code to suit the test.
- [ ] **Step 5: Full checks.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 6: Record** in `docs/pro-max/PROGRESS.md`:
  - pass or fail per scenario;
  - the restore time from scenario 7;
  - the owner's manual checks listed above;
  - the known limits: Decisions 7, 8, 9 and 10.

  **Check:** the entry is present.
- [ ] **Step 7: Commit** `test(windows): add the Phase 3 end-to-end scenarios` (trailer). Do not push or tag. The controller tags `promax-p3` and pushes after the review.

---

## Phase 4: Design pass on the new surfaces

### Task 20: Design study and spec

Study Fork and Arc / Safari (websites and screenshots; use the `brand-design-dna`, `apple-design` and `emil-design-eng` skills as guides). Write `docs/pro-max/design/DESIGN.md`: tokens (tab height, radius, density, spacing, motion durations and easing), tab bar, pane header, badges, drag and drop, dark and light themes, reduced motion.

### Task 21: Implement and capture

Implement the design in `_workspace.scss` and the workspace components; capture Playwright screenshots (light and dark) of the tab bar, 1/2/3-pane layouts and drag states into `docs/pro-max/screenshots/`. Mark in `PROGRESS.md` that the owner's review is pending.

Contract changes from `docs/pro-max/design/DESIGN.md` 10.4 that land in this task (the others are folded into 16a, 16b, 17, 18 and 19h):
- **Theme-switch guard (10.4 item 16):** in `app/src/ui/app-theme.tsx` `ensureTheme`, add `theme-switching` to `body` before swapping the theme classes and remove it two animation frames later. The SCSS rule is DESIGN 8.4.
- **Restore flag (10.4 item 18, store change):** add `isWorkspaceRestored: boolean` to `IAppState` (`app/src/lib/app-state.ts`), filled in `getState()` (`app-store.ts` ~2119, next to `workspace`) from the store's existing private `workspaceRestored` flag (~872). It lands after Task 15b, which also changes `app-store.ts`. Test: a store harness (15b) renders before and after `restoreWorkspace()`, and the restored tabs are not entering (DESIGN 7).
- **From the 16a review (deferred minors):** (a) the divider gets `aria-label`, `aria-controls`, `aria-valuemin` (ceil(100 x 480 / (l + r))), `aria-valuemax` and `aria-valuetext` (DESIGN 9.1 and 9.5; 16a renders only `aria-valuenow`, as its brief required); (b) `data-repository-name` on tabs and panes holds the tab view's title, which is the alias when one is set: add a separate `name` to `IWorkspaceTabView` and use it for the attribute (Task 18's selectors rely on the plain name); (c) `.workspace-pane #missing-repository-view` and `#cloning-repository-view` need DESIGN 4.8's `margin-top: 0` (upstream has `-60px`); (d) replace the interim `.workspace-pane-header` height (`--toolbar-height`, 50px, one value in every state so that activating a pane never moves its body) with DESIGN 4.2's 36px row, keeping the rule that no state modifier changes the height, and restyle the dark toolbar buttons inside the header.
- **From the Task 18 run (first real launch, 5 December 2026):** (a) in a compact pane header (a pane between the 480 px minimum and 704 px, e.g. two panes in a window under about 1408 CSS px) the push/pull button is clipped to 0 of 197 px and the branch button shows 213 of 230 px: implement DESIGN 4.2's compact layout so push/pull and the branch button are visible at the 480 px pane minimum, and extend e2e scenario 8 with an assertion that they are really on screen (`toBeInViewport({ ratio })` or a nonzero visible bounding width; `toBeVisible()` passes at 0 px); (b) the divider drag measured fine on a 120 Hz machine (median frame 8.3 ms, worst 10.3 ms, none over 16.7 ms), so DESIGN 4.6's ghost-line fallback is not needed; restyle the divider with live resizing; (c) the split ghost (DESIGN 5.2; needs the pane fractions, which `Workspace` does not have; give it the layout data), Home/End/Delete in the strip, the extra divider keys, drag auto-scroll, `--drag-outside` and focus restore after a context-menu move (deferred from 16b); (d) the e2e launch environment still inherits `GIT_DIR`, `GIT_WORK_TREE` and similar from the caller (only the test helpers' git drops them): make `getE2EEnv` drop them too.
- The view-model additions (`IWorkspaceTabView`, `IPaneHeaderProps`, `IPaneProps`) are DESIGN 10.3. 16a already adds `isCompact`, `isMissing`, `isCloning` and `changedFiles` to `IPaneHeaderProps` (10.4 items 7 and 8), so only the rest is new here.

---

## Phase 5: Hardening and install

**Phase 5 integration rulings (controller, 3 December 2026).** Tasks 22-25 were re-planned in detail (12 tasks, in this execution order: 22a, 22b, 22c, 22d, 23a, 24a, 24b, 25a, 25b, 23b, 23c, 25c). Decisions: D1 the draft PR goes into a frozen branch `pro-max/review-base` (pushed by the controller after a scan) and is created with `--repo ShakoBatiashvili/github-desktop-pro-max` explicit and base != head verified, never into desktop/desktop; D2 review and fixes come before the production build so the owner is needed once; D3 URL-scheme registration is skipped only under `--user-data-dir` (isolated launches never register the Pro Max schemes; dev sign-in keeps working); D4 the first launch of the installed app is ONE continuous owner session and an owner checklist, never an agent step (the owner decides whether to quit the real GitHub Desktop for the first import); D5 (deviates from the earlier "three independent reviewers") the final review is TWO parallel read-only opus reviewers: (1) whole-branch correctness and quality, triaging ALL deferred minors in the ledger; (2) a security review (accounts adopt/forget across windows in 19e, keychain names, the restricted importer, the IPC relay, secrets and identity in tracked files, the push scan); D6-D10 no fault-injection hook, CPU/descriptor/memory targets with hard limits in 22d, delete the git-ignored `dist/` after install (it inlines the OAuth secret), keep the dead win32 dependencies, X02 / duplicate DOM ids / commit drafts documented not fixed. Also in the final report: drag from the repository list to split is not in v1 (tab drag and Cmd+click are).

### Task 22a: Phase 5 entry check and the push-protection bypass repository (X03)

**Files:** Modify: `app/src/models/popup.ts`, `app/src/ui/dispatcher/error-handlers.ts`, `app/src/ui/app.tsx`, `app/src/ui/dispatcher/dispatcher.ts`, `app/src/lib/stores/app-store.ts`, `app/src/ui/secret-scanning/push-protection-error-dialog.tsx`, `docs/pro-max/SELECTION-AUDIT.md`. Test (create): `app/test/unit/stores/app-store-push-protection-test.ts`, `app/test/unit/error-handlers-push-protection-test.ts`, `app/test/unit/ui/push-protection-error-dialog-test.tsx`.

**Interfaces:**
```ts
// models/popup.ts
| { type: PopupType.PushProtectionError; secrets: ReadonlyArray<ISecretScanResult>; repository: Repository | null }
// BypassPushProtection is unchanged: its callback closes over the repository.

// error-handlers.ts, secretScanningPushProtectionErrorHandler
dispatcher.showPopup({ type: PopupType.PushProtectionError, secrets,
  repository: e.metadata.repository instanceof Repository ? e.metadata.repository : null })

// push-protection-error-dialog.tsx props
readonly repository: Repository | null
readonly bypassPushProtection: (repository: Repository | null, secret: ISecretScanResult)
  => Promise<IAPICreatePushProtectionBypassResponse | null>   // called as this.props.bypassPushProtection(this.props.repository, secret)

// app.tsx
private openBypassPushProtection = (repository: Repository | null, secret: ISecretScanResult) => Promise<IAPICreatePushProtectionBypassResponse | null>
private bypassPushProtection = (repository: Repository | null, secret: ISecretScanResult, reason: BypassReasonType)
  => Promise<IAPICreatePushProtectionBypassResponse | null>   // dispatcher.createPushProtectionBypass(repository, reason, secret.id, secret.bypassURL)
// case PopupType.PushProtectionError renders repository={popup.repository}

// dispatcher.ts
public async createPushProtectionBypass(repository: Repository | null, reason: BypassReasonType, placeholderId: string, bypassURL: string)
  : Promise<IAPICreatePushProtectionBypassResponse | null>
// app-store.ts
public async _createPushProtectionBypass(repository: Repository | null, reason: BypassReasonType, placeholderId: string, bypassURL: string)
  : Promise<IAPICreatePushProtectionBypassResponse | null>
// null or no GitHub repository: log.error('[_createPushProtectionBypass] - No GitHub repository for the failed push') and return null.
// Never falls back to this.selectedRepository.
```

- [ ] **Step 0: Entry check (RV).** `git tag -l 'promax-p*'` lists p1-p3 and lists p4 once the owner has approved it (R107, R108); `git grep -n "getMode\|onModeChange" app/src/lib/stores/helpers/repository-live-refresher.ts`; `git grep -n "data-mode" app/src/ui`; `ls app/test/e2e/workspace-helpers.ts app/test/e2e/windows-helpers.ts`; `git grep -n "export async function launchIsolatedApp\|export async function nextWindow\|export function paneFor\|export async function savedWorkspace" app/test/e2e`. **Check:** all present; differences from the quoted names listed in the report. A missing tag or file: stop and report.
- [ ] **Step 1: Confirm the metadata.** Read the push path in `app-store.ts` (`_push` and the error wrapping it uses). **Check:** the report cites the line where push errors become `ErrorWithMetadata` with `repository`. If push errors carry no repository: stop and report (the fix would need it added there first).
- [ ] **Step 2: Tests first.**
  - `app-store-push-protection-test.ts` (construct the AppStore as `app-store-workspace-test.ts` does): `bypass uses the repository of the failed push, not the focused one` (selected = repository 1 on github.com; `mock.method(appStore, '_ensureRepositoryAccount', async r => { seen.push(r.id); return undefined })`; call with repository 2 that has a GitHub repository; expect resolved `null` and `seen` deep-equal `[2]`); `bypass without a repository logs and returns null` (`null` -> `null`, `_ensureRepositoryAccount` not called, `log.error` called once with a message containing `No GitHub repository for the failed push`).
  - `error-handlers-push-protection-test.ts`: `the push protection popup carries the repository of the failed push` (an `ErrorWithMetadata` whose underlying `GitError` has `gitError: DugiteError.PushWithSecretDetected` and a remote message that `extractSecretScanningResults` parses into one secret; construct the `GitError` as existing tests do, `git grep -n "new GitError(" app/test`; dispatcher stub records `showPopup`; expect the popup's `repository` to be the metadata's repository and the handler to return `null`); `a cloning repository in the metadata gives a popup without a repository` (`CloningRepository` -> `repository === null`).
  - `push-protection-error-dialog-test.tsx` (RTL): `the push protection dialog passes its repository to the bypass` (render with repository R and one secret, click that secret's bypass control, expect the prop called once with `(R, secret)`).
  **Check:** each file fails only on the new tests (type errors count as failing).
- [ ] **Step 3: Implement** the interfaces. **Check:** the three files pass; `git grep -n "selectedRepository" app/src/lib/stores/app-store.ts` shows no use inside `_createPushProtectionBypass`.
- [ ] **Step 4: Audit.** In `SELECTION-AUDIT.md`: R31 and X03 -> "fixed (Task 22a)"; X02 -> "none (product decision: notifications follow the focused repository; README Known limitations)"; every duplicate-id row and m2 -> "accepted (Decision 10, accessibility only)". **Check:** `grep -c "none (Phase 5)" docs/pro-max/SELECTION-AUDIT.md` is 0.
- [ ] **Step 5: Verify.** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0; pass count = previous + 5.
- [ ] **Step 6: Commit** `fix(workspace): bypass push protection in the repository whose push failed` (body: X03, audit rows closed; the trailer).

### Task 22b: Acceptance matrix and the hardening e2e scenarios

**Files:** Create: `app/test/e2e/hardening.e2e.ts`. Modify: `app/test/e2e/workspace-helpers.ts`, `docs/pro-max/PROGRESS.md`.

**Interfaces:**
```ts
// workspace-helpers.ts
export const HardeningUserDataDir: string   // path.join(os.tmpdir(), 'github-desktop-pw-e2e-hardening'): not the fixture's, Task 18's or 19k's
/** setSize(1600, 1000); webContents.setZoomFactor(round(innerWidthAtZoom1 / cssPx, 2)); waits two animation frames; returns window.innerWidth. */
export async function setCssContainerWidth(app: ElectronApplication, page: Page, cssPx: number): Promise<number>
/** Visible .workspace-pane elements in DOM order, with the bounding box of their common parent. */
export async function visiblePaneBoxes(page: Page): Promise<{
  readonly containerWidth: number
  readonly panes: ReadonlyArray<{ readonly name: string; readonly x: number; readonly width: number }>
}>
```

Scenarios (`hardening.e2e.ts`, one `test.describe.serial`; repositories `repo-a`, `repo-b`, `repo-c` under a fresh temp root made with `createTempRepository`; `beforeAll` launches `launchIsolatedApp({ userDataDir: HardeningUserDataDir, freshUserData: true })`, completes the welcome flow and adds the three repositories):
1. `an unreadable saved workspace starts with one pane` (H1a): split so 2 panes show; `page.evaluate(() => localStorage.setItem('promax.workspace.0', '{not json'))`; after 2 s expect the key still equals `'{not json'`; close; relaunch with `freshUserData: false`. Expect exactly one visible `[id="repository"]`, no crash dialog, and after one click on the repository list `savedWorkspace(page)` parses. If 2 panes come back, fail with `the saved workspace was rewritten during quit; the corrupt-restore path was not exercised`.
2. `a saved workspace with unknown, duplicate and extra entries restores a valid layout` (H1b): split to 2 panes; take `savedWorkspace(page)`; mutate it: add a tab for repository id 999999, duplicate the first tab entry, add a 4th pane, set every width to 0.9; write it back; same 2 s guard; relaunch. Expect at most 3 visible panes, names a subset of {repo-a, repo-b, repo-c} without duplicates, every pane width >= 479, pane boxes do not overlap, and the re-saved workspace has no repository id 999999 (after one pane click).
3. `a narrow window shows fewer panes, never overlapping or narrower than 480 px` (H2): 3 panes at `setCssContainerWidth(1600)`; record `savedWorkspace(page)` widths; for 1000 and then 900: expect visible count = `min(3, max(1, floor(containerWidth / 480)))`, no overlap, each width >= 479; back to 1600: 3 visible and the saved widths deep-equal the recorded ones. A mismatch in the widths is reported (product question), not fixed in the test.
4. `the same repository added through a symlink focuses its existing tab` (H3): `symlinkSync(repo-a, <root>/link-a)`; `addLocalRepository(page, <root>/link-a)`. Expect `tabFor(page, 'repo-a')` count 1, no `.workspace-tab[data-repository-name="link-a"]`, `paneFor(page, 'repo-a')` has `workspace-pane--active`. A failure is a product defect: stop and report.
5. `a finished clone replaces its tab in place` (H4): `git clone --bare <repo-c> <root>/remote-c.git` (isolated git config); `emitMenuEvent(page, 'clone-repository')`; URL tab, `file://<root>/remote-c.git`, local path `<root>/clone-c`; record the strip index of the new tab; expect, within 60 s, `tabFor(page, 'clone-c')` count 1 at the same index and its pane showing `[id="repository"]`. If the dialog rejects a `file://` URL: `test.fixme(true, 'the clone dialog does not accept file:// URLs: <message>')` and the matrix cites the 15a/15b unit tests instead.

- [ ] **Step 1: Matrix.** In `PROGRESS.md` add "Phase 5 acceptance matrix": one row per *Accept* item of PLAN.md §5 Phase 2 (4) and Phase 3 (3) and per `review-focus.md` item (5); columns: criterion | test (file › exact name, from `grep -n "test(" app/test/e2e/*.e2e.ts`, or unit test names) | mode | result. **Check:** 12 rows; every row names a test or says "manual (23c)".
- [ ] **Step 2: Helpers and spec** as specified. **Check:** `npx tsc --noEmit -p tsconfig.json` and `npm run lint:src` exit 0.
- [ ] **Step 3: Build** [I] `npm run test:e2e:build:unpackaged` (outside the wrapper; do not open `out/`). **Check:** exit 0.
- [ ] **Step 4: Run** [I] `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/hardening.e2e.ts`, then the whole directory: `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged`. **Check:** every test passes or is a recorded `fixme`; the opt-in specs of 22c/22d report skipped; failures are investigated, not retried blindly.
- [ ] **Step 5: Record** the results in the matrix (date, unpackaged). **Check:** no empty result cell.
- [ ] **Step 6: Verify** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 7: Commit** `test(workspace): add the hardening scenarios and the Phase 5 acceptance matrix` (the trailer).

### Task 22c: Large repositories and the polling fallback

**Files:** Create: `script/pro-max/make-large-repository.mjs`, `app/test/unit/pro-max/make-large-repository-test.ts`, `app/test/unit/repository-fs-watch-emfile-test.ts`, `app/test/helpers/watch-emfile-child.ts`, `app/test/unit/pro-max/large-repository-watch-test.ts`, `app/test/e2e/large-repository.e2e.ts`, `docs/pro-max/LARGE-REPO-TEST.md`. Modify: `docs/pro-max/PROGRESS.md`.

**Interfaces:**
```
node script/pro-max/make-large-repository.mjs <absolute target> [--files 100000] [--per-directory 100] [--storm-files 10000] [--reuse]
  files/d0000/f000000.txt ... with unique contents ("file <n>\n"); directory names avoid every DefaultIgnoredSegments entry
  git init -b main, add, commit; branch "storm" changes the first --storm-files files ("storm <n>\n")
  git runs with GIT_CONFIG_GLOBAL=/dev/null, GIT_CONFIG_NOSYSTEM=1 and the placeholder identity that createTempRepository uses
  marker: <target>/.git/promax-large-repository.json = {"files":N,"perDirectory":P,"stormFiles":S}
  refuses (exit 1): a relative target; a non-empty target without --reuse; --reuse with a different marker;
                    a target inside "Library/Application Support" (any case) of $HOME OR of os.userInfo().homedir
                    (under run-isolated.sh $HOME is fake, so the real home is checked too), or inside this repository
  --reuse with a matching marker: prints "reused <target>", exit 0
  prints one JSON line {"target","files","directories","seconds"}; exit 2 on bad arguments
  export function isInsideProtected(target: string, homes: ReadonlyArray<string>): boolean   // pure; main() runs only when invoked directly
```
```ts
// app/test/helpers/watch-emfile-child.ts (run by the test as: /bin/sh -c 'ulimit -n 256 && exec "$0" --import tsx "$1"' <node> <this file>)
// 1. two temp roots A (control) and B; RepositoryLiveRefresher with createFsWatch, real timers, refreshFull counting calls per id,
//    readBadge -> { changedFiles: 0, ahead: 0, behind: 0 }, log and onModeChange recorded
// 2. setVisible([A]); controlMode = getMode(1)
// 3. open /dev/null until EMFILE (cap 100_000); probe Fs.watch(B, { recursive: true, persistent: false }) and record {code, errno, syscall, message}
// 4. setVisible([A, B]); c0 = refreshFull count of 2; wait 10_500 ms; modeAfter = getMode(2); c1 = count of 2
// 5. close the descriptors, dispose, print one JSON line {controlMode, fdsOpened, probe, modeAfter, c0, c1, logs}, exit 0
```

Tests:
- `make-large-repository-test.ts` (spawns the script on `--files 250 --per-directory 100 --storm-files 20` under a temp dir): `creates the requested number of files in directories of the requested size` (`git ls-files` count 250; 3 directories); `creates a storm branch that changes the requested number of files` (`git diff --name-only main storm` count 20); `refuses a non-empty target without --reuse` (exit 1, nothing added); `reuses a target made with the same parameters` (exit 0, stdout starts `reused `); `refuses a target inside Application Support` (`HOME=<tmp>/home`, target `<tmp>/home/Library/Application Support/x`: exit 1, target not created); `isInsideProtected checks every home it is given` (pure import of the .mjs: `('/h1/Library/Application Support/x', ['/h0', '/h1'])` -> true, `('/h1/library/application support/x', ['/h1'])` -> true, `('/h1/Library/Application Supportx', ['/h1'])` -> false, `('/h2/x', ['/h0', '/h1'])` -> false; no test ever targets the real home); `uses no global or system git configuration` (`HOME` with a `.gitconfig` setting `commit.gpgsign = true` and `core.hooksPath = /nonexistent`: still exit 0).
- `repository-fs-watch-emfile-test.ts` (macOS only, `{ skip, timeout: 40_000 }`, runs the child once in `before` and first asserts `fdsOpened <= 256` with the message `ulimit did not lower the descriptor limit`): `the control repository watched before the limit stays live` (`controlMode === 'live'`); `a watch that fails with EMFILE throws the documented signature` (`probe.code === 'EMFILE'`, `probe.syscall === 'watch'`, `probe.errno === -24`, `probe.message` matches `/^EMFILE: too many open files, watch '/`); `a repository whose watcher fails with EMFILE falls back to polling every 10 s` (`modeAfter === 'polling'`, `c1 >= c0 + 1`, a log line contains `The watcher of repository 2 failed, polling every 10000 ms instead`). If the real signature differs (for example the failure arrives through `onError`), report it before changing an assertion.
- `large-repository-watch-test.ts` (skip unless `PROMAX_LARGE_REPO === '1'` on macOS; target `PROMAX_LARGE_REPO_PATH` or `$TMPDIR/promax-large-repository`, made with `--reuse`): `watching a 100k-file repository costs at most 5 file descriptors` (`readdirSync('/dev/fd').length` before and 2 s after `createFsWatch()(root, …)`; no `onError`); `a write in a 100k-file repository is reported within 2 s` (refresher with real timers; write `files/d0500/new.txt`; `refreshFull` within 2_000 ms; remove the file); `a 10k-file storm coalesces into a bounded number of refreshes` (`git checkout storm` timed as stormMs, then 7 s; refreshFull count between 1 and `ceil(stormMs / 5000) + 2`; `git checkout main`).
- `large-repository.e2e.ts` (skip unless `PROMAX_LARGE_REPO === '1'`; `test.setTimeout(600_000)`): `a 100k-file repository opens live next to a small one` (add a small temp repository and the large one, split; `paneFor(large).locator('.workspace-pane-header__live')` has `data-mode="live"` within 60 s); `the renderer holds at most 50 more descriptors with the large repository open` (`lsof -n -P -F ft -p <renderer pid>` before adding the large repository and after it is live); `a write appears in the large repository's pane within 30 s` (records the time; above 5 s = WARN in the record); `pane focus stays under 1 s during a 10k-file checkout` (start `git checkout storm` in the background, click the other pane's header, time to `.workspace-pane--active` moving).

- [ ] **Step 1: Tests first** for the script and the EMFILE child (the child file is written in this step; its refresher wiring is the code under test). **Check:** `npm run test:unit -- app/test/unit/pro-max/make-large-repository-test.ts` fails (script missing).
- [ ] **Step 2: Implement** the script. **Check:** both unit files pass; the EMFILE file passes on this Mac (its three tests are the polling-fallback proof).
- [ ] **Step 3: Opt-in runs** [I]: `node script/pro-max/make-large-repository.mjs "$TMPDIR/promax-large-repository"` (record the JSON line); `PROMAX_LARGE_REPO=1 npm run test:unit -- app/test/unit/pro-max/large-repository-watch-test.ts`; `npm run test:e2e:build:unpackaged`; `PROMAX_LARGE_REPO=1 script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/large-repository.e2e.ts`. **Check:** all pass, or a breached ceiling is reported with the numbers (Risk R6; the controller rules).
- [ ] **Step 4: Owner script** `LARGE-REPO-TEST.md`: make the fixture (or pick a big repository of your own); open it in the installed app next to a small one; what to look at (live dot vs polling ring in the pane header, Activity Monitor CPU, `lsof -p <pid> | wc -l` for the Pro Max renderer); write a file and time it; `git checkout storm` and click between panes; what to report; cleanup (`rm -rf` of the fixture, remove it from the app). No step touches GitHub Desktop. **Check:** every step has an expected result.
- [ ] **Step 5: Record** in PROGRESS.md "Large repositories": fixture size and build time, the EMFILE signature as observed, the three opt-in results, the e2e numbers, and the proof chain for the fallback (EMFILE child test -> 15c mode tests -> 16a `data-mode` tests, by exact test name from `git grep`). **Check:** entry present with numbers.
- [ ] **Step 6: Verify** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0; the opt-in tests report skipped in the full run.
- [ ] **Step 7: Commit** `test(live-refresh): prove the polling fallback and measure a 100k-file repository` (the trailer).

### Task 22d: Idle cost with ten repositories

**Files:** Create: `app/test/e2e/perf-helpers.ts`, `app/test/unit/pro-max/perf-helpers-test.ts`, `app/test/e2e/performance.e2e.ts`. Modify: `docs/pro-max/PROGRESS.md`.

**Interfaces:**
```ts
// perf-helpers.ts (pure: no Playwright import)
export type Verdict = 'PASS' | 'WARN' | 'FAIL'
/** Output of `lsof -n -P -F ft -p <pid>`: counts the `f` lines; groups by the following `t` line. */
export function parseLsofFields(output: string): { readonly total: number; readonly byType: Readonly<Record<string, number>> }
/** `ps -o time=` values: "M:SS.ss", "H:MM:SS", "D-HH:MM:SS" -> seconds. */
export function parsePsCpuTime(value: string): number
/** (after - before) CPU seconds per wall second, in percent of one core, rounded to 0.01. */
export function cpuPercentOfOneCore(cpuSecondsBefore: number, cpuSecondsAfter: number, wallMs: number): number
/** value <= target: PASS; <= ceiling: WARN; else FAIL. */
export function verdict(value: number, target: number, ceiling: number): Verdict
/** "| metric | value unit | target | ceiling | verdict |" */
export function formatPerfRow(metric: string, value: number, unit: string, target: number, ceiling: number): string
```

Thresholds (Decision 7):

| Metric | How measured | Target (PASS) | Ceiling (FAIL above) | Why |
|---|---|---|---|---|
| Idle CPU, all app processes | Σ `cpu.cumulativeCPUUsage` from `app.getAppMetrics()` (fallback `ps -o time= -p <pids>`) over 120 s, two windows, the higher one | ≤ 2 % of one core | 10 % | At rest the 3 visible repositories cost nothing (FSEvents is event-driven) and the 7 background tabs cost one `git status` each per 60 s, run by git outside the app. 2 % leaves room for Chromium timers kept awake by `--disable-renderer-backgrounding`; 10 % means a loop (the Task 14 carry-over: a refresh writing a watched file). |
| git CPU (estimate, recorded only) | mean CPU of 10 runs of `git status --no-optional-locks` on repo-01 × 7 per 60 s | ≤ 0.5 % | none | git children are not in `getAppMetrics`. |
| Descriptors, 10 vs 1 repository | Σ over app pids of `parseLsofFields(...).total` | Δ ≤ 30 | Δ ≤ 200 | No descriptor per directory or file with FSEvents; at most a few per visible watcher, none per background tab: 30 = 3 per repository. A leak per directory or per poll shows in the hundreds. |
| Descriptor drift at idle | same, t0 and t0 + 300 s (5 background rounds) | Δ ≤ 5 | Δ ≤ 10 | Polls open and close git pipes; growth over 5 rounds is a leak. |
| Renderer memory, 1 -> 3 visible panes | `memory.workingSetSize` of the `Tab` process | Δ ≤ 200 MB | Δ ≤ 400 MB | Each pane mounts a full repository view (changes, diff, history). |
| Total memory, 10 repositories, 3 panes | Σ `workingSetSize` | ≤ 1.0 GB | ≤ 2.0 GB | Electron's main, GPU, utility and renderer plus the panes. |
| Restart with 3 panes | launch -> 3 visible `[id="repository"]`, against a 1-repository relaunch | ≤ 1.5 × baseline + 1 s | ≤ 3 × baseline + 5 s | 3 panes refresh in parallel; roughly flat is expected. |
| Pane focus, 10 repositories | click a pane header -> `.workspace-pane--active` moves, 15 clicks | median ≤ 200 ms | max ≤ 2 s | 200 ms is the Phase 2 R3 rule for the full `_selectRepository` path. |
| Same repository in two windows (Phase 3 R7) | Δ CPU and Δ descriptors after `open-new-window` on repo-01 | recorded only | the CPU ceiling above | Two watchers, fetchers and PR updaters by design (Phase 3 Decision 10). |

Spec (`performance.e2e.ts`, skip unless `PROMAX_PERF === '1'`; `test.describe.serial`; `test.setTimeout(1_200_000)` each; 10 repositories `repo-01`..`repo-10`, 200 files each, made with `createTempRepository` plus files; results appended to `PROMAX_PERF_OUT` as JSON and printed as `formatPerfRow` lines):
1. `baseline with one repository`: fresh user data, welcome flow, add repo-01; settle 60 s; descriptors, CPU (120 s), memory; close; relaunch (`freshUserData: false`) and time to one visible `[id="repository"]`.
2. `ten repositories in three panes at idle`: add repo-02..repo-10; renderer memory with 1 pane; `ensureContainerWidth(1500)`; `emitMenuEvent('split-tab-right')` twice; settle 60 s; renderer memory with 3 panes; two 120 s CPU windows; descriptors.
3. `no descriptor drift over five minutes`.
4. `pane focus with ten repositories`.
5. `restart with three panes`.
6. `git status cost estimate`.
7. `the same repository in two windows`: `nextWindow(app, () => emitMenuEvent(page, 'open-new-window'))` with repo-01 active; settle 60 s; CPU window; descriptors.
Machine state recorded in the first test: `sw_vers -productVersion`, `sysctl -n machdep.cpu.brand_string`, `uptime`.

- [ ] **Step 1: Tests first** `perf-helpers-test.ts`: `parseLsofFields counts every descriptor and groups them by type` (`"p123\nfcwd\ntDIR\nf0\ntCHR\nf1\ntCHR\nf20\ntREG\nf21\ntKQUEUE\n"` -> total 5, `{ DIR: 1, CHR: 2, REG: 1, KQUEUE: 1 }`); `parseLsofFields returns zero for empty output`; `parsePsCpuTime reads minutes, hours and days` (`"0:01.50"` -> 1.5, `"12:34.56"` -> 754.56, `"1:02:03"` -> 3723, `"2-01:00:00"` -> 176400); `cpuPercentOfOneCore is CPU seconds per wall second in percent` (1.0 -> 2.2 over 120_000 ms -> 1); `verdict is PASS up to the target, WARN up to the ceiling and FAIL above` (target 2, ceiling 10: 2 -> PASS, 2.01 -> WARN, 10 -> WARN, 10.01 -> FAIL). **Check:** fails (module missing).
- [ ] **Step 2: Implement** `perf-helpers.ts` and the spec. **Check:** unit file passes; tsc and lint exit 0.
- [ ] **Step 3: Run** [I] `npm run test:e2e:build:unpackaged`, then `PROMAX_PERF=1 PROMAX_PERF_OUT="$TMPDIR/promax-perf-unpackaged.json" script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/performance.e2e.ts`. Nothing else heavy runs meanwhile. **Check:** no FAIL; a WARN is reported with the number.
- [ ] **Step 4: Record** PROGRESS.md "Performance (unpackaged)": the rows, machine state, whether `cumulativeCPUUsage` was populated or `ps` was used. **Check:** entry present.
- [ ] **Step 5: Verify** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 6: Commit** `test(perf): measure idle cost with ten repositories and three panes` (the trailer).

### Task 23a: Pre-install hardening: scheme registration gate and the install script

**Files:** Modify: `app/src/lib/pro-max/protocols.ts`, `app/src/main-process/main.ts`, `app/test/unit/pro-max/protocols-test.ts`. Create: `script/pro-max/install-app.sh`, `app/test/unit/pro-max/install-app-test.ts`.

**Interfaces:**
```ts
// protocols.ts
/** A test launch (--user-data-dir) never claims the URL schemes; npm start and the installed app do. */
export function shouldRegisterProtocols(mode: { readonly hasUserDataDirSwitch: boolean }): boolean
// main.ts, app.on('ready'):
// if (shouldRegisterProtocols({ hasUserDataDirSwitch: app.commandLine.hasSwitch('user-data-dir') })) { possibleProtocols.forEach(...) }
// else { log.info('Not registering the URL schemes in a --user-data-dir launch') }
```
```
script/pro-max/install-app.sh [--dry-run] [<source.app>]     (bash 3.2; sourceable like run-isolated.sh)
  source default: <repo root>/dist/GitHub Desktop Pro Max-darwin-arm64/GitHub Desktop Pro Max.app
  target: ${PROMAX_INSTALL_DIR:-/Applications}/GitHub Desktop Pro Max.app   (PROMAX_INSTALL_DIR only for tests)
  checks, in order (any failure: exit 1, nothing changed):
    source is a directory named "GitHub Desktop Pro Max.app" with Contents/Info.plist
    plutil -extract CFBundleIdentifier raw == com.shakobatiashvili.GitHubDesktopProMax
    URL schemes (plutil -extract CFBundleURLTypes.<i>.CFBundleURLSchemes.<j> raw, looped) == exactly the two Pro Max schemes
    codesign --verify --deep --strict <source> succeeds
    pgrep -f "GitHub Desktop Pro Max.app/Contents/MacOS/" finds nothing ("quit GitHub Desktop Pro Max first")
    an existing target has the Pro Max identifier (never touches another app)
  --dry-run: prints what it would do, exit 0
  install: mv existing target to ${TMPDIR}/promax-previous-install.<yyyymmddHHMMSS>.app; ditto <source> <target>;
           codesign --verify --deep --strict <target>; CDHash of target == CDHash of source; xattr -p com.apple.quarantine <target> fails
  never runs open, lsregister, spctl, xattr -d or codesign --sign; exit 2 on usage errors
```

- [ ] **Step 1: Tests first.**
  - `protocols-test.ts`: `a launch without --user-data-dir registers the URL schemes`; `a launch with --user-data-dir does not register the URL schemes`.
  - `install-app-test.ts` (macOS only; stand-ins on `PATH` for `codesign` (`FAKE_CODESIGN_VERIFY`, prints `CDHash=abc` for `-dvvv`), `pgrep` (`FAKE_PGREP`), `xattr` (`FAKE_QUARANTINE`); real `plutil` and `ditto`; fake bundles with an XML `Info.plist` and a stub executable; `PROMAX_INSTALL_DIR=<tmp>/Applications`, `TMPDIR=<tmp>/t`): `installs a Pro Max bundle into the install directory`; `moves an existing Pro Max install aside before copying`; `refuses a bundle with another identifier`; `refuses a bundle that declares a URL scheme other than the two Pro Max schemes`; `refuses to replace an installed app with another identifier`; `refuses while GitHub Desktop Pro Max is running`; `refuses a bundle whose signature does not verify`; `fails when the copied app carries a quarantine attribute`; `a dry run checks everything and changes nothing` (listing of the install directory identical); `refuses an unknown option with exit 2`.
  **Check:** both files fail only on the new tests.
- [ ] **Step 2: Implement.** **Check:** both files pass; `npm run preflight` exit 0 (no forbidden string in the script).
- [ ] **Step 3: Verify** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run test:script`, `npm run preflight`. **Check:** all exit 0.
- [ ] **Step 4: Commit** `feat(install): guard the install and stop test launches from claiming the URL schemes` (the trailer).

### Task 24a: Sync dry run (no change to the trunk)

**Files:** Modify: `docs/pro-max/PROGRESS.md` only.

- [ ] **Step 0** [C], with the owner's go-ahead (network): `git fetch upstream development` and `git fetch plus main`. **Check:** `git rev-parse upstream/development plus/main` recorded; nothing else changed (`git status` clean).
- [ ] **Step 1: Fingerprint** [I]: `T=$(mktemp -d)`; write to `$T/before.txt`: `git rev-parse HEAD pro-max/main development`, `git status --porcelain=v2 --branch`, `git stash list | wc -l`, `git worktree list --porcelain`, `git for-each-ref --format='%(refname) %(objectname)' refs/heads refs/tags`. **Check:** file written.
- [ ] **Step 2: Counts and order** [I]: `git rev-list --count pro-max/main..upstream/development`, the same for `plus/main`; `git merge-base --is-ancestor upstream/development plus/main; echo $?`. **Check:** recorded.
- [ ] **Step 3: Preview** [I]: `git -c rerere.enabled=false merge-tree --write-tree --name-only --messages pro-max/main plus/main`, then the same for `upstream/development` (exit 0 clean, 1 conflicts; blobs may be fetched lazily). **Check:** exit codes and conflict file lists recorded.
- [ ] **Step 4: Rehearse** [I] in a throwaway worktree: `git worktree add --detach "$T/wt" pro-max/main`; `git -C "$T/wt" -c rerere.enabled=false -c gc.auto=0 merge --no-commit --no-ff plus/main`; record `git -C "$T/wt" diff --name-only --diff-filter=U` and the counts of `git -C "$T/wt" status --porcelain` XY codes; `git -C "$T/wt" merge --abort`; repeat for `upstream/development`; `git worktree remove --force "$T/wt"`; `git worktree prune`. If Step 2 counted 0 for both, rehearse once with the most recently committed upstream branch not in the trunk, labelled "stand-in": `git for-each-ref --sort=-committerdate --no-merged=pro-max/main --format='%(refname:short)' refs/remotes/upstream | grep -v -x -e upstream -e upstream/HEAD | head -1` (`upstream` is how `refs/remotes/upstream/HEAD` prints). **Check:** each merge result recorded; worktree gone from `git worktree list`.
- [ ] **Step 5: Fingerprint again** into `$T/after.txt`; `diff "$T/before.txt" "$T/after.txt"`. **Check:** no difference (new objects in the object store are expected and not part of the fingerprint).
- [ ] **Step 6: Record** PROGRESS.md "Sync dry run": date, SHAs, counts, preview and rehearsal conflict lists, stand-in label if used, fingerprint result, what was not proven (resolving the conflicts, building the merged tree). **Check:** entry present.
- [ ] **Step 7: Commit** `docs(pro-max): record the upstream and Plus sync dry run` (the trailer).

### Task 24b: SYNC.md and README "How to use"

**Files:** Create: `docs/pro-max/SYNC.md`. Modify: `README.md` (new "How to use" section; "Keeping up with upstream and Desktop Plus" shortened to a link to SYNC.md; the "not dry-run yet" sentence replaced with the 24a result; Documentation list).

SYNC.md content:
1. Remotes, branches and tags: `origin` (the fork), `upstream`, `plus`; `pro-max/main` trunk; `development` mirror, fast-forwarded only by the owner (`git switch development && git merge --ff-only upstream/development`); `gh-pages` site worktree; `pro-max/review-base` (frozen, Decision 1); tags `promax-p1`..`promax-p5` (lightweight, on the trunk); short-lived `sync/<yyyy-mm-dd>` branches. Optional: `git remote set-url --push upstream DISABLE` and the same for `plus`.
2. Before you start: clean tree; network (partial clone: merges fetch blobs); time for `npm ci`.
3. Preview: `git fetch upstream development && git fetch plus main`; `git merge-tree --write-tree --name-only --messages pro-max/main plus/main` and the same for upstream.
4. Merge on a branch: `git switch -c sync/<date> pro-max/main`; `git merge --no-ff plus/main`; resolve, checks; `git merge --no-ff upstream/development`; resolve, checks; then `git switch pro-max/main && git merge --ff-only sync/<date>`; delete the sync branch. Order rule: Plus first, because Pro Max is built on Plus and Plus regularly merges upstream; skip a merge whose ref is already an ancestor (`git merge-base --is-ancestor <ref> pro-max/main`).
5. Conflict playbook, by file class: `app-store.ts`, `app.tsx`, `dispatcher.ts`, `app-state.ts`, `popup.ts` (take theirs, re-apply the Pro Max hooks; find them with `git log --oneline 6cba9e984..pro-max/main -- <file>`); identity in `package.json`, `app/package.json` (keep name, productName, bundleID; take their version and dependencies); `changelog.json` (keep ours); files Pro Max deleted (`.github/workflows/*`, `script/draft-release/*`, issue-triage files, Windows/Linux packaging): `git rm`; lockfiles (`package-lock.json`, `app/package-lock.json`: take theirs, re-apply the name fields, `npm install`; a returning `yarn.lock`: `git rm`, Pro Max uses npm); `script/build.ts` (keep the Pro Max protocols, signing and identity); `main.ts` protocols and G1; `api.ts` OAuth constants; `stats-store.ts`; `feature-flag.ts` (no `central.github.com`); `build-default-menu.ts` (tab and window items, Close shortcuts). Rule: a preflight hit is fixed by renaming, never by allowlisting.
6. Checks after each merge: `npm ci`, tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run test:script`, `npm run preflight`, then `npm run test:e2e:build:unpackaged` and `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged`.
7. Abort and recovery: `git merge --abort`; delete the sync branch; never reset or force-push `pro-max/main`.
8. Hotspots: the 24a conflict lists, and churn since June 2026: upstream `app-store.ts` 144 commits, `changelog.json` 89, `app/package.json` 68, `app.tsx` 43, `dispatcher.ts` 34, `script/build.ts` 27, `app-state.ts` 25; deleted files upstream still changes: `issue-triage.lock.yml` 28, `ci.yml` 20, `issue-triage.md` 19; Plus `app-store.ts` 246, `app.tsx` 95, `dispatcher.ts` 85.

README "How to use":
- Install or update: quit the app; `npm ci`; `npm run build:prod`; `script/pro-max/install-app.sh --dry-run`, then `script/pro-max/install-app.sh`; no auto-update.
- First launch: open it from Applications; the repository list is imported once if GitHub Desktop is not running, otherwise File > "Import Repositories from GitHub Desktop…" later; accounts are never imported.
- Tabs, panes and windows: click = tab, Cmd+click = split, up to 3 panes, minimum 480 px each; the live dot and polling ring; Move to new window. Shortcuts: read from `app/src/main-process/menu/build-default-menu.ts` (`grep -n "accelerator"`) for the items added in 16b and 19h-19j; list only those.
- After each rebuild macOS asks for keychain access ("Always Allow"), because an ad-hoc signature changes with every build.
- Known limitations: notifications follow the focused repository; unsaved commit drafts stay in their window when a tab moves; `npm start` takes over the sign-in callback until the installed app is opened again; Apple Silicon only; the same repository in two windows costs double background work.
- Uninstall: quit; move the app to the Trash; its data is in `~/Library/Application Support/GitHub Desktop Pro Max` and keychain items named `GitHub Desktop Pro Max …`; GitHub Desktop is not affected.
- Claims about the installed app stay instructions until 23c records them.

- [ ] **Step 1: Write** SYNC.md and the README changes. **Check:** every command in them is one this plan or PROGRESS.md ran or shows; every shortcut appears in `build-default-menu.ts`.
- [ ] **Step 2: Verify** `npm run preflight`, `npm run lint:src`. **Check:** exit 0.
- [ ] **Step 3: Commit** `docs(pro-max): add the sync playbook and How to use` (the trailer).

### Task 25a: Final review and triage of the deferred minors

**Files:** Create (git-ignored): `.superpowers/sdd/TASKS/review-6cba9e984..<head>.diff`, `.superpowers/sdd/TASKS/final-review.md`.

- [ ] **Step 1** [C]: `git diff 6cba9e984..HEAD > .superpowers/sdd/TASKS/review-6cba9e984..<head>.diff`; `grep -n "minor (deferred" .superpowers/sdd/TASKS/progress.md > <scratch>/deferred.txt` (count N). **Check:** N recorded (23 lines at planning time).
- [ ] **Step 2** [C] dispatch one opus reviewer, read-only, no subagents, no build or launch, never `.env.local`, `out/`, `dist/`. Inputs: the diff, PLAN.md, TASKS.md, SELECTION-AUDIT.md, PROGRESS.md, the ledger, `review-focus.md`, `deferred.txt`. Output `final-review.md`:
  1. Findings: Critical / Important / Minor, each with file:line and a test or check that would prove the fix.
  2. Triage table: one row per deferred line: `# | ledger line | category | verdict | reason | size`. Verdicts: FIX (25b), ACCEPT (stays, reason), OWNER (needs the owner), LATER (after Phase 5). Categories: preflight scanner precision; dead code and merge-size leftovers (win32, dead deps: Decision 9); test gaps, pins and mutants; docs accuracy; behaviour and UX edge cases (OAuth gate without `.env.local`, import notices, isolation switch order, refresher); shell-tool robustness; icon tooling; workspace numeric edge cases; upstream-team leftovers (`AGENTS.md`, prepare-team-pr, `.github/agents`, `.github/skills`); website (gh-pages, S3); identity (`NSHumanReadableCopyright`, repository description).
  3. Cross-checks: no legacy scheme anywhere outside docs; keychain prefix; no request to forbidden hosts (static); SELECTION-AUDIT has no open row; README and site claims match PROGRESS.md.
  **Check:** triage rows = N; every FIX row names files and a test.
- [ ] **Step 3** [C] rules each verdict (accept or override) in the ledger. **Check:** one ruling line per row.

### Task 25b: The fix wave

**Files:** as the FIX rows and Critical/Important findings name.

- [ ] **Step 1** [I] (one implementer): per category, tests first where behaviour changes, then the fix; one commit per category `fix(<area>): …` (the trailer). **Check:** each new test failed before its fix (red output in the report).
- [ ] **Step 2: Verify** tsc (both), `npm run lint:src`, `npm run test:unit`, `npm run test:script`, `npm run preflight`; if UI or main-process code changed: `npm run test:e2e:build:unpackaged` and `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged`. **Check:** all exit 0.
- [ ] **Step 3** [C] scoped re-review (sonnet) of `git diff <25a head>..HEAD` against the rulings. **Check:** no Critical or Important open. This is a single fix wave: at most one follow-up, only for blocking re-review findings; anything beyond that is ruled by the controller.
- [ ] **Step 4** [C] records the reviewed head SHA in the ledger. **Check:** the SHA 23b builds.

### Task 23b: Production build and packaged checks (controller)

**Files:** none tracked. Output directory `PROMAX_T23_OUT=$(mktemp -d)` (under `$TMPDIR`, not in the worktree).

- [ ] **Step 1: Preconditions** [C]: `git status --porcelain` empty and `git rev-parse HEAD` = the 25b SHA; `uname -m` and `node -p process.arch` = `arm64`; `node -v` = `v24.22.2`; `env | cut -d= -f1 | grep -E '^(TEST_ENV|NODE_ENV|RELEASE_CHANNEL|DESKTOP_OAUTH_.*|DESKTOP_E2E.*|DESKTOP_SKIP_PACKAGE|PROMAX_.*|GITHUB_DESKTOP_.*|npm_config_arch|npm_config_target_arch)$'` prints nothing (names only); `test -s .env.local` (never read); `npm run preflight`. **Check:** all as stated.
- [ ] **Step 2: Build** [C] `npm run build:prod`. **Check:** exit 0; `APP="dist/GitHub Desktop Pro Max-darwin-arm64/GitHub Desktop Pro Max.app"` exists. Do not run `npm run package`.
- [ ] **Step 3: Bundle facts** [C], Info.plist keys only: `plutil -extract CFBundleIdentifier raw "$APP/Contents/Info.plist"` = `com.shakobatiashvili.GitHubDesktopProMax`; `CFBundleName` and `CFBundleDisplayName` = `GitHub Desktop Pro Max`; `CFBundleShortVersionString` = `app/package.json` version; `CFBundleURLTypes.0.CFBundleURLSchemes.*` = the two Pro Max schemes only; `NSHumanReadableCopyright` and `LSMinimumSystemVersion` recorded; `npm run preflight` again (it scans built `Info.plist` files). **Check:** values as stated.
- [ ] **Step 4: Signature** [C]: `codesign --verify --deep --strict --verbose=2 "$APP"` ("valid on disk", "satisfies its Designated Requirement"); `codesign -dvvv "$APP" 2>&1 | grep -E '^(Identifier|Signature|TeamIdentifier|CodeDirectory|CDHash)'` (`Identifier=com.shakobatiashvili.GitHubDesktopProMax`, `Signature=adhoc`, `TeamIdentifier=not set`, flags include `runtime`); `codesign -d --entitlements - --xml "$APP"` keys = those of `script/entitlements-dev.plist`; `lipo -archs "$APP/Contents/MacOS/GitHub Desktop Pro Max"` = `arm64`; `xattr -l "$APP"` without `com.apple.quarantine`. **Check:** as stated; a failing verify is reported as a build defect (R1), not re-signed by hand.
- [ ] **Step 5: Coexistence snapshot** [C], real HOME: `script/pro-max/verify-coexistence.sh snapshot "$PROMAX_T23_OUT/s0"`; read the handlers of the two Pro Max schemes from `~/Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist` (`plutil -p`, the entries whose `LSHandlerURLScheme` is a Pro Max scheme). **Check:** recorded.
- [ ] **Step 6: Packaged e2e** [C]: `PROMAX_KEEP_TMP=1 script/pro-max/run-isolated.sh /bin/sh -c 'PROMAX_E2E_NET_LOG="$PROMAX_ISOLATED_DIR/net-log.json" npm run test:e2e:run:packaged -- app/test/e2e/app-launch.e2e.ts && cp "$PROMAX_ISOLATED_DIR/net-log.json" "$0/net-log-packaged.json"' "$PROMAX_T23_OUT"`; then `grep -c "won't be able to authenticate new users" "$TMPDIR"/github-desktop-pw-e2e/logs/*.log` (sum 0, at least one non-empty log file: OAuth was configured, no secret read); importer gating, first run with `isPackaged` and the production channel both true: before the run take the importer's log lines from `git grep -n "logger\.\(info\|warn\)" app/src/main-process/profile-import.ts`, and after it grep the same logs: the import used the fixture's import source and no line names GitHub Desktop's default folder; then `script/pro-max/run-isolated.sh npm run test:e2e:run:packaged` (whole suite); then `PROMAX_PERF=1 PROMAX_PERF_OUT="$PROMAX_T23_OUT/perf-packaged.json" script/pro-max/run-isolated.sh npm run test:e2e:run:packaged -- app/test/e2e/performance.e2e.ts`. **Check:** all pass, no perf FAIL.
- [ ] **Step 7: Compare** [C], real HOME: `script/pro-max/verify-coexistence.sh compare "$PROMAX_T23_OUT/s0"`; `script/pro-max/verify-coexistence.sh netlog "$PROMAX_T23_OUT/net-log-packaged.json"`; the Pro Max scheme handlers again. **Check:** exit 0 for both (exit 3 is recorded as INCONCLUSIVE, never as a pass); the user agent token is `GitHubDesktopProMax/<version>`; the scheme handlers are unchanged by the packaged runs (G1).
- [ ] **Step 8: Record** PROGRESS.md "Production build": SHA, bundle facts, signature lines, size (`du -sh`), e2e counts, perf rows (packaged), coexistence results, OAuth-configured line count. Commit `docs(pro-max): record the production build checks` (the trailer). **Check:** committed.

### Task 23c: Install and the owner's first launch

**Files:** Modify: `docs/pro-max/PROGRESS.md`, `README.md` (warning box and Status from what was verified).

- [ ] **Step 1** [C]: `script/pro-max/install-app.sh --dry-run`. **Check:** exit 0; output shown to the owner.
- [ ] **Step 2** [O] go-ahead to write `/Applications/GitHub Desktop Pro Max.app`. [C]: `script/pro-max/install-app.sh`. **Check:** exit 0; CDHash match and "no quarantine" printed.
- [ ] **Step 3** [C] (Decision 8): `rm -rf "dist/GitHub Desktop Pro Max-darwin-arm64"`. **Check:** gone.
- [ ] **Step 4: The owner's session, part 1: GitHub Desktop quit.** Pro Max is launched once here and stays open until Step 6 ends.
  1. [O] Quit GitHub Desktop (Cmd+Q); it is gone from the Dock.
  2. [C] `script/pro-max/verify-coexistence.sh snapshot "$PROMAX_T23_OUT/s1"` (the (f) fingerprint is taken because GitHub Desktop is not running).
  3. [O] Open Finder > Applications > GitHub Desktop Pro Max (double-click): the only non-isolated launch in Phase 5. Expected: it opens without a Gatekeeper dialog (a local build carries no quarantine). If macOS refuses: System Settings > Privacy & Security > "Open Anyway" for this app only; note the dialog text.
  4. [O] Expected: the welcome flow and your GitHub Desktop repositories with their group memberships. Settings starts with an empty account list. Note any missing repositories or group memberships. Leave Pro Max open.
  5. [C] While Pro Max runs: `script/pro-max/verify-coexistence.sh compare "$PROMAX_T23_OUT/s1"` (expect (b), (e) and (f) PASS, (d) skipped because GitHub Desktop is not running; (f) must not be skipped); the Pro Max scheme handlers now name the Pro Max bundle; read Pro Max's own import marker and the import lines of its log under the exact path `~/Library/Application Support/GitHub Desktop Pro Max/`.
  **Check:** compare exit 0 with (f) PASS; owner's notes recorded.
- [ ] **Step 5: The owner's session, part 2: both apps running.**
  1. [O] Open GitHub Desktop as usual and wait about 30 s, so its helper processes settle.
  2. [C] `script/pro-max/verify-coexistence.sh snapshot "$PROMAX_T23_OUT/s2"`.
  3. [O] In Pro Max: Settings > Accounts > Sign in to GitHub.com; the browser asks you to authorize your own OAuth App and hands back to **GitHub Desktop Pro Max** (not GitHub Desktop). If another app opens, tell the controller (do not retry blindly; R2). GitHub Desktop stays signed in as before.
  4. [C] `script/pro-max/verify-coexistence.sh compare "$PROMAX_T23_OUT/s2" "GitHub Desktop Pro Max.app/Contents/MacOS"` while both run: (b) and (d) PASS, (e) shows only new items whose service starts `GitHub Desktop Pro Max`. The sign-in between snapshot and compare puts the OAuth callback inside the checked window.
  **Check:** compare exit 0; owner's answers recorded.
- [ ] **Step 6: The owner's session, part 3: looks and one real action.**
  1. [O] Dock and Finder icon in light, dark and tinted (System Settings > Appearance); About shows "GitHub Desktop Pro Max" and the version; Activity Monitor shows "GitHub Desktop Pro Max" and its idle CPU with your repositories.
  2. [O] Fetch in one of your repositories; open two repositories side by side.
  3. [O] Optional, last: File > "Import Repositories from GitHub Desktop…" > confirm; Pro Max relaunches itself (part of this session); the list is the same. If it says GitHub Desktop is running, quit GitHub Desktop and confirm again.
  4. [O] Quit both apps normally.
  **Check:** answers recorded.
- [ ] **Step 7: Record** [C] PROGRESS.md "Installed app": every result and owner answer; README: replace the "Only isolated, unpackaged test launches" warning and the Status lines with what this task verified. Commit `docs(pro-max): record the installed app and the owner's first launch` (the trailer). **Check:** committed; nothing claimed that the record does not show.

### Task 25c: Scan, push, draft PR and the final report (controller)

**Files:** Modify: `docs/pro-max/PROGRESS.md` ("Owner actions", committed before the scan). Create (git-ignored): `.superpowers/sdd/TASKS/phase5-report.md`, `$PROMAX_T25_OUT/pr-body.md`.

- [ ] **Step 1: Owner actions** in PROGRESS.md, committed (the trailer): (1) keep `.env.local` private and never share a build or the `out/`/`dist/` folders (they contain the client secret); rotate the secret in the OAuth App if one leaks; (2) keep "Expire user access tokens" unchecked in the OAuth App (Task 5); (3) enable private vulnerability reporting (SECURITY.md relies on it; it is off); (4) replace the repository description (still upstream's); (5) Phase 4 visual review if still open; (6) updates: pull, rebuild, `install-app.sh` (no auto-update); (7) website roadmap status (site task S3); (8) optional: the CLI shim, `DISABLE` push URLs for `upstream` and `plus`, the fate of the draft PR. **Check:** committed.
- [ ] **Step 2: Scan** over `origin/pro-max/main..pro-max/main` and the PR diff `6cba9e984..pro-max/main`; any hit stops the push:
  - `git diff --name-only 6cba9e984..pro-max/main | grep -E '(^|/)\.env|(^|/)(out|dist)/'` -> only `.env.example`; `git ls-files --error-unmatch .env.local` fails.
  - `git log --format='%ae%n%ce' origin/pro-max/main..pro-max/main | grep -vc 'users\.noreply\.github\.com$'` -> 0 (authors and committers are `users.noreply.github.com` addresses).
  - Added lines and commit messages: `git diff -U0 6cba9e984..pro-max/main | grep '^+' | grep -Eo '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' | sort | uniq -c` and the same over `git log --format=%B 6cba9e984..pro-max/main`: allowed only noreply forms, reserved example domains, and strings already present at `6cba9e984`.
  - Secrets on added lines: `Ov23li[A-Za-z0-9]{14,}`, `Iv1\.[0-9a-f]{16}`, `gh[pousr]_[A-Za-z0-9]{36}`, `github_pat_[A-Za-z0-9_]{22,}`, `-----BEGIN [A-Z ]*PRIVATE KEY-----`, `(secret|token|password)[A-Za-z_]*\s*[:=]\s*['"][^'"]{8,}`; the known fabricated fixture in `preflight-test.ts` is the only allowed hit.
  - The carve-out, count only: `V=$(mktemp)`; `sed -nE "s/^DESKTOP_OAUTH_CLIENT_(ID|SECRET)=[\"']?([^\"']*)[\"']?\$/\2/p" .env.local > "$V"`; require `grep -c . "$V"` = 2 (two non-empty values, else stop: an empty pattern matches everything); `git diff 6cba9e984..pro-max/main | grep -c -F -f "$V"` and `git log --format=%B 6cba9e984..pro-max/main | grep -c -F -f "$V"` both 0; `rm -f "$V"`. Nothing but the counts is printed.
  - No `/Users/<name>` home path on added lines; `npm run preflight` exit 0.
  - Docs only after the build: `git diff --name-only <25b SHA>..pro-max/main` lists only `docs/pro-max/PROGRESS.md` and `README.md`.
  **Check:** every scan clean and recorded in the ledger.
- [ ] **Step 3: Push** `git push origin pro-max/main` (fast-forward); `git tag promax-p5` (lightweight, like `promax-p1`); `git push origin promax-p5`; `git push origin 6cba9e984:refs/heads/pro-max/review-base`. **Check:** `git ls-remote origin pro-max/main promax-p5 pro-max/review-base` shows the three.
- [ ] **Step 4: Draft PR.** `ORIGIN_REPO=$(git remote get-url origin | sed -E 's#^.*github\.com[:/]##; s#\.git$##')` (must end in `/github-desktop-pro-max`, never `desktop/desktop`); body in `pr-body.md` following `.github/pull_request_template.md`: Description (what Pro Max adds; review-base explanation; "not meant to be merged"; the 25b SHA the installed app was built from, and that later commits are docs only), Screenshots (Phase 4 captures), Checklist (`lint:src`, `test:unit`, `test:script`, `preflight` with counts; no secrets, client IDs or third-party logos, with the scan summary), Verified / Not verified, Owner actions; last line exactly `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. `gh pr create --repo "$ORIGIN_REPO" --base pro-max/review-base --head pro-max/main --draft --title "GitHub Desktop Pro Max: tabs, split panes and windows (review)" --body-file "$PROMAX_T25_OUT/pr-body.md"`. Do not use prepare-team-pr. **Check:** `gh pr view --repo "$ORIGIN_REPO" <number> --json baseRefName,headRefName,isDraft,url,body`: base `pro-max/review-base`, head `pro-max/main`, draft, last body line as required.
- [ ] **Step 5: Final report** `phase5-report.md`, skeleton: Outcome (one paragraph); Verified (each with its PROGRESS.md section); Not verified; Owner actions (numbered, where to click); Deferred and accepted items (counts per verdict, link to `final-review.md`); Numbers (unit, script and e2e counts; perf rows unpackaged vs packaged; large-repository rows); Remaining risks; Links (PR, tag, site). **Check:** no section empty; every claim cites a record.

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
