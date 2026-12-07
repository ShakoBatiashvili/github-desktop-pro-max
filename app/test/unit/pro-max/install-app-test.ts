import assert from 'node:assert/strict'
import { spawnSync } from 'child_process'
import { mkdir, readFile, readdir, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import { describe, it, type TestContext } from 'node:test'
import { createTempDirectory } from '../../helpers/temp'

const script = resolve(__dirname, '../../../../script/pro-max/install-app.sh')
const bundleName = 'GitHub Desktop Pro Max.app'
const bundleId = 'com.shakobatiashvili.GitHubDesktopProMax'
const client = 'x-github-desktop-pro-max-client'
const auth = 'x-github-desktop-pro-max-auth'

async function bundle(
  path: string,
  {
    identifier = bundleId,
    schemes = [client, auth],
    executable = '#!/bin/sh\nexit 0\n',
  } = {}
) {
  const macOS = join(path, 'Contents', 'MacOS')
  await mkdir(macOS, { recursive: true })
  await writeFile(join(macOS, 'ProMax'), executable, { mode: 0o755 })
  await writeFile(
    join(path, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>${identifier}</string>
  <key>CFBundleExecutable</key><string>ProMax</string>
  <key>CFBundleURLTypes</key><array>
    <dict><key>CFBundleURLSchemes</key><array>
      ${schemes.map(scheme => `<string>${scheme}</string>`).join('\n      ')}
    </array></dict>
  </array>
</dict>
</plist>
`
  )
}

async function fixture(t: TestContext) {
  const root = await createTempDirectory(t)
  const bin = join(root, 'bin')
  const apps = join(root, 'Applications')
  const temp = join(root, 't')
  const source = join(root, bundleName)
  const target = join(apps, bundleName)
  await Promise.all([mkdir(bin), mkdir(apps), mkdir(temp)])
  await Promise.all([
    writeFile(
      join(bin, 'codesign'),
      `#!/bin/sh
case "$1" in
  --verify) exit "\${FAKE_CODESIGN_VERIFY:-0}" ;;
  -dvvv)
    if [ "$2" = "$PROMAX_INSTALL_DIR/${bundleName}" ]; then
      printf 'CDHash=%s\n' "\${FAKE_INSTALLED_HASH:-abc}" >&2
    else
      printf 'CDHash=abc\n' >&2
    fi
    ;;
  *) exit 2 ;;
esac
`,
      { mode: 0o755 }
    ),
    writeFile(join(bin, 'pgrep'), '#!/bin/sh\nexit "${FAKE_PGREP:-1}"\n', {
      mode: 0o755,
    }),
    writeFile(
      join(bin, 'xattr'),
      `#!/bin/sh
if [ "$1" = -p ]; then exit "\${FAKE_QUARANTINE:-1}"; fi
case "\${FAKE_QUARANTINE:-1}" in
  0) printf '%s\n' com.apple.quarantine ;;
  1) exit 0 ;;
  *) exit 2 ;;
esac
`,
      { mode: 0o755 }
    ),
    writeFile(
      join(bin, 'ditto'),
      `#!/bin/sh
target="$PROMAX_INSTALL_DIR/${bundleName}"
if [ "\${FAKE_TARGET_APPEARS:-0}" = 1 ]; then
  mkdir "$target" && printf 'another application\n' > "$target/foreign"
fi
if [ "\${FAKE_COMPETING_INSTALL:-0}" = 1 ]; then
  FAKE_COMPETING_INSTALL=0 /bin/bash "$PROMAX_INSTALL_SCRIPT" "$1" > "$TMPDIR/competing.out" 2>&1
  printf '%s\n' "$?" > "$TMPDIR/competing.status"
