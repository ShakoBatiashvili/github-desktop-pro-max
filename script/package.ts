/* eslint-disable no-sync */

import * as cp from 'child_process'
import * as path from 'path'

import { getProductName } from '../app/package-info'
import {
  getDistPath,
  getOSXZipPath,
  getBundleSizes,
  getDistRoot,
} from './dist-info'
import { rmSync, writeFileSync } from 'fs'
import { computeBundleHashSync } from '../app/src/lib/compute-bundle-hash'

const distPath = getDistPath()
const productName = getProductName()

if (process.platform === 'darwin') {
  packageOSX()
} else {
  console.error(`I don't know how to package for ${process.platform} :(`)
  process.exit(1)
}

console.log('Writing bundle size info…')
writeFileSync(
  path.join(getDistRoot(), 'bundle-size.json'),
  JSON.stringify(getBundleSizes())
)

console.log('Writing bundle hash…')
writeFileSync(
  path.join(getDistRoot(), 'bundle-hash.json'),
  JSON.stringify({
    bundleHash: computeBundleHashSync(path.join(__dirname, '..', 'out')),
  })
)

function packageOSX() {
  const dest = getOSXZipPath()
  rmSync(dest, { recursive: true, force: true })

  console.log('Packaging for macOS…')
  cp.execSync(
    `ditto -ck --keepParent "${distPath}/${productName}.app" "${dest}"`
  )
}
