const { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { dirname, join, resolve } = require('node:path')

const root = resolve(__dirname, '../../..')
const desktop = join(root, 'apps', 'desktop')
const desktopRequire = createRequire(join(desktop, 'package.json'))

function copyPackageFiles(name, out, files, packageRoot = dirname(desktopRequire.resolve(`${name}/package.json`))) {
  for (const file of files) {
    const target = join(out, name, file)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(join(packageRoot, file), target, { recursive: true })
  }
}

function stageRuntime({ resources, abi, version, sqliteBinding }) {
  const appRoot = join(resources, 'app')
  const dependencies = join(appRoot, 'node_modules')
  const hook = join(root, 'apps', 'hook')
  mkdirSync(appRoot, { recursive: true })
  cpSync(join(desktop, 'out'), join(appRoot, 'out'), { recursive: true })
  writeFileSync(join(appRoot, 'package.json'), JSON.stringify({ name: 'visor', version, main: 'out/main/index.js' }))
  rmSync(join(resources, 'default_app.asar'))

  copyPackageFiles('ignore', dependencies, ['package.json', 'LICENSE-MIT', 'index.js', 'legacy.js'])
  copyPackageFiles('web-tree-sitter', dependencies, ['package.json', 'LICENSE', 'tree-sitter.js', 'tree-sitter.wasm'])
  copyPackageFiles('tree-sitter-wasms', dependencies, ['package.json', 'LICENSE', 'out'])
  copyPackageFiles('better-sqlite3', dependencies, ['package.json', 'LICENSE', 'lib'])
  copyPackageFiles('@visor/store', dependencies, ['package.json', 'migrations'], join(root, 'packages', 'store'))

  const sqlite = join('build', `visor-electron-${abi}`, 'better_sqlite3.node')
  const stagedBinding = join(dependencies, 'better-sqlite3', sqlite)
  mkdirSync(dirname(stagedBinding), { recursive: true })
  copyFileSync(sqliteBinding ?? join(dirname(desktopRequire.resolve('better-sqlite3/package.json')), sqlite), stagedBinding)

  const hookResource = join(resources, 'visor-hook')
  for (const file of ['bin/visor-hook.cjs', 'dist/forward.js']) {
    mkdirSync(dirname(join(hookResource, file)), { recursive: true })
    copyFileSync(join(hook, file), join(hookResource, file))
  }
  return stagedBinding
}

module.exports = { stageRuntime }
