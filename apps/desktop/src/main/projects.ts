import { access, readFile, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { hookProviders, isHookProvider, type HookProject, type ProjectsBridge } from '@visor/bridge'
import { writeJsonAtomic } from '@visor/bridge/node'
import { projectHookState, setProjectHook, type HookLauncher } from '@visor/bridge/registration'

export function createProjects({
  dataFolder, launcher, selectFolder, openFolder, canConnect
}: {
  dataFolder: string
  launcher: HookLauncher
  selectFolder: () => Promise<string | undefined>
  openFolder: (path: string) => Promise<string>
  canConnect: () => boolean
}): ProjectsBridge {
  const file = join(dataFolder, 'projects.json')
  const providers = Object.keys(hookProviders).filter(isHookProvider)
  let queue = Promise.resolve()

  function serialize<T>(run: () => Promise<T>): Promise<T> {
    const result = queue.then(run)
    queue = result.then(() => {}, () => {})
    return result
  }

  async function paths(): Promise<string[]> {
    let text: string
    try { text = await readFile(file, 'utf8') } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
      throw error
    }
    const value: unknown = JSON.parse(text)
    if (!Array.isArray(value) || !value.every((path): path is string => typeof path === 'string' && isAbsolute(path))) {
      throw new Error('Visor could not read its saved project list.')
    }
    return value
  }

  function describe(path: string): Promise<HookProject> {
    return Promise.all(providers.map(async (id) => ({
      id, label: hookProviders[id].label, state: await projectHookState(path, id, launcher)
    }))).then((providers) => ({ path, name: basename(path) || path, providers }))
  }

  const list = async () => Promise.all((await paths()).map(describe))

  async function registration(path: unknown) {
    if (typeof path !== 'string') throw new Error('Invalid project folder.')
    const saved = await paths()
    if (!saved.includes(path)) throw new Error('Select the project folder in Visor first.')
    return { path, saved }
  }

  return {
    list() { return serialize(list) },
    add() {
      return serialize(async () => {
        const selected = await selectFolder()
        if (!selected) return list()
        const path = await realpath(selected)
        const saved = await paths()
        if (!saved.includes(path)) await writeJsonAtomic(file, [...saved, path])
        return list()
      })
    },
    setProvider(input, provider, enabled) {
      return serialize(async () => {
        if (typeof provider !== 'string' || !isHookProvider(provider) || typeof enabled !== 'boolean') {
          throw new Error('Invalid hook configuration request.')
        }
        const { path } = await registration(input)
        if (await realpath(path) !== path) throw new Error('The project folder moved. Select it again in Visor.')
        if (enabled) {
          if (!canConnect()) throw new Error('Move Visor to Applications and reopen it before connecting a project.')
          await access(launcher.hookPath).catch(() => { throw new Error('The Visor hook helper is missing. Reinstall Visor.') })
        }
        await setProjectHook(path, provider, launcher, enabled)
        return list()
      })
    },
    async reveal(input) {
      const { path } = await registration(input)
      const error = await openFolder(path)
      if (error) throw new Error('Finder could not open the project folder.')
    },
    remove(input) {
      return serialize(async () => {
        const { path, saved } = await registration(input)
        const project = await describe(path)
        if (project.providers.some(({ state }) => state === 'connected' || state === 'needs-update')) {
          throw new Error('Disconnect Visor hooks before removing this project.')
        }
        await writeJsonAtomic(file, saved.filter((entry) => entry !== path))
        return list()
      })
    }
  }
}
