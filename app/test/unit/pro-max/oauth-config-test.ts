import assert from 'node:assert'
import { describe, it, TestContext } from 'node:test'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getOAuthReplacements, loadOAuthEnv } from '../../../oauth-env'
import { getUserAgent } from '../../../src/lib/http'
import { shouldRequestShortLivedTokens } from '../../../src/lib/short-lived-token-rollout'
import { getVersion } from '../../../src/ui/lib/app-proxy'

// Every value below is a fabricated placeholder, never a real credential.
const dummyId = 'test-client-id'
const dummySecret = 'test-client-secret'

/** A temporary repository root, optionally holding a `.env.local`. */
function createRoot(t: TestContext, envLocal?: string) {
  const root = mkdtempSync(join(tmpdir(), 'pro-max-oauth-env-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  if (envLocal !== undefined) {
    writeFileSync(join(root, '.env.local'), envLocal)
  }
  return root
}

const githubReplacementKeys = ['__OAUTH_CLIENT_ID__', '__OAUTH_SECRET__']
const thirdPartyReplacementKeys = [
  '__OAUTH_CLIENT_ID_BITBUCKET__',
  '__OAUTH_SECRET_BITBUCKET__',
  '__OAUTH_CLIENT_ID_GITLAB__',
  '__OAUTH_SECRET_GITLAB__',
  '__OAUTH_CLIENT_ID_CODEBERG__',
  '__OAUTH_SECRET_CODEBERG__',
  '__OAUTH_CLIENT_ID_GITEA__',
  '__OAUTH_SECRET_GITEA__',
]

describe('loadOAuthEnv', () => {
  it('loads client id and secret from .env.local', t => {
    const root = createRoot(
      t,
      `DESKTOP_OAUTH_CLIENT_ID=${dummyId}\nDESKTOP_OAUTH_CLIENT_SECRET=${dummySecret}\n`
    )
    assert.deepStrictEqual(loadOAuthEnv(root, {}), {
      clientId: dummyId,
      clientSecret: dummySecret,
    })
  })

  it('returns empty strings when .env.local is missing', t => {
    assert.deepStrictEqual(loadOAuthEnv(createRoot(t), {}), {
      clientId: '',
      clientSecret: '',
    })
  })

  it('never falls back to a hardcoded id', t => {
    for (const root of [
      createRoot(t),
      createRoot(t, ''),
      createRoot(t, 'UNRELATED=value\n'),
    ]) {
      const { clientId, clientSecret } = loadOAuthEnv(root, {})
      assert.strictEqual(clientId, '')
      assert.strictEqual(clientSecret, '')
    }
  })

  it('returns empty strings for a file with blank values', t => {
    const root = createRoot(
      t,
      'DESKTOP_OAUTH_CLIENT_ID=\nDESKTOP_OAUTH_CLIENT_SECRET=\n'
    )
    assert.deepStrictEqual(loadOAuthEnv(root, {}), {
      clientId: '',
      clientSecret: '',
    })
  })

  it('handles quotes, comments and unrelated keys like a dotenv file', t => {
    const root = createRoot(
      t,
      [
        '# a comment',
        'OTHER=ignored',
        `DESKTOP_OAUTH_CLIENT_ID="${dummyId}"`,
        `DESKTOP_OAUTH_CLIENT_SECRET='${dummySecret}'`,
      ].join('\n')
    )
    assert.deepStrictEqual(loadOAuthEnv(root, {}), {
      clientId: dummyId,
      clientSecret: dummySecret,
    })
  })

  it('does not override values already set in the environment, like process.loadEnvFile', t => {
    const root = createRoot(
      t,
      `DESKTOP_OAUTH_CLIENT_ID=${dummyId}\nDESKTOP_OAUTH_CLIENT_SECRET=${dummySecret}\n`
    )
    assert.deepStrictEqual(
      loadOAuthEnv(root, { DESKTOP_OAUTH_CLIENT_ID: 'env-client-id' }),
      { clientId: 'env-client-id', clientSecret: dummySecret }
    )
    // An existing but empty variable still counts as set.
    assert.deepStrictEqual(
      loadOAuthEnv(root, { DESKTOP_OAUTH_CLIENT_SECRET: '' }),
      { clientId: dummyId, clientSecret: '' }
    )
  })

  it('reads the environment when there is no .env.local', t => {
    assert.deepStrictEqual(
      loadOAuthEnv(createRoot(t), {
        DESKTOP_OAUTH_CLIENT_ID: 'env-client-id',
        DESKTOP_OAUTH_CLIENT_SECRET: 'env-client-secret',
      }),
      { clientId: 'env-client-id', clientSecret: 'env-client-secret' }
    )
  })

  it('does not modify the environment it is given', t => {
    const root = createRoot(t, `DESKTOP_OAUTH_CLIENT_ID=${dummyId}\n`)
    const env: NodeJS.ProcessEnv = { OTHER: 'value' }
    loadOAuthEnv(root, env)
    assert.deepStrictEqual(env, { OTHER: 'value' })
  })

  it('only ignores a missing .env.local, not other read errors', t => {
    const root = createRoot(t)
    // Reading a directory fails with EISDIR rather than ENOENT.
    mkdirSync(join(root, '.env.local'))
    assert.throws(() => loadOAuthEnv(root, {}), { code: 'EISDIR' })
  })
})

describe('getOAuthReplacements', () => {
  it('defines every OAuth constant as an empty string when nothing is configured', t => {
    const replacements = getOAuthReplacements(createRoot(t), {})
    assert.deepStrictEqual(
      Object.keys(replacements).sort(),
      [...githubReplacementKeys, ...thirdPartyReplacementKeys].sort()
    )
    for (const value of Object.values(replacements)) {
      assert.strictEqual(value, '""')
    }
  })

  it('embeds the GitHub credentials from .env.local as JSON strings', t => {
    const root = createRoot(
      t,
      `DESKTOP_OAUTH_CLIENT_ID=${dummyId}\nDESKTOP_OAUTH_CLIENT_SECRET=${dummySecret}\n`
    )
    const replacements = getOAuthReplacements(root, {})
    assert.strictEqual(
      replacements.__OAUTH_CLIENT_ID__,
      JSON.stringify(dummyId)
    )
    assert.strictEqual(
      replacements.__OAUTH_SECRET__,
      JSON.stringify(dummySecret)
    )
    for (const key of thirdPartyReplacementKeys) {
      assert.strictEqual(replacements[key], '""')
    }
  })

  it('leaves third-party providers empty unless explicitly configured', t => {
    const root = createRoot(
      t,
      `DESKTOP_OAUTH_CLIENT_ID=${dummyId}\nDESKTOP_OAUTH_CLIENT_SECRET=${dummySecret}\n`
    )
    const replacements = getOAuthReplacements(root, {
      DESKTOP_OAUTH_CLIENT_ID_GITLAB: 'gitlab-test-id',
      DESKTOP_OAUTH_CLIENT_SECRET_GITLAB: 'gitlab-test-secret',
    })
    assert.strictEqual(
      replacements.__OAUTH_CLIENT_ID_GITLAB__,
      JSON.stringify('gitlab-test-id')
    )
    assert.strictEqual(
      replacements.__OAUTH_SECRET_GITLAB__,
      JSON.stringify('gitlab-test-secret')
    )
    for (const key of thirdPartyReplacementKeys.filter(
      k => !k.endsWith('_GITLAB__')
    )) {
      assert.strictEqual(replacements[key], '""')
    }
  })
})

describe('app-info.ts', () => {
  const source = readFileSync(join(__dirname, '../../../app-info.ts'), 'utf8')

  it('has no hardcoded OAuth client ids or secrets', () => {
    // assert.ok with a fixed message, so a failure never echoes the source.
    const forbidden: ReadonlyArray<[string, RegExp]> = [
      ['a devClientId/devClientSecret constant', /devClient(Id|Secret)/],
      ['a 20+ character hex value', /[0-9a-f]{20,}/i],
      ['a UUID', /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i],
      ['a provider secret prefix', /gloas-|gto_/],
    ]
    for (const [description, pattern] of forbidden) {
      assert.ok(!pattern.test(source), `app-info.ts contains ${description}`)
    }
  })

  it('wires the OAuth replacements through oauth-env', () => {
    assert.match(source, /getOAuthReplacements\(/)
  })
})

describe('long-lived tokens', () => {
  const endpoints = [
    'https://api.github.com',
    'https://api.customer.ghe.com',
    'https://enterprise.example.com/api/v3',
  ]

  it('shouldRequestShortLivedTokens resolves false and calls no fetch', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      throw new Error('Unexpected network request')
    })
    for (const endpoint of endpoints) {
      assert.strictEqual(await shouldRequestShortLivedTokens(endpoint), false)
    }
    assert.strictEqual(fetch.mock.callCount(), 0)
  })
})

describe('user agent', () => {
  it('identifies as GitHub Desktop Pro Max, not GitHub Desktop', () => {
    const platform = __DARWIN__ ? 'Macintosh' : 'Windows'
    const userAgent = getUserAgent()
    assert.strictEqual(
      userAgent,
      `GitHubDesktopProMax/${getVersion()} (${platform})`
    )
    assert.doesNotMatch(userAgent, /GitHubDesktop\//)
  })
})
