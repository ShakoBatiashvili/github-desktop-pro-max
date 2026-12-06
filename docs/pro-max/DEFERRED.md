# Deferred register

Every deferred minor finding, carried-over item, known limitation and "not verified" item recorded while building
the Pro Max fork, compiled from the SDD ledger. A new engineer or agent can pick this up without the ledger.

## How this register is used

- These items **never enter the fix loop**. The fix loop (cap of 5 rounds per task) takes only Critical and
  Important review findings; minors are written down here instead.
- The final whole-branch review (Task 25a, with the separate security review) triages every `open` row:
  fix in the fix wave (Task 25b), accept as a documented limitation, or drop.
- Some rows name a later task as the place to pick them up (for example Task 21 for design items, Task 22b for
  hardening e2e checks, Task 23b/23c for packaged and first-install checks, the Phase 5 fix wave for known defects). Those tasks take them as part of
  their own scope.
- Status `open` means nothing in the ledger shows the item was fixed. Where the ledger only says the item was
  carried into a later brief ("carried, not confirmed"), it stays `open` so the final review can check it.
  Status `done (...)` names the task or commit that resolved it.
- IDs: the ledger's own labels where it has them (`19c-m1`, `19e-C2`, `15c-r1`); otherwise `<task>-<n>`. Where two
  lists for one task reused a label, the first list got plain numbers and the later one keeps its `m` labels.
- Types: `minor`, `carried` (handed to a later task), `limitation` (accepted behaviour), `not-verified`, `owner`
  (needs an owner decision or action).
- Sizes: S under about an hour, M a few hours, L a day or more (guesses).
- Test-only items usually name a mutant that survives; the fix is one extra test case.

## Counts per group

| Group | Rows | Open | Done | By type |
| --- | --- | --- | --- | --- |
| Phase 0 | 1 | 1 | 0 | minor 1 |
| Phase 1 | 78 | 63 | 15 | carried 1, limitation 9, minor 62, not-verified 4, owner 2 |
| Phase 2 | 78 | 69 | 9 | carried 16, limitation 15, minor 45, not-verified 2 |
| Phase 3 | 69 | 59 | 10 | carried 5, limitation 7, minor 49, not-verified 8 |
| Phase 4 | 5 | 5 | 0 | limitation 3, minor 1, owner 1 |
| Website track | 6 | 6 | 0 | carried 2, limitation 1, minor 3 |
| **Total** | **237** | **203** | **34** | |

## Phase 0 (Task 0)

| ID | Origin | Type | What | Suggested fix | Size | Pick up in | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0-1 | Task 0 | minor | `docs/pro-max/BASES.md` table rows are wider than the header and separator (cosmetic; `*.md` is prettier-ignored). | Re-align the table. | S | final review triage | open |

## Phase 1 (Tasks 1 to 11b: identity, isolation, de-Plus)

