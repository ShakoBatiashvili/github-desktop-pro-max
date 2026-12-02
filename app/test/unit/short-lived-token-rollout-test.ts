import assert from 'node:assert'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { enableShortLivedTokens } from '../../src/lib/feature-flag'
import { shouldRequestShortLivedTokens } from '../../src/lib/short-lived-token-rollout'

const endpoints = [
  'https://api.github.com',
  'https://api.customer.ghe.com',
  'https://enterprise.example.com/api/v3',
]

// GitHub Desktop Pro Max always requests long-lived tokens: its OAuth App has
// "Expire user access tokens" turned off, so no build opts in and nothing asks
// a rollout service for a decision.
describe('short-lived token rollout', () => {
  const development = __DEV__
  const channel = __RELEASE_CHANNEL__
  const preview = process.env.GITHUB_DESKTOP_PREVIEW_FEATURES

  beforeEach(() => {
    delete process.env.GITHUB_DESKTOP_PREVIEW_FEATURES
  })

  afterEach(() => {
    Object.assign(globalThis, {
      __DEV__: development,
      __RELEASE_CHANNEL__: channel,
    })
    if (preview === undefined) {
      delete process.env.GITHUB_DESKTOP_PREVIEW_FEATURES
    } else {
      process.env.GITHUB_DESKTOP_PREVIEW_FEATURES = preview
    }
  })

  for (const build of ['production', 'beta', 'development', 'preview']) {
    it(`never opts the ${build} build in, for any endpoint, and makes no request`, async t => {
      Object.assign(globalThis, {
        __DEV__: build === 'development',
        __RELEASE_CHANNEL__: build === 'beta' ? 'beta' : 'production',
      })
      if (build === 'preview') {
        process.env.GITHUB_DESKTOP_PREVIEW_FEATURES = '1'
      }
      assert.strictEqual(enableShortLivedTokens(), false)
      const fetch = t.mock.method(globalThis, 'fetch', async () => {
        throw new Error('Unexpected request')
      })

      for (const endpoint of endpoints) {
        assert.strictEqual(await shouldRequestShortLivedTokens(endpoint), false)
      }
      assert.strictEqual(fetch.mock.callCount(), 0)
    })
  }
})
