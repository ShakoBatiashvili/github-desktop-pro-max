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
  // relaunch in it freezes the session first, so that the windows closing
  // with app.exit() stay in the session.
  it('is frozen before every relaunch of the repository import', () => {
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

    const relaunches = glue.match(/app\.relaunch\(\)/g) ?? []
    const frozenRelaunches =
      glue.match(/freezeWindowSession\(\)\s*app\.relaunch\(\)/g) ?? []
    assert.ok(relaunches.length > 0, 'the import no longer relaunches')
    assert.strictEqual(frozenRelaunches.length, relaunches.length)
  })
})
