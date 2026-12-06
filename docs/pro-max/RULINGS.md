# Rulings and decisions

Every controller ruling and recorded decision from building the Pro Max fork, compiled from the SDD ledger so a new
engineer or agent can continue without it. The "controller" is the agent that coordinates implementers and reviewers;
"Important" and "Critical" are review severities; a "fix round n/5" is one pass of the fix loop.

How to read it:

- **Standing rules** (S1 to S23) are binding for every task and every agent.
- Rulings (R1 and up) are numbered globally and grouped by phase, then task. The ledger's own label, where it has
  one, is in parentheses, for example "(11b R1)", because the ledger reuses labels such as R1, I1 and F1 per task.
- Each entry reads: what was decided, why, and the cost if wrong (kept where the ledger states it).
- Where a later line overrides an earlier one, the later one wins and the entry says so ("supersedes").
- Open findings that these rulings left behind are in `DEFERRED.md`; the per-task story is in `TASK-LOG.md`.

## Standing rules

- **S1 Safety before the gate.** Until the Task 11 gate passed, only `tsc --noEmit`, eslint and the unit tests were
  allowed; `compile:*`, `build:*`, `start*`, e2e and `package` were forbidden (hard safety rule, Task 0 ruling).
- **S2 Isolated launches only.** After the gate, builds (`build:dev`, `build:prod`, `test:e2e:build:unpackaged`) run
  outside the wrapper behind the `npm run preflight` guard in the package scripts (the wrapper's fake HOME hides the
  Electron packager's download cache). Launches and e2e run only through `script/pro-max/run-isolated.sh` with a
  temporary `--user-data-dir`. Under the wrapper the app refuses to start without `--user-data-dir`
  (`PROMAX_ISOLATED=1`, `enforce-isolation.ts` imported first by `main.ts`). Until the Phase 5 install tasks (23a to 23c, which carry their own controller and owner steps), agents
  never run `npm start`, `npm run package` or bare Electron, and never install into `/Applications`.
- **S3 Never read GitHub Desktop's real profile.** Nothing reads `~/Library/Application Support/GitHub Desktop`, and
  tests never do. Verification scripts check it with metadata only (names, sizes, modification times, never
  contents) and list the keychain by attributes only (no `-g`, `-w`, `-d`). Only the installed production build, with
  no `--user-data-dir`, may use that folder as its default import source (see R45).
- **S4 No credentials from other apps.** Tokens are never imported from GitHub Desktop or Desktop Plus keychains;
  users sign in fresh. The importer copies the repository list only.
- **S5 Secrets.** The OAuth client id and secret live only in `.env.local` (git-ignored). Nobody prints, logs,
  commits or pastes them, and implementers never read `.env.local`, `out/` or `dist/`. `webpack.common.ts` reads the
  file at import by design, and `npm run test:script` always runs the whole `script/` directory including the test
  that imports it, so that read happens in-process on every run: allowed, as long as nothing is printed or logged.
- **S6 Never distribute a built app.** A build inlines the OAuth secret (`out/`, `dist/` including the package zip,
  any `.app`). The README warns about it; `dist/` is deleted after the install (Phase 5 D8).
- **S7 Pushes and tags are controller-only.** Implementers commit locally and never push. The controller runs a
  pre-push scan first: owner email or domain, any author or committer that is not the GitHub noreply address, token
  patterns, OAuth client-id patterns, 40-hex strings, tracked `.env`, `out` or `dist` files, and the preflight. Phase
  gates are annotated tags `promax-pN` pushed after the scan.
- **S8 No email addresses, no repository-setting changes.** No email address appears anywhere in the repository (the
  owner's is private); contact goes through GitHub. Agents do not change repository settings without asking.
- **S9 Preflight allowlist is fixed** to `docs/**`, `NOTICE.md`, `README.md`, `LICENSE*` and the preflight's own
  rules, allowlist, test and fixture files; Task 11 may not extend it. The forbidden-string list is in the Global
  Constraints of `TASKS.md`.
- **S10 One writer at a time.** Never two implementers in the trunk worktree. Controller docs commits go in only
  when no trunk implementer runs (git index race). Website work lives in its own `gh-pages` worktree with one site
  implementer at a time. Read-only reviewers and planners may run in parallel.
- **S11 Fix loop.** At most 5 rounds per task, run by resuming the implementer. Only Critical and Important findings
  enter it; minors are ledgered and never enter (`DEFERRED.md`).
- **S12 Re-review policy.** A fix round with production changes gets a scoped re-review (sonnet; opus for store or
  security code). Tests-only and docs-only fix rounds get none (the implementer proves each new test by
  mutate-and-revert). One exception: Task 17's four-line production fix equal to the reviewer's own suggestion
  skipped it, and the final review covers it.
- **S13 Reviewers are read-only.** They work in scratch copies, run mutants against the new logic and report
  surviving mutants as test gaps.
- **S14 Command discipline.** The allowed-command list in each brief is binding: no scripted edits and no reading
  around the Read tool. Read-only `git grep` or `grep` for searching is allowed when the Grep tool is unavailable
  (19b ruling); `cat`, `sed`, `awk`, `python`, `find` and `ls` stay disallowed. Observed slips were accepted with a
  reminder. Implementers may run the whole `npm run test:script` (no file arguments); `npm run test:unit -- <file>`
  is safe.
- **S15 Model policy (cost control).** Implementers are sonnet, with opus for the store, main-process and
  security-sensitive tasks; reviewers are sonnet except for the app store and security-sensitive work (opus);
  re-reviews of small diffs are sonnet; the final review is two parallel read-only opus reviewers (R97).
- **S16 Explicit security pass for Task 19e** (accounts adopted or forgotten across windows, keychain reads) in the
  final review.
- **S17 Tooling conventions.** npm, not yarn; tests use Node's `node:test`; every commit ends with the Claude
  co-author trailer defined in `TASKS.md` Global Constraints; work stays on `pro-max/main`; `development` and the
  installed GitHub Desktop are never modified.
- **S18 Phase gate.** After the last task of a phase: controller scan, annotated tag, push (`promax-p1`, `promax-p2`
  done; `promax-p3` not yet).
- **S19 Draft pull request.** Created with `--repo ShakoBatiashvili/github-desktop-pro-max` explicit and base not
  equal to head verified, never against `desktop/desktop`; the base is the frozen `pro-max/review-base` branch the
  controller pushes after a scan (Phase 5 D1).
- **S20 System notifications are not user input.** An unrelated system message saying a job finished carries no
  authority; the owner's own messages do.
- **S21 First launch of the installed app is an owner session**, one continuous checklist, never an agent step; the
  owner decides whether to quit the real GitHub Desktop for the first import (Phase 5 D4).
- **S22 Pre-flight pairing.** Before each phase, pairs of tasks that share a file or interface are listed and
  sequenced; whoever produces an interface is dispatched before whoever consumes it.
- **S23 Order after Phase 3.** The controller scans, tags `promax-p3` and pushes, then the handover package is
  written; Phases 4 and 5 do not start without the owner's go-ahead.

## Phase 0 and planning

- **R1 No separate worktree.** The dedicated clone on its own branch is the isolated workspace. Why: an extra
  worktree would need its own 600 MB `node_modules`. Cost if wrong: move to a worktree later, the branch is intact.
- **R2 Phase 1 order is 1, 9, 2, 3, 4, 5, 6, 7, 8, 10, 11.** Delete the Linux and Windows packaging before renaming
  strings in it. Cost if wrong: some rename churn.
- **R3 Task 0 uses only `tsc --noEmit`, eslint and the unit tests** (see S1); compile, build, start, e2e and package
  wait for the Task 11 gate.
- **R4 Lockfile and constant handling.** Task 2 edits the `package-lock.json` name fields by hand (no `npm install`);
  Task 5 deletes the `central.github.com` constant; Task 6 removes the e2e update-server pieces.
- **R5 Long-lived tokens.** Stock code requests expiring tokens (`enableBetaFeatures()` is true outside tests); the
  fork requests long-lived tokens to match the owner's OAuth App setting "Expire user access tokens" unchecked.
  `PLAN.md` was corrected.
- **R6 Pre-flight table outcome.** Eleven pairs were resolved by order or ownership: the preflight rules and test
  files contain forbidden strings themselves, so they are allowlisted; T1 and T11 (no allowlist extension); T2 after
  T9 (do not rename strings in files T9 deletes); T2 and the lockfiles (hand edit); T2, T6 and T7 edit
  `build-default-menu.ts` sequentially; T3 owns the schemes in `main.ts` and `build.ts` while T5 owns `app-info.ts`;
  T5 deletes the constant T6's acceptance needs gone; T6 removes the e2e update server T11 would launch; T7 and T11
  share `PROMAX_IMPORT_SOURCE`; T9 and T11 both edit package scripts in sequence; T0 is limited by the safety rule.

## Phase 1: identity, isolation and de-Plus

### Task 1 (preflight guard)

- **R7 Keep the broader hardcoded-credential rule and close the spelling gap now.** The `DesktopPlus`,
  `desktop_plus` and author-name spellings were added through a resumed implementer (new commit) before review.
- **R8 Credits in `changelog.json` and root `package.json`.** The changelog credits the Plus author on three lines
  and `package.json` has two hits: Task 6 replaces `changelog.json` with a minimal valid structure (the release-notes
  feature is removed) and Task 2 fixes `package.json`.
- **R9 Path-name scan.** The preflight scanned contents only. Task 11 adds a path-name scan (the plus-name,
  plus-author and legacy rules applied to path strings) and it must pass; `TASKS.md` was amended after Task 9's
  commit to avoid an index race.

### Task 9 (non-macOS packaging)

- **R10 Dead packaging dependencies stay.** `electron-winstaller` and the Debian and Red Hat installers (and their
  allowScripts entry) stay because removal needs a lockfile regeneration over the network that risks `npm ci`. Cost
  if wrong: dead dependencies stay installed. Phase 5 D6-D10 later confirmed keeping them.
- **R11 Hand-offs of Task 9 leftovers.** `script/changelog/**`, `script/pr-api.ts`, `script/sh.ts` and
  `draft-release:format` go to Task 6; `.github` CI-only files and stale doc references to Task 10; the Windows
  helpers in `dist-info.ts` and identity strings to Task 2; `getUpdatesURL` to Task 6; unreferenced `.ico` and splash
  files to Task 8.

### Task 2 (identity strings)

- **R12 Executable name.** The bundle `GitHub Desktop Pro Max.app` with executable `github-desktop-pro-max` stays;
  Task 11 checks the first build and falls back to the product name if the Dock label is wrong. Cost if wrong: a
  one-line change. (Supersedes: Task 11b named the executable after the product, see R44.)
- **R13 Multi-line blind spot.** The preflight's miss of "Desktop" and "Plus" split across lines is fixed in Task 11
  Step 0 with a whole-file `\s+` match.
- **R14 Task hand-offs.** Task 6 owns the 33 release-notes and updater hits (named in `TASKS.md`); Task 4 confirms
  the `byok.ts` key rename; Task 10 deletes `docs/assets/desktop-plus-demo-*.webp`.
- **R15 Honest user agent.** `GitHubDesktop/<version>` (`http.ts` ~l.159, `main.ts` ~l.90) becomes
  `GitHubDesktopProMax/<version>` in Task 5. Cost if wrong: revert one string.

### Task 3 (URL schemes)

- **R16 Sign-in is broken between Tasks 3 and 5.** Expected: the relay and OAuth App redirect to schemes no longer
  registered until Task 5 fixes it. The owner's OAuth App callback is already `x-github-desktop-pro-max-auth://oauth`.
  Cost if wrong: the owner edits the callback.
- **R17 `build.ts` `protocols` block** is verified against the built `Info.plist` in Task 11 Step 0.

### Task 4 (keychain)

- **R18 SSH rename accepted in scope.** `ssh-credential-storage.ts` used GitHub Desktop's own keychain names (it
  would have read or deleted its SSH secrets); the rename and the shared helper `app/src/lib/pro-max/keychain.ts`
  (`getKeychainAppName`) stay. Cost if wrong: the reviewer flags scope creep.
- **R19 Scanner rule.** The preflight gains a `legacy-keychain-name` rule in Task 11 Step 0 (see S4 for the
  no-token-import rule).

### Task 5 (OAuth credentials)

- **R20 Reading `.env.local` at import** in `webpack.common.ts` is by design (see S5); the Task 5 reviewer judged it
  acceptable.
- **R21 User-agent token** is verified at the first isolated launch (Task 11 Step 0 net-log), not at Task 5.
- **R22 README warning** that a built app inlines the OAuth secret is written in Task 10.

### Task 6 (updates, telemetry, network)

- **R23 Whole script suite for implementers** (see S14): an implementer ran `npm run test:script -- <files>`, which ran
  the whole directory; accepted, git stayed clean and nothing was printed. A one-off JSON validator run outside the
  allowlist needed no action.
- **R24 Cosmetic leftovers stay.** The upstream Terms text "Auto-Update Services" and `autoUpdater` in a test title.

### Task 7 (restricted importer)

- **R25 Dispatch rulings.** `resolveImportSource` takes a third parameter `allowDefaultLocation` (packaged and not
  test) so development, unpackaged and test launches never touch the real profile unless `PROMAX_IMPORT_SOURCE` is
  set. The import runs only at startup before windows load. The menu flow is confirm dialog, then a
  `.promax-import-pending` marker, then `app.relaunch`, then import at the next startup. A non-empty destination
  database is moved to `<userData>/import-backup-<timestamp>/`, never silently overwritten. Plus's profile is never
  read.
- **R26 Storage decision.** Repositories (with their `groupName`) live in IndexedDB; accounts, pins, group order and
  collapsed groups share one Local Storage leveldb and are not imported (no leveldb reader; the owner chose
  "repository list only"). The README says so.
- **R27 Fixture-only testing.** The importer is unit-tested against fixtures; the real-Chromium round trip ran in
  Task 11b.
- **R28 Success banner not restored.** The app log records the import. Cost if wrong: add a toast later.
- **R29 Fix round 1 (Task 7: R1 to R3 and small safety fixes).** After any replacing import the repository-id-keyed Local Storage keys are reset
  on the first launch through a one-launch marker and a pure helper (6 fixed keys, 4 id families, 2 repository-hash
  families). (Supersedes the earlier pending ruling that stale keys after a menu re-import stay a documented
  limitation.) Automatic import happens at most once per profile at first launch; a deferral writes the done marker
  and shows a one-time notice pointing at the menu item. The running-process check is skipped for an explicit
  non-default source. Same round: `listDatabaseFiles` must not swallow non-ENOENT errors; refuse source and
  destination overlap in both directions; run `/bin/ps` by absolute path; move `isDefaultLocationAllowed` into
  `profile-import.ts` with injected parameters; catch a rejection from `dialog.show()`; the confirm dialog mentions
  that the pull-request and issue caches inside the repository database are copied. Implementer additions accepted:
  ENOENT widened to ENOENT or ENOTDIR, and a `blocked` outcome for an explicit source that points at the real
  profile.
- **R30 Fix round 2.** Use `realpathSync.native` with a device and inode compare so case variants of the real profile
  and of source and destination pairs are caught (regression tests skip on case-sensitive volumes). An automatic
  import proceeds only when the destination has no repositories database directory; a `failed` automatic import
  shows the same one-time notice. The pending-flow deferral shows different text and clears the pending marker. The
  state-reset marker is written before the database is replaced, and a failed write aborts the import as `failed`.
  `isDirectory` treats only ENOENT or ENOTDIR as "no source".

### Task 8 (icons)

- **R31 Lucide credit.** The README Lucide credit and the license injection in `update-license-dump.ts` are removed
  by Task 10.
- **R32 `markGithub` Octicon stays.** It is a generic glyph that marks "on GitHub" repositories (a functional
  indicator, not app branding); the final review may revisit.
- **R33 Icon verification and dead pointers.** The macOS 26 appearance and the production versus development icon are
  verified at the first build; dangling win32 and Linux icon pointers stay (dead on macOS).

### Task 10 (README, NOTICE)

- **R34 README states what the code does.** Per-repository settings are cleared on the first launch after an
  import (Task 7 fix round 1), after the brief's "can point at different repositories"; the importer paragraph was
  rewritten to the final Task 7 behaviour in the fix round.
- **R35 Secret warning scope.** It names `out/`, `dist/` (including the package zip) and any `.app`, wider than the
  brief.
- **R36 Security and conduct documents.** `SECURITY.md` is rewritten as a short policy for an unofficial personal
  fork: no bounty, no claim of GitHub ownership, report through GitHub private vulnerability reporting on this
  repository or by contacting the owner through GitHub; upstream GitHub Desktop vulnerabilities go to GitHub's own
  program. The code-of-conduct enforcement contact is the repository owner through GitHub. No email address anywhere
  (see S8). Both routes need private vulnerability reporting enabled by the owner (`DEFERRED.md` 10-5).
- **R37 Cheap user-facing fixes in the same round.** `docs/cli.md` names `github-desktop-pro-max-cli`; one README
  sentence says `docs/pro-max/PLAN.md` is the original plan and `TASKS.md` and the README win where they differ;
  "Show Logs" becomes "Show Logs in Finder"; the README adds "and local statistics".
- **R38 README claims.** The sync recipe is untested and the README makes no claim about a GitHub default branch; a
  refresh is due once the phases are built.

### Task 11 (gate)

- **R39 Task 11 is split.** 11a is static (sonnet): scanner hardening, `script/dist-info-test.ts`,
  `run-isolated.sh`, `verify-coexistence.sh` (written, not run), import fixture, package-script preflight guards, e2e
  fixture copy, README wording; it is reviewed before anything launches. 11b is live (opus): build, first isolated
  launch, icon, `Info.plist` and user-agent checks, real-Chromium importer round trip, coexistence verification,
  `PROGRESS.md`. Why: limit the blast radius of the first real launch.
- **R40 Fix round 1 of 11a (I1, I2 and extras).** An empty parse (zero lsregister registrations before, or zero
  keychain items) is INCONCLUSIVE with a distinct non-zero exit (3), overridable only by the exact
  `PROMAX_ALLOW_EMPTY=1` with a loud NOTE; also a NOTE when no `GitHub Desktop*` item was parsed. Flag every bare
  `GitHub Desktop` string literal in `app/src` except the `SourceApp*Name` constants in `profile-import.ts`, plus
  case-insensitive name variants (`SERVICE`, `SERVICE_NAME`, `KEYCHAIN_SERVICE`, `APP_NAME`, prefix, `NAME`). Check
  `${TMPDIR:-/tmp}` against the Application Support guard before `mktemp`. No PASS is printed before a request is
  known to have been recorded. The net check matches `github` or `desktop plus` case-insensitively. Shell logic gets
  committed unit tests, and one test proves `preflight.ts` really calls `findForbiddenPaths`.
- **R41 11b carry-overs.** First fix check (f), the real-profile fingerprint, so an empty listing is INCONCLUSIVE;
  never use `PROMAX_ALLOW_EMPTY` (the real GitHub Desktop is installed); stop and report BLOCKED on any coexistence
  FAIL; no install to `/Applications`; no package. Build outside the wrapper and wrap only the launch.
- **R42 11b does not push.** It commits locally and creates the tag `promax-p1` locally; the controller reviews,
  scans and pushes.
- **R43 Premise correction (supersedes the 11a carry-over).** `profile-import-glue.ts` gates only the default
  location; an explicit `PROMAX_IMPORT_SOURCE` imports at first launch even with `--user-data-dir`. README and ledger
  wording were fixed.
- **R44 Executable named after the product** (`08135766e`, by the brief's own instruction), so the Dock and
  `CFBundleDisplayName` show it; this deviates from the earlier lower-case global constraint, which was updated.
- **R45 Fix round 1 of 11b (F1, R1 to R5 and minors).** (11b F1) The default import location is gated on a
  production build: build-time channel `__RELEASE_CHANNEL__ === 'production'`, packaged, not test, no
  `--user-data-dir` switch, applied at the single `getImportContext()` that feeds all three `resolveImportSource` call
  sites; an explicit `PROMAX_IMPORT_SOURCE` still wins. Why: a development build run outside the wrapper while
  GitHub Desktop was closed would have auto-imported (read-only copy) from the real folder. (11b R1) The wrapper
  fails closed: `run-isolated.sh` exports `PROMAX_ISOLATED=1` and the app refuses to start (stderr message, non-zero
  exit) when it is set without `--user-data-dir`. (11b R2) The wrapper's default import source is a fresh empty
  directory inside its temp dir, not the placeholder fixture. (11b R3) e2e `recordVideo` is opt-in with
  `PROMAX_E2E_VIDEO=1`. (11b R4) README premise corrected. (11b R5) The tag `promax-p1` is re-created locally on
  the final head. Check (f) stays "unverified: GitHub Desktop was running" and goes in the final owner list; the
  launch side effects (default Electron preferences file, empty Electron logs folder, Pro Max scheme handler set to
  the Electron identifier) are own-scheme and own-file only and also go there.
- **R46 Push of Phase 1.** After a scan of 61 commits, `promax-p1` and the trunk were pushed (fast-forward) to the
  owner's fork, plan-approved.

## Phase 2: workspace core

### Task 12 (pure workspace state)

- **R47 Reducer semantics.** `MinPaneFraction` is 0.15 (exported). `resizePanes` rejects a wrong length or non-finite
  values, clamps, then normalizes. A tab is visible in at most one pane. A split inserts to the right of the active
  pane with width 1/(n+1). `closeTab` moves its pane to the nearest neighbouring unshown tab, else closes the pane;
  `closePane` keeps its tab hidden and is a no-op at one pane. `serialize` writes `{ version: 1, ... }`;
  `deserialize` never throws and repairs. An `assertInvariants` helper and a seeded 500-sequence random test ship
  with it.
- **R48 Accepted judgement calls.** `resizePanes` pins sub-minimum panes and redistributes iteratively; `splitTab`
  follows the formula literally and does not enforce `MinPaneFraction` (the pixel layer enforces 480 px); a split at
  3 panes shows the repository in the active pane; `deserialize` makes one `<tabId>-pane` when tabs survive but all
  panes were dropped.
- **R49 Fix round 1 (12 I1, R1 to R4).** Rewrite the persistence fuzz structure-aware (13 damage operators, at least
  30% non-empty results); `closeTab` tie-break is directional (first free tab to the right, else to the left); an
  underflowing width falls back to equal fractions; `emptyWorkspace` is frozen; fix a stale docstring.

### Task 13 (pane layout)

- **R50 Layout rules.** `visibleCount = clamp(floor(container / 480), 1, n)` (0 for no panes); a non-finite or negative
  container counts as 0; visible fractions are renormalized and pinned to at least 480 px when the container allows;
  integer pixels sum exactly to `floor(container)`, the remainder going to the widest pane (leftmost on ties). Accepted
  calls: a single pane takes the whole container even below 480; a hidden pane's fraction is ignored even if NaN; a
  negative visible fraction counts as 0.

### Task 14 (RepositoryLiveRefresher)

- **R51 Constants and structure.** `WatchDebounceMs` 600, `BackgroundPollMs` 60,000, `VisibleFallbackPollMs` 10,000,
  `SelfEventSuppressionMs` 500; the class (`repository-live-refresher.ts`, no fs) and the adapter
  (`repository-fs-watch.ts`, recursive `fs.watch`, macOS only) are two files; setters are idempotent and diff-based;
  noise paths are filtered (`node_modules`, `.git/objects`, `.git/logs`, `.git/lfs`, build and cache directories) while
  `.git/HEAD`, `index` and `refs` are accepted; linked worktrees watch their gitdir; `index` and `index.lock` events are
  suppressed during a refresh plus 500 ms with no trailing refresh; one dirty flag coalesces; a watch failure falls back
  to a 10 s visible poll through `refreshFull`; the background first poll is immediate and staggered 500 ms per repo,
  with late results dropped.
- **R52 Three forced deviations accepted.** `onChange` carries the absolute path (string or null) because the filter
  and own-index suppression need it; the gitdir lookup lives in the adapter (events re-mapped to `<root>/.git/...`,
  `createFsWatch` takes an optional `{ log }`); ignore matching is `.git`-aware so branches named `build`, `dist` or
  `out` still refresh. Cost if wrong: a small adapter or filter tweak.
- **R53 Process deviations accepted** (python for test edits, three reverted mutation checks, a deleted stray `/tmp`
  redirect): the tree was clean and nothing outside the four files changed; the allowed-command list stays binding.
- **R54 Starvation guard (14 fix round 1).** Add `MaxDebounceWaitMs = 5000`: a file written more often than every
  600 ms (a dev-server log in the tree) otherwise starves live refresh forever (probe: 0 refreshes in 60 s). Cost if
  wrong: one constant and one test. Same round: per-repo (not per-entry) suppression, comment and doc fixes
  (`refreshFull` must always settle; dependencies must not call back synchronously).
- **R55 Carry-overs for Task 15.** Call `setVisible` before `setBackground` when a tab moves from background to pane;
  the stagger index counts only repositories new in that call; Task 15 supplies the timer functions and `readBadge`
  must be cheap; a linked worktree's shared refs are not live; no refresh-frequency cap; tracked files under
  `dist`, `build`, `out` or `target` do not trigger live refresh.

### Phase 2 planning (Tasks 15 to 18 re-planned)

- **R56 Detailed plan replaces the coarse Tasks 15-18** (seven tasks: 15a, 15b, 15c, 16a, 16b, 17, 18). Planner
  decisions 1 to 8 accepted: Cmd+Opt+1 to 9 select tabs; Ctrl+Tab cycles tabs only with 2 or more tabs; Cmd+W is
  File > Close Tab and Window > Close moves to Cmd+Opt+Shift+W; the tab strip is hidden at one tab; with 2 or more
  panes the toolbar keeps the repository dropdown and the active pane's header hosts worktree, branch and push/pull;
  at 3 panes Split is disabled and Cmd+click acts as a plain click; a window's workspace slot is the lowest free
  integer through a `ws=` hash and only slot 0 restores in Phase 2; pane focus runs the full `_selectRepository`,
  timed in Task 18 with a light path if it exceeds 200 ms. Defaults 9 to 17 adopted, including a deviation that
  selection repair matches cloning repositories. Cost if wrong: UI rework in 16a and 16b, no data risk.
- **R57 `LiveRefreshMode` stays in Task 15c Step 1** (additive); if the Task 14 review had demanded a fix round it
  would run before 15a. Task 18 builds with `npm run test:e2e:build:unpackaged` outside the wrapper and runs e2e only
  through the wrapper.

### Task 15a (selection audit)

- **R58 Concerns folded into the plan.** `StartPullRequest` popup is MIXED and goes to Task 17;
  `onOpenInExternalEditor` and `onViewCommitOnGitHub` bind per pane in Task 16a; the `refreshRepositoryCore`
  tutorial-step bug (guard with `isSelectedRepository`) goes to Task 15c; the push-protection bypass popup (X03) and
  the single-repository `NotificationsStore` (X02) go to Phase 5. Task 14 carry-overs were added to 15c.
- **R59 Banner stays window-wide.** `_clearBanner` on every focus change stays a single window-wide slot as upstream.
  Cost if wrong: a banner can vanish when another pane is focused.
- **R60 Replacement edge case.** `replaceRepository` with `from` in an inactive pane and `to` hidden takes
  `closeTab`'s pick for that pane; revisit only if a clone or worktree swap in an unfocused pane shows the wrong tab
  in Task 18.
- **R61 Fix round 1 (docs only).** The four Important audit gaps and Minors 1 to 3 went into a docs-only amendment of
  `SELECTION-AUDIT.md`; the task text for 15b, 15c, 16a and 17 was updated first to avoid overlap.

### Task 15b (workspace in the AppStore)

- **R62 Rulings on the implementer's concerns.** (1) H01 and H02 follow the brief (replace the tab only when the
  result repository has no tab; otherwise show the existing tab and keep the other as a hidden tab) over the audit's
  "replace whenever ids differ": both worktrees are legitimate repositories. Cost if wrong: a one-line switch. (2) The
  X04 per-account ruleset cache is dropped only on sign-out (a ledger minor, optional TTL in 15c). (3) H08, focused H09
  and a failed clone select the new active repository. (4) A module-default `newWorkspaceId()` is accepted. (5)
  Inverted TDD (RED shown by reverted mutations) is accepted. (6) The upstream race `updateStashEntryCountMetric`
  fatal error when a repository is removed mid-refresh is folded into 15c.
- **R63 Fix round 1 (3 Important).** Read the saved workspace before anything can write it (a startup race could wipe it) and
  have a repository update move the selection back to the active pane's repository; keep clone tabs through the handover with a
  `finishedClones` set; turn the reviewer's probes into tests. Implementer calls accepted: the restore now saves its
  result and an empty workspace removes the storage key; `awaitingRepositoriesUpdate` protects every repository
  `_addRepositories` returns until the next update.

### Task 15c (services for every visible repository)

- **R64 Launch skew (supersedes the brief, which misread upstream).** Upstream starts the first fetcher at launch
  skewed and later selections immediately. So every fetcher started in the launch pass (the first sync that restores
  the workspace) is skewed; later ones start immediately; a launch-done flag is set after
  `updateRepositorySelectionAfterRepositoriesChanged()` in `loadInitialState` and fetchers start with
  `start(!launchDone)`.
- **R65 Optional ruleset TTL stays deferred** (`DEFERRED.md` 15b-5), as does a test for the `index.tsx` focus loop.

### Task 16a (workspace UI structure)

- **R66 Dispatch rulings.** Divider drag keeps fractions local and calls `onResize` only on dragend (the store
  persists undebounced); `PaneArea` keeps `containerWidth` as a prop (16b moves the measurement into `Workspace`);
  `isCompact`, `isMissing`, `isCloning` and `changedFiles` are 16a's. Reviewer plan: opus for pane gating and React,
  sonnet for scoped re-reviews.
- **R67 Fix round 1 (16a I1).** Give every pane header an identical fixed height in all states (interim
  `--toolbar-height`, 36 px in Task 21), because swapping a summary row for toolbar controls on mouse-down moved the
  body under the pointer and could stage extra diff lines. Minors 1 to 4 were taken voluntarily; the divider
  unmount-listener test was folded into the 16b dispatch.

### Task 16b (interactions)

- **R68 Dispatch rulings.** One width measurement (`Workspace` measures `.workspace__body` and hands it to `PaneArea`;
  `MeasuredPaneArea` removed, its guard kept in `PaneArea`: no panes and no `onActivePaneHidden` before the first
  positive measurement); menu state reads `window.innerWidth`; carry-over: fix the divider unmount-listener test.
- **R69 Concerns accepted.** The split ghost (DESIGN 5.2) is deferred to Task 21 (it needs pane fractions `Workspace`
  does not have); the app's `document.ondragover` now skips tab drags (verified safe: Finder drags unchanged);
  `Workspace` got `onTabContextMenu` and children-as-function of the measured width; menu and list read
  `window.innerWidth` at store-update time; Cmd+W does nothing while a popup is open; menu tests live in
  `app/test/unit/main-process/menu-test.ts` (macOS-only).
- **R70 Fix round 1 additions.** Click-time re-check in `onOpenInSplit`, and in single-pane mode `Workspace` updates
  state only when the consumer-relevant width value (`floor(W/480)`) changes (a perf regression otherwise).
- **R71 Split commands obey the width rule.** The menu item, Cmd+backslash, Cmd+Enter and Cmd+click are all refused
  when `floor(W/480) < panes + 1` (menu item disabled, Cmd+click a plain click), same as the drop zone.

### Task 17 (popups, foldouts, title)

- **R72 Carry-over and fix.** The dismissal test asserts focus returns to that pane's commit button and the active
  pane is unchanged; the X09 and A19 fixes get one named test each. Fix round 1: `queryInActivePane` returns only the
  active pane's match while pane roots exist (it fell back to the whole document, so dismissal could focus another
  pane). No re-review (S12).

