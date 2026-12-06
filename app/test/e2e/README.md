# End-to-end tests (Pro Max)

Real Electron through Playwright (`playwright.config.ts`: one worker, 120 s timeout, `*.e2e.ts`). They launch the built
app, so they are slow and only run on purpose. Unit tests are in `app/test/unit/`.

## Files

| File | What it holds |
| --- | --- |
| `playwright.config.ts` | test directory, timeout, one worker; video and tracing are set up in the fixtures, not here |
| `e2e-fixtures.ts` | `test` (worker-scoped `app` and `mainWindow`), `expect`, `launchIsolatedApp` (own profile, relaunch on the same one), `dismissMoveToApplicationsDialog` |
| `test-helpers.ts` | the smoke repository: `ensureSmokeTestRepository`, `getSmokeRepoStatus` and friends |
| `workspace-helpers.ts` | temporary repositories (`createTempRepository`, `createAheadRepository`, `addLinkedWorktree`), `completeWelcomeFlow`, `waitForRelaunchedApp`, `emitMenuEvent`, `addLocalRepository`, `ensureContainerWidth`, `setWindowCssWidth`, `paneFor`, `tabFor`, `savedWorkspace`, `closeApp` |
| `app-launch.e2e.ts` | 3 tests: launch, welcome flow, commit and branch switch; the About dialog shows the version and no update controls, and closes |
| `workspace.e2e.ts` | 11 tests: three panes, live refresh within 1.5 s, commit in one pane leaves the others, open repository focuses its tab, background badge within 70 s, relaunch restores tabs, panes and widths, missing repository, header buttons in a narrow pane, pane focus does not move the body, Cmd+Enter on a tab commits nothing, divider drag frame time |

There is no spec for several windows yet: `windows.e2e.ts` is planned in Task 19k (`docs/pro-max/TASKS.md`).

## Rules (the machine runs the real GitHub Desktop; see `docs/pro-max/HANDOVER.md` section 4)

- Build **outside** the wrapper, behind the preflight: `npm run test:e2e:build:unpackaged`. Never open `out/`.
- Run **through** the wrapper:
  `script/pro-max/run-isolated.sh npm run test:e2e:run:unpackaged -- app/test/e2e/workspace.e2e.ts`.
- Every launch passes `--user-data-dir` inside the system temp directory (the app refuses to start under the wrapper
  without it). `launchIsolatedApp` rejects a symlink, a directory outside the temp directory and one that overlaps the
  import source. Each launch also gets a fake Git home and an empty `PROMAX_IMPORT_SOURCE`, so nothing is imported.
- Repositories are temporary, Git runs without the user's configuration and with a fake identity, nothing is pushed to a
  real remote.
- Windows are told apart by their **slot** (`ws=` in the URL hash), never by the order of `window` events.
- Place the window inside the work area (`ensureContainerWidth`): a window sticking out of its display is reset to
  960 x 660 at the next launch.
- Assert clipping with `toBeInViewport({ ratio })`; `toBeVisible()` ignores an ancestor's `overflow`.
- Video is opt-in (`PROMAX_E2E_VIDEO=1`); `PROMAX_E2E_NET_LOG=<file>` writes a net-log for
  `script/pro-max/verify-coexistence.sh netlog`.

## Links

[`docs/pro-max/ARCHITECTURE.md`](../../../docs/pro-max/ARCHITECTURE.md) (section 8),
[`docs/pro-max/HANDOVER.md`](../../../docs/pro-max/HANDOVER.md).

## Workspace design captures

Build the unpackaged app through preflight, then capture the two themes through
the isolation wrapper. The capture spec uses temporary repositories, including
a clone held in progress by a loopback fixture.

```sh
npm run test:e2e:build:unpackaged
PROMAX_CAPTURE_WORKSPACE=1 script/pro-max/run-isolated.sh \
  npm run test:e2e:run:unpackaged -- app/test/e2e/workspace-design.e2e.ts
```

The 36 PNGs go to `docs/pro-max/screenshots/`.
