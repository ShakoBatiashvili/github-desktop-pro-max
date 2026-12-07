import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { getProductName } from '../app/package-info'
import { readAppPackageJson } from './app-package'

// script/build.ts writes out/package.json from a copy of app/package.json with
// the build's product name in it. The first development build came out as
// `GitHub Desktop Pro Max-dev-dev.app`: the "copy" was the object in the module
// cache that app/package-info.ts reads the product name from, so writing the
// suffixed name into it made every later getProductName() append the suffix
// again (and the packager names the bundle after getProductName()).

interface IAppPackage {
  productName: string
  dependencies: Record<string, string>
}

describe('readAppPackageJson', () => {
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

  it('returns app/package.json', () => {
    const pkg = readAppPackageJson<IAppPackage>()

    assert.equal(pkg.productName, 'GitHub Desktop Pro Max')
    assert.equal(typeof pkg.dependencies, 'object')
  })

  it('can be changed without changing the product name of a development build', () => {
    process.env.NODE_ENV = 'development'

    const pkg = readAppPackageJson<IAppPackage>()
    pkg.productName = getProductName()

    assert.equal(pkg.productName, 'GitHub Desktop Pro Max-dev')
    assert.equal(getProductName(), 'GitHub Desktop Pro Max-dev')
    assert.equal(
      readAppPackageJson<IAppPackage>().productName,
      'GitHub Desktop Pro Max'
    )
  })

  it('is what script/build.ts changes, never the cached app/package.json', () => {
    const build = readFileSync(join(__dirname, 'build.ts'), 'utf8')
    const copyDependencies = build.slice(
      build.indexOf('function copyDependencies()')
    )

    assert.match(
      copyDependencies,
      /^function copyDependencies\(\) \{\s*const pkg = readAppPackageJson<Package>\(\)/
    )
    assert.doesNotMatch(build, /require\(['"][^'"]*package\.json['"]\)/)
    assert.doesNotMatch(build, /from ['"][^'"]*package\.json['"]/)
  })
})
