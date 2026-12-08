import { useState, type PointerEvent } from 'react'
import { isHexColor } from '../appearance'

type Hsv = { hue: number; saturation: number; brightness: number }

function fromHex(hex: string): Hsv {
  const red = Number.parseInt(hex.slice(1, 3), 16) / 255
  const green = Number.parseInt(hex.slice(3, 5), 16) / 255
  const blue = Number.parseInt(hex.slice(5, 7), 16) / 255
  const brightness = Math.max(red, green, blue)
  const chroma = brightness - Math.min(red, green, blue)
  if (chroma === 0) return { hue: 0, saturation: 0, brightness }

  const sector = brightness === red ? (green - blue) / chroma
    : brightness === green ? 2 + (blue - red) / chroma
    : 4 + (red - green) / chroma
  return { hue: (sector * 60 + 360) % 360, saturation: chroma / brightness, brightness }
}

function toHex({ hue, saturation, brightness }: Hsv): string {
  const channels = [5, 3, 1].map((offset) => {
    const sector = (offset + hue / 60) % 6
    const strength = 1 - saturation * Math.max(0, Math.min(sector, 4 - sector, 1))
    return Math.round(255 * brightness * strength).toString(16).padStart(2, '0')
  })
  return `#${channels.join('')}`.toUpperCase()
}

export function ColorWheel({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const [color, setColor] = useState(() => fromHex(value))
  const [hex, setHex] = useState(value)
  const radians = color.hue * Math.PI / 180

  function updateColor(next: Hsv) {
    const value = toHex(next)
    setColor(next)
    setHex(value)
    onChange(value)
  }

  function selectPoint(event: PointerEvent<HTMLDivElement>) {
    const { left, top, width } = event.currentTarget.getBoundingClientRect()
    const radius = width / 2
    const x = (event.clientX - left - radius) / radius
    const y = (event.clientY - top - radius) / radius
    const saturation = Math.min(1, Math.hypot(x, y))
    const hue = saturation === 0 ? color.hue : (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360
    updateColor({ ...color, hue, saturation })
  }

  return (
    <div id={id} className="color-picker">
      <div className="color-wheel" aria-hidden="true" onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        selectPoint(event)
      }} onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) selectPoint(event)
      }}>
        <span className="color-wheel-marker" style={{
          left: `${50 + Math.sin(radians) * color.saturation * 50}%`,
          top: `${50 - Math.cos(radians) * color.saturation * 50}%`,
          background: value
        }} />
      </div>
      <label>Brightness<input type="range" min={0} max={100} value={Math.round(color.brightness * 100)} onChange={(event) => {
        updateColor({ ...color, brightness: event.currentTarget.valueAsNumber / 100 })
      }} /></label>
      <label>Hex color<input type="text" value={hex} maxLength={7} spellCheck={false} onBlur={() => setHex(value)} onChange={(event) => {
        const input = event.currentTarget.value.toUpperCase()
        const next = input.startsWith('#') ? input : `#${input}`
        setHex(input)
        if (!isHexColor(next)) return
        setColor(fromHex(next))
        onChange(next)
      }} /></label>
    </div>
  )
}
