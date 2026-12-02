#!/usr/bin/env node
/**
 * Regenerates every application-icon asset from the hand-written SVG sources
 * in docs/pro-max:
 *
 *   docs/pro-max/ICON.svg      production builds  -> app/static/logos/prod
 *   docs/pro-max/ICON-dev.svg  development builds -> app/static/logos/dev
 *
 * For each variant it writes
 *   - icon-logo-legacy.icns      (iconutil, from PNGs rendered at every size)
 *   - icon-logo.icon/            (Icon Composer package: icon.json + layer SVGs)
 *   - Assets.car                 (compiled from that package with actool)
 * and, from the production variant, app/static/common/logo.png (512 px, shown
 * in the About dialog).
 *
 * Usage: node script/pro-max/make-icons.mjs [--only=prod|dev] [--no-car]
 *                                           [--debug-dir=<dir>]
 *
 *   --only        regenerate just one variant (the common logo needs prod)
 *   --no-car      skip the actool step (it needs Xcode 26 or newer)
 *   --debug-dir   also keep every rendered PNG and actool's own .icns there
 *
 * Needs macOS only: sips rasterizes the SVG (CoreSVG, so the SVG sources stick
 * to plain shapes, gradients and opacity), iconutil builds the .icns and,
 * for Assets.car, Xcode's actool. It has no npm dependencies. The SVG is
 * rendered at each target size (rather than scaling one big bitmap) so the
 * small sizes stay crisp. The PNG, .icns and .icon outputs are reproducible
 * byte for byte; Assets.car is not (actool stamps it with the build time), so
 * regenerate it only when the artwork changes.
 */
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
)

const variants = [
  {
    name: 'prod',
    svg: path.join(repoRoot, 'docs/pro-max/ICON.svg'),
    outDir: path.join(repoRoot, 'app/static/logos/prod'),
  },
  {
    name: 'dev',
    svg: path.join(repoRoot, 'docs/pro-max/ICON-dev.svg'),
    outDir: path.join(repoRoot, 'app/static/logos/dev'),
  },
]

/** Where the About dialog looks for the logo (see app/src/ui/about). */
const aboutLogoPath = path.join(repoRoot, 'app/static/common/logo.png')
const aboutLogoSize = 512

/** iconutil's required file names and the pixel size behind each one. */
const iconsetEntries = {
  'icon_16x16.png': 16,
  'icon_16x16@2x.png': 32,
  'icon_32x32.png': 32,
  'icon_32x32@2x.png': 64,
  'icon_128x128.png': 128,
  'icon_128x128@2x.png': 256,
  'icon_256x256.png': 256,
  'icon_256x256@2x.png': 512,
  'icon_512x512.png': 512,
  'icon_512x512@2x.png': 1024,
}

/** Renders this size and smaller use the simplified small-size drawing. */
const smallRenderMaxSize = 64

/** How far (in 1024 units) the outer panes move apart in a small render. */
const smallRenderPaneShift = 22

/** Groups of the SVG, front to back, that become Icon Composer layers. */
const layerGroupIds = ['badge', 'pane-c', 'pane-b', 'pane-a']

/** The Icon Composer package name; build.ts and info.plist refer to it. */
const iconName = 'icon-logo'

function parseArgs(argv) {
  const options = { only: null, car: true, debugDir: null }
  for (const arg of argv) {
    if (arg.startsWith('--only=')) {
      options.only = arg.slice('--only='.length)
      if (!variants.some(v => v.name === options.only)) {
        fail(`--only must be one of: ${variants.map(v => v.name).join(', ')}`)
      }
    } else if (arg === '--no-car') {
      options.car = false
    } else if (arg.startsWith('--debug-dir=')) {
      options.debugDir = path.resolve(arg.slice('--debug-dir='.length))
    } else {
      fail(`Unknown argument: ${arg}`)
    }
  }
  return options
}

function fail(message) {
  console.error(`make-icons: ${message}`)
  process.exit(1)
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options })
  if (result.error || result.status !== 0) {
    const detail = result.error?.message ?? `${result.stdout}\n${result.stderr}`
    throw new Error(`${command} ${args.join(' ')} failed:\n${detail}`)
  }
  return result
}

/**
 * The simplified drawing for small renders: fine detail (class="detail") is
 * dropped and the back and front panes move apart a little, so the three
 * panes stay legible at 16 and 32 px.
 */
