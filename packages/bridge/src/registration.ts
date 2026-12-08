import { lstat, readFile } from 'node:fs/promises'
import { basename, isAbsolute, join, win32 } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { hookProviders, rawPayloadSchema, type HookProvider } from './index'
import { writeJsonAtomic } from './node'
import type { ProjectHookState } from './projects'

export interface HookLauncher {
  nodePath: string
  hookPath: string
  environment?: {
    ELECTRON_RUN_AS_NODE: '1'
    VISOR_DATA_DIR: string
    VISOR_APP_PATH: string
    VISOR_APP_ENTRY?: string
  }
}

const files = {
  copilot: ['.github', 'hooks', 'visor.json'],
  codex: ['.codex', 'hooks.json'],
  'claude-code': ['.claude', 'settings.local.json']
} satisfies Record<HookProvider, string[]>

export function hookFilePath(workspace: string, provider: HookProvider): string {
  return join(workspace, ...files[provider])
}

const bash = (value: string) => `'${value.replaceAll("'", "'\\''")}'`
export const powershell = (value: string) => `'${value.replaceAll("'", "''")}'`
const managedMarker = 'VISOR_PROJECT_HOOK=1'

function commands(provider: HookProvider, event: string, launcher: HookLauncher) {
  const args = [launcher.nodePath, launcher.hookPath, event, ...(provider === 'copilot' ? [] : [provider])]
  const environment = launcher.environment
  const shellArgs = environment
    ? ['/usr/bin/env', managedMarker, ...Object.entries(environment).map(([name, value]) => `${name}=${value}`), ...args]
    : args
  return { bash: shellArgs.map(bash).join(' '), powershell: `& ${args.map(powershell).join(' ')}` }
}

function hookHandler(provider: HookProvider, event: string, launcher: HookLauncher): Record<string, string | number> {
  const command = commands(provider, event, launcher)
  if (provider === 'copilot') return { type: 'command', powershell: command.powershell, bash: command.bash, timeoutSec: 5 }
  if (provider === 'codex') return { type: 'command', command: command.bash, commandWindows: command.powershell, timeout: 5 }
  if (process.platform === 'win32') return { type: 'command', command: command.powershell, shell: 'powershell', timeout: 5 }
  return { type: 'command', command: command.bash, timeout: 5 }
}

export function copilotConfiguration(launcher: HookLauncher) {
  return {
    version: 1,
    hooks: Object.fromEntries(Object.keys(hookProviders.copilot.events).map((event) => {
      const command = commands('copilot', event, launcher)
      return [event, [{ type: 'command', powershell: command.powershell, bash: command.bash, timeoutSec: 5 }]]
    }))
  }
}

type JsonObject = ReturnType<typeof rawPayloadSchema.parse>
type JsonValue = JsonObject[string]

function requiredObject(value: unknown, message: string): JsonObject {
  const object = rawPayloadSchema.safeParse(value)
  if (!object.success) throw new Error(message)
  return object.data
}

async function readHookFile(workspace: string, provider: HookProvider): Promise<JsonObject | undefined> {
  const parts = files[provider]
  let path = workspace
  try {
    for (const [index, part] of parts.entries()) {
      path = join(path, part)
      const info = await lstat(path)
      const expected = index === parts.length - 1 ? info.isFile() : info.isDirectory()
      if (!expected) throw new Error(`Visor cannot edit ${path}. Choose a project with regular hook files and folders.`)
    }
    const text = await readFile(path, 'utf8')
    return requiredObject(JSON.parse(text.replace(/^\uFEFF/, '')), `Expected a JSON object in ${path}.`)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
    if (error instanceof SyntaxError) throw new Error(`Fix the JSON in ${path} before updating its hooks.`)
    throw error
  }
}

function ownedHandler(value: unknown, provider: HookProvider, event: string): boolean {
  if (!value || typeof value !== 'object' || !('type' in value) || value.type !== 'command') return false
  const command = provider === 'copilot' && 'bash' in value ? value.bash : 'command' in value ? value.command : null
  if (typeof command !== 'string') return false
  const tokens = command.match(/'(?:[^']|'\\'')*'/g) ?? []
  if (tokens.join(' ') !== command) return false
  const args = tokens.map((token) => token.slice(1, -1).replaceAll("'\\''", "'"))
  const launcher = args[0] === '/usr/bin/env' && args[1] === managedMarker
    ? args.slice(2).filter((arg) => /^(?:ELECTRON_RUN_AS_NODE|VISOR_DATA_DIR|VISOR_APP_(?:PATH|ENTRY))=/.test(arg) === false)
    : args
  const [nodePath, hookPath] = launcher
  const tail = provider === 'copilot' ? [event] : [event, provider]
  return !!nodePath && !!hookPath && (isAbsolute(nodePath) || win32.isAbsolute(nodePath))
    && (isAbsolute(hookPath) || win32.isAbsolute(hookPath))
    && (basename(hookPath) === 'visor-hook.cjs' || win32.basename(hookPath) === 'visor-hook.cjs')
    && isDeepStrictEqual(launcher.slice(2), tail)
}

function providerState(settings: JsonObject, provider: HookProvider, launcher: HookLauncher, enabled?: boolean) {
  const previous = requiredObject(settings.hooks === undefined ? {} : settings.hooks, 'Expected a JSON object for hooks.')
  const hooks = { ...previous }
  let owned = 0
  let current = 0
  const events = Object.keys(hookProviders[provider].events)
  for (const event of events) {
    const existing = previous[event] === undefined ? [] : previous[event]
    if (!Array.isArray(existing)) throw new Error(`Expected a list of ${event} hooks.`)
    const desired = hookHandler(provider, event, launcher)
    const retain = (handler: JsonValue) => {
      if (!ownedHandler(handler, provider, event)) return true
      owned++
      if (isDeepStrictEqual(handler, desired)) current++
      return false
    }
    const groups = provider === 'copilot' ? existing.filter(retain) : existing.flatMap((value) => {
      if (!value || typeof value !== 'object' || !('hooks' in value) || !Array.isArray(value.hooks)) return [value]
      const handlers = value.hooks.filter(retain)
      if (handlers.length === value.hooks.length) return [value]
      return handlers.length ? [{ ...value, hooks: handlers }] : []
    })
    if (enabled) groups.push(provider === 'copilot' ? desired : { hooks: [desired] })
    if (groups.length) hooks[event] = groups
    else delete hooks[event]
  }
  const state: ProjectHookState = owned === 0 ? 'disconnected'
    : owned === events.length && current === owned ? 'connected' : 'needs-update'
  return { state, settings: { ...settings, hooks } }
}

export async function projectHookState(workspace: string, provider: HookProvider, launcher: HookLauncher): Promise<ProjectHookState> {
  try {
    const previous = await readHookFile(workspace, provider)
    return previous ? providerState(previous, provider, launcher).state : 'disconnected'
  } catch { return 'unavailable' }
}

export async function setProjectHook(workspace: string, provider: HookProvider, launcher: HookLauncher, enabled: boolean): Promise<void> {
  const previous = await readHookFile(workspace, provider)
  if (!enabled && !previous) return
  const settings = previous ?? (provider === 'copilot' ? { version: 1 } : {})
  if (provider === 'copilot' && settings.version !== 1) throw new Error('Expected Copilot hook configuration version 1.')
  const next = providerState(settings, provider, launcher, enabled)
  if (next.state === (enabled ? 'connected' : 'disconnected')) return
  await writeJsonAtomic(hookFilePath(workspace, provider), next.settings)
}
