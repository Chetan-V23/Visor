const { execFileSync } = require('node:child_process')
const {
  copyFileSync, mkdirSync, mkdtempSync, readdirSync,
  renameSync, rmSync, symlinkSync
} = require('node:fs')
const { createRequire } = require('node:module')
const { basename, dirname, extname, join, resolve } = require('node:path')
const { stageRuntime } = require('./stage-runtime.cjs')

const root = resolve(__dirname, '../../..')
const desktop = join(root, 'apps', 'desktop')
const desktopRequire = createRequire(join(desktop, 'package.json'))
const product = 'Visor'
const bundleId = 'app.visor.desktop'
const identity = process.env.VISOR_MAC_SIGN_IDENTITY || '-'

function run(file, args) {
  return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
}

function writePlistValue(file, key, value) {
  run('/usr/bin/plutil', ['-replace', key, '-string', value, file])
}

function sign(path, { entitlements, appCode = true } = {}) {
  const args = ['--force', '--sign', identity]
  if (identity !== '-') {
    args.push('--timestamp')
    if (appCode) args.push('--options', 'runtime')
  }
  if (entitlements) args.push('--entitlements', entitlements)
  run('/usr/bin/codesign', [...args, path])
}

function prepareResources(app, electron, abi, version) {
  const resources = join(app, 'Contents', 'Resources')
  for (const name of ['LICENSE', 'LICENSES.chromium.html']) {
    copyFileSync(join(dirname(resolve(electron, '../../..')), name), join(resources, name))
  }
  sign(stageRuntime({ resources, abi, version }))
}

function signApp(app, entitlements) {
  const frameworks = join(app, 'Contents', 'Frameworks')
  for (const name of readdirSync(frameworks)) {
    const path = join(frameworks, name)
    if (extname(name) === '.app') {
      const info = join(path, 'Contents', 'Info.plist')
      const identifier = run('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', info])
      writePlistValue(info, 'CFBundleIdentifier', identifier.replace(/^com\.github\.Electron/, bundleId))
      sign(path, { entitlements })
    } else if (extname(name) === '.framework') {
      if (name === 'Electron Framework.framework') {
        const libraries = join(path, 'Versions', 'Current', 'Libraries')
        for (const file of readdirSync(libraries)) {
          if (extname(file) === '.dylib') sign(join(libraries, file))
        }
      }
      if (name === 'Squirrel.framework') sign(join(path, 'Versions', 'Current', 'Resources', 'ShipIt'))
      sign(path, { entitlements: name === 'Electron Framework.framework' ? entitlements : undefined })
    }
  }
  sign(app, { entitlements })
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
}

function main() {
  if (process.platform !== 'darwin') throw new Error('Build the Visor disk image on macOS.')
  const electron = desktopRequire('electron')
  const template = resolve(electron, '../../..')
  const { arch, abi } = JSON.parse(execFileSync(electron, ['-p', 'JSON.stringify({ arch: process.arch, abi: process.versions.modules })'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8'
  }))
  if (arch !== process.arch || !['arm64', 'x64'].includes(arch)) throw new Error('Install Electron and Node for the same Mac architecture.')
  const { version } = require(join(root, 'package.json'))
  const release = join(root, 'release')
  const label = `${product}-mac-${arch}`
  const image = join(release, `${label}.dmg`)
  const output = join(release, label, `${product}.app`)
  mkdirSync(release, { recursive: true })
  const work = mkdtempSync(join(release, '.staging-'))
  try {
    const volume = join(work, 'volume')
    const app = join(volume, basename(output))
    const info = join(app, 'Contents', 'Info.plist')
    mkdirSync(volume)
    run('/usr/bin/ditto', [template, app])
    const executable = run('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', info])
    renameSync(join(app, 'Contents', 'MacOS', executable), join(app, 'Contents', 'MacOS', product))
    writePlistValue(info, 'CFBundleExecutable', product)
    writePlistValue(info, 'CFBundleIdentifier', bundleId)
    for (const key of ['CFBundleName', 'CFBundleDisplayName']) writePlistValue(info, key, product)
    for (const key of ['CFBundleVersion', 'CFBundleShortVersionString']) writePlistValue(info, key, version)
    run('/usr/bin/plutil', ['-remove', 'ElectronAsarIntegrity', info])
    prepareResources(app, electron, abi, version)
    signApp(app, identity === '-' ? undefined : join(__dirname, 'mac-entitlements.plist'))
    symlinkSync('/Applications', join(volume, 'Applications'))
    const stagedImage = join(work, basename(image))
    run('/usr/bin/hdiutil', ['create', '-quiet', '-srcfolder', volume, '-volname', product, '-format', 'UDZO', stagedImage])
    if (identity !== '-') sign(stagedImage, { appCode: false })
    mkdirSync(dirname(output), { recursive: true })
    rmSync(output, { recursive: true, force: true })
    renameSync(app, output)
    renameSync(stagedImage, image)
    process.stdout.write(`Created ${image}\n`)
    if (identity === '-') process.stdout.write('Signed for local use. Use a Developer ID Application identity and notarize before distribution.\n')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

try {
  main()
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : 'Visor packaging failed.'}\n`)
  process.exitCode = 1
}