function smallDrawing(svgSource) {
  const shift = smallRenderPaneShift
  return svgSource
    .replace(/<g id="[^"]*" class="detail"[^>]*>[\s\S]*?<\/g>/g, '')
    .replace(/<(rect|path|circle|ellipse)\b[^>]*\sclass="detail"[^>]*\/>/g, '')
    .replace(
      '<g id="pane-a">',
      `<g id="pane-a" transform="translate(${-shift} ${-shift})">`
    )
    .replace(
      '<g id="pane-c">',
      `<g id="pane-c" transform="translate(${shift} ${shift})">`
    )
}

/** Renders the SVG as a size x size PNG with a transparent background. */
function renderPng(svgSource, size, workDir, outFile) {
  const drawing =
    size <= smallRenderMaxSize ? smallDrawing(svgSource) : svgSource
  // sips renders an SVG at the size given by the root's width and height.
  const sized = drawing.replace(/<svg\b([^>]*)>/, (_, attrs) => {
    const cleaned = attrs
      .replace(/\swidth="[^"]*"/, '')
      .replace(/\sheight="[^"]*"/, '')
    return `<svg${cleaned} width="${size}" height="${size}">`
  })
  const input = path.join(workDir, `render-${size}.svg`)
  writeFileSync(input, sized)
  run('sips', ['-s', 'format', 'png', input, '--out', outFile])
  rmSync(input)
}

function hexToSrgb(hex) {
  const n = hex.replace('#', '')
  return [0, 2, 4].map(i => (parseInt(n.slice(i, i + 2), 16) / 255).toFixed(5))
}

/** The squircle gradient from the SVG, expressed as an Icon Composer fill. */
function iconFill(svgSource) {
  const gradient = svgSource.match(
    /<linearGradient id="body"([^>]*)>([\s\S]*?)<\/linearGradient>/
  )
  if (gradient === null) {
    throw new Error('ICON svg has no linearGradient#body')
  }
  const attr = name =>
    Number(gradient[1].match(new RegExp(`${name}="([^"]+)"`))[1])
  const [bodyMin, bodySize] = [100, 824]
  const stops = [
    ...gradient[2].matchAll(/stop-color="(#[0-9A-Fa-f]{6})"/g),
  ].map(m => `srgb:${hexToSrgb(m[1]).join(',')},1.00000`)
  return {
    'linear-gradient': stops,
    orientation: {
      start: {
        x: Number(((attr('x1') - bodyMin) / bodySize).toFixed(3)),
        y: Number(((attr('y1') - bodyMin) / bodySize).toFixed(3)),
      },
      stop: {
        x: Number(((attr('x2') - bodyMin) / bodySize).toFixed(3)),
        y: Number(((attr('y2') - bodyMin) / bodySize).toFixed(3)),
      },
    },
  }
}

/**
 * The inner markup of g#<id>, without the elements that only make sense in the
 * flat icon (data-flat), or null if the group does not exist.
 */
