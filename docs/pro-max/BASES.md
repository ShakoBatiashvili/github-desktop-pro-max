# Pro Max base verification (Task 0)

This records what GitHub Desktop Pro Max is built on and the verification
baseline taken before any Pro Max change was made to application code. Later
tasks compare against these numbers; a failure that is not on this list is
ours.

## Bases

| Ref                            | SHA                                        | Note                                                   |
| ------------------------------ | ------------------------------------------ | ------------------------------------------------------ |
| `upstream/development`         | `20877b8e4d5a6467467046314f2bbaae9e30fc56` | GitHub Desktop, 2026-12-01 ("Merge pull request #23223") |
| `plus/main`                    | `d872360069c969538b3a3198a087aff15b2af23c` | Desktop Plus, 2026-12-01 ("Reduce upstream diff")      |
| Pro Max merge commit           | `6cba9e98473d214c3586e3013e7b00f7171019f9` | `pro-max/main`: merge of `plus/main`, no conflicts     |
| `pro-max/main` at verification | `e25a305627af8fb14622405843cc355f68b41431` | merge commit plus docs-only commits on top             |

`upstream/development` is an ancestor of `pro-max/main` (0 upstream commits
missing; Desktop Plus had already merged it). The merge commit's tree equals
Plus plus our docs, `.gitignore` and `.env.example`; no application source was
changed by us before this baseline.

## Environment

| Item     | Value                                  |
| -------- | -------------------------------------- |
| Node     | `v24.22.2` (matches `.node-version`)   |
| npm      | `11.19.1`                              |
| Install  | `npm ci` (this repo uses npm, not yarn) |
| Platform | macOS 27.0, arm64 (Apple Silicon)      |
| App      | `app/package.json` version `3.7.1`     |

## Commands and results

Only the allowed commands were run. Nothing that compiles the webpack bundle,
builds, packages, starts the app or launches Electron was run.

| Command                                       | Result | Detail                                                      |
| --------------------------------------------- | ------ | ----------------------------------------------------------- |
| `npx tsc --noEmit -p tsconfig.json`           | pass   | exit 0, 0 errors (root config; covers `app/**`, 1431 files) |
| `npx tsc --noEmit -p script/tsconfig.json`    | pass   | exit 0, 0 errors (62 files)                                 |
| `npm run lint:src`                            | pass   | exit 0, 0 errors, 0 warnings (eslint-config-prettier check clean) |
| `npm run test:unit`                           | pass   | 4049 tests, 796 suites: 4043 pass, 0 fail, 0 cancelled, 6 skipped, 0 todo; about 211 s |

There is no `app/tsconfig.json`; the root `tsconfig.json` is the app project.

## Failing tests

None. The unit suite, both typechecks and the lint run all pass on the merged
base, so there is no pre-existing failure to carry forward.

## Skipped tests (6, all skipped by the base, not by us)

| Test                                                          | File                                              | Reason                                |
| ------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------- |
| `resets discarded staged file`                                | `app/test/unit/git/reset-test.ts`                 | `it.skip` in the base                 |
| `does not report successful Windows submission before initialization` | `app/test/unit/native-notifications-windows-test.ts` | `skip: !__WIN32__` (runs on Windows only) |
| `reports false for denied permission to the new endpoint`     | `app/test/unit/stats-store-test.ts`               | "Telemetry is disabled in this fork"  |
| `reports null after lookup failure to the new endpoint`       | `app/test/unit/stats-store-test.ts`               | "Telemetry is disabled in this fork"  |
| `posts structured stats to the new endpoint by default`       | `app/test/unit/stats-store-test.ts`               | "Telemetry is disabled in this fork"  |
| `posts structured opt-in pings to the new endpoint`           | `app/test/unit/stats-store-test.ts`               | "Telemetry is disabled in this fork"  |

## Not run, by design

`test:e2e*`, `compile:*`, `build:*`, `package` and `start*` are forbidden until
the Task 11 preflight passes (see the project's hard safety rule). The e2e
suite therefore has no baseline here.
