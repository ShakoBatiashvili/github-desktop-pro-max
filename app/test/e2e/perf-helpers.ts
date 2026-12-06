export type Verdict = 'PASS' | 'WARN' | 'FAIL'

export function parseLsofFields(output: string): {
  readonly total: number
  readonly byType: Readonly<Record<string, number>>
} {
  let total = 0
  let waitingForType = false
  const byType = new Map<string, number>()
  for (const line of output.split('\n')) {
    if (line.startsWith('f')) {
      total++
      waitingForType = true
    } else if (line.startsWith('p')) {
      waitingForType = false
    } else if (waitingForType && line.startsWith('t')) {
      const type = line.slice(1)
      byType.set(type, (byType.get(type) ?? 0) + 1)
      waitingForType = false
    }
  }
  return { total, byType: Object.fromEntries(byType) }
}

export function parsePsCpuTime(value: string): number {
  const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):([0-5]\d(?:\.\d+)?)$/.exec(
    value.trim()
  )
  if (match === null || (match[1] !== undefined && match[2] === undefined)) {
    throw new Error(`Invalid CPU time: ${value}`)
  }
  const [, days = '0', hours = '0', minutes, seconds] = match
  return (
    Number(days) * 86_400 +
    Number(hours) * 3600 +
    Number(minutes) * 60 +
    Number(seconds)
  )
}

export function cpuPercentOfOneCore(
  cpuSecondsBefore: number,
  cpuSecondsAfter: number,
  wallMs: number
): number {
  return (
    Math.round(((cpuSecondsAfter - cpuSecondsBefore) * 10_000_000) / wallMs) /
    100
  )
}

export function verdict(
  value: number,
  target: number,
  ceiling: number
): Verdict {
  if (value <= target) {
    return 'PASS'
  }
  return value <= ceiling ? 'WARN' : 'FAIL'
}

export function formatPerfRow(
  metric: string,
  value: number,
  unit: string,
  target: number,
  ceiling: number
): string {
  return `| ${metric} | ${value} ${unit} | ${target} | ${ceiling} | ${verdict(
    value,
    target,
    ceiling
  )} |`
}
