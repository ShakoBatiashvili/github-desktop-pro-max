import assert from 'node:assert/strict'
import { execFile } from 'child_process'
import { join } from 'path'
import { before, describe, it } from 'node:test'
import { promisify } from 'util'

const run = promisify(execFile)

interface IProbe {
  readonly code: string
  readonly errno: number
  readonly syscall: string
  readonly message: string
}

interface IWatchEvidence {
  readonly controlMode: string
  readonly controlModeAfter: string
  readonly modeAfter: string
  readonly probe: IProbe | null
  readonly fdsOpened: number
  readonly c0: number
  readonly c1: number
  readonly logs: ReadonlyArray<string>
  readonly modes: ReadonlyArray<{ id: number; mode: string | null }>
}

describe(
  'macOS watcher under descriptor pressure',
  { skip: process.platform !== 'darwin', timeout: 40_000 },
  () => {
    let evidence: IWatchEvidence

    before(async () => {
      const { stdout } = await run(
        '/bin/sh',
        [
          '-c',
          'ulimit -n 256 && exec "$0" --import tsx "$1"',
          process.execPath,
          join(__dirname, '../helpers/watch-emfile-child.ts'),
        ],
        { timeout: 30_000 }
      )
      evidence = JSON.parse(stdout)
      assert.ok(
        evidence.fdsOpened <= 256,
        'ulimit did not lower the descriptor limit'
      )
    })

    it('the control repository watched before the limit stays live', () => {
      assert.equal(evidence.controlMode, 'live')
      assert.equal(evidence.controlModeAfter, 'live')
    })

    it('a watch that fails with EMFILE throws the documented signature', t => {
      assert.ok(
        evidence.probe,
        'the recursive watch opened at the descriptor limit'
      )
      assert.equal(evidence.probe.code, 'EMFILE')
      assert.equal(evidence.probe.errno, -24)
      assert.equal(evidence.probe.syscall, 'watch')
      assert.match(
        evidence.probe.message,
        /^EMFILE: too many open files, watch '/
      )
      t.diagnostic(
        `${evidence.fdsOpened} descriptors opened: ${JSON.stringify(
          evidence.probe
        )}`
      )
    })

    it('a repository whose watcher fails with EMFILE falls back to polling every 10 s', t => {
      assert.equal(evidence.modeAfter, 'polling')
      assert.ok(evidence.c1 >= evidence.c0 + 1)
      assert.ok(
        evidence.logs.includes(
          'The watcher of repository 2 failed, polling every 10000 ms instead'
        )
      )
      assert.deepEqual(evidence.modes, [
        { id: 1, mode: 'live' },
        { id: 2, mode: 'polling' },
      ])
      t.diagnostic(`Polling refresh count: ${evidence.c0} to ${evidence.c1}`)
    })
  }
)
