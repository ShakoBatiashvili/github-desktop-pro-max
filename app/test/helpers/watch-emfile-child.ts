/* eslint-disable no-sync */

import { closeSync, constants, mkdtempSync, openSync, rmSync, watch } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { setTimeout as sleep } from 'timers/promises'
import { createFsWatch } from '../../src/lib/stores/helpers/repository-fs-watch'
import { RepositoryLiveRefresher } from '../../src/lib/stores/helpers/repository-live-refresher'

async function main() {
  const roots = ['control', 'limited'].map(name =>
    mkdtempSync(join(tmpdir(), 'promax-watch-' + name + '-'))
  )
  const fds = new Array<number>()
  const logs = new Array<string>()
  const modes = new Array<{ id: number; mode: string | null }>()
  let refreshes = 0
  const refresher = new RepositoryLiveRefresher({
    watch: createFsWatch(),
    log: message => logs.push(message),
    refreshFull: async id => {
      if (id === 2) {
        refreshes++
      }
    },
    readBadge: async () => ({ changedFiles: 0, ahead: 0, behind: 0 }),
    onBadge: () => {},
    onModeChange: (id, mode) => modes.push({ id, mode }),
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: handle =>
      clearTimeout(handle as ReturnType<typeof setTimeout>),
    setInterval: (callback, ms) => setInterval(callback, ms),
    clearInterval: handle =>
      clearInterval(handle as ReturnType<typeof setInterval>),
  })

  try {
    const control = { id: 1, path: roots[0] }
    const limited = { id: 2, path: roots[1] }
    refresher.setVisible([control])
    const controlMode = refresher.getMode(1)

    try {
      // This loop runs only in the child with its own descriptor limit.
      while (fds.length < 100_000) {
        fds.push(openSync('/dev/null', constants.O_RDONLY))
      }
      throw new Error('The descriptor limit was never reached')
    } catch (error) {
      if (error.code !== 'EMFILE') {
        throw error
      }
    }

    let probe: {
      code?: string
      errno?: number
      syscall?: string
      message: string
    } | null = null
    try {
      watch(limited.path, { recursive: true, persistent: false }).close()
    } catch (error) {
      probe = {
        code: error.code,
        errno: error.errno,
        syscall: error.syscall,
        message: error.message,
      }
    }

    refresher.setVisible([control, limited])
    const c0 = refreshes
    await sleep(10_500)
    return {
      controlMode,
      controlModeAfter: refresher.getMode(1),
      fdsOpened: fds.length,
      probe,
      modeAfter: refresher.getMode(2),
      c0,
      c1: refreshes,
      logs,
      modes,
    }
  } finally {
    for (const fd of fds) {
      closeSync(fd)
    }
    refresher.dispose()
    for (const root of roots) {
      rmSync(root, { recursive: true, force: true })
    }
  }
}

main()
  .then(result => console.log(JSON.stringify(result)))
  .catch(error => {
    console.error(error)
    process.exitCode = 1
  })