| ID | Origin | Type | What | Suggested fix | Size | Pick up in | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1-1 | Task 1 | minor | The preflight scanned file contents only, not file names (for example a script or logo file with the old name in its path). | Path-name scan in Task 11. | S | Task 11a | done (Task 11a, 691391dd6) |
| 1-2 | Task 1 | minor | The credential rule only matches a literal directly after `=` or `:`; a `?? 'literal'` fallback would pass. | Extend the pattern. | S | final review triage | open |
| 1-3 | Task 1 | minor | `isAllowlisted` does not normalize `..` (unreachable through `git ls-files`); the baseline file has no header. | Normalize or document; add a header. | S | final review triage | open |
| 9-1 | Task 9 | minor | `script/build.ts` still has the win32metadata block (~l.275), win32 and linux cases in `getIcon` (~l.291-297), the `DesktopPackagePlatform` union (l.27) and win32 ternaries (l.405-498). Task 2 only renamed strings inside them. | Structural removal. | M | final review triage | open |
| 9-2 | Task 9 | minor | Dead dependencies `electron-winstaller`, `electron-installer-debian`, `electron-installer-redhat` and their allowScripts entry stay (removal needs a lockfile regeneration with network, risking `npm ci`). | None: kept by ruling (Phase 5 D6-D10 keeps the dead win32 dependencies). | S | final review triage | done (ruling, Phase 5 D6-D10) |
| 9-3 | Task 9 | minor | Stale references to `ci.yml` and draft-release in the agent and skill files under `.github`. | Delete or fix. | S | Task 10 | done (Task 10, a602273db) |
| 2-1 | Task 2 | minor | No test pinned the naming contract (executable name, `getDistPath()` ending in the product name, `run.ts` and the e2e fixture agreeing). | Script test. | S | Task 11a | done (Task 11a, `script/dist-info-test.ts`) |
| 2-2 | Task 2 | minor | The packager sets `CFBundleDisplayName` to the executable name, so the Dock label could read the lower-case slug. | Name the executable after the product. | S | Task 11b | done (Task 11b, 08135766e) |
| 2-3 | Task 2 | minor | Dead code: `app/package-info.ts` `getSemverCompatibleVersion` (no callers) and Windows branches (`cli/main.ts` ~l.156 `.exe` name, `e2e-fixtures.ts` ~l.63). The squirrel updater files were removed by Task 6 (88178b2d8). | Delete the dead code. | S | final review triage | open |
| 3-1 | Task 3 | minor | No test pins upper-case scheme acceptance (legacy `url.parse` lower-cases; a move to the WHATWG `URL` would change it). | Add a test. | S | final review triage | open |
| 3-2 | Task 3 | minor | `parseAppURL` lets either scheme carry any action (matches upstream). | Restrict the OAuth action to the auth scheme. | S | final review triage | open |
| 3-3 | Task 3 | minor | The protocols test forbids only `removeAsDefaultProtocolClient` in `main.ts`. | Also forbid `isDefaultProtocolClient` and `getApplicationNameForProtocol`. | S | final review triage | open |
| 3-4 | Task 3 | minor | The exact-source assertion on `possibleProtocols` is fragile; two long comment lines in `main.ts` (~l.401, 403). | Loosen the assertion; rewrap. | S | final review triage | open |
| 4-1 | Task 4 | minor | `chunked-secure-store.ts` repeats the prefix in a constant and in a regex; the SSH credential files compute service names at module load (fine, `__DEV__` is build-time). | Build the regex from `pointerPrefix`. | S | final review triage | open |
| 4-2 | Task 4 | minor | `keychain.ts` comment and `keychain-test.ts` hold the old names, so the `legacy-keychain-name` rule must not trip on them. | Rule matches service-name literals only, or allowlist `app/test/unit/pro-max/**`. | S | Task 11a | done (Task 11a, 691391dd6 and c6abe5a52) |
| 4-3 | Task 4 | minor | No test for an endpoint containing special characters. | Add a test. | S | final review triage | open |
| 5-1 | Task 5 | minor | No UI gate for GitHub sign-in when `.env.local` is absent: an empty client id opens a broken authorize URL. | Disable or explain the sign-in button. | M | final review triage | done (Task 25b) |
| 5-2 | Task 5 | minor | `showAccountSignInDialog` for a registered self-hosted GitLab, Forgejo or Gitea endpoint shows the cloud-URL message (not a regression). | Route to `showSelfHostedSignInDialog` as `invalidated-token.tsx` does. | S | final review triage | open |
| 5-3 | Task 5 | minor | `loadOAuthEnv` is unused in production (`getOAuthReplacements` re-reads the file). | Remove or reuse. | S | final review triage | open |
| 5-4 | Task 5 | minor | The oauth-config test "wires through oauth-env" is a source regex; the third-party-unavailable config cases pass trivially under `TEST_ENV`. | Behavioural tests. | S | final review triage | open |
| 5-5 | Task 5 | minor | `clone-repository.tsx` ~l.893-908 duplicates the tab-to-provider switch in `getSignInAction`. | Share one function. | S | final review triage | open |
| 5-6 | Task 5 | minor | Third-party client ids and secrets are read from the ambient shell (a stray `DESKTOP_OAUTH_CLIENT_ID_GITLAB` would enable one) and are not documented in `.env.example`; a stray empty `DESKTOP_OAUTH_CLIENT_ID=` in the shell overrides `.env.local`. | Hard-code empty strings for the eight third-party defines; document. | S | final review triage | open |
| 6-1 | Task 6 | minor | The no-op stats `post` returns 200, so logs say "Stats reported." and "Opt in/out reported." and daily stats are cleared. | Reword, or return a not-sent outcome. | S | final review triage | open |
| 6-2 | Task 6 | minor | Stale comment at `app-store.ts` ~l.1372-1373. | Fix the comment. | S | final review triage | open |
| 6-3 | Task 6 | minor | Vestigial plumbing kept for merge size: `IAppState.updateState`, the will-quit-even-if-updating IPC, `optOutOfUsageTracking` threading, `computeBundleHash` (no caller), `hasSentFatalError` naming, the unreachable thank-you banner and popup, the purposeless `validate-changelog` script and `changelog.json`. | Remove after the final review decides. | M | final review triage | open |
| 6-4 | Task 6 | minor | The no-network test relies on cwd-relative paths and source-fragment scans. | Resolve paths from the test file. | S | final review triage | open |
| 6-5 | Task 6 | not-verified | The e2e "About dialog" tests were unexercised until a launch. | Run `app-launch.e2e.ts`. | S | Task 11b | done (Task 11b stock e2e 3 of 3; Task 18 app-launch 3 of 3) |
| 6-6 | Task 6 | limitation | Upstream terms-and-conditions text about "Auto-Update Services" and `autoUpdater` in a test title stay (cosmetic, ruled). | None. | S | final review triage | open |
| 7-1 | Task 7 | minor | Importer test gaps: symlink-skip untested; `restoreBackup` untested; test at ~l.211 cannot fail by construction; "does not even resolve the source when marker present" only checks `listProcesses`; the `chmod 000` tests fail as root; immutability test lacks a writable-source variant and a `ctimeMs` check. | Add or fix the tests. | M | final review triage | open |
| 7-2 | Task 7 | limitation | A successful import shows nothing in the UI (only the app log records it); the in-app success banner was not restored (ruled). | Add a toast. | S | final review triage | open |
| 7-3 | Task 7 | minor | `app.exit(0)` after scheduling the import relaunch skips graceful shutdown (as `restart-app` does). | Use a graceful quit. | S | final review triage | open |
| 7-4 | Task 7 | minor | `confirmAndScheduleImport` resolves the source twice (the no-source branch is near dead); the switch at `profile-import-glue.ts` ~l.146 lacks `assertNever`; the leveldb `LOG` file is copied. | Tidy. | S | final review triage | open |
| 7-5 | Task 7 | minor | If the done marker cannot be written, every launch re-imports. | Handle the write failure. | S | final review triage | open |
| 7-6 | Task 7 | limitation | The installed GitHub Desktop Dexie schema may be newer than this fork's: the import would fail to open it and the done marker stops any retry. | Detect the version before importing. | M | final review triage | open |
| 7-7 | Task 7 | minor | The `failed` notice is not gated on launch mode: it shows in any launch that resolves a source, including dev and e2e with an explicit `PROMAX_IMPORT_SOURCE` (a failing fixture would pop a native dialog; not awaited). | Gate on launch mode. | S | final review triage | open |
| 7-8 | Task 7 | minor | A pending marker that cannot be removed repeats `cancelled` on each launch (best-effort removal). | Surface or retry the removal. | S | final review triage | open |
| 7-9 | Task 7 | minor | `databaseChanged` compares existence only (latent, unreachable today). | Compare content or remove. | S | final review triage | open |
| 7-10 | Task 7 | minor | A crash between the state-reset marker and the replace leaves a needless reset; `.promax-import-failure-notified` is never cleared (by design). | Accept. | S | final review triage | open |
| 7-11 | Task 7 | minor | `mkdirSync` uses the raw destination string while the checks use normalised paths (the destination is `app.getPath('userData')`, not user-controlled); `scheduleImportOnNextLaunch` uses `new Date()` instead of the injected clock. | Use the normalised path and the clock. | S | final review triage | open |
| 7-12 | Task 7 | limitation | Pins, group order, collapsed groups and accounts or tokens are not imported (no leveldb reader; the owner chose "repository list only"). After a replacing import, repository-id-keyed Local Storage keys are reset on the first launch. | Documented in the README. | S | final review triage | open |
| 8-1 | Task 8 | minor | `make-icons.mjs` `run()` failures escape as uncaught exceptions, and an `actool` failure leaves the tree inconsistent (package rewritten, `Assets.car` stale). | try/catch and a `--no-car` hint. | S | final review triage | open |
| 8-2 | Task 8 | minor | No post-render sanity check on `sips` output; the `iconFill` regexes are brittle. | Add a size and format check. | S | final review triage | open |
| 8-3 | Task 8 | minor | `forbidden-logo-hashes.json` ~l.278 has a placeholder path, and the guard is exact-sha only (a re-encoded upstream logo would escape). | Fix the path; add a perceptual or size check. | M | final review triage | open |
| 8-4 | Task 8 | limitation | Each `.icns` is about 0.9 MB and `Assets.car` about 1.6 MB and non-deterministic: a multi-MB binary diff per regeneration. | Regenerate rarely. | S | final review triage | open |
| 8-5 | Task 8 | minor | `ICON-dev.svg` duplicates about 70 lines of `ICON.svg`; layer SVGs keep `class="detail"`; `build-icon-assets.sh` has no shebang. | Tidy. | S | final review triage | open |
| 8-6 | Task 8 | minor | Dangling win32 and Linux icon pointers in `script/build.ts` (~l.294-295) and `app-window.ts` (~l.94-96); dead on macOS. | Remove with 9-1. | S | final review triage | open |
| 8-7 | Task 8 | minor | `terms-and-conditions.tsx` ~l.98 (upstream legal text) mentions the Octocat; the `markGithub` Octicon stays by ruling (a functional "on GitHub" indicator). | Revisit in the final review. | S | final review triage | open |
| 8-8 | Task 8 | minor | `docs/assets/flathub/*` should be deleted with the other stale assets. | Delete. | S | Task 10 | done (Task 10, e3cc8dd48) |
| 10-1 | Task 10 | minor | `AGENTS.md` and `.agents/skills/prepare-team-pr` are upstream-team workflow leftovers; `AGENTS.md` is read by every agent session. | Rewrite or trim. | S | final review triage | open |
| 10-2 | Task 10 | minor | `docs/known-issues.md` ~l.35 sends bug reports to Plus's tracker (and `copilot-instructions.md` links it); `docs/contributing/building-arm64.md` ~l.37-46 shows `build:dev` and `npm start` with no safety banner. | Point at this repository; add the banner. | S | final review triage | open |
| 10-3 | Task 10 | minor | Uneven wrapping at README ~l.119-121 and ~l.225-228. | Rewrap. | S | final review triage | open |
| 10-4 | Task 10 | minor | README importer wording drifted: "at most once per profile" although a failed attempt retries while the profile is empty; "only the installed app does this" is untrue for an explicit `PROMAX_IMPORT_SOURCE`; the backup is called "a raw copy" though the original is renamed; "What is in the source tree today" still says "one-time repository import". | Reword. | S | Task 24b (README) | open |
| 10-5 | Task 10 | owner | The `SECURITY.md` first route and the `CODE_OF_CONDUCT.md` contact both depend on GitHub private vulnerability reporting being enabled in the repository settings (GitHub has no user-to-user private messages). Agents must not change repository settings. | The owner enables it, or picks another contact channel. | S | owner decision | open |
| 10-6 | Task 10 | carried | README sync recipe is untested and the README describes Phases 2 to 4 as planned. | Dry run in Task 24a; refresh the README in Task 24b. | M | Task 24a, 24b | open |
| 10-7 | Task 10 | minor | The constraints text named the CLI shim `github-desktop-pro-max`; code and README use `github-desktop-pro-max-cli`. | Fix the text. | S | docs | done (TASKS.md Global Constraints now names `github-desktop-pro-max-cli`) |
| 10-8 | Task 10 | minor | README importer paragraph needed re-reading after Task 7 round 2. | Rewrite to the final behaviour. | S | Task 10 fix round | done (Task 10, a4c6f4a53) |
| 10-9 | Task 10 | minor | README wording said builds go "through the wrapper", which differed from the plan (builds behind `npm run preflight`, launches through `run-isolated.sh`). | Refresh in Task 11. | S | Task 11a | done (Task 11a README edits) |
| 11a-1 | Task 11a | minor | `blankComments` (`preflight-rules.ts` ~l.301) treats `\//` inside a regex literal as a line comment, hiding later hits. | Add a pinning test or skip regex literals. | S | final review triage | open |
| 11a-2 | Task 11a | minor | `profile_fingerprint` in `verify-coexistence.sh` (~l.535) is dead code; `usage()` prints `sed -n '11,30p'` of the file header (fragile); `dist-info-test.ts` ~l.56 uses `process.platform` not `'darwin'`; `assertSeparateDirectories` compares two constants (harmless tripwire). | Tidy. | S | final review triage | open |
| 11a-3 | Task 11a | minor | The TMPDIR test does not pin ordering (moving the guard after `mktemp` and the trap still passes; the real script is correct). | Pin the order. | S | final review triage | open |
| 11a-4 | Task 11a | minor | An empty or non-numeric keychain count file takes the PASS branch (`verify-coexistence.sh` ~l.578 and ~l.610: `[ "$parsed" -eq 0 ]` errors, which is false); unreachable today. | Harden with a case pattern. | S | final review triage | open |
| 11a-5 | Task 11a | minor | No test that other `PROMAX_ALLOW_EMPTY` values are rejected. | Add a test. | S | final review triage | open |
| 11a-6 | Task 11a | minor | The "no GitHub Desktop item parsed" NOTE is suppressed by a "GitHub Desktop Pro Max ..." item (`grep ^GitHub Desktop`), and its text says nothing about the real app. | Match the real app's items only. | S | final review triage | open |
| 11a-7 | Task 11a | limitation | The bare-literal rule is a text scan and cannot see template literals (`GitHub Desktop ${x}`), concatenation (`'GitHub Desktop ' + host`), `const svc = 'GitHub Desktop SSH'`, `\x20` or pieces, or exempt constants passed to a keychain call. | Accept; the keychain prefix helper is the guard. | S | final review triage | open |
| 11a-8 | Task 11a | not-verified | The lsregister and keychain parsers had only seen fabricated output. | First live snapshot must parse real output. | S | Task 11b | done (Task 11b: checks (b) and (e) PASS with parsed items) |
| 11a-9 | Task 11a | minor | Check (f), the real-profile fingerprint, could print PASS "identical" for an empty listing. | Empty listing is INCONCLUSIVE (exit 3). | S | Task 11b | done (Task 11b, 270f1c6df) |
| 11b-1 | Task 11b | minor | `enforce-isolation.ts` accepts the app if any `--user-data-dir=<non-empty>` appears, but Chromium takes the last occurrence (`--user-data-dir=/x --user-data-dir=` is accepted though the effective value is empty). | Take the last occurrence. | S | final review triage | done (Task 25b) |
| 11b-2 | Task 11b | minor | README ~l.105 "exits before it touches anything" is slightly absolute (the default-profile no-switch case is unit-tested and scratch-probed, not observed live); four reflowed comment blocks in `profile-import.ts` have over-long lines. | Reword; rewrap. | S | Task 24b (README) | open |
| 11b-3 | Task 11b | minor | `.github/skills/testing/SKILL.md` ~l.594 still says the `.webm` files are recorded automatically (stale since recording became opt-in). | Fix the sentence. | S | final review triage | open |
| 11b-4 | Task 11b | limitation | `app.setAppLogsPath()` (`main.ts` ~l.68) writes the real `~/Library/Logs/Electron` even under the wrapper (Pro Max's own file, disclosed). | Accept or set a logs path. | S | final review triage | open |
| 11b-5 | Task 11b | minor | `getExecutableName` returns the product name on every platform (latent; macOS-only project; upstream limits it to darwin); its consumer list in the task report omitted `script/run.ts` and `e2e-fixtures.ts`. | Limit to darwin or document. | S | final review triage | open |
| 11b-6 | Task 11b | minor | The `GitHubDesktopProMax` user-agent literal is hard-coded three times (`user-agent.ts` ~l.6, `http.ts` ~l.162, `trampoline-environment.ts` ~l.107). | Import one constant. | S | final review triage | open |
| 11b-7 | Task 11b | minor | No unit test pins the package-script preflight guards. | Add a test over `package.json` scripts. | S | final review triage | open |
| 11b-8 | Task 11b | limitation | `npm run start:prod` reads GitHub Desktop's real folder at its first launch by design (a production build without a user-data dir). | Documented in the README. | S | final review triage | open |
| 11b-9 | Task 11b | limitation | The wrapper's fake HOME does not isolate Electron (app data, home and logs stay real; only `--user-data-dir` isolates the profile), so launches write Pro Max's own directories. The wrapper now fails closed without `--user-data-dir`. | Accept. | S | final review triage | open |
| 11b-10 | Task 11b | not-verified | Check (f), the real-profile fingerprint, was skipped because GitHub Desktop was running at the snapshot and the compare. | Run it with GitHub Desktop closed (owner's call). | S | owner decision, Task 23c | open |
| 11b-11 | Task 11b | owner | Side effects of our launches on the real machine: a preferences file for the default Electron identifier, an empty Electron logs folder, the default handler for the two Pro Max schemes set to the Electron identifier, and stale LaunchServices entries for removed `dist/` bundles (own schemes and files only; legacy schemes untouched). | Listed for the owner; Task 23a stops scheme registration under `--user-data-dir`. | S | Task 23a, final report | open |
| 11b-12 | Task 11b | not-verified | Never verified live: a packaged launch and its user agent (UA seen unpackaged only, and not captured in two launches), Dock and Finder appearance including the dark or tinted icon, sign-in and keychain under the wrapper, a real `app.relaunch`, import from GitHub Desktop's real folder, the other import dialogs. README statements on `Info.plist` and URL schemes come from reading the build. | Packaged checks and the owner's first launch. | M | Task 23b, 23c | open |

## Phase 2 (Tasks 12 to 18: workspace core)

| ID | Origin | Type | What | Suggested fix | Size | Pick up in | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 12-1 | Task 12 | minor | `assertInvariants` is duplicated in two test files; persistence imports width helpers from the reducers file. | Share it; small widths module. | S | final review triage | open |
| 12-2 | Task 12 | minor | `[1e308, 1e308, 0]` overflows to equal thirds (unrealistic). | Scale by the maximum first. | S | final review triage | open |
| 12-3 | Task 12 | minor | The persistence fuzz has no id-swap or same-id-different-payload operator (duplicate tab and pane id mutants die only by the pinned unit test). | Add an operator. | S | final review triage | open |
| 12-4 | Task 12 | minor | A first-width-only underflow check (`normalized[0] > 0`) survives: the test underflows only index 0. | Add `[1e300, 1e-320]` and a three-pane middle case. | S | final review triage | open |
| 12-5 | Task 12 | minor | The pane-id fallback `while` loop in repair (`workspace-persistence.ts` ~l.118-121) is untested; a reducer test gap: closing a hidden tab while the active pane is not `panes[0]` (a mutant resetting `activePaneId` survives). | Add both tests. | S | final review triage | open |
| 12-6 | Task 12 | minor | Redundant `Number.isFinite(w)` and `typeof` checks in `repairWidths`, `normalizePaneWidths` and tab and pane id checks. | Remove or keep as defence. | S | final review triage | open |
| 12-7 | Task 12 | carried | Carry-over for Tasks 13, 15, 16: layout and UI must not assume panes are at least `MinPaneFraction`; `openRepository(..., 'split')` at 3 panes replaces the active pane's tab; Task 15 needs a UUID-style `newId`; restored files can create the single pane `<tabId>-pane`. | Pixel layer enforces 480 px; split is disabled at 3 panes; `crypto.randomUUID` with a fallback. | S | Tasks 13, 15b, 16b | done (Tasks 13, 15b within 52b1ea6db..d00e88125, 16b) |
| 13-1 | Task 13 | minor | Remainder-to-a-non-leftmost-pane is not pinned (mutant "remainder always to pane 0" survives). | Pin `computePaneLayout(2001, [0.3, 0.5, 0.2])` to `[570, 951, 480]` and 2002 to `[570, 952, 480]`. | S | final review triage | open |
| 13-2 | Task 13 | minor | Floor versus round and `RoundingSlack` are unpinned. | Pin `(1768, [0.2, 0.3, 0.5])` to `[480, 483, 805]`, `(961, [0.1, 0.2, 0.7])` to `[480, 481]`, `(1001, [0.5, 0.5])` to `[501, 500]`. | S | final review triage | open |
| 13-3 | Task 13 | minor | A negative visible fraction counts as 0 (`[-1, 1]` at 1000 gives `[480, 520]`) where the literal ruling said equal split; consistent with `fitPaneWidths` and unreachable through the reducers. | Decide and document. | S | final review triage | open |
| 13-4 | Task 13 | minor | A finite fraction total that overflows (for example `[1e308, 1e308, 0]`) falls back to equal split. | Scale by the maximum first. | S | final review triage | open |
| 13-5 | Task 13 | minor | Containers beyond 2^53 break the exact-sum and finite guarantees (`computePaneLayout(MAX_VALUE, ...)` can return `-Infinity`). | Clamp or document. | S | final review triage | open |
| 13-6 | Task 13 | minor | The 500-case property test has no NaN or Infinity containers and no huge or subnormal fractions, and asserts hidden-pane independence by only four examples. | Extend the generator. | S | final review triage | open |
| 14-1 | Task 14 | carried | Calling `setBackground` before `setVisible` skips the catch-up refresh. Carried into Task 15c (ledger records the carry, not the check). | Confirm 15c calls `setVisible` first or passes all tab repositories to `setBackground`. | S | final review triage | open |
| 14-2 | Task 14 | minor | A hung `refreshFull` disables live refresh for that id for the refresher's lifetime (no watchdog). 15c added a 2-minute `settleWithin` limit (see 15c-m2). | Add a watchdog. | M | final review triage | open |
| 14-3 | Task 14 | minor | `.git/modules/<name>/objects` and `lfs` are not ignored for submodules (the parent refreshes on a submodule fetch or gc). | Add segments to the ignore list. | S | final review triage | open |
| 14-4 | Task 14 | minor | `isIgnoredPath` custom slash entries not starting with `.git` never match; the Set and sequences are rebuilt per event. | Fix matching; hoist the construction. | S | final review triage | open |
| 14-5 | Task 14 | minor | Adapter: removing or renaming the watched root fires no `onError` and reports a bogus `<root>/<basename>` event, with no fallback; a root folder named `build`, `dist`, `out` or `target` has its root events ignored; both watchers share one `onError`. | Detect root loss and fall back to polling. | M | Task 22c | open |
| 14-6 | Task 14 | minor | Adapter tests use about 10 s of real sleeps; the integration test's exact-count check can flake on a late FSEvents event from `git init`. | Fake timers; relax the count. | S | final review triage | open |
| 14-7 | Task 14 | minor | Unpinned: the `error` listener, `persistent: false`, and a fallback tick during an in-flight refresh (skipped versus coalesced). | Add tests. | S | final review triage | open |
| 14-8 | Task 14 | minor | Nits: `unknown or null` type, `ITracked` mixes visible and background fields and its doc over-claims "every callback checks alive"; the "follows a running refresh at once" test comment over-claims (an owed refresh waits for the debounce if events continue, bounded by the max wait); mutants S4 and S5 survive alone (redundant, both kept). | Tidy. | S | final review triage | open |
| 14-9 | Task 14 | minor | Re-adding a repository after the refresh settled but inside the 500 ms tail accepts an own `.git/index` event (one extra refresh); the dirty flag of an owed refresh is lost when an entry is torn down and re-added during a refresh (pre-existing). | Carry suppression state across re-add. | S | final review triage | open |
| 14-10 | Task 14 | limitation | Linked worktrees: only their own gitdir is watched; shared refs in the main `.git` are not live (the focus refresh covers). | Accept. | S | final review triage | open |
| 14-11 | Task 14 | limitation | No cap on refresh frequency: `refreshFull` must not write non-suppressed files, or it feeds itself. | Keep as a rule for refresh code. | S | final review triage | open |
| 14-12 | Task 14 | limitation | Tracked files under `dist`, `build`, `out` or `target` do not trigger live refresh. | Accept. | S | final review triage | open |
| 15a-1 | Task 15a | minor | The prune random test is thin (22 clone resolutions in 300 seeds, no pane or focus check after a replacement). | Bias the generator toward clones; add postconditions. | S | final review triage | open |
| 15a-2 | Task 15a | minor | Nothing pins case-sensitive exact path match in prune (mutant P4). | Add a mixed-case test. | S | final review triage | open |
| 15a-3 | Task 15a | minor | `lowestFreeSlot` is unbounded while `parseWorkspaceSlot` caps at 99 (a 101st window would parse as slot 0). Also recorded as 15b m3 and 19a carry. | Cap at allocation. | S | Task 19c | done (Task 19c: pure `nextWindowSlot` guard, 867c5edc6) |
| 15a-4 | Task 15a | minor | `deepFreeze` is defined in three test files and `mulberry32` in two. | Share a test helper. | S | final review triage | open |
| 15a-5 | Task 15a | minor | Extra duplicate-id consumers for Phase 5 accessibility: `#changes-tab`, `#history-tab`, `#compare-tab`, `StashDiffViewerId` aria-controls, `#commit-list`, `#expandable-commit-summary`, `#undo-commit`, `#continue-rebase`. | Documented, not fixed (Phase 5 D6-D10). | M | final report | open |
| 15a-6 | Task 15a | minor | Audit document cosmetics: range ends (X06, `_clearBanner`), the DOM bullet says "13 lines" where a literal grep of `getElementById` and `querySelector` is about 33, m2 rows omit CSS uses, R07 lacks cross-references. | Reword. | S | final review triage | open |
| 15a-7 | Task 15a | limitation | X02: `NotificationsStore` follows the focused repository only (product decision; documented, not fixed; widen in Phase 4 or 5). | Document in the final report. | M | final report | open |
| 15a-8 | Task 15a | carried | X03: the push-protection bypass flow uses the wrong repository when the failed push came from an inactive pane. | Fix with a test. | M | Task 22a | done (Task 22a) |
| 15a-9 | Task 15a | limitation | The banner (`_clearBanner` on every focus change) stays a window-wide slot as upstream: a banner can disappear when another pane is focused (ruled). | Accept. | S | final review triage | open |
| 15a-10 | Task 15a | minor | `_selectRepository` resets the global tutorial step (~l.2935); accepted, but deserves a test. | Add a test. | S | final review triage | open |
| 15b-1 | Task 15b | minor | Every `_resizeWorkspacePanes` call writes localStorage without a debounce (ledger label m6). | Commit widths on drag end. | S | Task 16a | done (Task 16a: `onResize` only on dragend) |
| 15b-2 | Task 15b | minor | The H08 recursion puts the missing repository's id into the recent list (cosmetic, label m7); `dispatcher.updateCachedRepoRulesets` and `_updateCachedRepoRulesets` have no callers (pre-existing dead code, label m8). | Tidy. | S | final review triage | open |
| 15b-3 | Task 15b | minor | "Open in New Window" in a slot of 1 or more gets the LastSelected fallback tab before the CLI open, so the window shows 2 tabs (upstream behaviour, label m9). Phase 3 decision 3 (launch modes of Task 19b) was meant to fix it. | Confirm in the Phase 3 e2e. | S | Task 19k | done (Task 19k scenario 1: the new window showed only the one repository) |
| 15b-4 | Task 15b | minor | `SELECTION-AUDIT.md` Task cells were not updated with commit 4f54b27c9 (bookkeeping). | Update. | S | final review triage | open |
| 15b-5 | Task 15b | limitation | The per-account ruleset cache is dropped only on sign-out: an edited ruleset stays stale until sign-out or restart. An optional TTL (brief item 6 of 15c) was deferred. | Add a TTL. | M | final review triage | open |
| 15b-m1 | Task 15b | carried | A stale selection can stay off the active pane: `_selectRepository` (~l.3526) still assigns the selection after the hook returns for an unknown `Repository`; `_openRepositoryInSplit(stale)` selects without a pane. Carried into 15c, not confirmed. | When a `Repository` fails `isKnownWorkspaceRepository` and panes exist, call `selectActiveWorkspaceRepository()` or return. | S | final review triage | open |
| 15b-m2 | Task 15b | carried | `awaitingRepositoriesUpdate` keeps an id after its update under natural timing (`endCloneAdds` ~l.2000-2002; also when the add returns an existing repository); account paths (~l.12057, 12150) do not settle the set. Harmless, untested. | Settle the set on those paths. | S | final review triage | open |
| 15b-m3 | Task 15b | carried | Missing tests, each with a ready probe: `findWorkspaceRepository` ignoring `finishedClones` (O8), `_openRepositoryInSplit` skipping the known check (O11), clone-add-remove-before-update leaving a dead tab (O5, O7), no `finally` in `_addRepositories` (O19), M10b, M22, M27, M30r; `assertStoreInvariants` runs only at test end and builds "known" from the sets the code protects. | Add the tests. | M | final review triage | open |
| 15b-m4 | Task 15b | minor | Startup does one wasted select of the last-selected repository before the restore (accepted; upstream also selects early). | Accept. | S | final review triage | open |
| 15c-m1 | Task 15c | minor | The stash guard alone is covered by the surrounding catch (it only spares a warning). | Accept. | S | final review triage | open |
| 15c-m2 | Task 15c | minor | The 2-minute `settleWithin` limit can cut a very long legitimate refresh and may let the refresher start an overlapping refresh (relies on `assistedCommits.readers.refresh` coalescing). | Document or lengthen. | S | final review triage | open |
| 15c-m3 | Task 15c | limitation | With one pane, re-selecting the same repository no longer restarts its fetcher (upstream fetched immediately); benign. | Accept. | S | final review triage | open |
| 15c-m4 | Task 15c | minor | The `index.tsx` focus loop (3 lines) is untested; a store or dispatcher `refreshVisibleRepositories()` would make it testable. | Extract and test. | S | final review triage | open |
| 15c-r1 | Task 15c | minor | If `loadInitialState` throws before the launch-done flag, later fetchers stay skewed. | try/finally. | S | final review triage | open |
| 15c-r2 | Task 15c | minor | (labels r2, r3, r4) Launch tests cannot tell the final sync from `_selectRepository`'s own sync (only probe P2 kills it); the `launch` helper depends on `updateResizableConstraints` being the first call after the flag; the settle-timeout test stubs `_refreshRepository` twice (harmless). | Tighten the tests. | S | final review triage | open |
| 15c-r5 | Task 15c | minor | Stale docs in `SELECTION-AUDIT.md` R08 and TASKS.md ~l.466 still named `hasStartedBackgroundFetching` and "first start without skew". | Fix the wording. | S | docs | done (docs commit 36ce0106b) |
| 16a-1 | Task 16a | carried | The divider needs `aria-label`, `aria-controls`, `aria-valuemin`, `aria-valuemax` and `aria-valuetext` (DESIGN 9.1 and 9.5); 16a renders `aria-valuenow` only. | Implement as specified. | M | Task 21 | done (Task 21) |
| 16a-2 | Task 16a | carried | `data-repository-name` holds the tab title (the alias when one is set); add a separate `name` to the view and use it for the attribute (Task 18's selectors rely on the plain name). | Add `name` to `IWorkspaceTabView`. | S | Task 21 | done (Task 21) |
| 16a-3 | Task 16a | carried | Task 17 test for `onPopupDismissed` must also assert the active pane is unchanged. | Added in Task 17. | S | Task 17 | done (Task 17, 2eaa22eaa) |
| 16a-4 | Task 16a | carried | `.workspace-pane #missing-repository-view` needs `margin-top: 0` (upstream has -60px, which slid the view over the pane header). | Apply DESIGN 4.8. | S | Task 18 | done (Task 18, e16faadd0) |
| 16a-5 | Task 16a | limitation | `Pane.onMouseDown` ignores `event.button` (a right click also activates the pane; harmless and wanted for context menus). | Accept. | S | final review triage | open |
| 16a-6 | Task 16a | limitation | Going between one and two panes or tabs remounts `RepositoryView` and resets scroll (structural, known). | Accept. | S | final review triage | open |
| 16a-7 | Task 16a | minor | `MeasuredPaneArea` stayed empty without `ResizeObserver`. | Removed. | S | Task 16b | done (Task 16b removed `MeasuredPaneArea`, 920cef3ae) |
| 16a-8 | Task 16a | carried | The pane header shows dark toolbar buttons at the interim 50 px height until the design pass (DESIGN 4.2 gives a 36 px row; no state may change the height). | Restyle the header. | M | Task 21 | done (Task 21) |
| 16a-9 | Task 16a | carried | The divider unmount test (`pane-area-test.tsx` ~l.277) cannot detect leaked document `mousemove` and `mouseup` listeners (two mutants survive). Carried into the 16b brief, not confirmed. | Spy on `addEventListener` and `removeEventListener` and assert each handler added during a drag is removed after unmount. | S | final review triage | open |
| 16a-10 | Task 16a | not-verified | The new SCSS was only prettier-parsed. | Compile it. | S | Task 18 | done (Task 18: first real compile, no error or warning) |
| 16b-1 | Task 16b | limitation | Ctrl+Enter on non-mac is not handled (macOS only, out of scope). | None. | S | final review triage | open |
| 16b-2 | Task 16b | minor | `workspace-tab-strip.tsx` is about 900 lines; the pure `dragAppearance` and `slotAt` could move out. | Extract. | M | final review triage | open |
| 16b-3 | Task 16b | minor | Menu tests are macOS-only; they could assert by id and accelerator to run off-mac. | Rewrite assertions. | S | final review triage | open |
| 16b-4 | Task 16b | carried | Focus restore after Move Tab Left or Right (DESIGN 9.3). | Implement. | S | Task 21 | done (Task 21) |
| 16b-5 | Task 16b | carried | Not built (not in the brief): the split ghost (DESIGN 5.2; `Workspace` needs the pane fractions), Home, End and Delete in the strip, the extra divider keys, drag auto-scroll, `--drag-outside`. | Give `Workspace` the layout data; implement the DESIGN rows. | L | Task 21 | done (Task 21) |
| 16b-6 | Task 16b | limitation | The menu and repository list read `window.innerWidth` at store-emit time, so Split Tab Right can stay disabled after widening until the next emit (the handler re-checks at click time). | Accept. | S | final review triage | open |
| 16b-7 | Task 16b | limitation | Cmd+W does nothing while a popup is open (popups disable all menu items); Window > Close used to work with a dialog up, now only Cmd+Opt+Shift+W does (accepted). | Accept. | S | final review triage | open |
| 16b-8 | Task 16b | not-verified | Electron registration of `CmdOrCtrl+\` and `Cmd+Shift+[` / `]` is unverifiable without launching. The ledger does not record that the Phase 2 or Phase 3 e2e exercised them (the specs emit the menu events directly). | Add an e2e check. | S | Task 22b | open |
| 16b-m1 | Task 16b | minor | (ledger labels m1 and m2) `window.innerWidth` is not fully restored in the 4th test of `workspace-menu-update-test.ts` (~l.586-597; last test, no effect today); `ipcRenderer.send` is left as an own property set to `undefined`. | Restore in a `finally`. | S | final review triage | open |
| 16b-m3 | Task 16b | minor | (labels m3 and m4) `Workspace`'s first render after a split uses the stale one-pane width and is corrected in `componentDidUpdate` before paint (one extra render; the test pins the last call only); the `current === null \|\|` guard in `workspace.tsx` ~l.313 is unpinned. | Pin both. | S | final review triage | open |
| 16b-m5 | Task 16b | minor | (labels m5 and m6) `app.tsx` `onOpenInSplit` plumbing (the `panes.length` and `window.innerWidth` arguments) is untested; `workspace-drop-test.tsx` duplicates the `ResizeObserver` stub setup. | Test; share the stub. | S | final review triage | open |
| 17-1 | Task 17 | limitation | The clamp's 8 px inside rule moves a flush-right one-pane push/pull foldout 8 px left of upstream (spec-conformant). | Accept. | S | final review triage | open |
| 17-2 | Task 17 | limitation | The diff-row hint inside a dialog still falls back to the document (pre-existing upstream). | Accept. | S | final review triage | open |
| 17-3 | Task 17 | minor | No test that `SelectedCommits` passes `popup.repository` through the dispatcher (tsc covers it); the `maxWidth` mutant M6f is unreachable. | Add a test. | S | final review triage | open |
| 18-1 | Task 18 | carried | In a compact header (a pane between 480 and 704 px, for example two panes in a window under about 1408 CSS px) push/pull is clipped to 0 of 197 px and the branch button shows 213 of 230 px; scenario 8 checks names only and `toBeVisible()` passes at 0 px. | Implement DESIGN 4.2's compact layout; assert a nonzero visible width (`toBeInViewport` or a bounding box). | M | Task 21 | done (Task 21) |
| 18-2 | Task 18 | carried | The e2e launch environment still inherits `GIT_DIR`, `GIT_WORK_TREE` and similar from the caller (only the test helpers' git drops them). | Make `getE2EEnv` drop them. | S | Task 21 | done (Task 21) |
| 18-3 | Task 18 | limitation | The drag check measures dropped frames, not work per frame, on one 120 Hz machine with small repositories (median 8.3 ms, worst 10.3 ms); the zoom fallback was never exercised; the pane-focus time (R3) measures only the active-class move, not the whole `_selectRepository` path (timed in unit tests). | Restyle the divider with live resizing. | S | Task 21, 22d | open |

## Phase 3 (Tasks 19a to 19k: multiple windows, implementation complete)

| ID | Origin | Type | What | Suggested fix | Size | Pick up in | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 19a-1 | Task 19a | carried | `MaxWorkspaceSlot` is not enforced at allocation: `lowestFreeSlot` could hand out slot 100, which reads back as slot 0. | Refuse a 100th window with a message. | S | Task 19c | done (Task 19c: pure `nextWindowSlot` guard, 867c5edc6) |
| 19a-2 | Task 19a | minor | The `tabDropTarget` brute-force oracle copies the implementation's `find` expression (tautological; the example edge tests pin the behaviour). | Independent oracle. | S | final review triage | open |
| 19a-3 | Task 19a | limitation | An empty `keepSlots` writes `keep=` and reads back null (documented, safe). | None. | S | final review triage | open |
| 19b-1 | Task 19b | minor | The launch window does not union its own slot into `keepSlots` for the stale-key removal in `index.tsx` (matches the brief; 19c sends `keepSlots = plan.slots`). | Union the own slot. | S | final review triage | open |
| 19b-2 | Task 19b | minor | A redundant `removeItem` in the `empty` branch. | Remove. | S | final review triage | open |
| 19b-3 | Task 19b | not-verified | The `index.tsx` and `app.tsx` gating (non-launch windows skip the unsupported-OS and thank-you banners) is not unit-testable. | Cover with the e2e banner check. | S | Task 19k | done (Task 19k scenario 1: no "Not Now" banner in the new window within 3 s) |
| 19b-4 | Task 19b | limitation | Harness trap: the store harness runs `restoreWorkspace` when built, with no repositories yet, wiping any saved workspace written before; tests must write the saved workspace after adding repositories and restore again. | Carry into later briefs. | S | final review triage | open |
| 19c-4 | Task 19c | minor | A launch window closed before loading leaves its reserved slots reserved (crash only; the session is frozen anyway). | Release on close. | S | final review triage | open |
| 19c-5 | Task 19c | minor | Windows closed during a frozen period stay in the in-memory session after a cancelled quit (nothing calls `cancelQuittingApp` today). | Unfreeze on cancel. | S | final review triage | open |
| 19c-6 | Task 19c | minor | `main.ts` is about 1240 lines; window-lifecycle helpers could move to `window-lifecycle.ts`. | Extract. | M | final review triage | open |
| 19c-m1 | Task 19c | minor | Windows and Linux record the last window as closed (macOS-only target, latent). | When not darwin and `windows.size === 0` on close, save focus, freeze, quit. | S | final review triage | open |
| 19c-m3 | Task 19c | limitation | A crash or force quit restores without focus (focus is saved only at quit or restart; Phase 3 decision 2). | Accept. | S | final review triage | open |
| 19c-m4 | Task 19c | minor | A CLI or URL action queued at cold launch loses focus to the saved focus slot (each restored window shows itself on load; the final `revealAndFocus` moves focus). Not covered by the Phase 3 e2e (scenario 6 routes a second-instance event to a running app). | Check ordering. | S | Task 22b | open |
| 19c-m5 | Task 19c | minor | Explicit `placement: null` still cascades (`??`); no caller passes null. | Use a presence check. | S | final review triage | open |
| 19c-m6 | Task 19c | minor | A failed `renameSync` leaves the `.tmp` file behind (overwritten on the next write); a restored window's full-screen state follows the saved state. | Accept. | S | final review triage | open |
| 19c-k | Task 19c | not-verified | Electron-runtime items: `event.sender` identity in the AppWindow renderer-ready check; `setFullScreen` on a hidden restored window. Task 19k scenario 7 restored two windows in real Electron, but bounds and focus were logged, not asserted, and full-screen restore was not exercised. | Assert bounds, focus and full-screen restore. | M | Task 22b | open |
| 19d-1 | Task 19d | minor | A change made within 250 ms before a window closes is never broadcast (the notifier dispose cancels it). | Flush on `pagehide`. | S | final review triage | open |
| 19d-2 | Task 19d | not-verified | Another window must update within about 1 s, and idle windows must produce no repeating `shared-state-changed`. | Confirm in the e2e. | S | Task 19k | done (Task 19k scenario 10: 0 messages in 4 s idle; the relay reached the other window in about 0.6 s, no echo) |
| 19d-m2 | Task 19d | minor | Two reload tests hang rather than fail if `reload()` regresses to a no-op. | `Promise.race` with a short timer. | S | final review triage | open |
| 19d-m3 | Task 19d | minor | Missing a table-driven "each list-affecting method yields one local change" test; mutants S1 to S10 survive (`updateRepositoryGroupName`, `updateRepositoryRecord`, `setGitHubRepository`, `clearGitHubRepository`, `addTutorialRepository`, icon, editor override, workflow prefs, default branch, `migrateForkAccountAssignments`). | Add the table test. | M | final review triage | open |
| 19d-m4 | Task 19d | minor | `SharedStateKinds` duplicates the union type. | Derive it from an `as const` array. | S | final review triage | open |
| 19e-m2 | Task 19e | minor | Adopted accounts lose the Copilot and feature fields (`copilotEndpoint`, `isCopilotDesktopEnabled`, `features`, `copilotLicenseType`): the Copilot pane stays "checking" or unavailable for that account in the other windows until relaunch. | Copy the type-checked optional fields from the keychain entry (no writes). | M | final review triage | open |
| 19e-m3 | Task 19e | minor | The strict shape check refuses entries with unusual non-secret metadata until relaunch. | Make only login, endpoint, apiType and id strict. | S | final review triage | open |
| 19e-M05b | Task 19e | minor | A token-only change is a near-equivalent mutant; the token-in-log spy (M17) covers only the skip path. | Extend the spy. | S | final review triage | open |
| 19e-C1 | Task 19e | minor | `additionalAccountSignInCount` is counted in every adopting window (a local counter; the stats store never uploads). | Fix in `app-store.ts`. | S | final review triage | open |
| 19e-C2 | Task 19e | minor | Unreadable keychain entries are re-read on every accounts notification (a locked keychain may re-prompt; a prompt left open stalls the queue). | Back off per key. | M | final review triage | open |
| 19e-C3 | Task 19e | minor | `did-persist` is not emitted if an `onDidUpdate` listener throws inside `save()`. | Emit right after the users write. | S | final review triage | open |
| 19e-p1 | Task 19e | minor | Pre-existing: the constructor's `migrateForkAccountIds` parses the users value unguarded. | Guard the parse. | S | final review triage | open |
| 19e-p2 | Task 19e | minor | Pre-existing: `removeAccount` racing another window that signs the same account in again (`revokeNewerStoredCredential`). | Review in the security pass. | M | Task 25a (security review) | done (Task 25b) |
| 19e-sec | Task 19e | carried | Security-sensitive: accounts adopted or forgotten across windows, keychain reads under the Pro Max prefix. The final review must give it an explicit security pass. | Dedicated security reviewer (Phase 5 D5). | M | Task 25a | open |
| 19f-m1 | Task 19f | minor | The window-summary parser's `Array.isArray` guard is not pinned (mutant M17). | Add an `Object.assign([], {...})` to null case. | S | final review triage | open |
| 19f-m2 | Task 19f | minor | No per-string length bound on summary names and paths; a window with more than 200 tabs has its summary rejected and the old one stays. | Clamp strings to about 4096. | S | final review triage | open |
| 19f-m3 | Task 19f | minor | `main.ts` has no unit seam for `windowsByFocus`, `focusOrder` and the `get-move-tab-targets` filter and sort. | Extract `orderByFocus` and `moveTargetsFor`. | M | final review triage | open |
| 19f-m4 | Task 19f | carried | A reloaded renderer gets no window count until another window opens or closes. | Re-send on load. | S | Task 19h | done (Task 19h, 9764c0507: persistent `did-finish-load` re-send; the Cmd+R check with two windows stays in 19k) |
| 19f-m5 | Task 19f | minor | Pre-existing: the `set-window-selected-repository` payload (`main.ts` ~l.867) is unvalidated; a non-string throws in normalize during `handleCLIAction`. | Cheap `typeof` guard. | S | final review triage | open |
| 19f-k | Task 19f | not-verified | Still open after the Phase 3 e2e: a fully covered window in the move list; on macOS a hidden last window plus `--new-window` gives count 2 but `get-move-tab-targets` returns `[]` (the window count may include a hidden last window that Move to Window does not list). Done in Task 19k: moving a tab into a minimized window reveals it (scenario 11) and a second-instance open is routed to the window with the tab (scenario 6). | Cover the remaining cases. | M | Task 22b | open |
| 19g-m1 | Task 19g | minor | At the window-slot limit `openWindow` resolves null, which produces a misleading "target-gone" message. | Report `failed`. | S | final review triage | open |
| 19g-m2 | Task 19g | minor | The same-repository guard in release (S13) is untested; tests C9 and C15 fail only after the 15 s default timeout. | Add a test; use short timeouts. | S | final review triage | open |
| 19g-m5 | Task 19g | minor | No committed test kills the mutant `if (emptied)` without the `tabs.length === 0` recheck (an adopt-in-the-gap test); the emptying release also has a second gap (`await _selectRepository(null)` before `closeWindowProxy`) where a tab adopted in about one microtask would be closed with the window. | Add the gap test; consider closing before the await. | S | final review triage | open |
| 19g-L1 | Task 19g | limitation | A late target answer after the 15 s timeout leaves the repository in both windows (nothing lost). | Accept. | S | final review triage | open |
| 19g-k | Task 19g | not-verified | The `main.ts` wiring of the move protocol was untested, and a macOS "hidden empty window when the source closes while the new window loads" concern was raised. | Confirm in the e2e. | M | Task 19k | done (Task 19k scenarios 2, 3 and 11: moves complete and the emptied window closes) |
| 19g-ui | Task 19g | carried | Decision 5: "Move to New Window" must be disabled for a window's only tab, through `canMoveTabToNewWindow`; that is the job of the UI tasks 19h to 19j. | Wire the disabled state. | S | Task 19i | done (Task 19i, 035a80c5d and ab19f51bc: `isSelectionMovable`, enable-rule re-check in the handler) |
| 19h-m1 | Task 19h | minor | `isTabMenuOpen` has no timeout; it sticks only if the main-process menu promise never settles (a `buildContextMenu` throw inside the async executor in `main.ts` ~l.828; a reload clears it). | Add a timeout. | S | final review triage | open |
| 19h-m2 | Task 19h | minor | The App-level `movingTabIds` duplicates the store guard (the store answers `failed`, no distinct `busy`). | Delegate to the store. | S | final review triage | open |
| 19h-m3 | Task 19h | minor | "`tabs.length < 2` then `closeWindow()`" is written in `closeActiveTab` (`app.tsx` ~l.669) and `onCloseTab` (~l.4816). | Delegate one to the other. | S | final review triage | open |
| 19h-m4 | Task 19h | minor | The local `getTabMoveTargets` is easy to confuse with the imported `getMoveTabTargets`. | Rename. | S | final review triage | open |
| 19h-m5 | Task 19h | minor | No assertion that `renderRepository` passes App's `onCloseTab` and `onTabContextMenu` to `Workspace`. | Add a test. | S | final review triage | open |
| 19h-m6 | Task 19h | minor | The stale test title "has Open in New Window and Close Tab" overlaps the new full-list test. | Retitle or merge. | S | final review triage | open |
| 19h-m7 | Task 19h | minor | `app.tsx` grew by about 130 lines (5327 total). | Extract move and menu helpers. | M | final review triage | open |
| 19h-m8 | Task 19h | minor | `moveLeft`, `moveRight` and `close` return unawaited dispatcher promises (pre-existing from 16b). | Await or handle. | S | final review triage | open |
| 19h-k | Task 19h | not-verified | The `main.ts` `did-finish-load` re-send of the window count and the `index.tsx` listener are not unit-testable. | Reload check with two windows. | M | Task 19k | done (Task 19k scenario 9: a reloaded window kept its one-tab strip while another window was open; the hidden-last-window part of the count is tracked in 19f-k) |
| 19h-docs | Task 19h | minor | TASKS.md ~l.528, 586 and 1449 still show the one-argument `shouldShowTabStrip` (spec text). | Update the text. | S | docs | open |
| 19i-m1 | Task 19i | minor | The tab-movability derivation is duplicated in `app-store.ts` (~l.3936) and `workspace-menu-state.ts` (~l.205). | Share one helper (`isSelectionMovable`). | S | final review triage | open |
| 19i-m2 | Task 19i | minor | The darwin-only Move Tab to New Window id sits in `allMenuIds`: a non-darwin build would throw "Unknown menu id" (macOS-only target). | Guard by platform or accept. | S | final review triage | open |
| 19i-m3 | Task 19i | minor | `splitTabRight` computes `isSelectionMovable` and never uses it. | Remove. | S | final review triage | open |
| 19j-m1 | Task 19j | minor | `onTabDraggedOut` has no `canMoveTab` pre-check: dragging a cloning or missing tab out, or pressing Escape outside every window, shows the 19h "could not be moved" dialog. | Return silently when `!canMoveTab(view)`. | S | Phase 5 fix wave (Task 25b) | done (Task 25b) |
| 19j-m2 | Task 19j | minor | The cursor is sampled when the IPC arrives, not at release (a macOS slide-back may delay `dragend`). | Make the interface carry a point. | M | final review triage | open |
| 19j-m3 | Task 19j | limitation | The hit test knows only this app's windows: a release over another app's window that overlaps empty space opens a new window, and over one that overlaps one of ours moves the tab to ours. | Accept or ask the OS for the window under the pointer. | M | final review triage | open |
| 19j-m4 | Task 19j | minor | Only `.workspace` accepts a foreign drag: a no-drop cursor shows over the toolbar, title bar and windows without a `Workspace`, although a release still moves the tab. | Accept drops at window level. | S | final review triage | open |
| 19j-L1 | Task 19j | limitation | Escape with the pointer outside every window still moves the tab: `dragend` cannot tell a cancel from a release over empty space and the drag-and-drop API has no discriminator (accepted under Phase 3 decision 7). | Accept. | S | final report | open |
| 19j-k | Task 19j | not-verified | A real cross-window drag cannot be automated. The custom `dataTransfer` MIME type across two Electron windows is assumed to be visible; `resolve-tab-drop` in `main.ts` is untestable (it returns `{ kind: 'source' }` on null, a destroyed sender or a throw). | Owner manual checks (see the owner list below). | M | owner decision, Task 23c | open |
| 19k-m2 | Task 19k | minor | Scenario timings in run 1 read 980 ms twice (scenarios 1 and 2): recheck the recorded numbers against the raw logs. | Recheck. | S | final review triage | open |
| 19k-m5 | Task 19k | minor | In `windows-helpers.ts` (~l.178) the parameter `path` shadows the module. | Rename to `labelPath`. | S | final review triage | open |
| 19k-m6 | Task 19k | minor | In `windows.e2e.ts` (~l.73) `let root` typing and a stale `w3`. | Tidy. | S | final review triage | open |
| 19k-m7 | Task 19k | minor | Fixed sleeps in the windows spec (about 13 s in scenario 10); `waitForSlotPage` hand-rolls a poll. | Use polling waits. | S | final review triage | open |
| 19k-m8 | Task 19k | minor | The slot regex is copied three times in the e2e helpers. | Comment that it mirrors `parseWorkspaceSlot`, or import it. | S | final review triage | open |
| 19k-c1 | Task 19k | carried | Development-only app defect: reloading the launch window re-applies its `keep=` list (`ui/index.tsx` removes stale workspace keys at every load of a window whose hash carries one) and deletes another open window's saved workspace key (`promax.workspace.1` while slot 1 was still open, both runs). Slot 1 writes its key again at its next workspace change; by code reading, a quit before that would reopen slot 1 empty, and reloading a window opened for a repository removes its own saved workspace. Reload is in the View menu of development builds only; whether its accelerator fires in a production build was not checked. | Strip `keep=` from the hash after the first apply. | S | Phase 5 fix wave (Task 25b) | done (Task 25b) |
| 19k-c2 | Task 19k | limitation | The webpack build type-checks `app/test/**`, so a spec with unused imports fails the build (the first Phase 3 e2e build exited 1 on TS6133). | Keep helper imports used when building e2e. | S | final review triage | open |
| 19k-nv | Task 19k | not-verified | Not verified by the Phase 3 acceptance run: (a) the native drawing of the tab context menu and the Window menu, and real mouse clicks (the spec calls the items' `click()` or emits the menu event); (b) restore of windows with split panes (each window had one pane in scenario 7) and asserted bounds and focus; (c) restore after a crash or forced exit, and after an import relaunch; (d) a real cross-window drag (19j-k); (e) the app's own network traffic during the runs. | Owner checks and the Task 22b matrix. | M | Task 22b, Task 23c | open |

## Phase 4 (design pass)

| ID | Origin | Type | What | Suggested fix | Size | Pick up in | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 20-1 | Task 20 | limitation | Dragging repository-list rows to split is not in v1 (the list is a foldout over a full-window overlay; Cmd+click covers it). This narrows the owner's earlier answer ("Cmd+click or drag to the right edge"): tab drag to the right edge is built, row drag is not. | List as a known deviation in the final report. | L | final report, owner decision | open |
| 20-2 | Task 20 | minor | The app-wide dark `--focus-color` is 2.99:1, below WCAG 3:1; the workspace uses a brighter accent for now. | App-wide fix. | M | final review triage | open |
| 20-3 | Task 20 | limitation | The divider grab area is 8 px (below the 24 px target size); keyboard resize, a context-menu item and double-click equalise are the alternatives. | Keep the specified hit area and its keyboard, menu and double-click alternatives. | S | Task 21 | accepted (Task 21) |
| 20-4 | Task 20 | owner | The look of the active tab in an unfocused pane (shown as a blurred window, `#desktop-app-chrome.blurred`), the chrome height of 122 px (against 114 px) and the rest of the visual design need the owner's eyes. | Owner review of the Task 21 screenshots. | M | Task 21, owner decision | open |
| 20-5 | Task 20 | limitation | The compact push/pull button has no `ariaLabel`: `dropdown.tsx` forwards it only to the arrow button (accepted). | Revisit if the header is rebuilt. | S | Task 21 | done (Task 21: accessible names verified) |

| 21-1 | Task 21 | minor | The upstream "No local changes" recommendation cards can wrap into a narrow column and clip their action in a 480 px pane. The compact pane header above them fits. | Review the existing repository body layout. | M | final review triage | open |
| 21-2 | Task 21 | not-verified | The capture verifies style states and layout. The slowed recording of the visible-tab shadow cross-fade, assistive technology announcement of hidden panes, and a native drag across windows still need direct checks. | Verify where applicable during final review or the owner's visual review. | S | final review triage, owner decision | open |
| 21-3 | Task 21 | minor | The hidden-pane help enters the DOM and is positioned in the viewport, but it did not paint in screenshot 07 in either theme. | Check the tooltip with the owner and triage for Task 25b. | S | final review triage | open |

## Website track (Tasks S1 and S2)

| ID | Origin | Type | What | Suggested fix | Size | Pick up in | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1-1 | Task S1 | minor | At 390 px two 175 px panes show "storefro..." (minimum-width case); 320 px title-bar truncation; duplicated dark token block; no PNG or apple-touch icon, sitemap or JSON-LD; a duplicate `.pane-branch .icon` rule. | Tidy. | S | Task S3 | open |
| S1-2 | Task S1 | minor | The heading "Optional: your own sign-in app" does not say GitHub OAuth sign-in cannot work without it (the README does; the personal-access-token fallback is stated). | Reword. | S | Task S3 | open |
| S1-3 | Task S1 | minor | A repeated identical status message may not be re-announced by a screen reader. | Alternate an invisible suffix or re-render the node. | S | Task S3 | open |
| S1-4 | Task S1 | limitation | `robots.txt` is ignored at a project sub-path; the rounded display font is Safari-only; the mock's minimum pane is 168 px against 480 px in the app (the page says so). | Accept. | S | Task S3 | open |
| S1-5 | Task S1 | carried | The roadmap text must be updated by hand after each phase (done after Phase 2; Phase 3 pending). | Update at each gate. | S | Task S3 | open |
| S2-1 | Task S2 | carried | Add the site link to the trunk README (the last step of Task S2); the README has no Pages link yet. | Add when no trunk implementer runs. | S | Task 24b (README) | open |

## Items for the owner or the final report

Open rows (types `owner`, `not-verified` and a few documented limitations) that the final report must name: 10-5 (enable private vulnerability
reporting or pick a contact), 11b-10 (real-profile fingerprint check), 11b-11 (launch side effects on the real
machine), 11b-12 (never-verified packaged and sign-in behaviour), 15a-5 and 15a-7 (duplicate DOM ids, notifications
follow the focused repository), 19j-L1 and 19j-k (drag-out is best-effort), 19k-c1 (development-only defect, fixed in
the Phase 5 wave), 19k-nv (what the Phase 3 acceptance run did not cover), 20-1 (list-row drag not in v1), 20-4
(visual review).

### Owner's manual checks for drag-out (Task 19j)

A real cross-window drag cannot be automated, so the owner checks these by hand (the full numbered list, with a few
more checks on window cycling, cross-window sign-in and mouse use of the menus, is in the Task 19k record in
`docs/pro-max/PROGRESS.md`):

- Drag a tab out onto another window, onto the empty desktop, and within the same window.
- Drag a window's only tab onto empty space: it must not move; onto another window: it moves and the source closes.
- Cursor feedback during the drag; Escape with the pointer inside the window (cancels) and outside every window
  (moves the tab, a known limit).
- Release over Finder, Terminal or an editor: the drop is refused.
- The new window opens at the release point.
- Drag a cloning tab and a missing-folder tab out (see 19j-m1).
- Drag between two displays with different scale factors.
- The custom `dataTransfer` type reaches the other Electron window (19j-k).
