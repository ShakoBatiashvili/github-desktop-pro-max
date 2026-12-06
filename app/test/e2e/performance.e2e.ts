import { execFile } from 'child_process'
import { appendFile, mkdtemp, realpath, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { setTimeout as sleep } from 'timers/promises'
import { promisify } from 'util'
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { launchIsolatedApp } from './e2e-fixtures'
import {
  cpuPercentOfOneCore,
  formatPerfRow,
  parseLsofFields,
  parsePsCpuTime,
  verdict,
} from './perf-helpers'
import { e2eProcessEnv } from './test-helpers'
import { nextWindow } from './windows-helpers'
import {
  addLocalRepository,
  closeApp,
  completeWelcomeFlow,
  createTempRepository,
  emitMenuEvent,
  ensureContainerWidth,
  tabFor,
  waitForRelaunchedApp,
} from './workspace-helpers'

const run = promisify(execFile)
const enabled = process.platform === 'darwin' && process.env.PROMAX_PERF === '1'
const output =
  process.env.PROMAX_PERF_OUT ?? join(tmpdir(), 'promax-perf-unpackaged.json')
const usage = 'cumulativeCPUUsage'
const env = {
  ...e2eProcessEnv,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
}
const oneMinute = 60_000
const cpuWindow = 2 * oneMinute

interface IMetric {
  readonly metric: string
  readonly value: number
  readonly unit: string
  readonly target: number | null
  readonly ceiling: number | null
  readonly verdict: string
}

type ProcessMetrics = Awaited<ReturnType<typeof getProcessMetrics>>

async function getProcessMetrics(app: ElectronApplication) {
  return app.evaluate(({ app }) => app.getAppMetrics())
}

function sum(values: ReadonlyArray<number>) {
  return values.reduce((total, value) => total + value, 0)
}

function round(value: number) {
  return Math.round(value * 100) / 100
}

async function psCpuSeconds(metrics: ProcessMetrics) {
  const pids = metrics.map(metric => metric.pid)
  const { stdout } = await run('/bin/ps', ['-o', 'time=', '-p', pids.join(',')])
  const lines = stdout.trim().split('\n')
  expect(lines).toHaveLength(pids.length)
  return sum(lines.map(parsePsCpuTime))
}

async function idleCpu(app: ElectronApplication) {
  const start = await getProcessMetrics(app)
  const electronCpu = start.every(metric =>
    Number.isFinite(metric.cpu.cumulativeCPUUsage)
  )
  const cpuSeconds = async (metrics: ProcessMetrics) => {
    if (!electronCpu) {
      return psCpuSeconds(metrics)
    }
    return sum(
      metrics.map(metric => {
        const seconds = metric.cpu.cumulativeCPUUsage
        if (seconds === undefined || !Number.isFinite(seconds)) {
          throw new Error(
            `Electron did not report CPU usage for app process ${metric.pid}`
          )
        }
        return seconds
      })
    )
  }
  const before = await cpuSeconds(start)
  const started = performance.now()
  await sleep(cpuWindow)
  const end = await getProcessMetrics(app)
  expect(end.map(metric => metric.pid).sort()).toEqual(
    start.map(metric => metric.pid).sort()
  )
  const after = await cpuSeconds(end)
  expect(after).toBeGreaterThanOrEqual(before)
  return {
    value: cpuPercentOfOneCore(before, after, performance.now() - started),
    source: electronCpu ? usage : 'ps',
  }
}

async function descriptorCount(app: ElectronApplication) {
  const totals = await Promise.all(
    (
      await getProcessMetrics(app)
    ).map(async ({ pid }) => {
      const { stdout } = await run('/usr/sbin/lsof', [
        '-n',
        '-P',
        '-F',
        'ft',
        '-p',
        String(pid),
      ])
      const { total } = parseLsofFields(stdout)
      expect(total).toBeGreaterThan(0)
      return total
    })
  )
  return sum(totals)
}

async function rendererMemory(app: ElectronApplication, page: Page) {
  const window = await app.browserWindow(page)
  const pid = await window.evaluate(w => w.webContents.getOSProcessId())
  const renderer = (await getProcessMetrics(app)).find(
    metric => metric.pid === pid
  )
  if (renderer?.type !== 'Tab' || renderer.memory.workingSetSize <= 0) {
    throw new Error(
      `Electron did not report renderer memory for process ${pid}`
    )
  }
  return (renderer.memory.workingSetSize * 1024) / 1_000_000
}

async function report(record: unknown) {
  await appendFile(output, JSON.stringify(record) + '\n')
}

async function machineState() {
  const [version, cpu, uptime] = await Promise.all([
    run('/usr/bin/sw_vers', ['-productVersion']),
    run('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string']),
    run('/usr/bin/uptime', []),
  ])
  return {
    macOS: version.stdout.trim(),
    cpu: cpu.stdout.trim(),
    uptime: uptime.stdout.trim(),
  }
}

