import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  defaultRules,
  findForbiddenStrings,
  IPreflightRule,
} from '../../../../script/pro-max/preflight-rules'
import defaultAllowlist from '../../../../script/pro-max/preflight-allowlist.json'

/** Runs the shipped rules and allowlist over a single file. */
function scan(path: string, content: string) {
  return findForbiddenStrings(
    [{ path, content }],
    defaultRules,
    defaultAllowlist
  )
}

function ruleIds(path: string, content: string) {
  return scan(path, content).map(h => h.rule)
}

// The fake values below only mimic the *shape* of real OAuth credentials.
const fakeHexSecret = '0123456789abcdef0123456789abcdef01234567'
const fakeNewStyleId = 'Ov23liFAKEFAKEFAKE00'

describe('preflight', () => {
  describe('findForbiddenStrings', () => {
    it('reports a hit with rule id, path and 1-based line', () => {
      const hits = scan(
        'app/src/main-process/main.ts',
        ["import x from 'y'", '', "possibleProtocols.add('github-mac')"].join(
          '\n'
        )
      )

      assert.deepStrictEqual(hits, [
        {
          rule: 'legacy-url-scheme',
          path: 'app/src/main-process/main.ts',
          line: 3,
        },
      ])
    })

    it('counts lines in files with CRLF line endings', () => {
      const hits = scan('a.ts', "one\r\ntwo\r\nconst u = 'x-github-client'\r\n")
      assert.deepStrictEqual(
        hits.map(h => h.line),
        [3]
      )
    })

    it('ignores allowlisted paths (docs/, NOTICE.md, README.md, LICENSE)', () => {
      const content = 'GitHub Desktop Plus by pol-rivero, see desktop-plus.org'

      for (const path of [
        'docs/pro-max/PLAN.md',
        'docs/technical/deep/nested/file.md',
        'NOTICE.md',
        'README.md',
        'LICENSE',
        'LICENSE.md',
        'script/pro-max/preflight-rules.ts',
        'script/pro-max/preflight-allowlist.json',
        'app/test/unit/pro-max/preflight-test.ts',
        'app/test/unit/pro-max/nested/other-test.ts',
        'script/pro-max/fixtures/github-desktop-profile/config.json',
      ]) {
        assert.deepStrictEqual(scan(path, content), [], path)
      }
    })

    it('does not ignore paths that merely look like allowlisted ones', () => {
      const content = "const url = 'x-github-client://openRepo'"

      for (const path of [
        'app/src/lib/foo.ts',
        'app/docs/foo.md',
        'app/README.md',
        'subdir/NOTICE.md',
        'script/pro-max/preflight.ts',
        'script/pro-max/other.ts',
        'app/test/unit/preflight-test.ts',
        'app/test/unit/pro-max-other/foo-test.ts',
        'docs-extra/file.md',
        'LICENSEfoo/nested.ts',
      ]) {
        assert.ok(scan(path, content).length > 0, path)
      }
    })

    it('matches x-github-client but not x-github-desktop-pro-max-client', () => {
      assert.deepStrictEqual(ruleIds('a.ts', "'x-github-client://x'"), [
        'legacy-url-scheme',
      ])
      assert.deepStrictEqual(
        ruleIds('a.ts', "'x-github-desktop-pro-max-client://x'"),
        []
      )
      assert.deepStrictEqual(
        ruleIds('a.ts', "'x-github-desktop-pro-max-auth://oauth'"),
        []
      )
    })

    it('flags a hardcoded client secret assigned to devClientSecret', () => {
      const hits = scan(
        'app/app-info.ts',
        `const devClientId = 'x'\nconst devClientSecret = '${fakeHexSecret}'\n`
      )

      assert.deepStrictEqual(hits, [
        {
          rule: 'hardcoded-oauth-credential',
          path: 'app/app-info.ts',
          line: 2,
        },
      ])
    })

    it('returns no hits for clean content', () => {
      const clean = [
        "import { app } from 'electron'",
        "const productName = 'GitHub Desktop Pro Max'",
        "const bundleID = 'com.shakobatiashvili.GitHubDesktopProMax'",
        "const cli = 'github-desktop-pro-max'",
        "const keychain = 'GitHub Desktop Pro Max Dev'",
        "const schemes = ['x-github-desktop-pro-max-client', 'x-github-desktop-pro-max-auth']",
        "const callback = 'x-github-desktop-pro-max-auth://oauth'",
        'const id = process.env.DESKTOP_OAUTH_CLIENT_ID',
        "const devClientId = ''",
        'const devClientSecret = process.env.DESKTOP_OAUTH_CLIENT_SECRET',
      ].join('\n')

      assert.deepStrictEqual(scan('app/src/clean.ts', clean), [])
    })

    it('returns no hits for an empty list of files', () => {
      assert.deepStrictEqual(
        findForbiddenStrings([], defaultRules, defaultAllowlist),
        []
      )
    })

    describe('forbidden strings', () => {
      const cases: ReadonlyArray<[string, string]> = [
        ['x-github-client', 'legacy-url-scheme'],
        ['github-mac', 'legacy-url-scheme'],
        ['x-github-desktop-auth', 'legacy-url-scheme'],
        ['x-github-desktop-dev-auth', 'legacy-url-scheme'],
        ['com.github.GitHubClient', 'legacy-bundle-id'],
        ['central.github.com', 'central-github'],
        ['desktop-plus.org', 'plus-domain'],
        ['org.desktop-plus', 'plus-domain'],
        ['GitHub Desktop Plus', 'plus-name'],
        ['Desktop Plus', 'plus-name'],
        ['desktop-plus', 'plus-name'],
        ['pol-rivero', 'plus-author'],
      ]

      for (const [forbidden, rule] of cases) {
        it(`flags ${forbidden} as ${rule}`, () => {
          const hits = scan('app/src/x.ts', `const s = '${forbidden}'`)
          assert.ok(
            hits.some(h => h.rule === rule && h.line === 1),
            `expected ${rule}, got ${JSON.stringify(hits)}`
          )
        })
      }

      it('does not match lookalikes', () => {
        assert.deepStrictEqual(
          scan(
            'a.ts',
            "'central-github-com' 'centralXgithubXcom' 'Desktop Pro'"
          ),
          []
        )
      })
    })

    describe('Desktop Plus name and author spellings', () => {
      const nameSpellings = [
        'Desktop Plus',
        'GitHub Desktop Plus',
        'desktop-plus',
        'desktop_plus',
        'DesktopPlus',
        'DESKTOP PLUS',
        'desktop plus',
        'Desktop-Plus',
        'com.squirrel.DesktopPlus.DesktopPlus',
        'org.desktop_plus.desktop-plus',
        'DesktopPlus-x64-3.6.8-r1-full.nupkg',
      ]

      for (const spelling of nameSpellings) {
        it(`flags ${spelling} as plus-name`, () => {
          assert.ok(
            ruleIds('app/src/x.ts', `const s = '${spelling}'`).includes(
              'plus-name'
            ),
            spelling
          )
        })
      }

      it('flags the product name in an email address and a domain', () => {
        assert.ok(
          ruleIds('a.ts', "contact: 'admin@desktop-plus.org'").includes(
            'plus-name'
          )
        )
        assert.ok(
          ruleIds('a.ts', "contact: 'admin@desktop-plus.org'").includes(
            'plus-domain'
          )
        )
      })

      for (const spelling of [
        'pol-rivero',
        'Pol Rivero',
        'pol_rivero',
        'polrivero',
        'PolRivero',
        'POL-RIVERO',
      ]) {
        it(`flags ${spelling} as plus-author`, () => {
          assert.deepStrictEqual(ruleIds('app/src/x.ts', `// by ${spelling}`), [
            'plus-author',
          ])
        })
      }

      it('does not flag the Pro Max identity or ordinary words', () => {
        const clean = [
          'x-github-desktop-pro-max-client',
          'x-github-desktop-pro-max-auth://oauth',
          'GitHub Desktop Pro Max',
          'GitHubDesktopProMax',
          'github-desktop-pro-max',
          'com.shakobatiashvili.GitHubDesktopProMax',
          'desktop publishing, a desktop pet, the plus sign, a Pol Roberts',
          'Rivero Polo',
        ].join('\n')

        assert.deepStrictEqual(scan('app/src/clean.ts', clean), [])
      })
    })

    describe('unknown-url-scheme', () => {
      it('flags an x-scheme-handler other than the two allowed schemes', () => {
        assert.deepStrictEqual(
          ruleIds('a.desktop', 'MimeType=x-scheme-handler/some-other-scheme;'),
          ['unknown-url-scheme']
        )
        assert.deepStrictEqual(
          ruleIds(
            'a.desktop',
            'MimeType=x-scheme-handler/x-github-desktop-pro-max-clientfoo;'
          ),
          ['unknown-url-scheme']
        )
      })

      it('allows x-scheme-handler for the two allowed schemes', () => {
        assert.deepStrictEqual(
          ruleIds(
            'a.desktop',
            'MimeType=x-scheme-handler/x-github-desktop-pro-max-client;x-scheme-handler/x-github-desktop-pro-max-auth;'
          ),
          []
        )
      })

      it('flags an unknown CFBundleURLSchemes entry on its own line', () => {
        const plist = [
          '<dict>',
          '  <key>CFBundleURLSchemes</key>',
          '  <array>',
          '    <string>x-github-desktop-pro-max-client</string>',
          '    <string>surprise-scheme</string>',
          '  </array>',
          '</dict>',
        ].join('\n')

        assert.deepStrictEqual(scan('dist/Info.plist', plist), [
          { rule: 'unknown-url-scheme', path: 'dist/Info.plist', line: 5 },
        ])
      })

      it('allows a CFBundleURLSchemes array of only the allowed schemes', () => {
        const plist = [
          '<key>CFBundleURLSchemes</key>',
          '<array>',
          '  <string>x-github-desktop-pro-max-client</string>',
          '  <string>x-github-desktop-pro-max-auth</string>',
          '</array>',
          '<key>CFBundleName</key>',
          '<string>GitHub Desktop Pro Max</string>',
        ].join('\n')

        assert.deepStrictEqual(scan('dist/Info.plist', plist), [])
      })

      it('flags an unknown scheme in a packager protocols schemes array', () => {
        assert.deepStrictEqual(
          ruleIds(
            'script/build.ts',
            "schemes: ['x-github-desktop-pro-max-auth', 'nope'],"
          ),
          ['unknown-url-scheme']
        )
        assert.deepStrictEqual(
          ruleIds(
            'script/build.ts',
            "schemes: ['x-github-desktop-pro-max-auth', 'x-github-desktop-pro-max-client'],"
          ),
          []
        )
      })
    })

    describe('hardcoded-oauth-credential', () => {
      it('flags a 20 to 40 character hex value in devClientId*', () => {
        assert.deepStrictEqual(
          ruleIds('a.ts', "const devClientId = '0123456789abcdef0123'"),
          ['hardcoded-oauth-credential']
        )
      })

      it('flags an Ov23li-style value', () => {
        assert.deepStrictEqual(
          ruleIds('a.ts', `const devClientIdGitHub = '${fakeNewStyleId}'`),
          ['hardcoded-oauth-credential']
        )
      })

      it('flags other opaque tokens, such as the other providers use', () => {
        for (const value of [
          'FakeFakeFake123456',
          '00000000-0000-4000-8000-000000000000',
          'gto_abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnop',
          'gloas-' + 'a'.repeat(64),
        ]) {
          assert.deepStrictEqual(
            ruleIds('a.ts', `const devClientSecretCodeberg = '${value}'`),
            ['hardcoded-oauth-credential'],
            value
          )
        }
      })

      it('flags typed declarations and object properties', () => {
        for (const code of [
          `const devClientId: string = '${fakeNewStyleId}'`,
          `const config = { devClientSecret: '${fakeHexSecret}' }`,
          `let devClientIdX = \`${fakeNewStyleId}\``,
        ]) {
          assert.deepStrictEqual(
            ruleIds('a.ts', code),
            ['hardcoded-oauth-credential'],
            code
          )
        }
      })

      it('reports the identifier line when prettier wraps the literal', () => {
        const hits = scan(
          'app/app-info.ts',
          [
            "import x from 'y'",
            'const devClientSecretGitLab =',
            `  'gloas-${'f'.repeat(64)}'`,
          ].join('\n')
        )

        assert.deepStrictEqual(hits, [
          {
            rule: 'hardcoded-oauth-credential',
            path: 'app/app-info.ts',
            line: 2,
          },
        ])
      })

      it('ignores empty values and values read from the environment', () => {
        assert.deepStrictEqual(
          scan(
            'a.ts',
            [
              "const devClientId = ''",
              'const devClientSecret = process.env.DESKTOP_OAUTH_CLIENT_SECRET',
              "const clientName = 'not-a-credential-name-at-all'",
            ].join('\n')
          ),
          []
        )
      })
    })

    describe('allowlist patterns', () => {
      const rule: IPreflightRule = {
        id: 'needle',
        pattern: /NEEDLE/,
        description: 'test rule',
      }
      const files = [
        'a/b/c.ts',
        'a/x.ts',
        'ab.ts',
        'top.ts',
        'topfoo.ts',
        'top/nested.ts',
      ].map(path => ({ path, content: 'NEEDLE' }))

      function reported(allowlist: ReadonlyArray<string>) {
        return findForbiddenStrings(files, [rule], allowlist).map(h => h.path)
      }

      it('supports dir/**', () => {
        assert.deepStrictEqual(reported(['a/**']), [
          'ab.ts',
          'top.ts',
          'top/nested.ts',
          'topfoo.ts',
        ])
      })

      it('supports prefix* without crossing directories', () => {
        assert.deepStrictEqual(reported(['top*']), [
          'a/b/c.ts',
          'a/x.ts',
          'ab.ts',
          'top/nested.ts',
        ])
      })

      it('supports exact paths', () => {
        assert.deepStrictEqual(reported(['a/x.ts']), [
          'a/b/c.ts',
          'ab.ts',
          'top.ts',
          'top/nested.ts',
          'topfoo.ts',
        ])
      })

      it('does not treat regular expression characters as special', () => {
        assert.deepStrictEqual(reported(['a.x.ts', '(a|t)op.ts']).length, 6)
      })
    })

    describe('rule handling', () => {
      it('accepts rules whose pattern is not global', () => {
        const rule: IPreflightRule = {
          id: 'needle',
          pattern: /NEEDLE/,
          description: 'test rule',
        }
        const hits = findForbiddenStrings(
          [{ path: 'a.ts', content: 'NEEDLE\nNEEDLE' }],
          [rule],
          []
        )
        assert.deepStrictEqual(
          hits.map(h => h.line),
          [1, 2]
        )
      })

      it('reports a rule once per line and sorts by path then line', () => {
        const hits = findForbiddenStrings(
          [
            { path: 'b.ts', content: 'x-github-client x-github-client' },
            { path: 'a.ts', content: 'ok\nx-github-client\ngithub-mac' },
          ],
          defaultRules,
          []
        )

        assert.deepStrictEqual(
          hits.map(h => `${h.path}:${h.line} ${h.rule}`),
          [
            'a.ts:2 legacy-url-scheme',
            'a.ts:3 legacy-url-scheme',
            'b.ts:1 legacy-url-scheme',
          ]
        )
      })

      it('does not mutate the rules it was given', () => {
        const pattern = /NEEDLE/
        const rule: IPreflightRule = { id: 'n', pattern, description: 'd' }
        findForbiddenStrings([{ path: 'a.ts', content: 'NEEDLE' }], [rule], [])
        assert.equal(pattern.flags, '')
        assert.equal(pattern.lastIndex, 0)
      })
    })
  })

  describe('shipped configuration', () => {
    it('has exactly the agreed allowlist entries', () => {
      assert.deepStrictEqual(
        [...defaultAllowlist].sort(),
        [
          'LICENSE*',
          'NOTICE.md',
          'README.md',
          'app/test/unit/pro-max/**',
          'docs/**',
          'script/pro-max/fixtures/**',
          'script/pro-max/preflight-allowlist.json',
          'script/pro-max/preflight-rules.ts',
        ].sort()
      )
    })

    it('has unique, kebab-case rule ids with descriptions', () => {
      const ids = defaultRules.map(r => r.id)
      assert.equal(new Set(ids).size, ids.length)
      for (const rule of defaultRules) {
        assert.match(rule.id, /^[a-z]+(-[a-z]+)*$/)
        assert.ok(rule.description.length > 0)
      }
    })
  })
})
