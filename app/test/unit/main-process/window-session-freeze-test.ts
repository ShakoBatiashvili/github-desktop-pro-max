/* eslint-disable no-sync */

import { afterEach, describe, it } from 'node:test'
import assert from 'node:assert'
import * as Fs from 'fs'
import * as Path from 'path'
import {
  freezeWindowSession,
  isWindowSessionFrozen,
  unfreezeWindowSession,
} from '../../../src/main-process/window-session-freeze'

describe('window-session-freeze', () => {
  afterEach(() => unfreezeWindowSession())

  it('is not frozen by default', () => {
    assert.strictEqual(isWindowSessionFrozen(), false)
  })

  it('freezes', () => {
    freezeWindowSession()
    assert.strictEqual(isWindowSessionFrozen(), true)

    freezeWindowSession()
    assert.strictEqual(isWindowSessionFrozen(), true)
  })

  it('unfreezes', () => {
    freezeWindowSession()
    unfreezeWindowSession()
    assert.strictEqual(isWindowSessionFrozen(), false)
  })

  // The import's relaunch needs Electron, so this only reads the source: every
  // app.relaunch(...) and app.exit(...) in it comes right after
  // freezeWindowSession() (an exit may follow its relaunch), so that the
  // windows closing with app.exit() stay in the session.
  it('is frozen before every relaunch and exit of the repository import', () => {
    const glue = Fs.readFileSync(
      Path.join(
        __dirname,
        '..',
        '..',
        '..',
        'src',
        'main-process',
        'profile-import-glue.ts'
      ),
      'utf8'
    )

    const calls = [...glue.matchAll(/app\.(?:relaunch|exit)\(/g)]
    assert.ok(
      calls.some(c => c[0] === 'app.relaunch('),
      'the import no longer relaunches'
    )

    for (const call of calls) {
      // What runs just before the call, an app.relaunch(...) excepted.
      const before = glue
        .slice(0, call.index)
        .replace(/(?:app\.relaunch\([^)]*\)\s*)+$/, '')
        .trimEnd()
      const line = glue.slice(0, call.index).split('\n').length
      assert.ok(
        before.endsWith('freezeWindowSession()'),
        `line ${line}: ${call[0]} without freezeWindowSession() before it`
      )
    }
  })
})