fi
exec /usr/bin/ditto "$@"
`,
      { mode: 0o755 }
    ),
    bundle(source),
  ])

  function run(
    args: ReadonlyArray<string> = [],
    overrides: NodeJS.ProcessEnv = {}
  ) {
    return spawnSync('/bin/bash', [script, ...args, source], {
      env: {
        PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
        PROMAX_INSTALL_DIR: apps,
        PROMAX_INSTALL_SCRIPT: script,
        TMPDIR: temp,
        ...overrides,
      },
      encoding: 'utf8',
    })
  }

  return { apps, source, target, temp, run }
}

describe('Pro Max installer', { skip: process.platform !== 'darwin' }, () => {
  it('installs a Pro Max bundle into the install directory', async t => {
    const { run, apps, source, target } = await fixture(t)
    const result = run()
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(await readdir(apps), [bundleName])
    assert.equal(
      await readFile(join(target, 'Contents', 'Info.plist'), 'utf8'),
      await readFile(join(source, 'Contents', 'Info.plist'), 'utf8')
    )
  })

  it('moves an existing Pro Max install aside before copying', async t => {
    const { run, target, temp } = await fixture(t)
    await bundle(target, { executable: '#!/bin/sh\nexit 42\n' })
    const result = run()
    assert.equal(result.status, 0, result.stderr)
    const names = await readdir(temp)
    assert.equal(names.length, 1)
    assert.match(names[0], /^promax-previous-install\.\d{14}\.app$/)
    assert.match(
      await readFile(
        join(temp, names[0], 'Contents', 'MacOS', 'ProMax'),
        'utf8'
      ),
      /exit 42/
    )
    assert.match(
      await readFile(join(target, 'Contents', 'MacOS', 'ProMax'), 'utf8'),
      /exit 0/
    )
  })

  it('refuses a bundle with another identifier', async t => {
    const { run, source, apps } = await fixture(t)
    await bundle(source, { identifier: 'invalid.example.different-app' })
    const result = run()
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /source bundle identifier/)
    assert.deepEqual(await readdir(apps), [])
  })

  it('refuses a bundle that declares a URL scheme other than the two Pro Max schemes', async t => {
    const { run, source, apps } = await fixture(t)
    await bundle(source, { schemes: [client, auth, 'some-other-scheme'] })
    const result = run()
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /two Pro Max URL schemes/)
    assert.deepEqual(await readdir(apps), [])
  })

  it('refuses to replace an installed app with another identifier', async t => {
    const { run, target, temp } = await fixture(t)
    await bundle(target, { identifier: 'invalid.example.different-app' })
    const result = run()
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /existing path/)
    assert.match(
      await readFile(join(target, 'Contents', 'Info.plist'), 'utf8'),
      /invalid\.example\.different-app/
    )
    assert.deepEqual(await readdir(temp), [])
  })

  it('refuses while GitHub Desktop Pro Max is running', async t => {
    const { run, apps } = await fixture(t)
    const result = run([], { FAKE_PGREP: '0' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /Quit GitHub Desktop Pro Max first/)
    assert.deepEqual(await readdir(apps), [])
  })

  it('refuses a bundle whose signature does not verify', async t => {
    const { run, apps } = await fixture(t)
    const result = run([], { FAKE_CODESIGN_VERIFY: '1' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /source bundle signature/)
    assert.deepEqual(await readdir(apps), [])
  })

  it('fails when the copied app carries a quarantine attribute', async t => {
    const { run, target, temp } = await fixture(t)
    await bundle(target, { executable: '#!/bin/sh\nexit 42\n' })
    const result = run([], { FAKE_QUARANTINE: '0' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /quarantine attribute/)
    assert.match(
      await readFile(join(target, 'Contents', 'MacOS', 'ProMax'), 'utf8'),
      /exit 42/
    )
    assert.deepEqual(await readdir(temp), [])
  })

  it('restores the previous install when the final CDHash differs', async t => {
    const { run, apps, target, temp } = await fixture(t)
    await bundle(target, { executable: '#!/bin/sh\nexit 42\n' })
    const result = run([], { FAKE_INSTALLED_HASH: 'different' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /installed bundle failed.*CDHash/)
    assert.match(
      await readFile(join(target, 'Contents', 'MacOS', 'ProMax'), 'utf8'),
      /exit 42/
    )
    assert.deepEqual(await readdir(apps), [bundleName])
    assert.deepEqual(await readdir(temp), [])
  })

  it('preserves a different app that appears while the new bundle is copied', async t => {
    const { run, apps, target, temp } = await fixture(t)
    const result = run([], { FAKE_TARGET_APPEARS: '1' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /existing path/)
    assert.equal(
      await readFile(join(target, 'foreign'), 'utf8'),
      'another application\n'
    )
    assert.deepEqual(await readdir(apps), [bundleName])
    assert.deepEqual(await readdir(temp), [])
  })

  it('serializes replacements at a shared destination', async t => {
    const { run, apps, target, temp } = await fixture(t)
    await bundle(target, { executable: '#!/bin/sh\nexit 42\n' })
    const result = run([], { FAKE_COMPETING_INSTALL: '1' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(await readFile(join(temp, 'competing.status'), 'utf8'), '1\n')
    assert.match(
      await readFile(join(temp, 'competing.out'), 'utf8'),
      /install is already in progress/
    )
    assert.deepEqual(await readdir(apps), [bundleName])
    assert.deepEqual(await readdir(target), ['Contents'])
    const backups = (await readdir(temp)).filter(name => name.endsWith('.app'))
    assert.equal(backups.length, 1)
    assert.match(
      await readFile(
        join(temp, backups[0], 'Contents', 'MacOS', 'ProMax'),
        'utf8'
      ),
      /exit 42/
    )
  })

  it('refuses a copy whose quarantine attributes cannot be read', async t => {
    const { run, apps } = await fixture(t)
    const result = run([], { FAKE_QUARANTINE: '2' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /could not read.*quarantine/i)
    assert.deepEqual(await readdir(apps), [])
  })

  it('a dry run checks everything and changes nothing', async t => {
    const { run, apps, target, temp } = await fixture(t)
    await bundle(target, { executable: '#!/bin/sh\nexit 42\n' })
    const before = await readdir(apps)
    const result = run(['--dry-run'])
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /Would copy/)
    assert.deepEqual(await readdir(apps), before)
    assert.match(
      await readFile(join(target, 'Contents', 'MacOS', 'ProMax'), 'utf8'),
      /exit 42/
    )
    assert.deepEqual(await readdir(temp), [])
  })

  it('refuses an unknown option with exit 2', async t => {
    const { run, apps } = await fixture(t)
    assert.equal(run(['--invalid']).status, 2)
    assert.deepEqual(await readdir(apps), [])
  })
})
