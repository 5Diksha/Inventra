import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'

export type ColorPalette = 'beige-cream' | 'camel-mocha' | 'coffee-chocolate' | 'ivory-taupe'
export type AppearanceMode = 'light' | 'dark'

export interface PaletteMeta {
  id: ColorPalette
  label: string
  tagline: string
  surfaceHex: string
  accentHex: string
  defaultAppearance: AppearanceMode
}

export const COLOR_PALETTES: PaletteMeta[] = [
  {
    id: 'beige-cream',
    label: 'Beige & Cream',
    tagline: 'Soft Sand · Warm Matte Linen',
    surfaceHex: '#FAF6EE',
    accentHex: '#B38253',
    defaultAppearance: 'light',
  },
  {
    id: 'camel-mocha',
    label: 'Camel & Mocha',
    tagline: 'Toasted Camel · Spiced Walnut',
    surfaceHex: '#E8D5BD',
    accentHex: '#8C5B38',
    defaultAppearance: 'light',
  },
  {
    id: 'coffee-chocolate',
    label: 'Coffee & Chocolate',
    tagline: 'Roasted Espresso · Warm Gold',
    surfaceHex: '#281B14',
    accentHex: '#CFA06C',
    defaultAppearance: 'dark',
  },
  {
    id: 'ivory-taupe',
    label: 'Ivory & Warm Taupe',
    tagline: 'Editorial Ivory · Architectural Stone',
    surfaceHex: '#F7F3EC',
    accentHex: '#7B6756',
    defaultAppearance: 'light',
  },
]

interface ThemeContextValue {
  palette: ColorPalette
  setPalette: (palette: ColorPalette) => void
  theme: AppearanceMode
  setTheme: (theme: AppearanceMode) => void
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

const PALETTE_STORAGE_KEY = 'inventra_color_palette'
const APPEARANCE_STORAGE_KEY = 'inventra_theme_preference'

function isValidPalette(v: string | null): v is ColorPalette {
  return v === 'beige-cream' || v === 'camel-mocha' || v === 'coffee-chocolate' || v === 'ivory-taupe'
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [palette, setPaletteState] = useState<ColorPalette>(() => {
    const saved = localStorage.getItem(PALETTE_STORAGE_KEY)
    return isValidPalette(saved) ? saved : 'beige-cream'
  })

  const [theme, setThemeState] = useState<AppearanceMode>(() => {
    const savedPalette = localStorage.getItem(PALETTE_STORAGE_KEY)
    if (!savedPalette) return 'light' // First-launch defaults cleanly to Beige & Cream daylight
    const savedAppearance = localStorage.getItem(APPEARANCE_STORAGE_KEY)
    if (savedAppearance === 'dark' || savedAppearance === 'light') return savedAppearance
    return savedPalette === 'coffee-chocolate' ? 'dark' : 'light'
  })

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-palette', palette)
    root.setAttribute('data-appearance', theme)
    if (theme === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
    localStorage.setItem(PALETTE_STORAGE_KEY, palette)
    localStorage.setItem(APPEARANCE_STORAGE_KEY, theme)
  }, [palette, theme])

  const setPalette = useCallback((nextPalette: ColorPalette) => {
    setPaletteState(nextPalette)
    const meta = COLOR_PALETTES.find((p) => p.id === nextPalette)
    if (meta) setThemeState(meta.defaultAppearance)
  }, [])

  const setTheme = useCallback((t: AppearanceMode) => setThemeState(t), [])
  const toggleTheme = useCallback(() => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark')), [])

  return (
    <ThemeContext.Provider value={{ palette, setPalette, theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
