import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Plus, X } from 'lucide-react'
import type { HookProject, ProjectHookState, ProjectsBridge } from '@visor/bridge'
import { IconButton } from './IconButton'

const labels: Record<ProjectHookState, string> = {
  connected: 'Configured',
  disconnected: 'Off',
  'needs-update': 'Needs update',
  unavailable: 'Check hook settings'
}

function message(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '.+?': Error: /, '')
    : 'Could not update projects.'
}

export function Projects({ bridge, onClose }: { bridge: ProjectsBridge; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [projects, setProjects] = useState<HookProject[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    let open = true
    void bridge.list()
      .then((list) => { if (open) setProjects(list) })
      .catch((error: unknown) => { if (open) setError(message(error)) })
      .finally(() => { if (open) setBusy(false) })
    return () => { open = false; element?.close() }
  }, [bridge])

  function run(action: () => Promise<HookProject[] | void>): void {
    setBusy(true)
    setError(null)
    void action().then((list) => { if (list) setProjects(list) })
      .catch((error: unknown) => setError(message(error)))
      .finally(() => setBusy(false))
  }

  const showCodexTrust = projects.some(({ providers }) => providers.some(({ id, state }) => id === 'codex' && state === 'connected'))

  return (
    <dialog className="settings-dialog projects-dialog" aria-labelledby="projects-title" ref={dialog} onCancel={onClose} onClick={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="settings-content" aria-busy={busy}>
        <header><h2 id="projects-title">Projects</h2><IconButton label="Close projects" onClick={onClose}><X size={20} /></IconButton></header>
        <button type="button" className="project-add" disabled={busy} onClick={() => run(() => bridge.add())}>
          <Plus size={17} /> Add Project
        </button>
        {error && <p className="settings-error" role="alert">{error}</p>}
        {!busy && projects.length === 0 && <p className="projects-note">Choose a project folder, then connect the coding agents you use there.</p>}
        <ul className="projects-list">
          {projects.map((project) => (
            <li key={project.path} className="project-card">
              <header>
                <div><h3>{project.name}</h3><p title={project.path}>{project.path}</p></div>
                <button type="button" className="project-action" disabled={busy} onClick={() => run(() => bridge.reveal(project.path))}>
                  <FolderOpen size={15} /> Open in Finder
                </button>
              </header>
              <ul>
                {project.providers.map(({ id, label, state }) => (
                  <li key={id} className="project-provider">
                    <div><span>{label}</span><small data-state={state}>{labels[state]}</small></div>
                    <div className="project-actions">
                      {state !== 'connected' && (
                        <button className="project-action" type="button" disabled={busy} aria-label={`${state === 'needs-update' ? 'Update' : 'Connect'} ${label}`}
                          onClick={() => run(() => bridge.setProvider(project.path, id, true))}>
                          {state === 'needs-update' ? 'Update' : 'Connect'}
                        </button>
                      )}
                      {(state === 'connected' || state === 'needs-update') && (
                        <button className="project-action" type="button" disabled={busy} aria-label={`Disconnect ${label}`}
                          onClick={() => run(() => bridge.setProvider(project.path, id, false))}>Disconnect</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {project.providers.every(({ state }) => state === 'disconnected') && (
                <button type="button" className="project-remove" disabled={busy} onClick={() => run(() => bridge.remove(project.path))}>
                  Remove from list
                </button>
              )}
            </li>
          ))}
        </ul>
        {showCodexTrust && <p className="projects-note">In Codex, trust the project and use <code>/hooks</code> to review and trust the Visor hooks.</p>}
      </section>
    </dialog>
  )
}
