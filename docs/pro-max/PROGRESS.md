# Progress

## Task 11: first build, first isolated launches and coexistence (2026-12-02)

Machine: macOS 27.0 (Darwin 27.0.0) on Apple Silicon, with the real GitHub Desktop installed in
`/Applications` and running the whole time (one process, started days earlier). None of these
runs started, quit, opened or touched it.

Every launch was the **unpackaged** app (`out/main.js` with the repository's Electron, through
Playwright), started through `script/pro-max/run-isolated.sh`, with a temporary `--user-data-dir`
and an explicit `PROMAX_IMPORT_SOURCE` inside a scratch directory. The builds ran outside the
wrapper (`npm run build:dev`, `npm run build:prod`, both behind the preflight). The packaged
`.app` was built and inspected but **never launched**, nothing was installed in `/Applications`,
`npm run package` was not run and no URL scheme was registered by hand. Net-logs, `lsregister`
extracts and keychain listings stayed in a temporary directory; only summaries are here.

### Coexistence checks (`script/pro-max/verify-coexistence.sh`)

The snapshot was taken before the first launch; the compare ran while the last launch was still
up (with its user-data directory as the process pattern), and once more after it had quit.

| Check | Verdict | Exit | Evidence |
| --- | --- | --- | --- |
| (a) unit | PASS | 0 | 156 tests (import, protocols, keychain), 0 failed |
| (b) lsregister | PASS | 0 | 4 registrations and 2 default-handler choices for the two legacy schemes (GitHub Desktop's own), identical before and after |
| (c) netlog | PASS | 0 | gate log: the first launch after the user-agent fix, 8 requests, hosts `avatars.githubusercontent.com` (6) and `github.com` (2), no request to `central.github.com` or `desktop-plus.org`, token `GitHubDesktopProMax/3.7.1` |
| (d) together | PASS | 0 | the same GitHub Desktop process before and after; 4 Pro Max processes running next to it during the compare |
| (e) keychain | PASS | 0 | 159 items parsed before and after; 3 matching items (services `GitHub - https://api.github.com` ×1, the real app's token, and `gh:github.com` ×2, the GitHub CLI's), none created, modified or removed |
| (f) profile | SKIPPED | 0 | GitHub Desktop was running at the snapshot and at the compare, so its profile was not fingerprinted. **Not verified.** |

All 12 net-logs of the run (one per launch) were checked: no line named `central.github.com` or
`desktop-plus.org`, and the only hosts were `avatars.githubusercontent.com` and `github.com`. Five
logs recorded no request at all (exit 3, INCONCLUSIVE, not counted as passes): the two stock
end-to-end runs that hung (see below), the fixture-import launch and the two tracing probes. The
log of the first launch before the user-agent fix had 8 requests whose user agent carried no
`GitHubDesktopProMax` token.

### First build

- **Production bundle:** `GitHub Desktop Pro Max.app`, executable `GitHub Desktop Pro Max`,
  `CFBundleName` and `CFBundleDisplayName` `GitHub Desktop Pro Max`, bundle ID
  `com.shakobatiashvili.GitHubDesktopProMax`, ad-hoc signed, helper apps named
  `GitHub Desktop Pro Max Helper…`. `CFBundleURLSchemes`: exactly `x-github-desktop-pro-max-client`
  and `x-github-desktop-pro-max-auth` (one URL type). No GitHub Desktop identifier in any of the 9
  `Info.plist` files.
- **Development bundle:** `GitHub Desktop Pro Max-dev.app`, bundle ID
  `com.shakobatiashvili.GitHubDesktopProMaxDev`, executable `GitHub Desktop Pro Max-dev`.
- Fixed on the way: the first development build was named `GitHub Desktop Pro Max-dev-dev`
  (`script/build.ts` changed the cached `app/package.json` object in place), and the bundle showed
  the lower-case executable name `github-desktop-pro-max-dev` as `CFBundleDisplayName`, so the
  executable is now named after the product (this changes the plan's executable name
  `github-desktop-pro-max`; the CLI shim keeps `github-desktop-pro-max-cli`).
- **Icon:** the bundle's `electron.icns` and `Assets.car` are byte-identical to
  `app/static/logos/{prod,dev}`. Rendered by the system: production is a blue rounded square with
  stacked windows, development an orange one with a "DEV" badge; original artwork, no GitHub or
  Desktop Plus artwork. Seen in the default (light) appearance on macOS 27; the dark and tinted
  appearances, and the Dock and Finder of a real install, were **not** judged.

### Isolated launches

- **User agent:** the unpackaged app sent Electron's default user agent without any app token, so
  `main.ts` now sets `GitHubDesktopProMax/<version>` explicitly. Seen afterwards in the session
  user agent and in the request headers. The packaged app's user agent was not observed (no
  packaged launch).