### Task 18 (Phase 2 end-to-end)

- **R73 Commands granted.** `npm run test:e2e:build:unpackaged` outside the wrapper and e2e only through
  `script/pro-max/run-isolated.sh`; hard safety rules restated (no `npm start`, no package, no Electron, never the real
  profile, no `/Applications`, never `.env.local`, `out` or `dist`; stop and report on any isolation failure).
- **R74 Defects of Tasks 15 to 17 may be fixed in Task 18.** Each in its own `fix(workspace)` commit with a unit test
  where feasible; more than about 150 lines or design decisions go to the report instead.
- **R75 Compact header.** In a compact header push/pull is clipped to 0 px; Task 21 must make push/pull and branch
  visible at the 480 px pane minimum and its e2e must assert a nonzero visible width, because `toBeVisible()` passes
  at 0 px. The Cmd+Enter check and the drag frame time are folded into follow-up scenarios 10 and 11.
- **R76 Follow-up round, no re-review.** PROGRESS.md "Not done / for the owner" section, tightening of scenarios,
  try/finally cleanup, symlink-leaf refusal, git environment clearing, a welcome flow that always fills the fake
  identity, scenario 10 (Cmd+Enter commits nothing: wrong-repository commit is a safety property) and scenario 11
  (drag frame time: median 8.3 ms on a 120 Hz machine, so the ghost-line fallback is not needed).
