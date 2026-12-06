/* eslint-disable no-sync */

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import { describe, it } from 'node:test'
import { createTempDirectory } from '../../helpers/temp'

const script = resolve(
  __dirname,
  '../../../../script/pro-max/make-large-repository.mjs'
)

function make(
  target: string,
  extra: ReadonlyArray<string> = [],
  env = process.env
) {
  return spawnSync(
    process.execPath,
    [
      script,
      target,
      '--files',
      '250',
      '--per-directory',
      '100',
      '--storm-files',
      '20',
      ...extra,
    ],
    { env, encoding: 'utf8' }
  )
}

function git(target: string, ...args: ReadonlyArray<string>) {
  return execFileSync('git', args, { cwd: target, encoding: 'utf8' })
    .trim()
    .split('\n')
}

describe('large repository fixture', () => {
  it('creates the requested number of files in directories of the requested size', async t => {
    const target = await createTempDirectory(t)
    const result = make(target)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(git(target, 'ls-files').length, 250)
    assert.deepEqual(
      readdirSync(join(target, 'files'))
        .sort()
        .map(dir => readdirSync(join(target, 'files', dir)).length),
      [100, 100, 50]
    )
  })

  it('creates a storm branch that changes the requested number of files', async t => {
    const target = await createTempDirectory(t)
    const result = make(target)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(git(target, 'diff', '--name-only', 'main', 'storm').length, 20)
    assert.deepEqual(git(target, 'branch', '--show-current'), ['main'])
  })

  it('refuses a non-empty target without --reuse', async t => {
    const target = await createTempDirectory(t)
    writeFileSync(join(target, 'keep'), 'original')
    assert.equal(make(target).status, 1)
    assert.deepEqual(readdirSync(target), ['keep'])
  })

  it('reuses a target made with the same parameters', async t => {
    const target = await createTempDirectory(t)
    assert.equal(make(target).status, 0)
    const reused = make(target, ['--reuse'])
    assert.equal(reused.status, 0)
    assert.match(reused.stdout, /^reused /)
    const mismatch = make(target, ['--reuse', '--storm-files', '22'])
    assert.equal(mismatch.status, 1)
    assert.equal(git(target, 'diff', '--name-only', 'main', 'storm').length, 20)
  })

  it('refuses a target inside Application Support', async t => {
    const home = await createTempDirectory(t)
    const target = join(home, 'Library', 'Application Support', 'x')
    const result = make(target, [], { ...process.env, HOME: home })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /protected directory/)
    assert.equal(existsSync(target), false)
  })

  it('isInsideProtected checks every home it is given', () => {
    const program = [
      'const { isInsideProtected } = await import(process.argv[1])',
      'console.log(JSON.stringify(',
      '["/h1/Library/Application Support/x", "/h1/library/application support/x", "/h1/Library/Application Supportx", "/h2/Library/Application Support/x"]',
      '.map(path => isInsideProtected(path, ["/h0", "/h1"]))))',
    ].join('\n')
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', program, script],
      { encoding: 'utf8' }
    )
    assert.deepEqual(JSON.parse(output), [true, true, false, false])
  })

  it('uses no global or system git configuration', async t => {
    const home = await createTempDirectory(t)
    writeFileSync(
      join(home, '.gitconfig'),
      '[commit]\n  gpgsign = true\n[core]\n  hooksPath = /nonexistent\n'
    )
    const target = join(home, 'fixture')
    mkdirSync(target)
    const result = make(target, [], {
      ...process.env,
      HOME: home,
      GIT_DIR: '/nonexistent',
    })
    assert.equal(result.status, 0, result.stderr)
  })
})
