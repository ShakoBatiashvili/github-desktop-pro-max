/* eslint-disable no-sync */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert'
import { spawnSync } from 'child_process'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'

// Tests for the shell logic of script/pro-max/run-isolated.sh and
// script/pro-max/verify-coexistence.sh. Both scripts only define functions when
// they are sourced, so the tests source them in /bin/bash (the bash 3.2 that
// macOS ships) and call the pure functions with FABRICATED data. Whatever would
// look at the real machine (lsregister, the keychain, the process list, the real
// profile) is replaced by a stand-in in the snippet, and the paths the scripts
// treat as "the real Application Support" point into a temp directory. Nothing
// here launches anything or touches the real GitHub Desktop.

const repositoryRoot = Path.resolve(__dirname, '..', '..', '..', '..')
const verifyScript = Path.join(
  repositoryRoot,
  'script',
  'pro-max',
  'verify-coexistence.sh'
)
const isolatedScript = Path.join(
  repositoryRoot,
  'script',
  'pro-max',
  'run-isolated.sh'
)

const legacySchemeOne = 'x-github-client'
const legacySchemeTwo = 'github-mac'
const updateHost = 'central.github.com'
const plusDomain = 'desktop-plus.org'

interface IBashResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

let root: string

function write(path: string, content: string) {
  const absolute = Path.join(root, path)
  Fs.mkdirSync(Path.dirname(absolute), { recursive: true })
  Fs.writeFileSync(absolute, content)
  return absolute
}

