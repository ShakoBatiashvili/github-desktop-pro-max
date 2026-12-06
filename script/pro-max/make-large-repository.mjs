#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const scriptPath = fileURLToPath(import.meta.url)
const repositoryRoot = resolve(dirname(scriptPath), '../..')
const marker = '.git/promax-large-repository.json'

function contains(root, candidate) {
  const path = relative(root, candidate)
  return (
    path === '' ||
    (path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path))
  )
}

export function isInsideProtected(target, homes) {
  return homes.some(home =>
    contains(
      resolve(home, 'Library', 'Application Support').toLowerCase(),
      resolve(target).toLowerCase()
    )
  )
}

// Resolve the nearest existing ancestor so a symlink cannot direct creation
// into the repository or an application profile.
function physicalPath(target) {
  if (existsSync(target)) {
    return realpathSync(target)
  }
  const parent = dirname(target)
  return join(physicalPath(parent), relative(parent, target))
}

function positiveInteger(value, flag, minimum = 1) {
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) < minimum
  ) {
    throw new Error(flag + ' must be an integer of at least ' + minimum)
  }
  return Number(value)
}

function main() {
  let requested, settings, reuse
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: {
        files: { type: 'string', default: '100000' },
        'per-directory': { type: 'string', default: '100' },
        'storm-files': { type: 'string', default: '10000' },
        reuse: { type: 'boolean', default: false },
      },
    })
    if (positionals.length !== 1) {
      throw new Error('expected one target directory')
    }
    requested = positionals[0]
    settings = {
      files: positiveInteger(values.files, '--files'),
      perDirectory: positiveInteger(values['per-directory'], '--per-directory'),
      stormFiles: positiveInteger(values['storm-files'], '--storm-files'),
    }
    if (settings.stormFiles > settings.files) {
      throw new Error('--storm-files must not exceed --files')
    }
    reuse = values.reuse
  } catch (error) {
    console.error(error.message)
    console.error(
      'Usage: make-large-repository.mjs <absolute target> [--files N] [--per-directory N] [--storm-files N] [--reuse]'
    )
    return 2
  }

  try {
    if (!isAbsolute(requested)) {
      throw new Error('The target must be absolute')
    }

    const homes = [homedir(), userInfo().homedir]
    if (isInsideProtected(requested, homes)) {
      throw new Error('The target is in a protected directory')
    }

    const target = physicalPath(resolve(requested))
    if (
      isInsideProtected(target, homes) ||
      contains(realpathSync(repositoryRoot).toLowerCase(), target.toLowerCase())
    ) {
      throw new Error('The target is in a protected directory')
    }

    if (existsSync(target) && readdirSync(target).length > 0) {
      if (!reuse) {
        throw new Error(
          'The target is not empty. Use --reuse for an existing fixture.'
        )
      }
      const previous = JSON.parse(readFileSync(join(target, marker), 'utf8'))
      if (
        !Object.entries(settings).every(
          ([key, value]) => previous[key] === value
        )
      ) {
        throw new Error(
          'The fixture marker does not match the requested settings'
        )
      }
      console.log('reused ' + target)
      return 0
    }

    const started = performance.now()
    mkdirSync(join(target, 'files'), { recursive: true })
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
      ),
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Pro Max E2E',
      GIT_AUTHOR_EMAIL: 'e2e@example.invalid',
      GIT_COMMITTER_NAME: 'Pro Max E2E',
      GIT_COMMITTER_EMAIL: 'e2e@example.invalid',
    }
    const git = (...args) =>
      execFileSync('git', args, {
        cwd: target,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      })

    const directory = index =>
      join(
        target,
        'files',
        'd' + String(Math.floor(index / settings.perDirectory)).padStart(4, '0')
      )
    const filename = index =>
      join(directory(index), 'f' + String(index).padStart(6, '0') + '.txt')

    git('init', '-b', 'main')
    for (let index = 0; index < settings.files; index++) {
      if (index % settings.perDirectory === 0) {
        mkdirSync(directory(index))
      }
      writeFileSync(filename(index), 'file ' + index + '\n', { flag: 'wx' })
    }
    git('add', '--', 'files')
    git('commit', '--quiet', '-m', 'Create large repository fixture')
    git('switch', '-c', 'storm')
    for (let index = 0; index < settings.stormFiles; index++) {
      writeFileSync(filename(index), 'storm ' + index + '\n')
    }
    git('add', '--', 'files')
    git('commit', '--quiet', '-m', 'Change the storm fixture files')
    git('switch', 'main')
    writeFileSync(join(target, marker), JSON.stringify(settings) + '\n', {
      flag: 'wx',
    })

    console.log(
      JSON.stringify({
        target,
        files: settings.files,
        directories: Math.ceil(settings.files / settings.perDirectory),
        seconds: Math.round(performance.now() - started) / 1000,
      })
    )
    return 0
  } catch (error) {
    console.error(error.message)
    return 1
  }
}

if (import.meta.main) {
  process.exitCode = main()
}
