import type { HistoryBridge, HookBridge, ProjectsBridge } from '@visor/bridge'

declare global {
  interface Window { visorHooks?: HookBridge; visorHistory?: HistoryBridge; visorProjects?: ProjectsBridge }
}
