import { join } from 'path'
import { spawn, SpawnOptions } from 'child_process'
import * as Fs from 'fs'
import { getProductName } from '../app/package-info'
import { getDistPath, getExecutableName } from './dist-info'

const distPath = getDistPath()
const productName = getProductName()
const executableName = getExecutableName()

let binaryPath = ''
if (process.platform === 'darwin') {
  binaryPath = join(
    distPath,
    `${productName}.app`,
    'Contents',
    'MacOS',
    executableName
  )
} else if (process.platform === 'win32') {
  binaryPath = join(distPath, `${executableName}.exe`)
} else if (process.platform === 'linux') {
  binaryPath = join(distPath, executableName)
} else {
  console.error(`I dunno how to run on ${process.platform} ${process.arch} :(`)
  process.exit(1)
}

export function run(spawnOptions: SpawnOptions, launchArgs: string[]) {
  try {
    // eslint-disable-next-line no-sync
    const stats = Fs.statSync(binaryPath)
    if (!stats.isFile()) {
      return null
    }
  } catch {
    return null
  }

  const opts = Object.assign({}, spawnOptions)

  opts.env = Object.assign(opts.env || {}, process.env, {
    NODE_ENV: 'development',
  })

  return spawn(binaryPath, launchArgs, opts)
}
