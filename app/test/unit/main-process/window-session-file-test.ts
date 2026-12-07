/* eslint-disable no-sync */

import { afterEach, beforeEach, describe, it, TestContext } from 'node:test'
import assert from 'node:assert'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'
import { emptyWindowSession } from '../../../src/lib/workspace/window-session'
import {
  readWindowSession,
  WindowSessionFileName,
  writeWindowSession,
} from '../../../src/main-process/window-session-file'

describe('window-session-file', () => {
  let dir: string

  beforeEach(() => {
    dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'promax-session-'))
  })

  afterEach(() => {
    Fs.rmSync(dir, { recursive: true, force: true })
  })

  it('reads the empty session when the file is missing', () => {
    assert.strictEqual(readWindowSession(dir), emptyWindowSession)
  })

  it('writes and reads back a session', () => {
    writeWindowSession(dir, { openSlots: [0, 2], focusedSlot: 2 })

    assert.deepStrictEqual(readWindowSession(dir), {
      openSlots: [0, 2],
      focusedSlot: 2,
    })
  })

  it('reads the empty session from a corrupt file', () => {
    Fs.writeFileSync(Path.join(dir, WindowSessionFileName), 'not json')

    assert.strictEqual(readWindowSession(dir), emptyWindowSession)
  })

  it('reads the empty session from an unreadable file and logs no path', (t: TestContext) => {
    const error = t.mock.method(log, 'error', () => {})
    // A folder where the file should be fails with EISDIR. A file where the
    // user data folder should be fails with ENOTDIR, whose message names the
    // path. Neither is a missing file.
    Fs.mkdirSync(Path.join(dir, WindowSessionFileName))
    const notAFolder = Path.join(dir, 'not-a-folder')
    Fs.writeFileSync(notAFolder, '')

    assert.strictEqual(readWindowSession(dir), emptyWindowSession)
    assert.strictEqual(readWindowSession(notAFolder), emptyWindowSession)
    assert.strictEqual(error.mock.callCount(), 2)
    for (const { arguments: args } of error.mock.calls) {
      assert.strictEqual(args.length, 1, 'the error object is logged')
      assert.ok(
        !String(args[0]).includes(dir),
        `the log names the folder: ${args[0]}`
      )
    }
  })

  it('leaves no temporary file behind', () => {
    writeWindowSession(dir, { openSlots: [0, 2], focusedSlot: 2 })
    writeWindowSession(dir, { openSlots: [0], focusedSlot: null })

    assert.deepStrictEqual(Fs.readdirSync(dir), [WindowSessionFileName])
  })

  it('a failed write does not throw', (t: TestContext) => {
    const error = t.mock.method(log, 'error', () => {})
    const missing = Path.join(dir, 'missing', 'deeper')

    assert.doesNotThrow(() =>
      writeWindowSession(missing, { openSlots: [0], focusedSlot: null })
    )

    // Nothing was created on the way, and the log names no path.
    assert.strictEqual(Fs.existsSync(Path.join(dir, 'missing')), false)
    assert.strictEqual(error.mock.callCount(), 1)
    const logged = JSON.stringify(error.mock.calls[0].arguments)
    assert.ok(!logged.includes(dir), `the log names the folder: ${logged}`)
  })

  it('a failed write leaves the saved session as it was', (t: TestContext) => {
    t.mock.method(log, 'error', () => {})
    writeWindowSession(dir, { openSlots: [0, 2], focusedSlot: 2 })
    // The temporary file cannot be written where a folder is.
    Fs.mkdirSync(Path.join(dir, `${WindowSessionFileName}.tmp`))

    assert.doesNotThrow(() =>
      writeWindowSession(dir, { openSlots: [0], focusedSlot: null })
    )
    assert.deepStrictEqual(readWindowSession(dir), {
      openSlots: [0, 2],
      focusedSlot: 2,
    })
  })
})
