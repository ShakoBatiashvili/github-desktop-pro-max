import { describe, it } from 'node:test'
import assert from 'node:assert'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  AllProtocols,
  AuthProtocol,
  ClientProtocol,
  shouldRegisterProtocols,
} from '../../../src/lib/pro-max/protocols'
import { parseAppURL } from '../../../src/lib/parse-app-url'

// GitHub Desktop's own URL schemes. Pro Max must never register, claim or
// accept them, or it would take over links meant for the original app. They
// are spelled out here (and only in this allowlisted directory) so that the
// tests can prove they are gone from the sources.
const originalAppSchemes = [
  'x-github-client',
  'github-mac',
  'github-windows',
  'x-github-desktop-auth',
  'x-github-desktop-dev-auth',
]

/** Reads a repository file; tests run with the repository root as cwd. */
const readSource = (path: string) => readFile(resolve(path), 'utf8')

/**
 * Extracts the string literals of the `schemes: [...]` array that
 * script/build.ts hands to electron-packager.
 */
function readBuildSchemes(buildScript: string) {
  const match = /\bschemes\s*:\s*\[([^\]]*)\]/.exec(buildScript)
  assert.ok(match, 'script/build.ts has no `schemes: [...]` array')
  return Array.from(match[1].matchAll(/(['"])(.*?)\1/g), m => m[2])
}

describe('pro-max protocols', () => {
  it('uses exactly the two Pro Max schemes', () => {
    assert.strictEqual(ClientProtocol, 'x-github-desktop-pro-max-client')
    assert.strictEqual(AuthProtocol, 'x-github-desktop-pro-max-auth')
    assert.strictEqual(AllProtocols.length, 2)
    assert.deepStrictEqual(AllProtocols, [ClientProtocol, AuthProtocol])
  })

  it('never lists a scheme belonging to GitHub Desktop', () => {
    for (const scheme of originalAppSchemes) {
      assert.ok(!AllProtocols.includes(scheme), scheme)
    }
  })

  describe('script/build.ts', () => {
    // script/build.ts cannot import app code, so it mirrors the literals.
    it('registers exactly the schemes of the shared module', async () => {
      const buildScript = await readSource('script/build.ts')
      assert.deepStrictEqual(readBuildSchemes(buildScript), [...AllProtocols])
    })

    it('does not mention any scheme of GitHub Desktop', async () => {
      const buildScript = await readSource('script/build.ts')
      for (const scheme of originalAppSchemes) {
        assert.ok(!buildScript.includes(scheme), scheme)
      }
    })
  })

  describe('main process', () => {
    it('a launch without --user-data-dir registers the URL schemes', () => {
      assert.equal(
        shouldRegisterProtocols({ hasUserDataDirSwitch: false }),
        true
      )
    })

    it('a launch with --user-data-dir does not register the URL schemes', () => {
      assert.equal(
        shouldRegisterProtocols({ hasUserDataDirSwitch: true }),
        false
      )
    })

    it('registers its schemes from the shared module', async () => {
      const main = await readSource('app/src/main-process/main.ts')
      assert.ok(
        /from '\.\.\/lib\/pro-max\/protocols'/.test(main),
        'main.ts does not import the shared protocols module'
      )
      assert.ok(
        /possibleProtocols = new Set<string>\(AllProtocols\)/.test(main),
        'possibleProtocols is not built from AllProtocols'
      )
    })

    it('does not mention any scheme of GitHub Desktop', async () => {
      const main = await readSource('app/src/main-process/main.ts')
      for (const scheme of originalAppSchemes) {
        assert.ok(!main.includes(scheme), scheme)
      }
    })

    it('never unregisters a scheme', async () => {
      const main = await readSource('app/src/main-process/main.ts')
      assert.ok(!main.includes('removeAsDefaultProtocolClient'))
    })
  })

  describe('parseAppURL', () => {
    it('accepts the client scheme', () => {
      const result = parseAppURL(
        `${ClientProtocol}://openRepo/https://github.com/desktop/desktop`
      )
      assert.strictEqual(result.name, 'open-repository-from-url')
    })

    it('accepts the OAuth callback on the auth scheme', () => {
      const result = parseAppURL(`${AuthProtocol}://oauth?code=abc&state=def`)
      assert.deepStrictEqual(result, {
        name: 'oauth',
        code: 'abc',
        state: 'def',
      })
    })

    for (const scheme of originalAppSchemes) {
      it(`ignores ${scheme}:// links`, () => {
        const openRepo = `${scheme}://openRepo/https://github.com/desktop/desktop`
        assert.deepStrictEqual(parseAppURL(openRepo), {
          name: 'unknown',
          url: openRepo,
        })

        const oauth = `${scheme}://oauth?code=abc&state=def`
        assert.deepStrictEqual(parseAppURL(oauth), {
          name: 'unknown',
          url: oauth,
        })
      })
    }

    it('ignores schemes that merely start like a Pro Max scheme', () => {
      const url = `${ClientProtocol}foo://openRepo/https://github.com/desktop/desktop`
      assert.deepStrictEqual(parseAppURL(url), { name: 'unknown', url })
    })

    it('ignores web links', () => {
      const url = 'https://oauth/?code=abc'
      assert.deepStrictEqual(parseAppURL(url), { name: 'unknown', url })
    })
  })
})
