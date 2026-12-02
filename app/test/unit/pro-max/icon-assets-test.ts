import assert from 'node:assert'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, it } from 'node:test'
import { inflateSync } from 'node:zlib'
import { proMaxLogo } from '../../../src/ui/octicons/pro-max-logo'

// GitHub Desktop Pro Max must not ship GitHub's or Desktop Plus's logo
// artwork: neither the GitHub Desktop application icon nor the icon of the
// app this one was forked from. These tests check that the icon assets the
// build and the UI load exist and are well formed, and that nothing under
// app/static (or the in-app logo glyph) matches a known upstream logo by
// checksum. The checksums come from a committed fixture (digests only).

const repoRoot = join(__dirname, '../../../..')
const staticRoot = join(repoRoot, 'app/static')
const variants = ['prod', 'dev'] as const

interface IForbiddenEntry {
  readonly ref: string
  readonly path: string
  readonly sha256: string
}

const forbidden: {
  readonly files: ReadonlyArray<IForbiddenEntry>
  readonly glyphPaths: ReadonlyArray<IForbiddenEntry>
} = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/forbidden-logo-hashes.json'), 'utf8')
)

const sha256 = (data: Buffer | string) =>
  createHash('sha256').update(data).digest('hex')

const readRepoFile = (path: string) =>
  readFileSync(join(repoRoot, path), 'utf8')

const pngSignature = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
])

/** Reads the header and the first pixel (RGBA) of an 8-bit RGBA PNG. */
function readPng(file: string) {
  const data = readFileSync(file)
  assert.ok(data.subarray(0, 8).equals(pngSignature), `${file} is not a PNG`)

  let offset = 8
  let header: Buffer | undefined
  const idat = new Array<Buffer>()
  while (offset < data.length) {
    const length = data.readUInt32BE(offset)
    const type = data.toString('ascii', offset + 4, offset + 8)
    const body = data.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      header = body
    } else if (type === 'IDAT') {
      idat.push(body)
    }
    offset += 12 + length
  }
  assert.ok(header !== undefined, `${file} has no IHDR chunk`)

  // Whatever the filter of the first scanline, the first pixel decodes to
  // itself (there is no pixel to its left or above), so its bytes follow the
  // filter byte as they are.
  const scanlines = inflateSync(Buffer.concat(idat))
  return {
    width: header.readUInt32BE(0),
    height: header.readUInt32BE(4),
    bitDepth: header[8],
    colorType: header[9],
    firstPixel: [...scanlines.subarray(1, 5)],
  }
}

/** Lists the entries of an .icns file: [four-character type, length]. */
function readIcnsEntries(file: string) {
  const data = readFileSync(file)
  assert.equal(
    data.toString('ascii', 0, 4),
    'icns',
    `${file} lacks the icns magic`
  )
  assert.equal(data.readUInt32BE(4), data.length, `${file} has a wrong length`)

  const entries = new Array<[string, number]>()
  for (let offset = 8; offset < data.length; ) {
    const length = data.readUInt32BE(offset + 4)
    entries.push([data.toString('ascii', offset, offset + 4), length])
    offset += length
  }
  return entries
}

function listFiles(dir: string): ReadonlyArray<string> {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name))
}

