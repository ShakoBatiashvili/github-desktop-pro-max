import { readFileSync } from 'fs'
import * as Path from 'path'

/**
 * A fresh copy of app/package.json, which the caller may change. It is read
 * from disk on purpose rather than with `require`: the module cache would hand
 * out the object that app/package-info.ts reads the product name from, and
 * writing a suffixed `productName` into it (as script/build.ts does for
 * out/package.json) would make every later getProductName() add the
 * development suffix again.
 */
export function readAppPackageJson<T>(): T {
  return JSON.parse(
    readFileSync(Path.join(__dirname, '..', 'app', 'package.json'), 'utf8')
  )
}
