# Pro Max scripts

Guards and tooling that keep GitHub Desktop Pro Max separate from the real GitHub Desktop on the same Mac. Written for
bash 3.2 (macOS) and Node; none of them launches the app by itself.

## Files

| File | What it does |
| --- | --- |
| `preflight.ts` | CLI behind `npm run preflight`: scans every tracked text file, every tracked path name and any built `Info.plist` under `dist/`; prints `path:line rule-id`; exit 1 on a hit |
| `preflight-rules.ts` | the pure rules and matching (`defaultRules`, `findForbiddenStrings`, `findForbiddenPaths`): forbidden schemes, bundle id, hosts, names, hardcoded OAuth values, keychain service names |
| `preflight-allowlist.json` | anchored globs that may contain forbidden strings (docs, notice, root README, licence files, the rules, unit tests of this area, fixtures) |
| `run-isolated.sh` | runs a command with a temp directory, fake `HOME` and `XDG_CONFIG_HOME`, an empty `PROMAX_IMPORT_SOURCE` and `PROMAX_ISOLATED=1`; runs the preflight first; refuses any path inside the real Application Support folder |
| `verify-coexistence.sh` | checks that a Pro Max launch left the real app untouched: URL scheme registrations, keychain item attributes (never secrets), real app processes, a metadata-only profile fingerprint, a net-log's hosts and user agent |
| `make-icons.mjs` | regenerates every icon asset from `docs/pro-max/ICON.svg` and `ICON-dev.svg` (macOS tools only) |
| `fixtures/github-desktop-profile/` | a fake profile (placeholder files, no real data) for the importer tests |

## Invariants

- Under the wrapper the app must get `--user-data-dir=<dir>`: Electron ignores the fake `HOME`, and
  `app/src/main-process/enforce-isolation.ts` exits otherwise.
- The preflight scans tracked files only (what `git ls-files` lists, which includes the index). A new file that is not added
  is not scanned. It must stay at 0 hits; outside the allowlist the forbidden strings may not appear, comments included.
- `verify-coexistence.sh` inspects the real machine: run it from your own shell, not inside the wrapper, and never with
  `security -g`, `-w` or `-d`. Exit 3 means inconclusive (an empty result proves nothing); `PROMAX_ALLOW_EMPTY=1` accepts it.
- If a coexistence or isolation check fails, stop and report; do not repair anything on the machine.
- Never read, copy or commit `.env.local`, `out/` or `dist/`.

## How it is tested

`app/test/unit/pro-max/`: `preflight-test.ts` (rules), `preflight-run-test.ts` (the CLI against a throwaway repository),
`shell-tools-test.ts` (the pure functions of both shell scripts, sourced with fabricated data), `isolation-test.ts`,
`import-fixture-test.ts` (the fixture profile), `icon-assets-test.ts`. Run: `npm run test:unit -- app/test/unit/pro-max`.

## Links

[`docs/pro-max/ARCHITECTURE.md`](../../docs/pro-max/ARCHITECTURE.md) (section 7),
[`docs/pro-max/HANDOVER.md`](../../docs/pro-max/HANDOVER.md).
