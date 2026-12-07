/* eslint-disable no-sync */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert'
import { execFileSync } from 'child_process'
import * as Fs from 'fs'
import * as Os from 'os'
import * as Path from 'path'
import { runPreflight } from '../../../../script/pro-max/preflight'

// The preflight CLI against a throwaway git repository (never the real tree),
// to prove that it really applies the rules to the paths, to the content, and
// that its exit code follows.

describe('runPreflight', () => {
  let root: string
  let output: string[]
  let errors: string[]

  const write = (path: string, content: string | Buffer) => {
    const absolute = Path.join(root, path)
    Fs.mkdirSync(Path.dirname(absolute), { recursive: true })
    Fs.writeFileSync(absolute, content)
  }

  const track = () => {
    execFileSync('git', ['add', '-A'], { cwd: root })
  }

  const run = () =>
    runPreflight(
      root,
      line => output.push(line),
      line => errors.push(line)
    )

  beforeEach(() => {
    root = Fs.realpathSync(
      Fs.mkdtempSync(Path.join(Os.tmpdir(), 'promax-preflight-run-'))
    )
    execFileSync('git', ['init', '-q'], { cwd: root })
    output = []
    errors = []
  })

  afterEach(() => {
    Fs.rmSync(root, { recursive: true, force: true })
  })

  it('passes on a clean tree', async () => {
    write('app/src/ok.ts', 'export const ok = 1\n')
    write('README.md', 'Mentions desktop-plus.org freely, it is allowlisted.\n')
    track()

    assert.strictEqual(await run(), 0)
    assert.ok(
      output.some(line =>
        /^preflight: OK \(scanned 2 tracked file\(s\) and 2 path name\(s\)/.test(
          line
        )
      ),
      output.join('\n')
    )
  })

  it('fails on a file named after something forbidden, whatever its content', async () => {
    write('app/src/ok.ts', 'export const ok = 1\n')
    write('script/desktop-plus-cli.sh', '#!/bin/sh\necho clean\n')
    track()

    assert.strictEqual(await run(), 1)
    assert.ok(
      output.includes('script/desktop-plus-cli.sh:path plus-name'),
      output.join('\n')
    )
  })

  it('fails on a directory named after something forbidden', async () => {
    write('app/src/Desktop Plus/ok.ts', 'export const ok = 1\n')
    track()

    assert.strictEqual(await run(), 1)
    assert.ok(
      output.includes('app/src/Desktop Plus/ok.ts:path plus-name'),
      output.join('\n')
    )
  })

  it('checks the names of binaries and lockfiles, which the content scan skips', async () => {
    write('app/static/desktop-plus-logo.png', Buffer.from([0, 1, 2, 3, 0]))
    write('vendor/pol-rivero/package-lock.json', '{}\n')
    track()

    assert.strictEqual(await run(), 1)
    assert.ok(
      output.includes('app/static/desktop-plus-logo.png:path plus-name')
    )
    assert.ok(
      output.includes('vendor/pol-rivero/package-lock.json:path plus-author')
    )
  })

  it('still reports content hits, with their line', async () => {
    write('app/src/x.ts', "const a = 1\nconst b = 'x-github-client'\n")
    track()

    assert.strictEqual(await run(), 1)
    assert.ok(
      output.includes('app/src/x.ts:2 legacy-url-scheme'),
      output.join('\n')
    )
  })

  it('counts content and path hits together in its summary', async () => {
    write('app/src/x.ts', "const b = 'github-mac'\n")
    write('app/src/desktop-plus.ts', 'export {}\n')
    track()

    assert.strictEqual(await run(), 1)
    assert.ok(
      output.some(line => /preflight: 2 hit\(s\) in 2 file\(s\)/.test(line)),
      output.join('\n')
    )
  })

  it('applies the allowlist to content but not to names', async () => {
    write('docs/pro-max/desktop-plus-notes.md', 'About desktop-plus.org\n')
    track()

    assert.strictEqual(await run(), 1)
    assert.deepStrictEqual(
      output.filter(line => line.includes(':path ')),
      ['docs/pro-max/desktop-plus-notes.md:path plus-name']
    )
    assert.ok(!output.some(line => line.includes(':1 ')), output.join('\n'))
  })
})
