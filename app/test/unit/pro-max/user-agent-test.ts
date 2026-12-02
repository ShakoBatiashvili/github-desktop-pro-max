/* eslint-disable no-sync */

import { describe, it } from 'node:test'
import assert from 'node:assert'
import * as Fs from 'fs'
import * as Path from 'path'
import {
  ProductToken,
  withProductToken,
} from '../../../src/lib/pro-max/user-agent'

// Electron's default user agent carries the app name (spaces removed) and
// version before `Chrome/`. The first isolated launch (unpackaged, so the app
// name was `Electron`) showed no app token at all, and a development build
// would send `GitHubDesktopProMax-dev`. main.ts therefore sets the token.

const chromeAndElectron = 'Chrome/152.0.7977.169 Electron/44.11.2 Safari/537.36'
const prefix =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)'
const expected = `${prefix} GitHubDesktopProMax/3.7.1 ${chromeAndElectron}`

describe('withProductToken', () => {
  it('names the product token GitHubDesktopProMax', () => {
    assert.strictEqual(ProductToken, 'GitHubDesktopProMax')
  })

  it('adds the token to the default user agent of an unpackaged launch', () => {
    // Seen in the first isolated launch.
    const unpackaged = `${prefix} ${chromeAndElectron}`
    assert.strictEqual(withProductToken(unpackaged, '3.7.1'), expected)
  })

  it('keeps the token of a packaged production build as it is', () => {
    assert.strictEqual(withProductToken(expected, '3.7.1'), expected)
  })

  it('replaces the development build token', () => {
    const dev = `${prefix} GitHubDesktopProMax-dev/3.7.1 ${chromeAndElectron}`
    assert.strictEqual(withProductToken(dev, '3.7.1'), expected)
  })

  it("replaces another app's token, so it can never name GitHub Desktop", () => {
    const legacy = `${prefix} GitHubDesktop/3.4.0 ${chromeAndElectron}`
    const result = withProductToken(legacy, '3.7.1')

    assert.strictEqual(result, expected)
    assert.ok(!result.includes('GitHubDesktop/'), result)
  })

  it('is idempotent', () => {
    const once = withProductToken(`${prefix} ${chromeAndElectron}`, '3.7.1')
    assert.strictEqual(withProductToken(once, '3.7.1'), once)
  })

  it('appends the token to a user agent without a Chrome token', () => {
    assert.strictEqual(
      withProductToken('Something/1.0', '3.7.1'),
      'Something/1.0 GitHubDesktopProMax/3.7.1'
    )
  })

  it('is what main.ts sets as the fallback user agent, with the build version', () => {
    const main = Fs.readFileSync(
      Path.join(__dirname, '..', '..', '..', 'src', 'main-process', 'main.ts'),
      'utf8'
    )
    assert.match(
      main,
      /app\.userAgentFallback = withProductToken\(\s*app\.userAgentFallback,\s*__APP_VERSION__\s*\)/
    )
  })
})