function groupMarkup(svgSource, id) {
  const match = svgSource.match(
    new RegExp(`<g id="${id}"[^>]*>([\\s\\S]*?)</g>`)
  )
  if (match === null) {
    return null
  }
  return match[1]
    .replace(/<(rect|path|circle|ellipse)\b[^>]*\sdata-flat[^>]*\/>/g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
    .join('\n  ')
}

/** Writes the Icon Composer package: one 1024 pt layer per SVG group. */
function writeIconPackage(svgSource, outDir) {
  const packageDir = path.join(outDir, `${iconName}.icon`)
  rmSync(packageDir, { recursive: true, force: true })
  mkdirSync(path.join(packageDir, 'Assets'), { recursive: true })

  const groups = []
  for (const id of layerGroupIds) {
    const markup = groupMarkup(svgSource, id)
    if (markup === null) {
      continue
    }
    // Map the 824 pt body of the flat icon onto the full 1024 pt canvas: the
    // system draws its own squircle and background there.
    const layer =
      `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="100 100 824 824">\n` +
      `  ${markup}\n</svg>\n`
    writeFileSync(path.join(packageDir, 'Assets', `${id}.svg`), layer)
    groups.push({
      layers: [
        {
          'image-name': `${id}.svg`,
          name: id,
          position: { scale: 1, 'translation-in-points': [0, 0] },
        },
      ],
      name: id,
      shadow: { kind: 'neutral', opacity: 0.35 },
      translucency: { enabled: false, value: 0.5 },
    })
  }

  const manifest = {
    fill: iconFill(svgSource),
    groups,
    'supported-platforms': { squares: ['macOS'] },
  }
  writeFileSync(
    path.join(packageDir, 'icon.json'),
    JSON.stringify(manifest, null, 2) + '\n'
  )
}

/**
 * actool sometimes ignores where it is run and compiles the package it saw
 * first (see the note in build-icon-assets.sh), so check that the catalog
 * really holds this variant: its first gradient colour must be in there.
 */
function assertCatalogMatches(carPath, fill, variantName) {
  const [first] = fill['linear-gradient'][0].replace('srgb:', '').split(',')
  const wanted = Number(first)
  const info = JSON.parse(run('xcrun', ['assetutil', '--info', carPath]).stdout)
  const found = info.some(
    asset =>
      asset.AssetType === 'Color' &&
      asset.Colorspace === 'srgb' &&
      Math.abs(asset['Color components'][0] - wanted) < 0.002
  )
  if (!found) {
    throw new Error(
      `The compiled ${variantName} Assets.car does not hold the ${variantName} icon colours. ` +
        'actool compiled another package; run each variant on its own: ' +
        `node script/pro-max/make-icons.mjs --only=${variantName}`
    )
  }
}

/** Compiles the package into Assets.car, like script/build-icon-assets.sh. */
function compileAssetCatalog(outDir, scratchDir, debugDir, variantName, fill) {
  const compiled = path.join(scratchDir, `car-${variantName}`)
  mkdirSync(compiled, { recursive: true })
  run(
    'xcrun',
    [
      'actool',
      path.join(outDir, `${iconName}.icon`),
      '--compile',
      compiled,
      '--output-format',
      'human-readable-text',
      '--notices',
      '--warnings',
      '--errors',
      '--output-partial-info-plist',
      path.join(compiled, 'Info.plist'),
      '--app-icon',
      iconName,
      '--include-all-app-icons',
      '--enable-on-demand-resources',
      'NO',
      '--development-region',
      'en',
      '--target-device',
      'mac',
      '--minimum-deployment-target',
      '26.0',
      '--platform',
      'macosx',
    ],
    { cwd: outDir }
  )
  assertCatalogMatches(path.join(compiled, 'Assets.car'), fill, variantName)
  copyFileSync(
    path.join(compiled, 'Assets.car'),
    path.join(outDir, 'Assets.car')
  )
  if (debugDir !== null) {
    // actool also renders a flat .icns; we ship our own (iconutil) one.
    copyFileSync(
      path.join(compiled, `${iconName}.icns`),
      path.join(debugDir, `${variantName}-actool.icns`)
    )
  }
}

function buildVariant(variant, options, scratchDir) {
  const svgSource = readFileSync(variant.svg, 'utf8')

  const pngs = new Map()
  for (const size of new Set(Object.values(iconsetEntries))) {
    const file = path.join(scratchDir, `${variant.name}-${size}.png`)
    renderPng(svgSource, size, scratchDir, file)
    pngs.set(size, file)
    if (options.debugDir !== null) {
      copyFileSync(
        file,
        path.join(options.debugDir, `${variant.name}-${size}.png`)
      )
    }
  }

  const iconset = path.join(scratchDir, `${variant.name}.iconset`)
  mkdirSync(iconset, { recursive: true })
  for (const [name, size] of Object.entries(iconsetEntries)) {
    copyFileSync(pngs.get(size), path.join(iconset, name))
  }
  mkdirSync(variant.outDir, { recursive: true })
  run('iconutil', [
    '-c',
    'icns',
    '-o',
    path.join(variant.outDir, 'icon-logo-legacy.icns'),
    iconset,
  ])

  if (variant.name === 'prod') {
    copyFileSync(pngs.get(aboutLogoSize), aboutLogoPath)
  }

  writeIconPackage(svgSource, variant.outDir)
  if (options.car) {
    compileAssetCatalog(
      variant.outDir,
      scratchDir,
      options.debugDir,
      variant.name,
      iconFill(svgSource)
    )
  }
  console.log(
    `make-icons: ${variant.name} done (${path.relative(
      repoRoot,
      variant.outDir
    )})`
  )
}

function main() {
  if (process.platform !== 'darwin') {
    fail('This script needs macOS (sips, iconutil, and actool for Assets.car).')
  }
  const options = parseArgs(process.argv.slice(2))
  if (options.debugDir !== null) {
    mkdirSync(options.debugDir, { recursive: true })
  }
  const scratchDir = mkdtempSync(path.join(tmpdir(), 'pro-max-icons-'))
  try {
    for (const variant of variants) {
      if (options.only === null || options.only === variant.name) {
        buildVariant(variant, options, scratchDir)
      }
    }
  } finally {
    rmSync(scratchDir, { recursive: true, force: true })
  }
}

main()
