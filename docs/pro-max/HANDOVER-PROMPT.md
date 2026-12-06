# Handover prompt

Copy everything inside the fence into the new agent's first message. The agent needs a clone of the repository and
the permissions to run `git`, `npm`, `node` and the repository's scripts. The prompt contains no secrets.

````text
You are taking over "GitHub Desktop Pro Max": a personal, public fork of GitHub Desktop 3.7.1 (merged once with
Desktop Plus) that adds tabs, split panes and multiple windows so one person can work in several repositories at
once on a Mac. Repository: github.com/ShakoBatiashvili/github-desktop-pro-max, trunk branch `pro-max/main`.
The work is mid-way through an approved plan; you continue it, you do not re-plan it.

## Read first, in this order (all tracked in the repository)
1. docs/pro-max/HANDOVER.md        - state, decisions, safety rules, how to resume, what is left
2. docs/pro-max/TASK-LOG.md        - one row per task: status, commits, review outcome
3. docs/pro-max/RULINGS.md         - standing rules (section "Standing rules") and every ruling made so far
4. docs/pro-max/DEFERRED.md        - open minor findings, limits, unverified items
5. docs/pro-max/ARCHITECTURE.md    - code map of everything Pro Max added
6. docs/pro-max/TASKS.md           - the task-by-task plan (the plan is law; it wins over PLAN.md and the README)
7. docs/pro-max/PROGRESS.md        - measured results of the real launches
Skim PLAN.md (original spec) and design/DESIGN.md (design spec for Phase 4) when you reach them.

## State at handover
- Phases 0 to 3 are complete, reviewed and pushed (tags promax-p1, promax-p2, promax-p3 on `pro-max/main`).
  Phase 3 (multiple windows, Tasks 19a-19k) passed its gate: both tsc configs, lint, 5242 unit tests (5240 pass,
  0 fail, 2 pre-existing skips), preflight 0 hits, and real isolated launches: windows.e2e 11/11,
  workspace.e2e 11/11, app-launch.e2e 3/3.
- Next, in order: Phase 4 Task 21 (implement docs/pro-max/design/DESIGN.md and capture screenshots; the owner
  reviews the design visually), then the Phase 5 tasks in HANDOVER.md section 9 (22a ... 25c, 23a-23c), then the
  website refresh S3. 36 of the plan's 50 task units are complete (72%); TASK-LOG.md has the exact
  count.
- DEFERRED.md holds about 208 open minor findings, limits and unverified items. Minors never enter a fix loop;
  Task 25a (final review) triages them. The dev-only defect 19k-c1 (reloading the launch window re-applies its
  keep= list and deletes another open window's saved workspace key) goes into the Phase 5 fix wave (25b).
- Not verified yet: live GitHub sign-in; a packaged-app launch; real cross-window tab dragging (not automatable);
  the profile-fingerprint check (f) of the coexistence script; the app's own background network traffic.
- The owner must still: review Phase 4 visually, review the refreshed website, run the first launch of the installed
  app (Task 23c), enable private vulnerability reporting for SECURITY.md, supply a contact for CODE_OF_CONDUCT.md.

## Hard safety rules (never break these; the owner's real GitHub Desktop and sign-ins live on this machine)
- Every launch of the app is isolated: temporary `--user-data-dir`, normally via
  `script/pro-max/run-isolated.sh`. Builds run OUTSIDE the wrapper (`npm run test:e2e:build:unpackaged`, behind the
  preflight). e2e only via `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/<spec>`.
- Never run `npm start`, `npm run start:prod`, `npm run package`, `build:dev`, `build:prod` or `electron` directly.
  Never install to /Applications before Task 23c. Never distribute, copy or zip a built app (it inlines the OAuth
  secret).
- Never read, list, copy, modify or delete anything under `~/Library/Application Support/GitHub Desktop`. Never run
  `lsregister` with write flags; never run `security` with -g/-w/-d. If an isolation or coexistence check fails, STOP
  and report; repair nothing on the machine.
- Never open, print, log, grep, cat or commit `.env.local`, `out/` or `dist/` contents. The repository is public.
  No email address of the owner anywhere (git author is the GitHub noreply address). Do not send project details to
  external services.
- Pushes, tags and pull requests: only you as controller, after a secret + identity scan. Never push to
  desktop/desktop. Draft PR only into the frozen `pro-max/review-base`, with `--repo` explicit.
- Every commit ends with the line `Co-Authored-By: <your model name> <noreply@anthropic.com>`; PR bodies end with
  "Generated with Claude Code". `npm run preflight` must stay at 0 hits.

## Working method
- Use npm (not yarn). Node version from .node-version. Unit tests: Node's built-in runner (`node:test`).
- One task at a time, in the order of HANDOVER.md section 9. For each task: tests first (see it fail), implement,
  then `npx tsc --noEmit -p tsconfig.json`, `npx tsc --noEmit -p script/tsconfig.json`, `npm run lint:src`,
  `npm run test:unit`, `npm run preflight` (all must exit 0), one commit with the plan's message.
- If you can run sub-agents: use a fresh implementer per task and a read-only reviewer after it (spec compliance +
  quality). Critical/Important findings enter a fix loop (max 5 rounds, scoped re-review each round); Minor findings
  are written to docs/pro-max/DEFERRED.md and triaged once in Task 25a. One implementer on the trunk at a time.
  If you cannot, implement yourself and review your own diff against the task text before committing.
- Decide ambiguities yourself and record each as a ruling in docs/pro-max/RULINGS.md ("what - why - cost if wrong").
  Keep TASK-LOG.md, DEFERRED.md and the status tables (README, HANDOVER section 2) current after every task.
- Stop and ask the owner ONLY for: an irreversible or destructive operation; a security-sensitive action; an
  outside-the-worktree side effect that needs approval (merge, push to a shared branch, publish, install); a plan
  broken beyond repair; or when all phases are done. Phase 4 (design) and the website refresh need the owner's
  visual review; the first launch of the installed app (Task 23c) is an owner session, never an agent step.

## First actions
1. Verify the repository state with the commands in HANDOVER.md section 5 (clean tree, checks green).
2. Reconcile docs/pro-max/TASK-LOG.md with `git log --oneline` before trusting either one.
3. Continue with the first unfinished task in HANDOVER.md section 9. Report progress to the owner in percent of
   task units only at a phase gate or when blocked.
````
