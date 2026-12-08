import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { appConfigSchema, hookProviders, isHookProvider, type AppConfig, type HookProvider } from '@visor/bridge'
import { dataFolder, writeJsonAtomic } from '@visor/bridge/node'
import { copilotConfiguration, hookFilePath, setProjectHook } from '@visor/bridge/registration'

export const hookEvents = Object.keys(hookProviders.copilot.events)
export const hookConfiguration = copilotConfiguration

async function readJson(path: string): Promise<unknown> {
  let existing: string
  try { existing = await readFile(path, 'utf8') } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
    return undefined
  }
  return JSON.parse(existing.replace(/^\uFEFF/, ''))
}

function checkOwnedConfig(path: string, existing: unknown, desired: unknown): void {
  if (existing !== undefined && !isDeepStrictEqual(existing, desired)) {
    throw new Error(`Existing configuration differs. Refusing to overwrite ${path}.`)
  }
}

export async function installHooks({ workspace, config, folder = dataFolder(), hookPath, nodePath = process.execPath, provider = 'copilot' }: {
  workspace: string
  config: AppConfig
  folder?: string
  hookPath: string
  nodePath?: string
  provider?: HookProvider
}): Promise<string> {
  const validated = appConfigSchema.parse(config)
  if (![workspace, hookPath, nodePath, validated.appPath].every(isAbsolute)) {
    throw new Error('Workspace, launcher, Node, and hook paths must be absolute.')
  }
  const hookFile = hookFilePath(workspace, provider)
  const configFile = join(folder, 'config.json')
  const existingConfig = await readJson(configFile)
  checkOwnedConfig(configFile, existingConfig, validated)
  const launcher = { nodePath, hookPath }
  if (provider === 'copilot') {
    const existing = await readJson(hookFile)
    const hooks = hookConfiguration(launcher)
    checkOwnedConfig(hookFile, existing, hooks)
    if (existing === undefined) await writeJsonAtomic(hookFile, hooks)
  } else {
    await setProjectHook(workspace, provider, launcher, true)
  }
  if (existingConfig === undefined) await writeJsonAtomic(configFile, validated)
  return hookFile
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: {
    workspace: { type: 'string' },
    provider: { type: 'string', default: 'copilot' },
    'app-path': { type: 'string' },
    'app-entry': { type: 'string' }
  } })
  if (!values.workspace) throw new Error('Provide --workspace <sandbox-folder>.')
  if (!isHookProvider(values.provider)) throw new Error(`Choose --provider ${Object.keys(hookProviders).join(', ')}.`)
  const desktopFolder = resolve(__dirname, '../../desktop')
  const desktopRequire = createRequire(join(desktopFolder, 'package.json'))
  const defaultApp: unknown = values['app-path'] ?? desktopRequire('electron')
  const config = appConfigSchema.parse({
    appPath: defaultApp,
    appArgs: values['app-entry'] ? [resolve(values['app-entry'])] : values['app-path'] ? [] : [join(desktopFolder, 'out', 'main', 'index.js')]
  })
  const path = await installHooks({
    workspace: resolve(values.workspace),
    config,
    provider: values.provider,
    hookPath: resolve(__dirname, '../bin/visor-hook.cjs')
  })
  process.stdout.write(`Registered Visor hooks at ${path}\n`)
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Hook registration failed.'}\n`)
    process.exitCode = 1
  })
}
