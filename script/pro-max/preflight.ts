/**
 * Pro Max preflight: a static check that fails when the tree still contains
 * identifiers that belong to the upstream apps this one was forked from (URL
 * schemes, bundle IDs, hosts, hardcoded OAuth credentials, ...). Running the
 * app with them could take over the original app's links or touch its
 * keychain items. The rules themselves live in preflight-rules.ts.
 *
 * Scans every tracked file (skipping binaries and lockfiles) and any built
 * Info.plist under dist/. Prints `path:line rule-id` for each hit and exits 1
 * when there is at least one.
 */

import { execFile } from 'child_process'
import { lstat, readdir, readFile } from 'fs/promises'
import { basename, join, relative, sep } from 'path'
import { promisify } from 'util'

import allowlist from './preflight-allowlist.json'
import {
  defaultRules,
  findForbiddenStrings,
  IPreflightFile,
} from './preflight-rules'

const execFileAsync = promisify(execFile)

const repositoryRoot = join(__dirname, '..', '..')

/** Generated files that are not authored here and are never worth scanning. */
const lockfileNames = new Set(['package-lock.json', 'yarn.lock'])

const isNotFound = (e: unknown) =>
  (e as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'

const toPosixPath = (path: string) => path.split(sep).join('/')

/** Same heuristic git uses: a NUL byte in the first 8000 bytes. */
const looksBinary = (buffer: Buffer) => buffer.subarray(0, 8000).includes(0)

async function listTrackedFiles() {
  const { stdout } = await execFileAsync('git', ['ls-files', '-z'], {
    cwd: repositoryRoot,
    maxBuffer: 256 * 1024 * 1024,
  })
  return stdout.split('\0').filter(path => path.length > 0)
}

/**
 * Reads a file as text. Returns `undefined` for anything that is not a regular
 * file (submodules, symlinks), for files deleted from the working tree and for
 * binaries, and `'binary'` when `reportBinary` is set and the file is binary.
 */
async function readTextFile(
  path: string,
  reportBinary = false
): Promise<IPreflightFile | 'binary' | undefined> {
  const absolutePath = join(repositoryRoot, path)

  try {
    if (!(await lstat(absolutePath)).isFile()) {
      return undefined
    }

    const buffer = await readFile(absolutePath)
    if (looksBinary(buffer)) {
      return reportBinary ? 'binary' : undefined
    }
    return { path, content: buffer.toString('utf8') }
  } catch (e) {
    if (isNotFound(e)) {
      return undefined
    }
    throw e
  }
}

/** Finds Info.plist files below `directory`, without following symlinks. */
async function findInfoPlists(directory: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (e) {
    if (isNotFound(e)) {
      return []
    }
    throw e
  }

  const found: string[] = []
  for (const entry of entries) {
    const entryPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') {
        found.push(...(await findInfoPlists(entryPath)))
      }
    } else if (entry.isFile() && entry.name === 'Info.plist') {
      found.push(entryPath)
    }
  }
  return found
}

async function main() {
  const files: IPreflightFile[] = []

  for (const path of await listTrackedFiles()) {
    if (lockfileNames.has(basename(path))) {
      continue
    }
    const file = await readTextFile(path)
    if (file !== undefined && file !== 'binary') {
      files.push(file)
    }
  }
  const trackedCount = files.length

  // Built plists are the final word on which URL schemes and bundle IDs ship.
  // A binary plist cannot be scanned, so it fails the check rather than pass.
  const unscannable: string[] = []
  const plistPaths = await findInfoPlists(join(repositoryRoot, 'dist'))
  for (const plistPath of plistPaths) {
    const path = toPosixPath(relative(repositoryRoot, plistPath))
    const file = await readTextFile(path, true)
    if (file === 'binary') {
      unscannable.push(path)
    } else if (file !== undefined) {
      files.push(file)
    }
  }

  const hits = findForbiddenStrings(files, defaultRules, allowlist)

  for (const hit of hits) {
    console.log(`${hit.path}:${hit.line} ${hit.rule}`)
  }
  for (const path of unscannable) {
    console.error(`${path}: binary Info.plist cannot be scanned`)
  }

  const scanned = `${trackedCount} tracked file(s), ${plistPaths.length} built Info.plist file(s)`
  if (hits.length === 0 && unscannable.length === 0) {
    console.log(`preflight: OK (scanned ${scanned})`)
    return
  }

  if (hits.length > 0) {
    const fileCount = new Set(hits.map(h => h.path)).size
    console.log(
      `\npreflight: ${hits.length} hit(s) in ${fileCount} file(s) (scanned ${scanned})`
    )
    for (const rule of defaultRules) {
      const count = hits.filter(h => h.rule === rule.id).length
      if (count > 0) {
        console.log(`  ${rule.id}: ${count}  (${rule.description})`)
      }
    }
  }
  process.exitCode = 1
}

main().catch(e => {
  console.error(e)
  process.exitCode = 2
})
