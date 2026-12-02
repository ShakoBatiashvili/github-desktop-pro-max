import * as Path from 'path'
import * as Fs from 'fs'

import { getProductName, getVersion } from '../app/package-info'
import { join } from 'path'

const version = getVersion()

const projectRoot = Path.join(__dirname, '..')

export function getDistRoot() {
  return Path.join(projectRoot, 'dist')
}

export function getDistPath() {
  // electron-packager names its output folder after the `name` option, which
  // build.ts sets to the product name.
  return Path.join(
    getDistRoot(),
    `${getProductName()}-${process.platform}-${getDistArchitecture()}`
  )
}

/**
 * The name of the main binary inside the app bundle (`Contents/MacOS/<name>`).
 * The bundle itself, `CFBundleName` and the helper apps are named after the
 * product name instead; see `name` and `executableName` in build.ts.
 */
export function getExecutableName() {
  const suffix = process.env.NODE_ENV === 'development' ? '-dev' : ''
  return `github-desktop-pro-max${suffix}`
}

export function getOSXZipName() {
  return `GitHubDesktopProMax-v${version}-macOS-${getDistArchitecture()}.zip`
}

export function getOSXZipPath() {
  return Path.join(getDistPath(), '..', getOSXZipName())
}

export function getWindowsFullNugetPackageName(
  includeArchitecture: boolean = false
) {
  const architectureInfix = includeArchitecture
    ? `-${getDistArchitecture()}`
    : ''
  return `${getWindowsIdentifierName()}-v${version}${architectureInfix}-full.nupkg`
}

export function getWindowsIdentifierName() {
  return 'GitHubDesktopProMax'
}

export function getBundleSizes() {
  const outPath = Path.join(projectRoot, 'out')
  return {
    // eslint-disable-next-line no-sync
    rendererBundleSize: Fs.statSync(Path.join(outPath, 'renderer.js')).size,
    // eslint-disable-next-line no-sync
    mainBundleSize: Fs.statSync(Path.join(outPath, 'main.js')).size,
  }
}
export const isPublishable = () =>
  ['production', 'beta', 'test'].includes(getChannel())

export const getChannel = () =>
  process.env.RELEASE_CHANNEL ?? process.env.NODE_ENV ?? 'development'

export function getDistArchitecture(): 'arm64' | 'x64' {
  // If a specific npm_config_arch is set, we use that one instead of the OS arch (to support cross compilation)
  const arch = process.env.npm_config_arch || process.arch

  if (arch === 'arm64' || arch === 'x64') {
    return arch
  }

  // TODO: Check if it's x64 running on an arm64 Windows with IsWow64Process2
  // More info: https://www.rudyhuyn.com/blog/2017/12/13/how-to-detect-that-your-x86-application-runs-on-windows-on-arm/
  // Right now (March 3, 2021) is not very important because support for x64
  // apps on an arm64 Windows is experimental. See:
  // https://blogs.windows.com/windows-insider/2020/12/10/introducing-x64-emulation-in-preview-for-windows-10-on-arm-pcs-to-the-windows-insider-program/

  return 'x64'
}

export function getUpdatesURL() {
  // Only Windows auto-updates, from the Desktop Plus feed (never upstream's).
  // macOS builds are ad-hoc signed, so Squirrel.Mac can't apply updates.
  if (process.platform !== 'win32') {
    return ''
  }
  return `https://updates.desktop-plus.org/win/${getDistArchitecture()}/`
}

export function shouldMakeDelta() {
  // Only production and beta channels include deltas. Test releases aren't
  // necessarily sequential so deltas wouldn't make sense.
  return ['production', 'beta'].includes(getChannel())
}

/**
 * Path to the directory containing all icon assets for the current release channel.
 */
export function getIconDirectory() {
  const devOrProd = getChannel() === 'development' ? 'dev' : 'prod'
  return join(projectRoot, 'app', 'static', 'logos', devOrProd)
}

export function getChannelFromReleaseBranch(): string {
  const branchName = process.env.GITHUB_HEAD_REF ?? ''

  if (!branchName.includes('releases/')) {
    return 'development'
  }

  if (getVersion().includes('test')) {
    return 'test'
  }

  if (getVersion().includes('beta')) {
    return 'beta'
  }

  return 'production'
}
