import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  cpuPercentOfOneCore,
  formatPerfRow,
  parseLsofFields,
  parsePsCpuTime,
  verdict,
} from '../../e2e/perf-helpers'

describe('macOS performance measurements', () => {
  it('parseLsofFields counts every descriptor and groups them by type', () => {
    assert.deepEqual(
      parseLsofFields(
        'p123\nfcwd\ntDIR\nf0\ntCHR\nf1\ntCHR\nf20\ntREG\nf21\ntKQUEUE\n'
      ),
      { total: 5, byType: { DIR: 1, CHR: 2, REG: 1, KQUEUE: 1 } }
    )
  })

  it('parseLsofFields returns zero for empty output', () => {
    assert.deepEqual(parseLsofFields(''), { total: 0, byType: {} })
  })

  it('parsePsCpuTime reads minutes, hours and days', () => {
    assert.equal(parsePsCpuTime('0:01.50'), 1.5)
    assert.equal(parsePsCpuTime(' 12:34.56 '), 754.56)
    assert.equal(parsePsCpuTime('1:02:03'), 3723)
    assert.equal(parsePsCpuTime('2-01:00:00'), 176400)
    assert.throws(() => parsePsCpuTime('error'), /Invalid CPU time/)
  })

  it('cpuPercentOfOneCore is CPU seconds per wall second in percent', () => {
    assert.equal(cpuPercentOfOneCore(1, 2.2, 120_000), 1)
  })

  it('verdict is PASS up to the target, WARN up to the ceiling and FAIL above', () => {
    assert.equal(verdict(2, 2, 10), 'PASS')
    assert.equal(verdict(2.01, 2, 10), 'WARN')
    assert.equal(verdict(10, 2, 10), 'WARN')
    assert.equal(verdict(10.01, 2, 10), 'FAIL')
    assert.equal(
      formatPerfRow('CPU', 2.01, '%', 2, 10),
      '| CPU | 2.01 % | 2 | 10 | WARN |'
    )
  })
})
