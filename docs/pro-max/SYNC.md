# Keeping up with GitHub Desktop and Desktop Plus

| Remote | Repository | Role |
| --- | --- | --- |
| `origin` | `ShakoBatiashvili/github-desktop-pro-max` | Pro Max fork and the only push target |
| `upstream` | `desktop/desktop` | GitHub Desktop source |
| `plus` | `desktop-plus/desktop-plus` | Desktop Plus source |

`pro-max/main` is the Pro Max trunk. The owner can fast-forward the `development`
mirror from `upstream/development` with `git switch development` and
`git merge --ff-only upstream/development`. `gh-pages` is the site's independent
worktree and branch. Task 25c creates `pro-max/review-base` as the frozen base for
the draft review. Lightweight tags mark the reviewed phases on the trunk.
`promax-p1` through `promax-p3` are present. `promax-p4` awaits the owner's visual
review, and Task 25c creates `promax-p5`. Use a short-lived `sync/<yyyy-mm-dd>`
branch for each sync.

You can disable push URLs for the source remotes.

```sh
git remote set-url --push upstream DISABLE
git remote set-url --push plus DISABLE
```

## Preview

Start with a clean worktree. Set aside time for `npm ci` and use a network
connection that can fetch Git objects. This is a partial clone, so merge
previews and rehearsals can fetch missing blobs as well as the two fetches below.

```sh
git fetch upstream development
git fetch plus main
git merge-tree --write-tree --name-only --messages pro-max/main plus/main
git merge-tree --write-tree --name-only --messages pro-max/main upstream/development
```

A preview exits 0 for a clean merge and 1 for conflicts. The second preview
shows upstream against the current trunk. The upstream merge on the sync branch
also includes the completed Plus merge. See [the sync dry run](PROGRESS.md#sync-dry-run)
for the rehearsed refs and conflict lists.

## Merge on a sync branch

Merge Plus first. Pro Max is based on Plus, and Plus regularly merges GitHub
Desktop. Before each merge run `git merge-base --is-ancestor <ref> HEAD` on the
sync branch. Exit 0 means the branch already includes the ref and the merge can
be skipped.

```sh
sync_branch="sync/$(date +%F)"
git switch -c "$sync_branch" pro-max/main
git merge --no-ff plus/main
```

Resolve any conflicts and run the checks below. Then repeat for upstream.

```sh
git merge --no-ff upstream/development
```

After both merges and their checks pass, fast-forward the trunk and remove the
temporary branch.

```sh
git switch pro-max/main
git merge --ff-only "$sync_branch"
git branch -d "$sync_branch"
```

## Resolve conflicts

| Files | Resolution |
| --- | --- |
| `app-store.ts`, `app.tsx`, `dispatcher.ts`, `app-state.ts`, `popup.ts` | Start from the incoming version. Reapply the Pro Max hooks and preserve both callers' behavior. Find the changes with `git log --oneline 6cba9e984..pro-max/main -- <file>`. |
| `package.json`, `app/package.json` | Keep Pro Max's package names, product name and bundle ID. Reconcile incoming versions and dependencies. |
| `package-lock.json`, `app/package-lock.json` | Start from incoming lockfiles, reapply the package names and run `npm install`. Remove a returning `yarn.lock` with `git rm`. |
| `changelog.json` | Keep the Pro Max changelog. |
| Deleted workflows, `script/draft-release`, issue triage and Windows/Linux packaging files | Keep the Pro Max deletions. Use `git rm` on incoming copies of files that Pro Max removed. |
| `script/build.ts` | Preserve the Pro Max schemes, signing and bundle identity. |
| `main.ts` | Preserve the Pro Max schemes and the isolated-launch registration gate. |
| `api.ts` | Keep the Pro Max OAuth configuration. |
| `stats-store.ts`, `feature-flag.ts` | Preserve the local statistics behavior and the feature-flag changes that avoid upstream service requests. |
| `build-default-menu.ts` | Preserve the Pro Max tab and window actions and shortcuts. |

Resolve preflight hits by correcting the incoming identifier. The existing
allowlist is for the repository's documented baseline.

### Frequently changed files

The planning snapshot counted changes since June 2026. On upstream, the busiest
files included `app-store.ts` (144 commits), `changelog.json` (89),
`app/package.json` (68), `app.tsx` (43), `dispatcher.ts` (34), `script/build.ts`
(27) and `app-state.ts` (25). Upstream kept changing deleted files including
`issue-triage.lock.yml` (28), `ci.yml` (20) and `issue-triage.md` (19). On Plus,
`app-store.ts` (246), `app.tsx` (95) and `dispatcher.ts` (85) changed most often
among the files called out in the plan. Use the rehearsal's actual conflict
lists to prioritize each sync.

## Checks after each merge

```sh
npm ci
npx tsc --noEmit -p tsconfig.json
npx tsc --noEmit -p script/tsconfig.json
npm run lint:src
npm run test:unit
npm run test:script
npm run preflight
npm run test:e2e:build:unpackaged
script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged
```

To abandon a merge in progress, use `git merge --abort`. Return to `pro-max/main`
and remove the temporary sync branch when you are done with it. Keep the trunk
history intact. If the sync branch never merged, deleting it discards its commits.
