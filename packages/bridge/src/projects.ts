import type { HookProvider } from './hook-providers'

export type ProjectHookState = 'disconnected' | 'connected' | 'needs-update' | 'unavailable'

export interface HookProject {
  path: string
  name: string
  providers: { id: HookProvider; label: string; state: ProjectHookState }[]
}

export interface ProjectsBridge {
  list(): Promise<HookProject[]>
  add(): Promise<HookProject[]>
  setProvider(path: string, provider: HookProvider, enabled: boolean): Promise<HookProject[]>
  reveal(path: string): Promise<void>
  remove(path: string): Promise<HookProject[]>
}
