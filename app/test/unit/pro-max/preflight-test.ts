import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  blankComments,
  defaultRules,
  findForbiddenPaths,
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

    describe('Desktop Plus names wrapped across lines or spaced out', () => {
      const wrapped: ReadonlyArray<[string, string]> = [
        ['two spaces', 'Desktop  Plus'],
        ['a tab', 'Desktop\tPlus'],
        ['a CRLF line break', 'Desktop\r\nPlus'],
        ['an indented line break', 'Desktop\n    Plus'],
        ['a blank line', 'Desktop\n\nPlus'],
        ['a wrapped block comment', 'Desktop\n * Plus'],
        ['a wrapped line comment', 'Desktop\n// Plus'],
        ['a wrapped hash comment', 'Desktop\n  # Plus'],
        ['a spaced hyphen', 'Desktop - Plus'],
        ['a hyphen and a line break', 'desktop-\n  plus'],
        ['mixed case', 'GitHub DESKTOP\n   pLuS'],
      ]

      for (const [what, spelling] of wrapped) {
        it(`flags a name separated by ${what}`, () => {
          assert.ok(
            ruleIds('app/src/x.ts', `// ${spelling}`).includes('plus-name'),
            JSON.stringify(spelling)
          )
        })
      }

      it('reports the first line of a wrapped name, once', () => {
        const content = [
          'const a = 1',
          '// the Desktop',
          '//   Plus fork',
          '',
        ].join('\n')
        assert.deepStrictEqual(scan('app/src/x.ts', content), [
          { rule: 'plus-name', path: 'app/src/x.ts', line: 2 },
        ])
      })

      it('reports the first line of a wrapped name in a CRLF file', () => {
        const content = 'one\r\ntwo Desktop\r\n  Plus\r\nfour\r\n'
        assert.deepStrictEqual(scan('app/src/x.ts', content), [
          { rule: 'plus-name', path: 'app/src/x.ts', line: 2 },
        ])
      })

      it('flags the author name wrapped across lines', () => {
        for (const spelling of [
          'Pol\n  Rivero',
          'pol\n * rivero',
          'Pol  Rivero',
        ]) {
          assert.deepStrictEqual(
            ruleIds('app/src/x.ts', `// by ${spelling}`),
            ['plus-author'],
            JSON.stringify(spelling)
          )
        }
      })

      it('does not flag unrelated words that sit on neighbouring lines', () => {
        const clean = [
          'the desktop,',
          'plus a laptop',
          "'desktop'",
          "'plus'",
          'desktop* plus',
          'Pol,',
          'Rivero',
        ].join('\n')

        assert.deepStrictEqual(scan('app/src/clean.ts', clean), [])
      })
    })

    describe('legacy-keychain-name', () => {
      const sshStorage = 'app/src/lib/ssh/ssh-credential-storage.ts'

      const flagged: ReadonlyArray<string> = [
        "const key = 'GitHub Desktop - SSH key passphrases'",
        'const key = "GitHub Desktop - SSH key passphrases"',
        'const key = `GitHub Desktop - SSH key passphrases`',
        'const key = `GitHub Desktop - ${endpoint} - ${login}`',
        "const key = 'GitHub Desktop Dev - Copilot BYOK provider'",
        "const appName = __DEV__ ? 'GitHub Desktop Dev' : 'GitHub Desktop'",
        'const appName = __DEV__ ? "GitHub Desktop Dev" : "GitHub Desktop"',
        "const service = 'GitHub Desktop Dev'",
        "keytar.getPassword('GitHub Desktop', login)",
        "keytar.setPassword('GitHub Desktop', login, value)",
        'keytar.deletePassword("GitHub Desktop", login)',
        'keytar.findPassword(`GitHub Desktop`)',
        "keytar.findCredentials('GitHub Desktop')",
        "getPassword(\n  'GitHub Desktop',\n  login\n)",
        "const appName = 'GitHub Desktop'",
        "const keychainName: string = 'GitHub Desktop'",
        "const config = { service: 'GitHub Desktop' }",
        "const url = 'https://example.com'; const app = 'GitHub Desktop Dev'",
        // The bare name in any position, not only where a keychain call is.
        "storeSecret('GitHub Desktop', login, token)",
        "const SERVICE = 'GitHub Desktop'",
        "const SERVICE_NAME = 'GitHub Desktop'",
        "const KEYCHAIN_SERVICE = 'GitHub Desktop'",
        "const APP_NAME = 'GitHub Desktop'",
        "const prefix = 'GitHub Desktop'",
        "const NAME = 'GitHub Desktop'",
        "const label = 'GitHub Desktop'",
        'const label = "GitHub Desktop"',
        'const label = `GitHub Desktop`',
        "const names = ['GitHub Desktop', 'other']",
        "return 'GitHub Desktop'",
        "export default 'GitHub Desktop'",
        "const SourceAppProcessName = 'GitHub Desktop'",
        "const SourceAppDirectoryName = 'GitHub Desktop'",
        // Constants named like a service, a prefix or a name, with a value
        // that merely starts with the name of the real app.
        "const SERVICE = 'GitHub Desktop SSH'",
        "const KEYCHAIN_SERVICE_NAME = 'GitHub Desktop-credentials'",
        "const keyringPrefix = 'GitHub Desktop: '",
        "const config = { NAME: 'GitHub Desktop token' }",
        "let appName: string = 'GitHub Desktop (dev)'",
      ]

      for (const code of flagged) {
        it(`flags ${JSON.stringify(code)}`, () => {
          assert.deepStrictEqual(
            ruleIds(sshStorage, code),
            ['legacy-keychain-name'],
            code
          )
        })
      }

      it('reports the line of the literal', () => {
        const hits = scan(
          sshStorage,
          [
            "import { x } from 'y'",
            '',
            'const appName =',
            "  __DEV__ ? 'GitHub Desktop Dev' : 'GitHub Desktop'",
          ].join('\n')
        )

        assert.deepStrictEqual(hits, [
          { rule: 'legacy-keychain-name', path: sshStorage, line: 4 },
        ])
      })

      // The comment that keychain.ts really has, copied verbatim.
      const keychainComment = [
        '/**',
        ' * Names under which GitHub Desktop Pro Max stores secrets in the OS keychain.',
        ' *',
        ' * They are deliberately different from the service names of GitHub Desktop',
        ' * (`GitHub Desktop`, `GitHub Desktop Dev`) and of the fork this app grew from,',
        ' * so that the apps can share a machine without one reading, overwriting or',
        " * deleting the other's saved sign-ins, SSH passphrases or API keys. Every",
        ' * keychain service name in the app must start with {@link getKeychainAppName}.',
        ' */',
        "export const KeychainServicePrefix = 'GitHub Desktop Pro Max'",
      ].join('\n')

      const notFlagged: ReadonlyArray<[string, string]> = [
        ['the comment in lib/pro-max/keychain.ts', keychainComment],
        [
          'a name that starts like the real app but is ours',
          "const SERVICE = 'GitHub Desktop Pro Max'",
        ],
        [
          'a variable named like a service with our prefix',
          "const SERVICE_NAME = 'GitHub Desktop Pro Max Dev'",
        ],
        [
          'a message that mentions the real app',
          "const NAME = 'The Desktop app'",
        ],
        ['a user-facing message', "message: 'GitHub Desktop is running.',"],
        ['JSX text', '<p>GitHub Desktop will plan your changes</p>'],
        ['a line comment', "// the old name was 'GitHub Desktop Dev'"],
        ['a trailing comment', "const a = 1 // 'GitHub Desktop Dev'"],
        [
          'a block comment',
          "/* keytar.getPassword('GitHub Desktop', x)\n * 'GitHub Desktop - y' */",
        ],
        [
          'a quoted name in a comment',
          '// "GitHub Desktop - SSH key passphrases"',
        ],
        ['the Pro Max prefix', "const k = 'GitHub Desktop Pro Max - SSH'"],
        ['the Pro Max dev prefix', "const k = 'GitHub Desktop Pro Max Dev'"],
        [
          'keys built from the prefix function',
          'return `${getKeychainAppName()} - ${endpoint} - ${login}`',
        ],
        [
          'a Pro Max service passed to the keychain',
          "keytar.getPassword('GitHub Desktop Pro Max', login)",
        ],
      ]

      for (const [what, code] of notFlagged) {
        it(`does not flag ${what}`, () => {
          assert.deepStrictEqual(ruleIds(sshStorage, code), [], code)
        })
      }

      describe("the importer's constants", () => {
        const importer = 'app/src/main-process/profile-import.ts'
        // Copied verbatim from profile-import.ts, the only bare literals of
        // the real app's name that app/src is allowed to have.
        const declarations = [
          "const SourceAppProcessName = 'GitHub Desktop'",
          "const SourceAppDirectoryName = 'GitHub Desktop'",
        ]

        it('are not flagged in profile-import.ts', () => {
          for (const declaration of declarations) {
            assert.deepStrictEqual(ruleIds(importer, declaration), [])
          }
          assert.deepStrictEqual(
            ruleIds(importer, declarations.join('\n\n')),
            []
          )
        })

        it('are flagged in any other file, so the exception cannot be borrowed', () => {
          for (const declaration of declarations) {
            for (const path of [
              sshStorage,
              'app/src/main-process/profile-import-glue.ts',
              'app/src/main-process/main.ts',
              'app/src/lib/profile-import.ts',
            ]) {
              assert.deepStrictEqual(
                ruleIds(path, declaration),
                ['legacy-keychain-name'],
                `${path}: ${declaration}`
              )
            }
          }
        })

        it('are not an exception for other bare literals in profile-import.ts', () => {
          const hits = scan(
            importer,
            [
              declarations[0],
              "const SERVICE = 'GitHub Desktop'",
              declarations[1],
              "keytar.getPassword('GitHub Desktop', login)",
            ].join('\n')
          )

          assert.deepStrictEqual(
            hits.map(h => h.line),
            [2, 4]
          )
        })

        it('are only exempt when declared as the constants are, not renamed', () => {
          assert.deepStrictEqual(
            ruleIds(importer, "const SourceAppName = 'GitHub Desktop'"),
            ['legacy-keychain-name']
          )
          assert.deepStrictEqual(
            ruleIds(importer, "let SourceAppProcessName = 'GitHub Desktop'"),
            ['legacy-keychain-name']
          )
        })

        it('do not make the file exempt from the other shapes', () => {
          assert.deepStrictEqual(
            ruleIds(importer, "const k = 'GitHub Desktop Dev'"),
            ['legacy-keychain-name']
          )
        })
      })

      it('only applies below app/src', () => {
        const code =
          "const appName = __DEV__ ? 'GitHub Desktop Dev' : 'GitHub Desktop'"

        for (const path of [
          'script/build.ts',
          'app/test/e2e/e2e-fixtures.ts',
          'app/test/helpers/keychain.ts',
          'app/package.json',
          'docs/technical/keychain.md',
        ]) {
          assert.deepStrictEqual(ruleIds(path, code), [], path)
        }
        assert.deepStrictEqual(ruleIds('app/src/main.ts', code), [
          'legacy-keychain-name',
        ])
      })

      it('does not apply to the allowlisted unit tests of the app', () => {
        assert.deepStrictEqual(
          ruleIds(
            'app/test/unit/pro-max/keychain-test.ts',
            "assert.notEqual(name, 'GitHub Desktop Dev')"
          ),
          []
        )
      })
    })

    describe('blankComments', () => {
      it('blanks line and block comments, keeping offsets and line breaks', () => {
        const code = [
          'const a = 1 // one',
          '/* two',
          '   three */ const b = 2',
          '/** four */',
          'const c = 3',
        ].join('\n')

        const blanked = blankComments(code)

        assert.equal(blanked.length, code.length)
        assert.equal(blanked.split('\n').length, code.split('\n').length)
        assert.equal(
          blanked.replace(/[ \t]+$/gm, ''),
          [
            'const a = 1',
            '',
            '            const b = 2',
            '',
            'const c = 3',
          ].join('\n')
        )
      })

      it('keeps comment markers that are inside string literals', () => {
        const code = [
          "const url = 'https://example.com/*not-a-comment*/'",
          'const q = "a // b"',
          'const t = `c /* d */ ${e} // f`',
          "const escaped = 'it\\'s // still a string'",
        ].join('\n')

        assert.equal(blankComments(code), code)
      })

      it('blanks comments inside template expressions but not the template text', () => {
        const code = 'const t = `x // y ${ /* z */ a } // w`'
        const blanked = blankComments(code)

        assert.ok(blanked.includes('x // y'))
        assert.ok(blanked.includes('// w'))
        assert.ok(!blanked.includes('z'))
      })

      it('handles nested braces and nested templates in a template expression', () => {
        const code = 'const t = `${ { a: `b // c` }.a } d` // e'
        const blanked = blankComments(code)

        assert.ok(blanked.includes('b // c'))
        assert.ok(!blanked.includes('// e'))
      })

      it('does not let a stray quote in text leak past the end of the line', () => {
        const code = ["<p>Don't do it</p>", '// GitHub Desktop Dev'].join('\n')

        assert.ok(!blankComments(code).includes('GitHub'))
      })

      it('leaves an unterminated comment blank to the end of the file', () => {
        assert.equal(blankComments('a /* b').trim(), 'a')
      })
    })

    describe('findForbiddenPaths', () => {
      it('applies the name rules to file and directory names', () => {
        const hits = findForbiddenPaths(
          [
            'app/src/ok.ts',
            'script/desktop-plus-cli.sh',
            'app/src/ui/desktop-plus-logo.ts',
            'app/static/Desktop Plus/icon.png',
            'app/src/pol-rivero/notes.txt',
            'app/src/x-github-client/handler.ts',
            'app/src/github-mac.ts',
            'app/static/central.github.com.json',
            'app/src/desktop-plus.org.ts',
            'app/src/com.github.GitHubClient.plist',
          ],
          defaultRules
        )

        assert.deepStrictEqual(
          hits.map(h => `${h.path} ${h.rule}`),
          [
            'app/src/com.github.GitHubClient.plist legacy-bundle-id',
            'app/src/desktop-plus.org.ts plus-domain',
            'app/src/desktop-plus.org.ts plus-name',
            'app/src/github-mac.ts legacy-url-scheme',
            'app/src/pol-rivero/notes.txt plus-author',
            'app/src/ui/desktop-plus-logo.ts plus-name',
            'app/src/x-github-client/handler.ts legacy-url-scheme',
            'app/static/Desktop Plus/icon.png plus-name',
            'app/static/central.github.com.json central-github',
            'script/desktop-plus-cli.sh plus-name',
          ]
        )
      })

      it('reports a rule once per path even if it matches twice', () => {
        const hits = findForbiddenPaths(
          ['desktop-plus/desktop-plus-logo.ts'],
          defaultRules
        )
        assert.deepStrictEqual(hits, [
          { rule: 'plus-name', path: 'desktop-plus/desktop-plus-logo.ts' },
        ])
      })

      it('matches in any case and with any separator', () => {
        for (const path of [
          'a/DesktopPlus.ts',
          'a/DESKTOP_PLUS.ts',
          'a/Desktop  Plus/b.ts',
          'Desktop Plus.md',
        ]) {
          assert.deepStrictEqual(
            findForbiddenPaths([path], defaultRules).map(h => h.rule),
            ['plus-name'],
            path
          )
        }
      })

      it('does not apply to paths that only look similar', () => {
        assert.deepStrictEqual(
          findForbiddenPaths(
            [
              'app/src/lib/pro-max/keychain.ts',
              'app/static/logos/prod/icon-512.png',
              'script/pro-max/run-isolated.sh',
              'script/pro-max/verify-coexistence.sh',
              'app/src/desktop-pro-max-client.ts',
              'docs/pro-max/PLAN.md',
            ],
            defaultRules
          ),
          []
        )
      })

      it('does not apply the content-only rules to paths', () => {
        assert.deepStrictEqual(
          findForbiddenPaths(
            [
              "app/src/'GitHub Desktop Dev'.ts",
              'app/src/x-scheme-handler/some-other-scheme',
              "app/src/devClientId = 'abcdefghijkl'.ts",
            ],
            defaultRules
          ).map(h => h.rule),
          []
        )
      })

      it('accepts every path of the import fixture profile', () => {
        assert.deepStrictEqual(
          findForbiddenPaths(
            [
              'script/pro-max/fixtures/github-desktop-profile/.guid',
              'script/pro-max/fixtures/github-desktop-profile/Cookies',
              'script/pro-max/fixtures/github-desktop-profile/IndexedDB/file__0.indexeddb.leveldb/CURRENT',
              'script/pro-max/fixtures/github-desktop-profile/IndexedDB/file__0.indexeddb.leveldb/000001.log',
              'script/pro-max/fixtures/github-desktop-profile/Local Storage/leveldb/CURRENT',
            ],
            defaultRules
          ),
          []
        )
      })

      it('returns nothing for an empty list', () => {
        assert.deepStrictEqual(findForbiddenPaths([], defaultRules), [])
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