test.describe.serial('Idle performance in isolated Pro Max windows', () => {
  test.skip(!enabled, 'Set PROMAX_PERF=1 on macOS to measure idle performance')
  test.setTimeout(1_200_000)

  const names = Array.from(
    { length: 10 },
    (_, i) => `repo-${String(i + 1).padStart(2, '0')}`
  )
  const metrics = new Array<IMetric>()
  let root: string
  let profile: string
  let app: ElectronApplication
  let page: Page
  let baseDescriptors: number
  let tenDescriptors: number
  let baseRelaunch: number
  let tenCpu: number

  async function row(
    metric: string,
    value: number,
    unit: string,
    target: number,
    ceiling: number
  ) {
    const result = {
      metric,
      value,
      unit,
      target,
      ceiling,
      verdict: verdict(value, target, ceiling),
    }
    metrics.push(result)
    await report(result)
    console.log(formatPerfRow(metric, value, unit, target, ceiling))
  }

  async function note(metric: string, value: number, unit: string) {
    await report({
      metric,
      value,
      unit,
      target: null,
      ceiling: null,
      verdict: 'RECORDED',
    })
    console.log(`| ${metric} | ${value} ${unit} | — | — | recorded |`)
  }

  async function launch(freshUserData: boolean, paneCount: number) {
    const started = performance.now()
    const launched = await launchIsolatedApp({
      userDataDir: profile,
      freshUserData,
    })
    app = launched.app
    page = launched.window
    if (!freshUserData) {
      await expect(page.locator('[id="repository"]:visible')).toHaveCount(
        paneCount,
        { timeout: 30_000 }
      )
    }
    const elapsed = Math.round(performance.now() - started)
    if (!freshUserData) {
      await waitForRelaunchedApp(page)
    }
    return elapsed
  }

  async function select(name: string) {
    const tab = tabFor(page, name)
    if (
      !(await tab.evaluate(node =>
        node.classList.contains('workspace-tab--active')
      ))
    ) {
      await tab.click()
    }
    await expect(tab).toHaveClass(/workspace-tab--active/)
  }

  test.beforeAll(async () => {
    root = await mkdtemp(join(await realpath(tmpdir()), 'promax-perf-'))
    profile = join(root, 'profile')
    for (const name of names) {
      const repository = createTempRepository(root, name)
      for (let index = 0; index < 200; index++) {
        await writeFile(
          join(repository, `perf-${index}.txt`),
          `${name} ${index}\n`,
          { flag: 'wx' }
        )
      }
      await run('git', ['add', '.'], { cwd: repository, env })
      await run(
        'git',
        [
          '-c',
          'user.name=Pro Max E2E',
          '-c',
          'user.email=e2e@example.invalid',
          'commit',
          '--quiet',
          '-m',
          'Create performance fixture',
        ],
        { cwd: repository, env }
      )
    }
  })

  test.afterAll(async () => {
    try {
      if (app !== undefined) {
        await closeApp(app)
      }
    } finally {
      if (root !== undefined) {
        await rm(root, { recursive: true, force: true })
      }
    }
  })

  test('baseline with one repository', async () => {
    await report({
      machine: await machineState(),
      startedAt: new Date().toISOString(),
    })
    await launch(true, 1)
    await completeWelcomeFlow(page)
    await addLocalRepository(page, join(root, 'repo-01'))
    await expect(page.locator('[id="repository"]:visible')).toHaveCount(1)
    await sleep(oneMinute)
    baseDescriptors = await descriptorCount(app)
    await note('One repository descriptors', baseDescriptors, 'entries')
    const cpu = await idleCpu(app)
    await report({ sample: 'one repository', cpu })
    await note('One repository idle CPU', cpu.value, '%')
    await note(
      'One repository renderer memory',
      round(await rendererMemory(app, page)),
      'MB'
    )
    await closeApp(app)
    baseRelaunch = await launch(false, 1)
    await note('One repository relaunch', baseRelaunch, 'ms')
  })

  test('ten repositories in three panes at idle', async () => {
    for (const name of names.slice(1)) {
      await addLocalRepository(page, join(root, name))
      await expect(tabFor(page, name)).toHaveClass(/workspace-tab--active/)
    }
    await expect(page.locator('.workspace-tab')).toHaveCount(10)
    await select('repo-01')
    const onePaneMemory = await rendererMemory(app, page)
    await note(
      'Ten repositories, one pane renderer memory',
      round(onePaneMemory),
      'MB'
    )
    await ensureContainerWidth(app, page, 1500)
    await emitMenuEvent(page, 'split-tab-right')
    await expect(page.locator('.workspace-pane:visible')).toHaveCount(2)
    await emitMenuEvent(page, 'split-tab-right')
    await expect(page.locator('.workspace-pane:visible')).toHaveCount(3)
    await sleep(oneMinute)
    const threePaneMemory = await rendererMemory(app, page)
    await note(
      'Ten repositories, three panes renderer memory',
      round(threePaneMemory),
      'MB'
    )
    await row(
      'Renderer memory increase, one to three panes',
      round(threePaneMemory - onePaneMemory),
      'MB',
      200,
      400
    )
    const totalMemory = sum(
      (await getProcessMetrics(app)).map(metric => metric.memory.workingSetSize)
    )
    await row(
      'Total app memory',
      round((totalMemory * 1024) / 1_000_000_000),
      'GB',
      1,
      2
    )
    const first = await idleCpu(app)
    const second = await idleCpu(app)
    await report({ sample: 'ten repositories', cpu: [first, second] })
    tenCpu = Math.max(first.value, second.value)
    await row('Ten repositories idle CPU', tenCpu, '%', 2, 10)
    tenDescriptors = await descriptorCount(app)
    await row(
      'Descriptor growth, one to ten repositories',
      tenDescriptors - baseDescriptors,
      'entries',
      30,
      200
    )
  })

  test('no descriptor drift over five minutes', async () => {
    const before = await descriptorCount(app)
    await sleep(5 * oneMinute)
    const after = await descriptorCount(app)
    await row('Five-minute descriptor drift', after - before, 'entries', 5, 10)
  })

  test('pane focus with ten repositories', async () => {
    const panes = page.locator('.workspace-pane:visible')
    const samples = new Array<number>()
    for (let i = 0; i < 15; i++) {
      const current = await panes.evaluateAll(nodes =>
        nodes.findIndex(node =>
          node.classList.contains('workspace-pane--active')
        )
      )
      expect(current).toBeGreaterThanOrEqual(0)
      const pane = panes.nth((current + 1) % 3)
      const start = performance.now()
      await pane.locator('.workspace-pane-header__title').click()
      await expect(pane).toHaveClass(/workspace-pane--active/)
      samples.push(performance.now() - start)
    }
    samples.sort((a, b) => a - b)
    await report({ paneFocusMs: samples })
    await row('Pane focus median', round(samples[7]), 'ms', 200, 2000)
    await row('Pane focus maximum', round(samples[14]), 'ms', 2000, 2000)
  })

  test('restart with three panes', async () => {
    await closeApp(app)
    const elapsed = await launch(false, 3)
    await row(
      'Three-pane relaunch',
      elapsed,
      'ms',
      Math.round(1.5 * baseRelaunch + 1000),
      3 * baseRelaunch + 5000
    )
  })

  test('git status cost estimate', async () => {
    let seconds = 0
    for (let i = 0; i < 10; i++) {
      const { stderr } = await run(
        '/usr/bin/time',
        ['-p', 'git', '--no-optional-locks', 'status'],
        { cwd: join(root, 'repo-01'), env }
      )
      for (const kind of ['user', 'sys']) {
        const match = new RegExp(`^${kind} (\\d+(?:\\.\\d+)?)$`, 'm').exec(
          stderr
        )
        expect(match).not.toBeNull()
        seconds += Number(match![1])
      }
    }
    await note(
      'Estimated git status CPU',
      round((((seconds / 10) * 7) / 60) * 100),
      '%'
    )
  })

  test('the same repository in two windows', async () => {
    await select('repo-01')
    const second = await nextWindow(app, () =>
      emitMenuEvent(page, 'open-new-window')
    )
    await expect(second.locator('#desktop-app-toolbar')).toContainText(
      'repo-01'
    )
    await sleep(oneMinute)
    const cpu = await idleCpu(app)
    await report({ sample: 'repository in two windows', cpu })
    await row('Two windows idle CPU', cpu.value, '%', 2, 10)
    await note('Two windows CPU growth', round(cpu.value - tenCpu), '%')
    await note(
      'Two windows descriptor growth',
      (await descriptorCount(app)) - tenDescriptors,
      'entries'
    )
    expect(metrics.filter(metric => metric.verdict === 'FAIL')).toEqual([])
  })
})
