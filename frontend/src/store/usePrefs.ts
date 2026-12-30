/**
 * Preferences of this browser, chosen in Settings (the menu of the header) and kept in localStorage.
 *
 * - motion: 'auto' follows the system (prefers-reduced-motion); 'reduce' turns the decorative animations off everywhere
 *   (`html[data-motion=reduce]` in index.css).
 * - startPage: what the address `/` opens: the home page or straight into Post-Processing.
 * - theme (#56): 'system' follows the device (prefers-color-scheme), or always 'dark' / 'light'. The resolved theme is
 *   `html[data-theme]` (index.css swaps the colour tokens) and the browser's `theme-color`; index.html applies it before the
 *   first paint from the same localStorage entry, so keep `resolveTheme` and that script in step.
 */
import { create } from 'zustand'

export type MotionPref = 'auto' | 'reduce'
export type StartPage = 'home' | 'post-processing'
export type ThemePref = 'system' | 'dark' | 'light'
export type Theme = 'dark' | 'light'

const KEY = 'pysqa.prefs'

interface Prefs { motion: MotionPref; startPage: StartPage; theme: ThemePref }
interface PrefsState extends Prefs {
  /** the theme drawn now (the preference resolved against the device) */
  resolved: Theme
  setMotion: (m: MotionPref) => void
  setStartPage: (p: StartPage) => void
  setTheme: (t: ThemePref) => void
}

const DARK_QUERY = '(prefers-color-scheme: dark)'
/** The bar colour of the browser on a phone: the page background of each theme. */
export const THEME_COLOR: Record<Theme, string> = { dark: '#0f1923', light: '#eef2f6' }

/** The theme drawn for a preference: 'system' asks the device (dark when it cannot say, the original look). */
export function resolveTheme(pref: ThemePref, systemDark?: boolean): Theme {
  if (pref === 'dark' || pref === 'light') return pref
  const dark = systemDark ?? (typeof window === 'undefined' || !window.matchMedia ? true : window.matchMedia(DARK_QUERY).matches || !window.matchMedia('(prefers-color-scheme: light)').matches)
  return dark ? 'dark' : 'light'
}

function read(): Prefs {
  const prefs: Prefs = { motion: 'auto', startPage: 'home', theme: 'system' }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (saved.motion === 'reduce') prefs.motion = 'reduce'
    if (saved.startPage === 'post-processing') prefs.startPage = 'post-processing'
    if (saved.theme === 'dark' || saved.theme === 'light') prefs.theme = saved.theme
  } catch { /* storage blocked or damaged: defaults */ }
  return prefs
}

function applyTheme(pref: ThemePref) {
  if (typeof document === 'undefined') return
  const theme = resolveTheme(pref)
  document.documentElement.dataset.theme = theme
  let meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) { meta = document.createElement('meta'); meta.setAttribute('name', 'theme-color'); document.head.appendChild(meta) }
  meta.setAttribute('content', THEME_COLOR[theme])
  if (usePrefs && usePrefs.getState().resolved !== theme) usePrefs.setState({ resolved: theme })
}

function apply(p: Prefs) {
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = p.motion
  applyTheme(p.theme)
  try { localStorage.setItem(KEY, JSON.stringify({ motion: p.motion, startPage: p.startPage, theme: p.theme })) } catch { /* not remembered */ }
}

export const usePrefs = create<PrefsState>((set, get) => ({
  ...read(),
  resolved: resolveTheme(read().theme),
  setMotion: (motion) => { set({ motion }); apply({ ...get(), motion }) },
  setStartPage: (startPage) => { set({ startPage }); apply({ ...get(), startPage }) },
  setTheme: (theme) => { set({ theme }); apply({ ...get(), theme }) },
}))

if (typeof document !== 'undefined') {
  document.documentElement.dataset.motion = usePrefs.getState().motion
  applyTheme(usePrefs.getState().theme)
  // 'system' follows the device when it switches (sunset, a quick setting) without a reload
  window.matchMedia?.(DARK_QUERY).addEventListener?.('change', () => applyTheme(usePrefs.getState().theme))
}

/** The theme drawn now, for charts and colours set in code (CSS follows `html[data-theme]` by itself). */
export const useTheme = (): Theme => usePrefs((s) => s.resolved)

/** True when animations should be skipped: the user's choice here or the system setting. */
export function reduceMotion(): boolean {
  if (usePrefs.getState().motion === 'reduce') return true
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