- **R77 Phase 2 gate.** After the scan of the unpushed range, `promax-p2` (annotated) was tagged on the last commit and
  pushed with the trunk.

## Phase 3: multiple windows

- **R78 Phase 3 decisions 1 to 10** (accepted as recommended; cost if wrong: UI or protocol rework in 19g to 19j,
  decision 6 amends Phase 2 decision 4 only while 2 or more windows are open). (1) Relaunch restores every window open
  at quit with tabs, panes, bounds and focus; a window the user closed stays closed. (2) A crash or forced exit
  restores like a quit with no crash-loop guard; after an import relaunch only slot 0 opens. (3) A window opened for a
  repository starts with only that repository. (4) A move is two-phase: the target takes the tab first, the source
  drops it only on `opened` or `focused`; on failure the tab stays and an error shows. (5) The only tab of a window
  can move into an existing window, which closes the emptied window; "Move to New Window" is disabled for it. (6) With
  2 or more windows the strip shows even with one tab and its close button closes the window. (7) Drag-out (19j, the
  last task) uses the main-process cursor position and is best-effort: if e2e cannot reach it, ship the context-menu
  moves and list drag-out as owner-verified. (8) The repository list and accounts sync live through a 250 ms
  main-process relay that carries only a notification kind (no tokens or data through IPC; each window re-reads its own
  storage); preferences do not sync. (9) Unsaved commit drafts do not move. (10) Double background work for a
  repository open in two windows is accepted.
