import { useLayoutEffect, useState } from 'react'

const appearanceColors = [
  { property: '--visor-app', label: 'App background' },
  { property: '--visor-diagram', label: 'Diagram background' },
  { property: '--visor-added', label: 'Added text' },
  { property: '--visor-deleted', label: 'Deleted text' }
] as const

type ColorProperty = typeof appearanceColors[number]['property']

export function isHexColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value)
}

function storageKey(property: ColorProperty): string {
  return `visor.appearance.${property}`
}

export function useAppearance() {
  const [colors, setColors] = useState(() => {
    const defaults = getComputedStyle(document.documentElement)
    return appearanceColors.map((color) => {
      let saved: string | null = null
      try { saved = localStorage.getItem(storageKey(color.property)) } catch {}
      const value = saved && isHexColor(saved) ? saved : defaults.getPropertyValue(color.property).trim()
      return { ...color, value: value.toUpperCase() }
    })
  })
  const [saveError, setSaveError] = useState(false)

  useLayoutEffect(() => {
    for (const { property, value } of colors) document.documentElement.style.setProperty(property, value)
  }, [colors])

  function setColor(property: ColorProperty, value: string) {
    setColors((current) => current.map((color) => color.property === property ? { ...color, value } : color))
    try {
      localStorage.setItem(storageKey(property), value)
      setSaveError(false)
    } catch {
      setSaveError(true)
    }
  }

  return { colors, setColor, saveError }
}
