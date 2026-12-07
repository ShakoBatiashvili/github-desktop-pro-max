/* eslint-disable no-sync */

import { describe, it } from 'node:test'
import assert from 'node:assert'
import * as Fs from 'fs'
import * as Path from 'path'
import {
  getIsolationViolation,
  IsolatedEnvVar,
} from '../../../src/lib/pro-max/isolation'
import { createTempDirectory } from '../../helpers/temp'

// script/pro-max/run-isolated.sh exports PROMAX_ISOLATED=1. Electron ignores
// the fake HOME the wrapper sets, so a launch under it without --user-data-dir
// would use the real ~/Library/Application Support/<product name>. The app
// refuses to start in that case (fail closed), before anything else runs.

const exe = '/Applications/X.app/Contents/MacOS/X'
const isolated = { [IsolatedEnvVar]: '1', TMPDIR: '/tmp' }

describe('getIsolationViolation', () => {
  it('names the variable the wrapper exports', () => {
    assert.strictEqual(IsolatedEnvVar, 'PROMAX_ISOLATED')
    const wrapper = Fs.readFileSync(
      Path.join(
        __dirname,
        '..',
        '..',
        '..',
        '..',
        'script',
        'pro-max',
        'run-isolated.sh'
      ),
      'utf8'
    )
    assert.match(wrapper, /^ {2}export PROMAX_ISOLATED=1$/m)
  })

  it('allows any launch outside the wrapper', () => {
    for (const env of [
      {},
      { [IsolatedEnvVar]: '' },
      { [IsolatedEnvVar]: '0' },
    ]) {
      assert.strictEqual(getIsolationViolation(env, [exe]), null)
    }
  })

  it('allows an isolated launch with its own --user-data-dir', () => {
    assert.strictEqual(
      getIsolationViolation(isolated, [exe, '--user-data-dir=/tmp/ud']),
      null
    )
    // Unpackaged: electron, then the entry point, then the switches, as
    // Playwright passes them.
    assert.strictEqual(
      getIsolationViolation(isolated, [
        '/x/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',
        '-r',
        '/x/loader.js',
        '--inspect=0',
        '--remote-debugging-port=0',
        '/x/out/main.js',
        '--user-data-dir=/tmp/ud',
        '--cli-open=/tmp/repo',
      ]),
      null
    )
  })

  it('refuses an isolated launch without --user-data-dir', () => {
    const message = getIsolationViolation(isolated, [exe, '--cli-open=/tmp/r'])
    assert.ok(message !== null)
    assert.match(message, /PROMAX_ISOLATED=1/)
    assert.match(message, /--user-data-dir/)
    assert.ok(!message.includes('\n'), 'one line')
  })

  it('refuses an empty --user-data-dir, which Chromium ignores', () => {
    assert.notStrictEqual(
      getIsolationViolation(isolated, [exe, '--user-data-dir=']),
      null
    )
    assert.notStrictEqual(
      getIsolationViolation(isolated, [exe, '--user-data-dir', '/tmp/ud']),
      null,
      'Chromium takes a switch value only after "="'
    )
  })

  it('refuses a --user-data-dir that is not a switch', () => {
    // Chromium stops reading switches at "--"; the first item is the program.
    assert.notStrictEqual(
      getIsolationViolation(isolated, [exe, '--', '--user-data-dir=/tmp/ud']),
      null
    )
    assert.notStrictEqual(
      getIsolationViolation(isolated, ['--user-data-dir=/tmp/ud']),
      null
    )
    assert.notStrictEqual(
      getIsolationViolation(isolated, [exe, '--user-data-directory=/tmp/ud']),
      null
    )
  })

  it('refuses ambiguous user data switches before the argument separator', () => {
    const valid = '--user-data-dir=/tmp/ud'
    for (const options of [
      [valid, '--user-data-dir='],
      ['--user-data-dir=', valid],
      [valid, '--user-data-dir'],
      [valid, '-user-data-dir=/tmp/other'],
      [valid, '--user-data-dir=/tmp/other'],
    ]) {
      assert.ok(getIsolationViolation(isolated, [exe, ...options]))
    }
    assert.equal(
      getIsolationViolation(isolated, [exe, valid, '--', '--user-data-dir=']),
      null
    )
  })

  it('allows only a physical profile directory inside the temporary root', async t => {
    const root = await createTempDirectory(t)
    const temporary = Path.join(root, 'temporary')
    const outside = Path.join(root, 'outside')
    Fs.mkdirSync(temporary)
    Fs.mkdirSync(outside)
    const alias = Path.join(temporary, 'alias')
    Fs.symlinkSync(outside, alias, 'dir')
    const env = { ...isolated, TMPDIR: temporary }
    const check = (directory: string) =>
      getIsolationViolation(env, [exe, `--user-data-dir=${directory}`])

    assert.equal(check(Path.join(temporary, 'new-profile')), null)
    for (const directory of [
      temporary,
      outside,
      alias,
      Path.join(alias, 'new-profile'),
      `${temporary}/../outside`,
      'relative-profile',
    ]) {
      assert.ok(check(directory), `must refuse ${directory}`)
    }
  })

  it('runs first in the main process and exits before anything else', () => {
    const src = Path.join(__dirname, '..', '..', '..', 'src', 'main-process')
    const main = Fs.readFileSync(Path.join(src, 'main.ts'), 'utf8')
    const firstImport = /^import [^\n]*$/m.exec(main)?.[0]
    assert.strictEqual(firstImport, "import './enforce-isolation'")

    const enforce = Fs.readFileSync(
      Path.join(src, 'enforce-isolation.ts'),
      'utf8'
    )
    assert.match(
      enforce,
      /const violation = getIsolationViolation\(process\.env, process\.argv\)/
    )
    assert.match(
      enforce,
      /if \(violation !== null\) \{\s*process\.stderr\.write\(`\$\{violation\}\\n`\)\s*app\.exit\(1\)\s*\}/
    )
    // Nothing else is imported there, so nothing runs before the check.
    assert.deepStrictEqual(enforce.match(/^import .*$/gm), [
      "import { app } from 'electron'",
      "import { getIsolationViolation } from '../lib/pro-max/isolation'",
    ])
  })
})
