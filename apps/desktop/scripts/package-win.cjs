const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { createReadStream, createWriteStream, mkdirSync, mkdtempSync, renameSync, rmSync } = require('node:fs')
const { createRequire } = require('node:module')
const { join, resolve } = require('node:path')
const { pipeline } = require('node:stream/promises')
const { stageRuntime } = require('./stage-runtime.cjs')

const root = resolve(__dirname, '../../..')
const desktopRequire = createRequire(join(root, 'apps', 'desktop', 'package.json'))
const arch = 'x64'

async function download(url, file, sha256) {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${url}`)
  await pipeline(response.body, createWriteStream(file))
  const hash = createHash('sha256').setEncoding('hex')
  await pipeline(createReadStream(file), hash)
  if (hash.read() !== sha256) throw new Error(`SHA-256 mismatch: ${url}`)
}

async function downloadSqlite({ abi, work }) {
  const { version } = desktopRequire('better-sqlite3/package.json')
  const name = `better-sqlite3-v${version}-electron-v${abi}-win32-${arch}.tar.gz`
  const url = `https://api.github.com/repos/WiseLibs/better-sqlite3/releases/tags/v${version}`
  const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } })
  if (!response.ok) throw new Error(`Could not read the SQLite release (${response.status}): ${url}`)
  const { assets } = await response.json()
  const asset = assets.find((entry) => entry.name === name)
  if (!asset?.digest?.startsWith('sha256:')) throw new Error(`No checksummed SQLite release asset named ${name}.`)
  const archive = join(work, name)
  await download(asset.browser_download_url, archive, asset.digest.slice('sha256:'.length))
  return archive
}

async function main() {
  if (!['darwin', 'win32'].includes(process.platform)) throw new Error('Build the Visor Windows ZIP on macOS or Windows.')
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar'
  const { version } = require(join(root, 'package.json'))
  const electron = desktopRequire('electron')
  const electronVersion = desktopRequire('electron/package.json').version
  const electronArchive = `electron-v${electronVersion}-win32-${arch}.zip`
  const checksums = desktopRequire('electron/checksums.json')
  const abi = execFileSync(electron, ['-p', 'process.versions.modules'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8'
  }).trim()

  const release = join(root, 'release')
  const label = `Visor-win-${arch}`
  const output = join(release, `${label}.zip`)
  mkdirSync(release, { recursive: true })
  const work = mkdtempSync(join(release, '.staging-win-'))
  try {
    const app = join(work, label)
    const electronZip = join(work, electronArchive)
    process.stdout.write(`Downloading Electron and SQLite for Windows ${arch}.\n`)
    await download(`https://github.com/electron/electron/releases/download/v${electronVersion}/${electronArchive}`, electronZip, checksums[electronArchive])
    const sqliteArchive = await downloadSqlite({ abi, work })

    mkdirSync(app)
    execFileSync(tar, ['-xf', electronZip, '-C', app], { stdio: 'inherit' })
    renameSync(join(app, 'electron.exe'), join(app, 'Visor.exe'))
    const binding = 'build/Release/better_sqlite3.node'
    execFileSync(tar, ['-xf', sqliteArchive, '-C', work, binding], { stdio: 'inherit' })
    stageRuntime({ resources: join(app, 'resources'), abi, version, sqliteBinding: join(work, binding) })

    const zip = join(work, `${label}.zip`)
    execFileSync(tar, ['-a', '-cf', zip, '-C', work, label], { stdio: 'inherit' })
    renameSync(zip, output)
    process.stdout.write(`Created ${output}\n`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Visor packaging failed.'}\n`)
  process.exitCode = 1
})
