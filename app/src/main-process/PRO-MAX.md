# Main process: what Pro Max added or changed

The Electron main process of GitHub Desktop Pro Max. The files below differ from the merged base (`6cba9e984`, see
`docs/pro-max/BASES.md`); everything else in this directory is unchanged upstream code. The `windows` map and
`AppWindow` existed in the base, and Pro Max extended them. There is deliberately no `README.md` here.

## Added

| File | What it does |
| --- | --- |
| `enforce-isolation.ts` | first import of `main.ts`: under `run-isolated.sh` (`PROMAX_ISOLATED=1`) exits unless `--user-data-dir=<dir>` was given |
| `profile-import.ts` | pure, Electron-free logic of the restricted one-time import of the repositories database; marker files; process check |
| `profile-import-glue.ts` | Electron side of the import: startup run, the File menu item, dialogs, relaunch (freezes the window session first) |
| `window-restore.ts` | `restoreWindows` (launch window first and alone, the others after it loaded), `nextWindowSlot`, `ICreateWindowOptions` |
| `window-session-file.ts` | reads and writes `.promax-window-session.json` in the user data folder (atomic write, errors logged by code only) |
| `window-session-freeze.ts` | a flag: while frozen (quit, crash, relaunch) the session is not written, so those closes are not saved as user closes |
| `tab-move-coordinator.ts` | the two-phase tab move (`move`, `acceptAdoptResult`), 15 s timeouts, results `opened`, `focused`, `failed`, `target-gone`, `timed-out` |

## Changed

| File | What changed |
| --- | --- |
| `main.ts` | window slots and modes, `focusOrder`, session save and restore at `ready`, routing by tab paths, `window-count-changed`, `notify-shared-state-changed` relay, `set-window-workspace-summary`, `get-move-tab-targets`, `move-tab-to-window`, `adopted-tab`, `resolve-tab-drop`, placement of new windows, the Pro Max user agent and URL schemes; updater and config migration removed |
| `app-window.ts` | takes a slot, mode and bounds; per-slot window-state file; slot in the URL hash; `workspaceSummary`; `isDestroyed`; `renderer-ready` matched by sender |
| `menu/build-default-menu.ts` | File > Close Tab (Cmd+W), View > Split Tab Right, Show Next and Previous Tab, Window > Move Tab to New Window, Window > Close moved to Cmd+Opt+Shift+W |
| `menu/menu-event.ts` | the events `close-tab`, `split-tab-right`, `show-next-tab`, `show-previous-tab`, `move-tab-to-new-window` |
| `menu/build-test-menu.ts` | test items for the removed updater, Windows command-line tool and stats upload dropped |
| `exception-reporting.ts` | reports go to the local log only; nothing is sent anywhere |
| `show-uncaught-exception.ts` | product name in the crash message |

The updater and the legacy config-directory migration modules were deleted.

## Invariants

- A window is identified by its slot, never by `BrowserWindow.id`. There are 100 slots (0 to 99); when all are in use no
  window opens and `reuseWindowAtSlotLimit` focuses the last focused window and hands it the action instead.
- The launch window opens first and alone (it removes stale saved workspaces from the shared Local Storage); the
  other session windows open after it loaded.
- Everything a renderer sends is validated before use (`isSharedStateKind`, `parseWindowWorkspaceSummary`,
  `isMoveTabRequest`, `isAdoptTabResult`); `ipc-main.ts` already drops messages from untrusted senders.
- A tab move closes the source's tab only on `opened` or `focused`; a window opened for a move is closed again unless it
  took the tab.
- Keep the testable modules free of Electron runtime code: `window-restore.ts` and `window-session-freeze.ts` are logic
  only, `window-session-file.ts` uses Node `fs`, `tab-move-coordinator.ts` takes a type-only Electron import and sends
  through `ipc-webcontents.ts`. They import the pure files of `app/src/lib/workspace/`.
- No path of the user's home folder is written to a log or an error message (the session file logs the error code only).

## How it is tested

`app/test/unit/main-process/` (`tab-move-coordinator-test.ts`, `window-restore-test.ts`, `window-session-file-test.ts`,
`window-session-freeze-test.ts`, `menu-test.ts`) with fake windows; `app/test/unit/pro-max/profile-import-test.ts` and
`isolation-test.ts`; `app/test/unit/ipc-contract-test.ts` pins the channel list. `main.ts` itself is covered only by
the end-to-end specs in `app/test/e2e/`.

## Links

[`docs/pro-max/ARCHITECTURE.md`](../../../docs/pro-max/ARCHITECTURE.md) (sections 5 to 7),
[`docs/pro-max/HANDOVER.md`](../../../docs/pro-max/HANDOVER.md).