- **Importer round trip in real Chromium profiles:** launch A (empty import source) added one
  throwaway repository; launch B1 (into a second profile B, source missing) added another one and
  seeded `automatic-commit-push-1=true` and the accounts key `users`; launch B2 with
  `PROMAX_IMPORT_SOURCE` = A's profile recorded **`skipped-destination-has-data`** for the
  automatic import (B already had a database), then File > Import Repositories from GitHub
  Desktop… (confirmation stubbed) wrote the pending marker and asked to relaunch; launch B3
  imported (**`imported`**, the old list moved to `import-backup-<timestamp>/`), showed only A's
  repository, and the one-launch state reset **cleared `automatic-commit-push-1` and kept
  `users`**; launch B4 changed nothing (the done marker stayed `imported`). No page errors in
  any of these launches.
- **Fixture profile:** imported into an empty profile, the e2e fixture's placeholder LevelDB is not
  a database Chromium can open ("Internal error opening backing store"); Chromium did not repair
  it, the window stayed blank and the renderer logged about 1.76 million page errors. The e2e now
  uses an empty import source. `run-isolated.sh` still sets the fixture as its default source, so
  a wrapper launch into an empty profile without its own `PROMAX_IMPORT_SOURCE` breaks the same
  way.
- **An explicit `PROMAX_IMPORT_SOURCE` imports at the first launch into an empty profile even with
  `--user-data-dir`.** Only the default location (GitHub Desktop's real folder) is limited to a
  packaged launch without `--user-data-dir`.

### What the fake HOME does and does not isolate

Electron does not read `$HOME`: under the wrapper, `app.getPath('home')`, `appData` and `logs` were
the real ones (`~`, `~/Library/Application Support`, `~/Library/Logs/Electron`). Only processes
that read `$HOME` (Git, npm, shells) use the temporary one; after the launches it held only npm's
own log files. **`--user-data-dir` is the only profile isolation**: `run-isolated.sh npm start`
(no `--user-data-dir`) would put the development app's data in the real
`~/Library/Application Support/GitHub Desktop Pro Max-dev`.

Keychain under the fake HOME: not exercised. No launch signed in, the app does not read the
keychain at startup without an account, and Playwright launches with `--use-mock-keychain`. A
sign-in under the wrapper is untested.

Left on the real machine by the launches (Pro Max's or Electron's own, nothing of GitHub
Desktop's):

- `~/Library/Preferences/com.github.Electron.plist` (four system keys of the unpackaged Electron)
  and an empty `~/Library/Logs/Electron`.
- Launch Services registered the built bundles in `dist/` for Pro Max's own two schemes on its own,
  without a launch (also stale entries for the `-dev-dev` and `-dev` bundles, since removed from
  `dist/`), and the unpackaged launches made `com.github.electron` the default handler for Pro Max's
  two schemes. The legacy schemes' registrations and handlers did not change (check (b)).

### End-to-end tests

`npm run test:e2e:run:unpackaged` through the wrapper fails before its first test: with the
fixtures' `recordVideo` option, Playwright 1.65 with Electron 44 gets a first window without a URL
and `tracing.start` never returns (reproduced alone: pending after 25 s with `recordVideo`, 49 ms
without). With `recordVideo` removed for one local run, all 3 tests passed. The fixture is
unchanged: this is upstream test code, left for a decision.

### Not verified

The real profile fingerprint (f); a packaged launch, its user agent and its Dock and Finder
appearance; the icon's dark and tinted appearances; sign-in and keychain use; the automatic import
from GitHub Desktop's real data folder (only isolated sources were used); the relaunch itself (it
was stubbed, and the next launch was started by the test driver).
