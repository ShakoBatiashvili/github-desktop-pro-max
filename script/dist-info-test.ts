import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { basename, join } from 'path'
import {
  getDistArchitecture,
  getDistPath,
  getDistRoot,
  getExecutableName,
} from './dist-info'

// The naming contract between script/build.ts (which names the bundle and its
// main binary), script/package.ts, the e2e fixtures (which launch
// `<dist>/<productName>.app/Contents/MacOS/<executable>`) and the isolated
// launch tooling. If one of these names changes, all of them have to follow.
//
// This test deliberately does not import app/webpack.common.ts or script/build.ts.

describe('dist-info naming contract', () => {
  let savedNodeEnv: string | undefined

  beforeEach(() => {
    savedNodeEnv = process.env.NODE_ENV
  })

  afterEach(() => {
    if (savedNodeEnv === undefined) {
      delete process.env.NODE_ENV
    } else {
      process.env.NODE_ENV = savedNodeEnv
    }
  })

  describe('getExecutableName', () => {
    it('is github-desktop-pro-max in a production build', () => {
      process.env.NODE_ENV = 'production'
      assert.equal(getExecutableName(), 'github-desktop-pro-max')
    })

    it('is github-desktop-pro-max-dev in a development build', () => {
      process.env.NODE_ENV = 'development'
      assert.equal(getExecutableName(), 'github-desktop-pro-max-dev')
    })

    it('is github-desktop-pro-max when no build type is set', () => {
      delete process.env.NODE_ENV
      assert.equal(getExecutableName(), 'github-desktop-pro-max')
    })
  })

  describe('getDistPath', () => {
    it('ends with <productName>-<platform>-<arch> for a production build', () => {
      process.env.NODE_ENV = 'production'

      assert.equal(
        basename(getDistPath()),
        `GitHub Desktop Pro Max-${process.platform}-${getDistArchitecture()}`
      )
    })

    it('ends with <productName>-dev-<platform>-<arch> for a development build', () => {
      process.env.NODE_ENV = 'development'

      assert.equal(
        basename(getDistPath()),
        `GitHub Desktop Pro Max-dev-${
          process.platform
        }-${getDistArchitecture()}`
      )
    })

    it('is directly below the dist folder, which is git-ignored', () => {
      process.env.NODE_ENV = 'production'

      assert.equal(join(getDistPath(), '..'), getDistRoot())
      assert.equal(basename(getDistRoot()), 'dist')
    })
  })

  describe('getDistArchitecture', () => {
    let savedArch: string | undefined

    beforeEach(() => {
      savedArch = process.env.npm_config_arch
    })

    afterEach(() => {
      if (savedArch === undefined) {
        delete process.env.npm_config_arch
      } else {
        process.env.npm_config_arch = savedArch
      }
    })

    it('names the folder after the architecture being built for', () => {
      process.env.NODE_ENV = 'production'

      process.env.npm_config_arch = 'arm64'
      assert.equal(
        basename(getDistPath()),
        `GitHub Desktop Pro Max-${process.platform}-arm64`
      )

      process.env.npm_config_arch = 'x64'
      assert.equal(
        basename(getDistPath()),
        `GitHub Desktop Pro Max-${process.platform}-x64`
      )
    })
  })
})
