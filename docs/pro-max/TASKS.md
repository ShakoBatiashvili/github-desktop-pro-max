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

Detailed steps for Tasks 12-18 are finalized at the start of the phase, after Task 11, once the merged code has been read for the audit in Task 16. The interfaces below are fixed now so tasks can run in parallel.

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

### Task 15: Store integration (selection audit first)

**Files:** Create: `docs/pro-max/SELECTION-AUDIT.md`; Modify: `app/src/lib/app-state.ts` (`IAppState.workspace`), `app/src/lib/stores/app-store.ts` (hooks only), `app/src/ui/dispatcher/dispatcher.ts` (`openRepositoryInTab`, `openRepositoryInSplit`, `activateTab`, `closeTab`, `reorderTab`, `splitTab`, `focusPane`, `closePane`, `resizePanes`).
- [ ] **Step 1:** Classify every `this.selectedRepository` site (about 25) as `active pane`, `every visible pane` or `unrelated` in `SELECTION-AUDIT.md` before editing. **Step 2:** Tests first against a real `AppStore` test harness (see existing `app/test/unit/app-store-test.ts` patterns): `selectedRepository follows the focused pane`, `opening a repository already open focuses it`, `removing a repository removes its tab and pane`, `a missing repository folder shows the missing-repository view in its pane`, `a cloning repository gets a tab and shows clone progress`, `workspace restores from localStorage at startup and drops invalid entries`. **Step 3:** Implement; per-pane background fetcher and pull-request updater (`Map<repositoryId, ...>`) for visible repositories; `RepositoryLiveRefresher` wired to `visibleRepositoryIds` and background tabs. Persist to `localStorage` key `promax.workspace.<windowId>`. **Step 4:** Run the related unit suites; commit.

### Task 16: Per-pane header, Workspace UI and interactions

**Files:** Create: `app/src/ui/workspace/workspace.tsx`, `tab-bar.tsx`, `pane-area.tsx`, `pane.tsx`, `pane-header.tsx`, `app/styles/ui/_workspace.scss`; Modify: `app/src/ui/app.tsx` (`renderToolbar`, `renderRepository`: delegate to `Workspace`), `app/src/ui/repository.tsx` only if needed, menu and shortcut wiring.
**Interfaces:** `PaneHeader` takes `{repository, state, ...}` (the repository, worktree, branch and push/pull toolbar items currently in `renderToolbar()`); `Workspace` renders `TabBar` and `PaneArea`, each `Pane` renders `RepositoryView` with that repository's `IRepositoryState` from `RepositoryStateCache`; the active pane has `repositoryViewRef`; menu items and shortcuts act on the active pane; click = tab, Cmd+click or dragging a tab to the right edge = split, Cmd+1..9 switch tabs, Cmd+W closes, Ctrl+Tab cycles, Cmd+\ splits; tab context menu has "Open in new window" and "Close". Badges show changed-file count and ahead/behind from the refresher.
- [ ] Component tests (React Testing Library if present in the repo, else unit tests of the logic) and the e2e scenarios of Task 18. Commit.

### Task 17: Modals, foldouts, title and tab badges

**Files:** Modify: `app/src/ui/app.tsx`, `app/src/ui/toolbar/*`, window title code. Behavior: modals and foldouts anchor to the pane that opened them; window title shows the active repository; badges update live.

### Task 18: Phase 2 end-to-end tests

**Files:** Create: `app/test/e2e/workspace.e2e.ts`. Scenarios (Playwright, temp git repos, isolated launch): three repositories in three panes show edits made from a terminal within 1.5 s; a commit in pane B leaves A and C untouched; a background tab badge updates within 70 s; relaunch restores tabs, panes and widths; the once-per-window rule; a deleted repository folder shows the missing-repository view. Run via the isolated wrapper. Commit; tag `promax-p2`; push.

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