/** Runs a snippet in bash 3.2 with DIR, VERIFY and ISOLATED in its environment. */
function bash(
  snippet: string,
  env: Record<string, string | undefined> = {}
): IBashResult {
  const result = spawnSync('/bin/bash', ['-c', snippet], {
    encoding: 'utf8',
    timeout: 60000,
    env: {
      ...process.env,
      PROMAX_ALLOW_EMPTY: undefined,
      DIR: root,
      VERIFY: verifyScript,
      ISOLATED: isolatedScript,
      ...env,
    },
  })
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

/** Sources verify-coexistence.sh with stand-ins for everything that is the machine's. */
const verifyPrelude = `
source "$VERIFY"
real_home="$DIR/home"
real_support="$DIR/support"
real_profile="$DIR/support/profile"
`

const dashes = '-'.repeat(80)

function lsregisterDump(volatile: string, extraRecords = '') {
  return [
    dashes,
    'BundleClass:        kLSBundleClassApplication',
    `uid:                ${volatile}`,
    `bundle id:          com.example.RealApp (0x8000${volatile})`,
    `path:               /Applications/Real App.app (0x1234${volatile})`,
    `mod date:           2026-12-0${volatile} 10:00:00`,
    '\tname:               Real',
    `\tbindings:           ${legacySchemeOne}:, ${legacySchemeTwo}:`,
    dashes,
    `bundle id:          com.example.Other (0xabc${volatile})`,
    `path:               /Applications/Other.app (0x2${volatile})`,
    '\tbindings:           mailto:, https:',
    dashes,
    'bundle id:          com.example.Unrelated',
    'path:               /Applications/Unrelated.app',
    '\tbindings:           foo:',
    extraRecords,
  ].join('\n')
}

const newClaimant = [
  dashes,
  'bundle id:          com.example.ProMax (0x1)',
  'path:               /tmp/Pro Max.app',
  `\tbindings:           ${legacySchemeOne}:`,
].join('\n')

function keychainItem(service: string, modified: string, account = 'someone') {
  return [
    'class: "genp"',
    'attributes:',
    `    0x00000007 <blob>="${service}"`,
    `    "acct"<blob>="${account}"`,
    '    "cdat"<timedate>=0x3230323631323031  "20261201000000Z\\000"',
    `    "mdat"<timedate>=0x3230  "${modified}\\000"`,
    `    "svce"<blob>="${service}"`,
  ].join('\n')
}

function keychainDump(items: ReadonlyArray<string>) {
  return [
    'keychain: "/Users/someone/Library/Keychains/login.keychain-db"',
    'version: 512',
    ...items,
    '',
  ].join('\n')
}

const oldDate = '20261201000000Z'
const newDate = '20261202090000Z'

const realAppItem = keychainItem('GitHub Desktop - github.com - alice', oldDate)
const proMaxItem = keychainItem(
  'GitHub Desktop Pro Max - github.com - bob',
  oldDate
)
const unrelatedItem = keychainItem('Some Other App', oldDate, 'carol')

function netLog(userAgent: string, ...urls: string[]) {
  return [
    '{"constants":{"logEventTypes":{}},',
    '"events": [',
    ...urls.map(
      (url, i) =>
        `{"params":{"url":"${url}","method":"GET"},"phase":1,"source":{"id":${i},"type":1},"time":"${i}","type":2},`
    ),
    `{"params":{"headers":["host: example.org","user-agent: ${userAgent}"]},"phase":0,"time":"9","type":3}`,
    ']}',
  ].join('\n')
}

const proMaxAgent =
  'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 GitHubDesktopProMax/0.0.1 Chrome/130.0.0.0 Electron/33.0.0 Safari/537.36'

describe('the shell tools', () => {
  beforeEach(() => {
    root = Fs.realpathSync(
      Fs.mkdtempSync(Path.join(Os.tmpdir(), 'promax-shell-tools-'))
    )
    Fs.mkdirSync(Path.join(root, 'home'))
    Fs.mkdirSync(Path.join(root, 'support'))
  })

  afterEach(() => {
    Fs.rmSync(root, { recursive: true, force: true })
  })

  describe('run-isolated.sh: inside_protected and refuse_if_protected', () => {
    const snippet = (paths: ReadonlyArray<string>) => `
      source "$ISOLATED"
      protected_roots=("/tmp/fakehome/Library/Application Support")
      ${paths
        .map(
          p =>
            `if inside_protected '${p}'; then echo "inside: ${p}"; else echo "outside: ${p}"; fi`
        )
        .join('\n')}
    `

    it('treats the root, and anything below it in any case, as protected', () => {
      const result = bash(
        snippet([
          '/tmp/fakehome/Library/Application Support',
          '/tmp/fakehome/Library/Application Support/',
          '/TMP/FakeHome/library/application support/GitHub Desktop/x',
          '/tmp/fakehome/Library/Application Support/promax-isolated.abc',
        ])
      )

      assert.strictEqual(result.status, 0, result.stderr)
      assert.deepStrictEqual(result.stdout.trim().split('\n'), [
        'inside: /tmp/fakehome/Library/Application Support',
        'inside: /tmp/fakehome/Library/Application Support/',
        'inside: /TMP/FakeHome/library/application support/GitHub Desktop/x',
        'inside: /tmp/fakehome/Library/Application Support/promax-isolated.abc',
      ])
    })

    it('does not treat look-alikes, parents and other places as protected', () => {
      const result = bash(
        snippet([
          '/tmp/fakehome/Library/Application Support2',
          '/tmp/fakehome/Library/Application',
          '/tmp/fakehome/Library',
          '/tmp/fakehome',
          '/tmp/other',
          '/private/var/folders/xx/T',
        ])
      )

      assert.strictEqual(result.status, 0, result.stderr)
      assert.ok(!result.stdout.includes('inside:'), result.stdout)
    })

    it('refuses a directory inside a protected root with exit 1, and allows others', () => {
      Fs.mkdirSync(Path.join(root, 'support', 'tmpbase'))
      Fs.mkdirSync(Path.join(root, 'elsewhere'))

      const refused = bash(`
        source "$ISOLATED"
        protected_roots=("$DIR/support")
        refuse_if_protected "$DIR/support/tmpbase" "the base"
        echo NOT-REACHED
      `)
      assert.strictEqual(refused.status, 1)
      assert.match(
        refused.stderr,
        /refusing to run: the base .* inside the real Application Support/
      )
      assert.ok(!refused.stdout.includes('NOT-REACHED'))

      const allowed = bash(`
        source "$ISOLATED"
        protected_roots=("$DIR/support")
        refuse_if_protected "$DIR/elsewhere" "the base"
        echo reached
      `)
      assert.strictEqual(allowed.status, 0, allowed.stderr)
      assert.match(allowed.stdout, /reached/)
    })
  })

  describe('run-isolated.sh as a command, with a stand-in npm', () => {
    function fakeNpm(exitCode: number) {
      write('bin/npm', `#!/bin/sh\necho "fake npm $*" >&2\nexit ${exitCode}\n`)
      Fs.chmodSync(Path.join(root, 'bin', 'npm'), 0o755)
      return `${Path.join(root, 'bin')}:${process.env.PATH}`
    }

    const leftovers = (dir: string) =>
      Fs.readdirSync(dir).filter(name => name.startsWith('promax-isolated.'))

    it('refuses a TMPDIR inside the real Application Support before creating anything', () => {
      // HOME is fabricated here, and the wrapper protects `$HOME/Library/
      // Application Support` as well as the real one.
      const home = Path.join(root, 'home')
      const tmpBase = Path.join(home, 'Library', 'Application Support', 'tmp')
      Fs.mkdirSync(tmpBase, { recursive: true })

      const result = bash(`/bin/bash "$ISOLATED" sh -c 'echo SHOULD-NOT-RUN'`, {
        HOME: home,
        TMPDIR: tmpBase,
        PATH: fakeNpm(0),
      })

      assert.strictEqual(result.status, 1, result.stdout + result.stderr)
      assert.match(
        result.stderr,
        /refusing to run: the directory for the temporary files \(TMPDIR\)/
      )
      assert.ok(!result.stdout.includes('SHOULD-NOT-RUN'))
      assert.deepStrictEqual(leftovers(tmpBase), [])
      assert.deepStrictEqual(Fs.readdirSync(tmpBase), [])
    })

    it('refuses when the preflight fails, without running the command', () => {
      const result = bash(`/bin/bash "$ISOLATED" sh -c 'echo SHOULD-NOT-RUN'`, {
        TMPDIR: Fs.realpathSync(Os.tmpdir()),
        PATH: fakeNpm(1),
      })

      assert.strictEqual(result.status, 1)
      assert.match(result.stderr, /refusing to run: npm run preflight failed/)
      assert.ok(!result.stdout.includes('SHOULD-NOT-RUN'))
    })

    it('exports the isolated environment with an empty import source and cleans up', () => {
      const tmpBase = Path.join(root, 'tmp')
      Fs.mkdirSync(tmpBase)

      // The fixture profile holds a placeholder that Chromium cannot open (the
      // first isolated launch got a blank window from it), so the default
      // import source is an empty directory: a launch imports nothing.
      const result = bash(
        `/bin/bash "$ISOLATED" sh -c 'echo "HOME=$HOME"; echo "XDG=$XDG_CONFIG_HOME"; echo "SRC=$PROMAX_IMPORT_SOURCE"; echo "DIR=$PROMAX_ISOLATED_DIR"; echo "ISOLATED=$PROMAX_ISOLATED"; [ -d "$PROMAX_IMPORT_SOURCE" ] && echo "SRC-IS-DIR=yes"; (cd "$PROMAX_IMPORT_SOURCE" && find . -mindepth 1 | sort)'`,
        { TMPDIR: tmpBase, PATH: fakeNpm(0) }
      )

      assert.strictEqual(result.status, 0, result.stdout + result.stderr)
      const lines = result.stdout.split('\n')
      const value = (name: string) =>
        lines.find(l => l.startsWith(`${name}=`))?.slice(name.length + 1) ?? ''
      const isolated = value('DIR')

      assert.ok(isolated.startsWith(Fs.realpathSync(tmpBase)), isolated)
      assert.strictEqual(value('HOME'), `${isolated}/home`)
      assert.strictEqual(value('XDG'), `${isolated}/xdg`)
      assert.strictEqual(value('SRC'), `${isolated}/import-source`)
      assert.strictEqual(value('SRC-IS-DIR'), 'yes')
      assert.deepStrictEqual(
        lines.filter(l => l.startsWith('./')),
        [],
        'the import source is empty'
      )
      assert.deepStrictEqual(leftovers(tmpBase), [], 'the temp dir is removed')
    })

    it('marks the environment as isolated, so the app refuses to start without --user-data-dir', () => {
      const tmpBase = Path.join(root, 'tmp')
      Fs.mkdirSync(tmpBase)

      const result = bash(
        `PROMAX_ISOLATED=0 /bin/bash "$ISOLATED" sh -c 'echo "ISOLATED=$PROMAX_ISOLATED"'`,
        { TMPDIR: tmpBase, PATH: fakeNpm(0) }
      )

      assert.strictEqual(result.status, 0, result.stdout + result.stderr)
      assert.match(result.stdout, /^ISOLATED=1$/m)
    })

    it('replaces a PROMAX_IMPORT_SOURCE from the calling shell', () => {
      const tmpBase = Path.join(root, 'tmp')
      Fs.mkdirSync(tmpBase)

      const result = bash(
        `PROMAX_IMPORT_SOURCE=/somewhere/else /bin/bash "$ISOLATED" sh -c 'echo "SRC=$PROMAX_IMPORT_SOURCE"; echo "DIR=$PROMAX_ISOLATED_DIR"'`,
        { TMPDIR: tmpBase, PATH: fakeNpm(0) }
      )

      assert.strictEqual(result.status, 0, result.stdout + result.stderr)
      const dir = /^DIR=(.*)$/m.exec(result.stdout)?.[1]
      assert.ok(dir !== undefined && dir !== '', result.stdout)
      assert.ok(
        result.stdout.split('\n').includes(`SRC=${dir}/import-source`),
        result.stdout
      )
    })

    it("exits with the command's status and keeps the directory on request", () => {
      const tmpBase = Path.join(root, 'tmp')
      Fs.mkdirSync(tmpBase)

      const failing = bash(`/bin/bash "$ISOLATED" sh -c 'exit 7'`, {
        TMPDIR: tmpBase,
        PATH: fakeNpm(0),
      })
      assert.strictEqual(failing.status, 7)
      assert.deepStrictEqual(leftovers(tmpBase), [])

      const kept = bash(`/bin/bash "$ISOLATED" true`, {
        TMPDIR: tmpBase,
        PATH: fakeNpm(0),
        PROMAX_KEEP_TMP: '1',
      })
      assert.strictEqual(kept.status, 0, kept.stderr)
      assert.strictEqual(leftovers(tmpBase).length, 1)
      assert.match(kept.stderr, /kept .* \(PROMAX_KEEP_TMP=1\)/)
    })

    it('prints usage and exits 2 without a command', () => {
      const result = bash(`/bin/bash "$ISOLATED"`, { PATH: fakeNpm(0) })
      assert.strictEqual(result.status, 2)
      assert.match(result.stderr, /usage:/)
    })
  })

  describe('verify-coexistence.sh: the lsregister parsers', () => {
    const normalize = (dump: string) => {
      write('dump.txt', dump)
      const result = bash(`
        ${verifyPrelude}
        normalize_lsregister_dump < "$DIR/dump.txt"
      `)
      assert.strictEqual(result.status, 0, result.stderr)
      return result.stdout
    }

    it('keeps the records that name a legacy scheme, without their volatile fields', () => {
      assert.strictEqual(
        normalize(lsregisterDump('1')),
        `registration: bundle id=com.example.RealApp | path=/Applications/Real App.app | refers to: [bindings: ${legacySchemeOne}:, ${legacySchemeTwo}:]\n`
      )
    })

    it('gives the same text when only addresses and dates differ', () => {
      assert.strictEqual(
        normalize(lsregisterDump('1')),
        normalize(lsregisterDump('2'))
      )
    })

    it('differs when another app claims a scheme', () => {
      const before = normalize(lsregisterDump('1'))
      const after = normalize(lsregisterDump('1', newClaimant))

      assert.notStrictEqual(before, after)
      assert.match(after, /bundle id=com\.example\.ProMax/)
    })

    it('is empty when nothing names the schemes (and says nothing else)', () => {
      assert.strictEqual(
        normalize(
          [dashes, 'bundle id:  a.b', 'path: /x', '\tbindings: mailto:'].join(
            '\n'
          )
        ),
        ''
      )
    })

    it('does not mistake longer scheme names for the legacy ones', () => {
      assert.strictEqual(
        normalize(
          [
            dashes,
            'bundle id:  a.b',
            'path: /x',
            `\tbindings: x-${legacySchemeOne}-two:, ${legacySchemeTwo}x:`,
          ].join('\n')
        ),
        ''
      )
    })

    it('reduces the handler preferences to the choices for the two schemes', () => {
      write(
        'prefs.txt',
        [
          '{',
          '  "LSHandlers" => [',
          '    0 => {',
          '      "LSHandlerPreferredVersions" => {',
          '        "LSHandlerRoleAll" => "-"',
          '      }',
          '      "LSHandlerRoleAll" => "com.apple.safari"',
          '      "LSHandlerURLScheme" => "http"',
          '    }',
          '    1 => {',
          '      "LSHandlerPreferredVersions" => {',
          '        "LSHandlerRoleAll" => "-"',
          '      }',
          '      "LSHandlerRoleAll" => "com.example.realapp"',
          `      "LSHandlerURLScheme" => "${legacySchemeOne}"`,
          '    }',
          '    2 => {',
          '      "LSHandlerRoleViewer" => "com.example.realapp"',
          `      "LSHandlerURLScheme" => "${legacySchemeTwo}"`,
          '    }',
          '  ]',
          '}',
        ].join('\n')
      )
      const result = bash(`
        ${verifyPrelude}
        normalize_handler_preferences < "$DIR/prefs.txt"
      `)

      assert.strictEqual(result.status, 0, result.stderr)
      assert.deepStrictEqual(result.stdout.trim().split('\n'), [
        `handler choice: ${legacySchemeTwo} -> LSHandlerRoleViewer=com.example.realapp`,
        `handler choice: ${legacySchemeOne} -> LSHandlerRoleAll=com.example.realapp`,
      ])
    })
  })

  describe('verify-coexistence.sh: the keychain parsers', () => {
    const extract = (dump: string) => {
      write('keychain.txt', dump)
      const result = bash(`
        ${verifyPrelude}
        normalize_keychain_dump "$DIR/count.txt" < "$DIR/keychain.txt"
        echo "count=$(cat "$DIR/count.txt")" >&2
      `)
      assert.strictEqual(result.status, 0, result.stderr)
      return {
        lines: result.stdout.split('\n').filter(l => l !== ''),
        parsed: Number(/count=(\d+)/.exec(result.stderr)?.[1]),
      }
    }

    it('keeps service and modification date only, for every item that may be ours or theirs', () => {
      const { lines, parsed } = extract(
        keychainDump([
          realAppItem,
          proMaxItem,
          unrelatedItem,
          keychainItem('gh:github.com', oldDate),
          keychainItem('Some Desktop Plus helper', oldDate),
          keychainItem('GITHUB-token', oldDate),
          // Not a generic password: its service is not looked at.
          [
            'class: "inet"',
            'attributes:',
            '    "srvr"<blob>="github.com"',
            '    "svce"<blob>="github inet"',
          ].join('\n'),
        ])
      )

      assert.deepStrictEqual(lines, [
        `GITHUB-token|${oldDate}\\000`,
        `GitHub Desktop - github.com - alice|${oldDate}\\000`,
        `GitHub Desktop Pro Max - github.com - bob|${oldDate}\\000`,
        `Some Desktop Plus helper|${oldDate}\\000`,
        `gh:github.com|${oldDate}\\000`,
      ])
      assert.strictEqual(parsed, 7, 'every item of every class is counted')
    })

    it('never emits an account name, a creation date or a secret', () => {
      const { lines } = extract(
        keychainDump([
          keychainItem('GitHub Desktop - x', oldDate, 'alice-SECRET-ACCOUNT'),
        ])
      )

      assert.deepStrictEqual(lines, [`GitHub Desktop - x|${oldDate}\\000`])
      assert.ok(!lines.join('').includes('SECRET'))
    })

    it('counts nothing for output that is not a keychain listing', () => {
      const { lines, parsed } = extract('security: something went wrong\n')
      assert.deepStrictEqual(lines, [])
      assert.strictEqual(parsed, 0)
    })

    it('reports new, modified and removed items that are not ours, and none of ours', () => {
      const violations = (before: string[], after: string[]) => {
        write('before.txt', before.join('\n') + '\n')
        write('after.txt', after.join('\n') + '\n')
        const result = bash(`
          ${verifyPrelude}
          keychain_violations "$DIR/before.txt" "$DIR/after.txt"
        `)
        assert.strictEqual(result.status, 0, result.stderr)
        return result.stdout.split('\n').filter(l => l !== '')
      }
      const a = 'GitHub Desktop - github.com - alice'
      const pm = 'GitHub Desktop Pro Max - github.com - bob'
      const pmDev = 'GitHub Desktop Pro Max Dev - github.com - eve'

      assert.deepStrictEqual(
        violations([`${a}|1`, `${pm}|1`], [`${a}|1`, `${pm}|1`]),
        []
      )
      assert.deepStrictEqual(violations([`${a}|1`], [`${a}|2`]), [
        `${a}|1`,
        `${a}|2`,
      ])
      assert.deepStrictEqual(violations([`${a}|1`], []), [`${a}|1`])
      assert.deepStrictEqual(violations([], ['gh:github.com|1']), [
        'gh:github.com|1',
      ])
      assert.deepStrictEqual(
        violations([`${pm}|1`], [`${pm}|2`, `${pmDev}|3`]),
        []
      )
    })
  })

  describe('verify-coexistence.sh: the net-log check', () => {
    const check = (log: string | undefined, env = {}) => {
      if (log !== undefined) {
        write('net.json', log)
      }
      const result = bash(
        `
        ${verifyPrelude}
        cmd_netlog "$DIR/net.json"
        finish
      `,
        env
      )
      return result
    }

    it('passes a log with requests and none to the update host or the Plus domain', () => {
      const result = check(
        netLog(
          proMaxAgent,
          'https://api.github.com/user',
          'https://example.org/a'
        )
      )

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        new RegExp(`PASS  \\(c\\) no request to ${updateHost} \\(2 request`)
      )
      assert.match(
        result.stdout,
        new RegExp(`PASS  \\(c\\) no request to ${plusDomain} \\(2 request`)
      )
      assert.match(
        result.stdout,
        /PASS  \(c\) the User-Agent token is GitHubDesktopProMax/
      )
      assert.match(result.stdout, /RESULT: no check failed/)
    })

    it('fails on a request to the update host, and on one to the Plus domain', () => {
      for (const host of [updateHost, plusDomain]) {
        const result = check(
          netLog(proMaxAgent, `https://${host}/x`, 'https://example.org/a')
        )

        assert.strictEqual(result.status, 1, result.stdout)
        assert.match(
          result.stdout,
          new RegExp(
            `FAIL  \\(c\\) 1 net-log line\\(s\\) mention ${host.replace(
              /\./g,
              '\\.'
            )}`
          )
        )
        assert.match(result.stdout, /RESULT: FAILED/)
      }
    })

    it('fails on the user agent token of GitHub Desktop', () => {
      const result = check(
        netLog(
          'Mozilla/5.0 GitHubDesktop/3.5.0 Chrome/130.0.0.0',
          'https://example.org/a'
        )
      )
      assert.strictEqual(result.status, 1, result.stdout)
      assert.match(
        result.stdout,
        /FAIL  \(c\) the User-Agent carries the token/
      )
    })

    it('is inconclusive, never a pass, when no request was recorded', () => {
      const result = check('{"constants":{},"events":[]}\n')

      assert.strictEqual(result.status, 3, result.stdout)
      assert.match(
        result.stdout,
        /INCONCLUSIVE  \(c\) the net-log records no request/
      )
      assert.ok(!/PASS  \(c\) no request to/.test(result.stdout), result.stdout)
      assert.match(result.stdout, /RESULT: INCONCLUSIVE/)
    })

    it('says so loudly when PROMAX_ALLOW_EMPTY=1 accepts the empty log', () => {
      const result = check('{"constants":{},"events":[]}\n', {
        PROMAX_ALLOW_EMPTY: '1',
      })

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /NOTE  OVERRIDE \(PROMAX_ALLOW_EMPTY=1\): \(c\)/
      )
      assert.match(result.stdout, /NOT VERIFIED/)
      assert.match(result.stdout, /RESULT: no check failed, BUT 1 empty result/)
      assert.ok(!/PASS  \(c\) no request to/.test(result.stdout))
    })

    it('still fails on a forbidden host in a log without request URLs', () => {
      const result = check(
        `{"constants":{},"events":[{"params":{"host":"${updateHost}:443"}}]}\n`
      )
      assert.strictEqual(result.status, 1, result.stdout)
    })

    it('fails on a missing, an empty and a foreign file', () => {
      assert.strictEqual(check(undefined).status, 1)
      for (const content of ['', 'not a net log\n']) {
        const result = check(content)
        assert.strictEqual(result.status, 1, result.stdout)
      }
    })
  })

  describe('verify-coexistence.sh: the verdict and the exit status', () => {
    const finishWith = (
      failures: number,
      inconclusives: number,
      overrides: number
    ) =>
      bash(`
        ${verifyPrelude}
        failures=${failures}; inconclusives=${inconclusives}; overrides=${overrides}
        finish
      `)

    it('exits 0 for no problem, 1 for a failure, 3 for an inconclusive result', () => {
      assert.strictEqual(finishWith(0, 0, 0).status, 0)
      assert.strictEqual(finishWith(2, 0, 0).status, 1)
      assert.strictEqual(finishWith(0, 1, 0).status, 3)
    })

    it('lets a failure take precedence over an inconclusive result, and names both', () => {
      const result = finishWith(1, 2, 0)
      assert.strictEqual(result.status, 1)
      assert.match(
        result.stdout,
        /RESULT: FAILED: 1 check\(s\) failed, and 2 more were inconclusive/
      )
    })

    it('names an inconclusive result in the RESULT line and says it is not a pass', () => {
      const result = finishWith(0, 2, 0)
      assert.match(
        result.stdout,
        /RESULT: INCONCLUSIVE: 2 check\(s\) could not be decided/
      )
      assert.match(result.stdout, /do not record this as a pass/)
      assert.ok(!/RESULT: no check failed/.test(result.stdout))
    })

    it('exits 0 with an explicit warning when empty results were accepted', () => {
      const result = finishWith(0, 0, 1)
      assert.strictEqual(result.status, 0)
      assert.match(
        result.stdout,
        /RESULT: no check failed, BUT 1 empty result\(s\) were accepted by PROMAX_ALLOW_EMPTY=1/
      )
      assert.match(result.stdout, /not a verified pass/)
    })

    it('uses an exit status for an inconclusive result that no other outcome uses', () => {
      const statuses = {
        ok: finishWith(0, 0, 0).status,
        failed: finishWith(1, 0, 0).status,
        inconclusive: finishWith(0, 1, 0).status,
        usage: bash(`source "$VERIFY"; main bogus`).status,
      }

      assert.deepStrictEqual(statuses, {
        ok: 0,
        failed: 1,
        inconclusive: 3,
        usage: 2,
      })
    })
  })

  describe('verify-coexistence.sh: an empty parse is not a pass (lsregister)', () => {
    const lsregisterRun = (
      before: string,
      after: string | undefined,
      env = {}
    ) => {
      Fs.rmSync(Path.join(root, 'snap'), { recursive: true, force: true })
      write('before.dump', before)
      write('after.dump', after ?? before)
      return bash(
        `
        ${verifyPrelude}
        # The redirect that receives the second snapshot creates the file before
        # this runs, so its existence says which of the two snapshots this is.
        take_lsregister_extract() {
          if [ -f "$DIR/snap/lsregister.after.txt" ]; then
            normalize_lsregister_dump < "$DIR/after.dump"
          else
            normalize_lsregister_dump < "$DIR/before.dump"
          fi
        }
        cmd_lsregister_snapshot "$DIR/snap"
        ${after === undefined ? '' : 'cmd_lsregister_compare "$DIR/snap"'}
        finish
      `,
        env
      )
    }

    const empty = [
      dashes,
      'bundle id: a.b',
      'path: /x',
      '\tbindings: mailto:',
    ].join('\n')

    it('is inconclusive when the snapshot holds no registration at all', () => {
      const result = lsregisterRun(empty, undefined)

      assert.strictEqual(result.status, 3, result.stdout)
      assert.match(
        result.stdout,
        /INCONCLUSIVE  \(b\) the snapshot .* holds 0 registrations/
      )
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
    })

    it('is inconclusive when two empty snapshots are "identical"', () => {
      const result = lsregisterRun(empty, empty)

      assert.strictEqual(result.status, 3, result.stdout)
      assert.match(
        result.stdout,
        /INCONCLUSIVE  \(b\) identical before and after, but both hold 0 registrations/
      )
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
      assert.match(result.stdout, /RESULT: INCONCLUSIVE/)
    })

    it('fails when an empty snapshot is followed by a registration', () => {
      const result = lsregisterRun(empty, lsregisterDump('1'))

      assert.strictEqual(result.status, 1, result.stdout)
      assert.match(result.stdout, /FAIL  \(b\) the registrations .* changed/)
    })

    it('passes identical snapshots that hold a registration', () => {
      const result = lsregisterRun(lsregisterDump('1'), lsregisterDump('2'))

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(result.stdout, /PASS  \(b\) wrote .*\(1 registration/)
      assert.match(
        result.stdout,
        /PASS  \(b\) the registrations and handler choices .* identical/
      )
    })

    it('fails when a registration appears or disappears', () => {
      assert.strictEqual(
        lsregisterRun(lsregisterDump('1'), lsregisterDump('1', newClaimant))
          .status,
        1
      )
      assert.strictEqual(lsregisterRun(lsregisterDump('1'), empty).status, 1)
    })

    it('accepts the empty snapshots loudly with PROMAX_ALLOW_EMPTY=1', () => {
      const result = lsregisterRun(empty, empty, { PROMAX_ALLOW_EMPTY: '1' })

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /NOTE  OVERRIDE \(PROMAX_ALLOW_EMPTY=1\): \(b\)/
      )
      assert.match(result.stdout, /RESULT: no check failed, BUT 2 empty result/)
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
    })
  })

  describe('verify-coexistence.sh: an empty parse is not a pass (keychain)', () => {
    const keychainRun = (
      before: string,
      after: string | undefined,
      env = {}
    ) => {
      Fs.rmSync(Path.join(root, 'snap'), { recursive: true, force: true })
      write('before.dump', before)
      write('after.dump', after ?? before)
      return bash(
        `
        ${verifyPrelude}
        # See the lsregister stand-in: the redirect creates keychain.after.txt first.
        take_keychain_extract() {
          if [ -f "$DIR/snap/keychain.after.txt" ]; then
            normalize_keychain_dump "$1" < "$DIR/after.dump"
            if [ "\${INVALID_AFTER_COUNT:-0}" = 1 ]; then
              : > "$1"
            fi
          else
            normalize_keychain_dump "$1" < "$DIR/before.dump"
          fi
        }
        cmd_keychain_snapshot "$DIR/snap"
        if [ "\${INVALID_BEFORE_COUNT:-0}" = 1 ]; then
          printf '%s\n' invalid > "$DIR/snap/keychain.before.count"
        fi
        ${after === undefined ? '' : 'cmd_keychain_compare "$DIR/snap"'}
        finish
      `,
        env
      )
    }

    it('is inconclusive when not one item was parsed', () => {
      const result = keychainRun('security: nothing useful\n', undefined)

      assert.strictEqual(result.status, 3, result.stdout)
      assert.match(
        result.stdout,
        /INCONCLUSIVE  \(e\) 0 keychain items were parsed at all/
      )
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
    })

    it('is inconclusive when the comparison is between empty listings', () => {
      const result = keychainRun('', '')

      assert.strictEqual(result.status, 3, result.stdout)
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
    })

    it('is inconclusive when either keychain count is invalid', () => {
      const listing = keychainDump([realAppItem])
      for (const env of [
        { INVALID_BEFORE_COUNT: '1' },
        { INVALID_AFTER_COUNT: '1' },
      ]) {
        const result = keychainRun(listing, listing, env)
        assert.strictEqual(result.status, 3, result.stdout)
        assert.ok(!/PASS  \(e\) no item/.test(result.stdout), result.stdout)
      }
    })

    it('passes identical listings and notes when no GitHub Desktop item was among them', () => {
      const listing = keychainDump([unrelatedItem])
      const result = keychainRun(listing, listing)

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /PASS  \(e\) wrote .*\(0 matching item\(s\) of 1 parsed/
      )
      assert.match(
        result.stdout,
        /NOTE  \(e\) no item of the real GitHub Desktop's was parsed/
      )
      assert.match(result.stdout, /PASS  \(e\) no item/)
    })

    it('does not note it when a GitHub Desktop item is there', () => {
      const listing = keychainDump([realAppItem, unrelatedItem])
      const result = keychainRun(listing, listing)

      assert.strictEqual(result.status, 0, result.stdout)
      assert.ok(!/NOTE  \(e\) no item/.test(result.stdout), result.stdout)
    })

    // The service name the installed GitHub Desktop really uses for its
    // GitHub.com token (seen in this Mac's keychain listing; upstream's
    // getKeyForEndpoint names production items `GitHub - <endpoint>`). The
    // account is made up.
    const productionTokenItem = (modified: string) =>
      keychainItem('GitHub - https://api.github.com', modified)

    it("counts GitHub Desktop's production token item as the real app's", () => {
      const listing = keychainDump([
        productionTokenItem(oldDate),
        unrelatedItem,
      ])
      const result = keychainRun(listing, listing)

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(result.stdout, /\(1 matching item\(s\) of 2 parsed\)/)
      assert.ok(!/NOTE  \(e\) no item/.test(result.stdout), result.stdout)
    })

    it("does not count Pro Max's own items as the real app's", () => {
      const listing = keychainDump([proMaxItem, unrelatedItem])
      const result = keychainRun(listing, listing)

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /NOTE  \(e\) no item of the real GitHub Desktop's was parsed/
      )
    })

    it("fails when GitHub Desktop's production token item changes", () => {
      const result = keychainRun(
        keychainDump([productionTokenItem(oldDate)]),
        keychainDump([productionTokenItem(newDate)])
      )

      assert.strictEqual(result.status, 1, result.stdout)
      assert.match(result.stdout, /FAIL  \(e\) an item whose service contains/)
    })

    it('fails on a changed, a new and a removed item that is not ours', () => {
      const before = keychainDump([realAppItem, proMaxItem])
      const modified = keychainDump([
        keychainItem('GitHub Desktop - github.com - alice', newDate),
        proMaxItem,
      ])
      const added = keychainDump([
        realAppItem,
        proMaxItem,
        keychainItem('gh:github.com', newDate),
      ])
      const removed = keychainDump([proMaxItem])

      for (const after of [modified, added, removed]) {
        const result = keychainRun(before, after)
        assert.strictEqual(result.status, 1, result.stdout)
        assert.match(
          result.stdout,
          /FAIL  \(e\) an item whose service contains github/
        )
      }
    })

    it('lets Pro Max create and change its own items', () => {
      const before = keychainDump([realAppItem])
      const after = keychainDump([
        realAppItem,
        keychainItem('GitHub Desktop Pro Max - github.com - bob', newDate),
        keychainItem('GitHub Desktop Pro Max Dev - github.com - eve', newDate),
      ])
      const result = keychainRun(before, after)

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /NOTE  \(e\) new or modified "GitHub Desktop Pro Max" item/
      )
    })

    it('does not print an account name anywhere', () => {
      const listing = keychainDump([
        keychainItem('GitHub Desktop - x', oldDate, 'alice-SECRET-ACCOUNT'),
      ])
      const result = keychainRun(listing, listing)

      assert.ok(!(result.stdout + result.stderr).includes('SECRET'))
    })

    it('accepts an empty listing loudly with PROMAX_ALLOW_EMPTY=1', () => {
      const result = keychainRun('', '', { PROMAX_ALLOW_EMPTY: '1' })

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /NOTE  OVERRIDE \(PROMAX_ALLOW_EMPTY=1\): \(e\)/
      )
      assert.match(result.stdout, /not a verified pass/)
    })
  })

  describe('verify-coexistence.sh: the real-profile fingerprint', () => {
    const fingerprint = (setup: string) => {
      // A fresh profile for every call, so that one case cannot leak into the next.
      Fs.rmSync(Path.join(root, 'profile'), { recursive: true, force: true })
      const result = bash(`
        ${verifyPrelude}
        mkdir -p "$DIR/profile/sub"
        ${setup}
        profile_fingerprint "$DIR/profile"
      `)
      assert.strictEqual(result.status, 0, result.stderr)
      return result.stdout.trim()
    }

    it('is stable, and changes with a file name, size or modification time', () => {
      const base =
        'echo one > "$DIR/profile/a"; echo two > "$DIR/profile/sub/b"; touch -t 202612010000 "$DIR/profile/a" "$DIR/profile/sub/b"'
      const same = fingerprint(base)

      assert.match(same, /^[0-9a-f]{64}$/)
      assert.strictEqual(fingerprint(base), same)
      assert.notStrictEqual(
        fingerprint(`${base}; echo x > "$DIR/profile/sub/c"`),
        same
      )
      assert.notStrictEqual(
        fingerprint(`${base}; echo more >> "$DIR/profile/a"`),
        same
      )
      assert.notStrictEqual(
        fingerprint(`${base}; touch -t 202612020000 "$DIR/profile/a"`),
        same
      )
    })

    it('is "absent" for a directory that does not exist', () => {
      const result = bash(`
        ${verifyPrelude}
        profile_fingerprint "$DIR/no-such-profile"
      `)
      assert.strictEqual(result.stdout.trim(), 'absent')
    })

    it('lists names, sizes and times, never the content', () => {
      const result = bash(`
        ${verifyPrelude}
        mkdir -p "$DIR/profile"
        echo "CONTENT-MARKER-MUST-NOT-APPEAR" > "$DIR/profile/file"
        profile_metadata_listing "$DIR/profile"
      `)

      assert.strictEqual(result.status, 0, result.stderr)
      assert.match(result.stdout, /\/profile\/file\|31\|\d+/)
      assert.ok(!result.stdout.includes('MARKER'))
    })
  })

  describe('verify-coexistence.sh: the real profile is never written to', () => {
    it('refuses a snapshot directory inside the real Application Support, creating nothing', () => {
      const result = bash(`
        ${verifyPrelude}
        mkdir -p "$real_profile"
        cmd_profile_snapshot "$real_profile/snapdir"
        echo NOT-REACHED
      `)

      assert.strictEqual(result.status, 2)
      assert.match(
        result.stderr,
        /refusing to write inside the real Application Support/
      )
      assert.ok(!result.stdout.includes('NOT-REACHED'))
      assert.ok(
        !Fs.existsSync(Path.join(root, 'support', 'profile', 'snapdir'))
      )
    })

    it('skips the fingerprint, with the agreed words, while GitHub Desktop runs', () => {
      const result = bash(`
        ${verifyPrelude}
        real_app_state() { echo running; }
        mkdir -p "$real_profile"
        cmd_profile_snapshot "$DIR/snap"
        cmd_profile_compare "$DIR/snap"
        finish
      `)

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(result.stdout, /SKIP  \(f\) skipped: GitHub Desktop running/)
      assert.deepStrictEqual(
        Fs.readdirSync(Path.join(root, 'support', 'profile')),
        []
      )
    })

    it('notices a changed file while GitHub Desktop is closed', () => {
      const result = bash(`
        ${verifyPrelude}
        real_app_state() { echo not-running; }
        mkdir -p "$real_profile"
        echo one > "$real_profile/a"
        cmd_profile_snapshot "$DIR/snap"
        echo more >> "$real_profile/a"
        cmd_profile_compare "$DIR/snap"
        finish
      `)

      assert.strictEqual(result.status, 1, result.stdout)
      assert.match(
        result.stdout,
        /FAIL  \(f\) the real profile's file metadata changed/
      )
    })
  })

  describe('verify-coexistence.sh: an empty parse is not a pass (profile)', () => {
    // `setup` prepares the fabricated profile before the snapshot, `change`
    // runs between the snapshot and the compare. Each run starts without a
    // profile and without a snapshot, so two runs in one test cannot mix.
    const profileRun = (setup: string, change: string, env = {}) =>
      bash(
        `
        ${verifyPrelude}
        real_app_state() { echo not-running; }
        rm -rf "$real_profile" "$DIR/snap"
        ${setup}
        cmd_profile_snapshot "$DIR/snap"
        ${change}
        cmd_profile_compare "$DIR/snap"
        finish
      `,
        env
      )

    const emptyProfile = 'mkdir -p "$real_profile/sub"'
    const filledProfile =
      'mkdir -p "$real_profile"; echo one > "$real_profile/a"; touch -t 202612010000 "$real_profile/a"'

    it('is inconclusive when the snapshot lists 0 files', () => {
      const result = bash(`
        ${verifyPrelude}
        real_app_state() { echo not-running; }
        ${emptyProfile}
        cmd_profile_snapshot "$DIR/snap"
        finish
      `)

      assert.strictEqual(result.status, 3, result.stdout)
      assert.match(result.stdout, /INCONCLUSIVE  \(f\) .*0 files/)
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
    })

    it('is inconclusive, never "identical", when both listings hold 0 files', () => {
      const result = profileRun(emptyProfile, '')

      assert.strictEqual(result.status, 3, result.stdout)
      assert.match(
        result.stdout,
        /INCONCLUSIVE  \(f\) identical before and after, but the listing holds 0 files/
      )
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
      assert.match(result.stdout, /RESULT: INCONCLUSIVE/)
    })

    it('is inconclusive, never "identical", when the profile is absent before and after', () => {
      const result = profileRun('', '')

      assert.strictEqual(result.status, 3, result.stdout)
      assert.match(
        result.stdout,
        /INCONCLUSIVE  \(f\) the real profile directory does not exist/
      )
      assert.match(
        result.stdout,
        /INCONCLUSIVE  \(f\) identical before and after, but the listing holds 0 files/
      )
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
    })

    it('fails when a file appears in a profile that was empty or absent', () => {
      const fromEmpty = profileRun(emptyProfile, 'echo x > "$real_profile/new"')
      assert.strictEqual(fromEmpty.status, 1, fromEmpty.stdout)
      assert.match(
        fromEmpty.stdout,
        /FAIL  \(f\) the real profile's file metadata changed/
      )

      const fromAbsent = profileRun(
        '',
        'mkdir -p "$real_profile"; echo x > "$real_profile/new"'
      )
      assert.strictEqual(fromAbsent.status, 1, fromAbsent.stdout)
      assert.match(
        fromAbsent.stdout,
        /FAIL  \(f\) the real profile's file metadata changed/
      )
    })

    it('passes identical listings that hold files', () => {
      const result = profileRun(filledProfile, '')

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /PASS  \(f\) recorded the fingerprint .*\(1 file/
      )
      assert.match(
        result.stdout,
        /PASS  \(f\) the real profile's file metadata is identical/
      )
    })

    it('accepts the empty listings loudly with PROMAX_ALLOW_EMPTY=1', () => {
      const result = profileRun(emptyProfile, '', { PROMAX_ALLOW_EMPTY: '1' })

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(
        result.stdout,
        /NOTE  OVERRIDE \(PROMAX_ALLOW_EMPTY=1\): \(f\)/
      )
      assert.match(result.stdout, /RESULT: no check failed, BUT 2 empty result/)
      assert.ok(!/PASS/.test(result.stdout), result.stdout)
    })
  })

  describe('verify-coexistence.sh: the real app process', () => {
    it('matches the exact process name only', () => {
      const result = bash(`
        ${verifyPrelude}
        printf '  101 launchd\\n  202 GitHub Desktop\\n  203 GitHub Desktop Helper (Renderer)\\n 3040 GitHub Desktop Pro Max\\n  305 github-desktop-p\\n' | parse_real_app_pids
      `)

      assert.strictEqual(result.stdout.trim(), '202')
    })

    it('skips the run-together check when the real app is not running', () => {
      const result = bash(`
        ${verifyPrelude}
        real_app_state() { echo not-running; }
        cmd_together_snapshot "$DIR/snap"
        cmd_together_compare "$DIR/snap"
        finish
      `)

      assert.strictEqual(result.status, 0, result.stdout)
      assert.match(result.stdout, /SKIP  \(d\) GitHub Desktop is not running/)
    })
  })
})