- **R79 Task 19a interpretation notes accepted.** `withFocusedSlot` with a slot that is not open sets focus to null
  (safer: a closed window is not restored, so the launch window keeps focus); `focusedSlot` is parsed strictly (the
  only writer is `serializeWindowSession`).
- **R80 Task 19b.** Non-launch windows skip all of `setOnOpenBanner` (intended by the brief). Tests must write the
  saved workspace after adding repositories and restore again, because the harness restores when built.
- **R81 Task 19c pre-review amendment** (cheaper than review then fix). The freeze flag moved to the pure
  `window-session-freeze.ts` with one call before `app.relaunch()` in `profile-import-glue.ts` (an unfrozen cancelled
  or failed import relaunch would delete other slots' layouts through `keep=0`); a placed window takes
  `fullScreen: placement === null`; `restart-app` saves focus. The 100th-slot guard is the pure `nextWindowSlot`, and
  `keepSlots` contains the launch slot.
- **R82 Task 19d wires only the `repositories` kind;** `accounts` is 19e.
- **R83 Task 19e (security-sensitive).** A missing credential entry is skipped; a failed initial load makes reload a
  no-op (the error can quote the users text); one behaviour-neutral change was made to
  `forgetAccountsRemovedElsewhere`. Production code verified to never write or delete, never restore a loaded key,
  read in two phases then commit synchronously, and not echo. See S16.
- **R84 Task 19f additions.** `parseWindowWorkspaceSummary` validates the untrusted renderer payload (at most 200
  paths); the window count excludes the closing window; paths normalize only through `normalizeRepositoryPath`, which
  stays in `main.ts` (injected); window count is `windows.size` over loaded, non-destroyed windows (not
  visibility-filtered); `get-move-tab-targets` includes visible or minimized windows (beyond the brief);
  `AppWindow.isDestroyed()` added. No renderer consumer of `window-count-changed` until 19h, which must register its
  listener before `sendReady`.
- **R85 Task 19g rulings.** (1) The coordinator's optional `revealWindow` is called once on `opened` or `focused`
  (restore, show, focus the target). (2) The request is validated by the pure `isMoveTabRequest` (invalid gives
  `failed`). (3) The target re-validates by id and normalized path. (4) An opened window is closed and the request
  cleaned up on every non-success path, including a vanished source. (5) Typed IPC wrappers only. Implementer
  rulings: `openWindow` takes an `AbortSignal`; at the window-slot limit no new window opens (the source is never asked
  to take its own tab); the target answers once the tab is open and selected (no waiting for refresh or network).
  Fix round 1: a one-shot emptied decision before the await, a swap-race guard (answer `failed` when the existing tab
  is itself moving; a simultaneous swap ends with the repository in one window, nothing lost), and the window closes
  only if still empty when the release finishes.
- **R86 Task 19h.** A first implementer was stopped at a checkpoint and its work stashed; the re-dispatched
  implementer got the stash as an optional, unreviewed starting point (applied, not popped), re-verified it, and the
  stash was dropped after the review as superseded by the commit. Carry-over 19f-m4 (a reloaded renderer gets no
  window count) went to 19h and was fixed with a persistent `did-finish-load` handler in `main.ts` that re-sends the
  count, guarded by `isLoaded` (the load callback is `.once`, so a reloaded renderer got nothing). The
  `isTabMenuOpen` guard (not in the brief; released in a `finally`) is accepted, as are the `workspace.tsx`
  `onCloseTab` prop and a try/catch around the error post in `moveTab`.
- **R87 Task 19i.** The real `getWorkspaceMenuState` takes the container width, so the signature became
  `getWorkspaceMenuState(s, containerWidth, activeTabMovable)`; a new exported `isSelectionMovable()` in
  `workspace-menu-state.ts` is shared by `menu-update.ts` and `app.tsx`. The Window menu item has no accelerator.
  Fix round 1 (the review's Important finding): the menu-event handler `moveActiveTabToNewWindow` re-checks the
  enable rule with the same inputs as the menu (looser, never stricter). Why: the event goes to the first window when
  none is focused, and that window's menu state belongs to another window, so a one-tab window could lose its only tab
  and close (Phase 3 decisions 5 and 9). Three App-level tests drive `onMenuEvent`.
- **R88 Task 19j.** Best-effort drag-out is accepted (Phase 3 decision 7). The main process reads the pointer position
  when the IPC arrives; Escape with the pointer outside every window still moves the tab because `dragend` cannot tell
  a cancel from a release over empty space (no discriminator in the drag-and-drop API); the hit test knows only this
  app's windows; the custom `dataTransfer` type is assumed visible across two Electron windows. `resolve-tab-drop` in
  `main.ts` cannot be unit-tested, so it is defensive: null, a destroyed sender or a throw returns `{ kind: 'source' }`
  (nothing moves). A real cross-window drag stays on the owner's manual list (`DEFERRED.md`).
- **R89 Task 19k.** Besides the eight planned scenarios, three best-effort extras were built: 9 (a reloaded window keeps
  its one-tab strip), 10 (idle windows stay quiet and an added repository reaches the other window within about 1.5 s)
  and 11 (moving a tab into a minimized window reveals it). Native menus are reached by emitting menu events or by a
  one-shot, test-only patch of `Menu.prototype.popup` that clicks the chosen item. The development-only app defect
  19k-c1 (reloading the launch window re-applies `keep=` and deletes another open window's saved workspace key) is
  recorded, not fixed, and deferred to the Phase 5 fix wave (sketch: strip `keep=` from the hash after the first
  apply). Three unsupported claims in the acceptance record were softened by the controller.

## Phase 4: design pass

- **R90 Design spec contract changes accepted.** (1) The divider class stays `.workspace-pane-divider` (never ship
  both names). (2) Colour tokens live on `body` (not `:root`) so the dark theme works. (3) No container queries or
  containment in pane headers (they would trap the fixed-position foldouts): compact mode is a `--compact` class when
  the pane is under the threshold. (4) The branch foldout (365 px) overflows the right window edge from the rightmost
  pane, so a clamp goes into Task 17.
- **R91 Design open questions Q1 to Q7.** Q1 a drop on the right-edge zone inserts at the far right (Cmd+backslash and
  Cmd+click keep "right of the active pane"; a reducer option `placement` of after-active or end, in 16b). Q2 show the
  refused "3 panes max" zone at 3 panes. Q3 dragging repository-list rows to split is not in v1 (the list is a foldout
  over a full-window overlay; Cmd+click covers it): this narrows the owner's earlier answer and must be listed in the
  final report as a known deviation. Q4 the close button sits inside the tab (aria-hidden; Delete or Cmd+W for the
  keyboard). Q5 compact pane-header controls. Q6 disambiguation: folder hint always, branch hint only on tabs of 200 px
  or more. Q7 a brighter dark accent only in the workspace now; the app-wide dark focus-colour fix is a follow-up. The
  owner's visual review is still pending.
- **R92 Fix round 1 rulings for the design spec.** (1) Follow `PLAN.md` T4.2: a transform-only sibling slide on reorder
  (about 160 ms ease-out), a 100 to 120 ms cross-fade on active indicators and a deliberate drag preview, all with
  reduced-motion fallbacks. (2) The 122 px chrome budget is accepted and recorded as an owner question. (3) The
  foldout clamp is Task 17 (a TypeScript change in `dropdown.tsx` is allowed; define `foldoutWidth`; cover the branch
  and worktree foldouts; test 2 panes at 960 px and 3 panes at 1440 px). (4) The split zone is offered only for tabs not
  shown in a pane. (5) The tablist role moves to the tabs container with the overflow button as a sibling. (6) Add
  single-pointer reorder (context menu Move Tab Left or Right) and Alt+Left or Right on a focused tab. (7) Drop the
  forced-colours block (macOS only). (8) Commit `DESIGN.md` and `contrast.py` to `docs/pro-max/design/`, not the notes
  or reference folders. (9) Fold the section 10.4 changes into 16a, 16b and 17 before 16a starts. (10) Tear-off stays
  Phase 3 but the strip reserves a drop-outside-window rule.
- **R93 Compact-header threshold is 704 px** (supersedes the earlier 600 px: at 600 px the branch button gets 4 px of
  text).
- **R94 Fix round 2.** When `(n+1) x 480` exceeds the window width the drop zone is the refused state with a message,
  not a ghost. The designer's one disagreement (no `ariaLabel` on push/pull; `dropdown.tsx` forwards it only to the
  arrow button) is accepted. No re-review of the docs-only fix.
- **R95 `isWorkspaceRestored` lands in Task 21, not 16a** (supersedes an earlier note): it changes `app-store.ts`
  after 15b. Folding of section 10.4 items 1 to 19 was committed after a diff-stat check, with five open points
  settled: `Workspace` measures its own `.workspace__body` width and 16a must use one shared measurement; menu state
  reads `window.innerWidth` and the split handler re-checks; one DESIGN 4.7 sentence fixed;
  `isCompact`, `isMissing`, `isCloning` and `changedFiles` belong to 16a (10.4 wins over 10.3); the Task 20 path text
  corrected.
- **R107 The owner's visual review of Phase 4 does not block Phase 5** (handover ruling, 6 December 2026; the plan only
  says the review is pending, Task 21 and `HANDOVER.md` section 9). Why: the owner asked to be contacted only when all
  phases are done or on a real blocker, and Tasks 22a to 22d harden behaviour, not looks. How: when Task 21 is done and
  reviewed, mark the review as pending in `PROGRESS.md`, tell the owner once where the screenshots are
  (`docs/pro-max/screenshots/`), and continue with Task 22a. Do not cut tag `promax-p4` without the owner's word. Design
  changes the owner asks for go into the fix wave (25b), which runs before the production build (23b), and the final
  review (25a) sees the design as built. Cost if wrong: some restyle rework after the Phase 5 e2e specs exist (they
  assert behaviour and visibility, not pixels).

- **R108 Phase 5 entry uses the last owner-approved phase tag.** R107 supersedes the
  promax-p4 prerequisite in Task 22a while Phase 4 visual review is pending. The entry check
  requires the existing p1 through p3 tags and verified Task 21 results in PROGRESS.md.
  The owner keeps control of the Phase 4 tag. A missing earlier tag still stops the entry check.

## Phase 5: hardening and install (planning rulings)

- **R96 Phase 5 decisions D1 to D10 accepted** (12 tasks in execution order 22a, 22b, 22c, 22d, 23a, 24a, 24b, 25a,
  25b, 23b, 23c, 25c). D1 the draft PR goes against a frozen branch `pro-max/review-base` (pushed by the controller
  after a scan; see S19). D2 review and fixes come before the production build so the owner is needed once. D3 URL
  scheme registration is skipped only under `--user-data-dir` (isolated launches never register the Pro Max schemes;
  development sign-in keeps working). D4 the first launch of the installed app is one owner session (S21). D6 to D10
  no fault-injection hook; CPU, descriptor and memory targets with hard limits in 22d; delete the git-ignored `dist/`
  after install; keep the dead win32 dependencies; X02, duplicate DOM ids and commit drafts are documented, not fixed.
- **R97 Final review is two reviewers (D5; supersedes the original three).** Two parallel read-only opus reviewers:
  (1) whole-branch correctness and quality that triages all deferred minors; (2) a security review (accounts adopt and
  forget in 19e, keychain names, the restricted importer, the IPC relay, secrets and identity in tracked files, the
  push scan). Cost if wrong: extra review cost; benefit: dedicated attention for the security-sensitive surface.

- **R109 The installer verifies a staged copy before replacing the existing app.** Task 23a checks the copied bundle
  on the destination filesystem, then moves the existing Pro Max bundle to the planned backup path. It verifies the
  placed bundle again and restores the backup if that check fails. This keeps the existing install available while
  copying and signing checks run. The installer needs temporary space for the new bundle on the destination volume.

- **R110 Post-build status records are documentation.** Task 25c's docs-only check includes the README, the
  production and owner records in PROGRESS.md, and the handover, sync, deferred, rulings and task-status Markdown
  files. The production bundle comes from reviewed commit `44a58229d`. The release scan must confirm that every
  path changed after that commit is one of those documentation files.

## Website track

- **R98 Hosting and shape (grill decisions).** An orphan `gh-pages` branch in its own sibling git worktree, plain HTML,
  CSS and JS, no build step, no Actions workflow, served from the repository's Pages URL.
- **R99 Demo.** An original interactive HTML/CSS/JS mock of tabs and one to three resizable split panes, clearly labelled
  "illustrative"; real screenshots replace it after Phase 4; nothing fake is presented as a real screenshot.
- **R100 Publish early.** An honest "in development, unofficial fork" banner and a roadmap strip updated per phase.
- **R101 Original look, familiar structure.** The same section structure as desktop-plus.org (hero, features, demo,
  download, FAQ, footer) with original look, copy and assets (Fork and Arc or Safari references, the app icon).
  Nothing is copied from desktop-plus.org: prose, name, icon, social image, screenshots, video and its purple identity
  stay out; the study is read-only.
- **R102 Download section is "build from source" plus the repository link, no binary** (a built app inlines the OAuth
  secret; ad-hoc signed; macOS Apple Silicon only).
- **R103 Site constraints.** Says unofficial and not affiliated; no GitHub or Plus logos; credits the upstream MIT
  licences; no trackers and no third-party requests (system or self-hosted fonts); light and dark; reduced motion;
  keyboard-accessible demo.
- **R104 Publishing is controller-only.** After review and a secret and identity scan the controller pushes `gh-pages`
  and enables Pages through `gh api` on the owner's own repository (the owner asked for Pages hosting); the Pages
  setup was auto-enabled by the first push, and the repository homepage field was set to the Pages URL.
- **R105 Site fix round 1.** I1, I2, M3 to M11, M13 and M14 included; M12, M15 and M16 deferred
  (`DEFERRED.md` S1-1); M17 (repository homepage) done by the controller when enabling Pages.
- **R106 Trunk work and site work never share an index;** the site track runs in parallel with trunk phases (one site
  implementer at a time).
