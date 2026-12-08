import { useEffect, useRef, useState } from 'react'
import type { HookSnapshot } from '@visor/bridge'
import { ChevronDown, X } from 'lucide-react'
import type { useAppearance } from '../appearance'
import { ColorWheel } from './ColorWheel'
import { IconButton } from './IconButton'

export function Settings({ appearance, hooks, preview, onClose }: {
  appearance: ReturnType<typeof useAppearance>
  hooks: HookSnapshot | null
  preview: boolean
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [expandedColor, setExpandedColor] = useState<typeof appearance.colors[number]['property'] | null>(null)
  const [debugEnabled, setDebugEnabled] = useState(hooks?.debugEnabled ?? false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setDebugEnabled(hooks?.debugEnabled ?? false) }, [hooks?.debugEnabled])

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return (
    <dialog ref={dialog} className="settings-dialog" aria-labelledby="settings-title" onCancel={onClose} onClick={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="settings-content">
        <header><h2 id="settings-title">Settings</h2><IconButton label="Close settings" onClick={onClose}><X size={20} /></IconButton></header>
        <h3>Appearance</h3>
        <ul className="palette-list">
          {appearance.colors.map(({ property, label, value }) => {
            const expanded = expandedColor === property
            const pickerId = `color-picker${property}`
            return (
              <li key={property}>
                <button type="button" className="palette-color" aria-expanded={expanded} aria-controls={expanded ? pickerId : undefined}
                  onClick={() => setExpandedColor(expanded ? null : property)}>
                  <span className="color-swatch" style={{ background: value }} />
                  <span>{label}</span>
                  <span className="palette-value">{value}</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {expanded && <ColorWheel id={pickerId} value={value} onChange={(next) => appearance.setColor(property, next)} />}
              </li>
            )
          })}
        </ul>
        {appearance.saveError && <p role="alert" className="settings-error">Could not save the appearance color.</p>}
        <h3>Session</h3>
        <dl className="session-settings"><div><dt>Data source</dt><dd>{preview ? 'Sample fixture' : 'Stored history'}</dd></div><div><dt>Language</dt><dd>Python</dd></div></dl>
        {hooks && <>
          <h3>Hook connection</h3>
          <dl className="session-settings">
            <div><dt>Server</dt><dd>127.0.0.1:{hooks.port}</dd></div>
            <div><dt>Data folder</dt><dd className="settings-path">{hooks.dataFolder}</dd></div>
            {hooks.captureFolder && <div><dt>Capture folder</dt><dd className="settings-path">{hooks.captureFolder}</dd></div>}
          </dl>
          {hooks.devMode && <>
            <label className="debug-toggle"><span>Raw hook capture</span><input type="checkbox" checked={debugEnabled} onChange={(event) => {
              const enabled = event.currentTarget.checked
              setDebugEnabled(enabled)
              setError(null)
              void window.visorHooks?.setDebugEnabled(enabled).then((snapshot) => {
                setDebugEnabled(snapshot.debugEnabled)
              }).catch(() => {
                setDebugEnabled(hooks.debugEnabled)
                setError('Could not update the debug setting.')
              })
            }} /></label>
            <p role="alert" className="settings-error">{error ?? hooks.captureError ?? hooks.normalizationError}</p>
            {hooks.debugEnabled && <section className="raw-events" aria-labelledby="normalized-events-title">
              <h3 id="normalized-events-title">Normalized events <span>{hooks.normalizedEvents?.length ?? 0}</span></h3>
              <ol>{hooks.normalizedEvents?.map((event) => <li key={event.id} data-testid="normalized-hook-entry">
                <details><summary><span>{event.kind}</span><time>{new Date(event.ts).toLocaleTimeString()}</time></summary><pre>{JSON.stringify(event, null, 2)}</pre></details>
              </li>)}</ol>
            </section>}
            {hooks.debugEnabled && <section className="raw-events" aria-labelledby="raw-events-title">
              <h3 id="raw-events-title">Raw hook events <span>{hooks.events.length}</span></h3>
              <ol>
                {hooks.events.map((raw) => <li key={raw.id} data-testid="raw-hook-entry">
                  <details><summary><span>{raw.event}</span><time>{new Date(raw.receivedAt).toLocaleTimeString()}</time></summary><pre>{JSON.stringify(raw.payload, null, 2)}</pre></details>
                </li>)}
              </ol>
              {hooks.events.length === 0 && <p className="raw-empty">No events received</p>}
            </section>}
          </>}
        </>}
      </section>
    </dialog>
  )
}