describe('icon assets', () => {
  describe('files the build and the UI load', () => {
    it('are referenced by script/build.ts and script/info.plist as expected', () => {
      const build = readRepoFile('script/build.ts')
      assert.ok(build.includes("'Assets.car'"))
      assert.ok(build.includes("'icon-logo-legacy.icns'"))
      assert.ok(
        readRepoFile('script/info.plist').includes('<string>icon-logo</string>')
      )
      assert.ok(
        readRepoFile('app/src/ui/about/about.tsx').includes("'static/logo.png'")
      )
    })

    for (const variant of variants) {
      it(`has the ${variant} Assets.car, .icns and Icon Composer package`, () => {
        const dir = join(staticRoot, 'logos', variant)
        for (const name of ['Assets.car', 'icon-logo-legacy.icns']) {
          assert.ok(
            existsSync(join(dir, name)),
            `${variant}/${name} is missing`
          )
        }

        // The package name must match CFBundleIconName (script/info.plist) so
        // the compiled catalog is found at runtime.
        const manifestPath = join(dir, 'icon-logo.icon/icon.json')
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
        assert.ok(manifest.groups.length > 0)
        for (const group of manifest.groups) {
          for (const layer of group.layers) {
            assert.ok(
              existsSync(
                join(dir, 'icon-logo.icon/Assets', layer['image-name'])
              ),
              `${variant} layer ${layer['image-name']} is missing`
            )
          }
        }
      })

      it(`has a well formed ${variant} .icns`, () => {
        const types = readIcnsEntries(
          join(staticRoot, 'logos', variant, 'icon-logo-legacy.icns')
        ).map(([type]) => type)
        // The 16 to 1024 px images, under the type codes iconutil writes.
        for (const type of [
          'ic04',
          'ic05',
          'ic07',
          'ic08',
          'ic09',
          'ic10',
          'ic11',
          'ic12',
          'ic13',
          'ic14',
        ]) {
          assert.ok(types.includes(type), `${variant} .icns lacks ${type}`)
        }
      })
    }

    it('keeps the development icon apart from the production one', () => {
      for (const name of [
        'Assets.car',
        'icon-logo-legacy.icns',
        'icon-logo.icon/icon.json',
      ]) {
        assert.notEqual(
          sha256(readFileSync(join(staticRoot, 'logos/prod', name))),
          sha256(readFileSync(join(staticRoot, 'logos/dev', name))),
          `${name} is the same in prod and dev`
        )
      }
    })

    it('compiles each Assets.car from its own icon package', () => {
      // actool can silently compile the wrong package (see make-icons.mjs).
      // The layer names are stored as plain strings in the catalog; only the
      // development icon has a "badge" layer.
      const carText = (variant: string) =>
        readFileSync(join(staticRoot, 'logos', variant, 'Assets.car')).toString(
          'latin1'
        )
      const prod = carText('prod')
      const dev = carText('dev')
      assert.ok(prod.includes('icon-logo_Assets/pane-a'))
      assert.ok(dev.includes('icon-logo_Assets/pane-a'))
      assert.ok(dev.includes('icon-logo_Assets/badge'))
      assert.ok(!prod.includes('icon-logo_Assets/badge'))
    })

    it('has an About dialog logo that is a transparent-cornered 512 px PNG', () => {
      const png = readPng(join(staticRoot, 'common/logo.png'))
      assert.equal(png.width, 512)
      assert.equal(png.height, 512)
      assert.equal(png.bitDepth, 8)
      assert.equal(png.colorType, 6, 'expected RGBA')
      assert.equal(png.firstPixel[3], 0, 'the corner should be transparent')
    })

    it('no longer ships the Windows-only icon and installer splash', () => {
      for (const path of [
        'logos/prod/icon-logo.ico',
        'logos/dev/icon-logo.ico',
        'logos/win32-installer-splash.gif',
      ]) {
        assert.equal(
          existsSync(join(staticRoot, path)),
          false,
          `${path} should be gone`
        )
      }
    })
  })

  describe('source artwork', () => {
    for (const name of ['ICON.svg', 'ICON-dev.svg']) {
      it(`${name} is hand-written vector art with the parts make-icons.mjs reads`, () => {
        const svg = readRepoFile(`docs/pro-max/${name}`)
        for (const part of [
          'linearGradient id="body"',
          'g id="pane-a"',
          'g id="pane-b"',
          'g id="pane-c"',
        ]) {
          assert.ok(svg.includes(part), `${name} lacks ${part}`)
        }
        assert.ok(
          !/<image\b|href=|data:image/.test(svg),
          `${name} embeds a bitmap or reference`
        )
      })
    }
  })

  describe('no known upstream logo ships', () => {
    it('has a fixture that covers the old icon assets', () => {
      assert.ok(forbidden.files.length >= 40)
      const refs = new Set(forbidden.files.map(f => f.ref))
      assert.ok(refs.has('upstream/development'))
      assert.ok(refs.has('plus/main'))
      assert.ok(
        forbidden.files.some(
          f => f.path === 'app/static/logos/prod/icon-logo-legacy.icns'
        )
      )
    })

    it('has no file under app/static that matches a known upstream logo by checksum', () => {
      const byDigest = new Map(forbidden.files.map(f => [f.sha256, f]))
      const files = listFiles(staticRoot)
      assert.ok(files.length > 0)
      for (const file of files) {
        const match = byDigest.get(sha256(readFileSync(file)))
        assert.equal(
          match,
          undefined,
          `${relative(repoRoot, file).split(sep).join('/')} is identical to ${
            match?.path
          } at ${match?.ref}`
        )
      }
    })

    it('uses a logo glyph that is not an upstream one', () => {
      assert.equal(proMaxLogo.w, 16)
      assert.equal(proMaxLogo.h, 16)
      assert.ok(proMaxLogo.p.length > 0)

      const known = new Set(forbidden.glyphPaths.map(g => g.sha256))
      assert.ok(known.size > 0)
      for (const path of proMaxLogo.p) {
        assert.ok(
          !known.has(sha256(path)),
          'the logo glyph path matches an upstream one'
        )
      }
    })
  })
})
