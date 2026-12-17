/**
 * Chart colours of the light theme (#56). Every chart is drawn with the dark-theme colours (components/plot/common.ts,
 * utils/compare.ts, the page layouts); `components/Plot.tsx` passes each figure through `themeFigure` when the light
 * theme is on, and the HTML legends, chips and tables that repeat a curve colour use `themeColor`, so a colour is
 * chosen once. Pure: tested by dev-tests/test_chart_theme.js.
 *
 * Light values: every curve colour keeps its hue and is deepened to >= 4.5:1 on white (the light chart background); the
 * eight file colours are their own palette, checked like the dark one (contrast and colour-blind separation).
 */
import type { Theme } from '../store/usePrefs'
import { FIXED_SCALES } from './colormaps'
export { colorscaleOf } from './colormaps'   // re-exported for dev-tests/test_chart_theme.js (one bundle, the same arrays)

/** The light counterpart of the eight file colours of `FILE_COLORS` (same order, same dash styles). */
export const FILE_COLORS_LIGHT = ['#267461', '#c4511f', '#c624c6', '#7d4027', '#8807be', '#2d19ff', '#655084', '#59804e'] as const
export const CHART_BACKGROUND_LIGHT = '#ffffff'

const FILE_DARK = ['#50b89e', '#ed693b', '#d453d4', '#f0e442', '#a97ea9', '#8f9bff', '#d6dde6', '#a9ffa9']

/** dark-theme colour (lower-case #rrggbb) -> light-theme colour */
export const LIGHT: Record<string, string> = {
  // chart chrome: backgrounds, grid, axes, text, hover boxes
  '#111c28': '#ffffff', '#0f1923': '#ffffff', '#0b1520': '#ffffff', '#0b141d': '#ffffff', '#1c2a38': '#ffffff',
  '#1e2d3d': '#e3e9ef', '#2b3c50': '#c9d4de', '#3b4a59': '#c9d4de', '#2f4a5f': '#d6dfe8', '#3d5570': '#b8c6d3',
  '#55728d': '#7a90a4', '#8ab4c9': '#546f84', '#e2e8f0': '#14212d', '#cbd5e1': '#334555', '#dde3e8': '#4a5866',
  '#b9c4cd': '#5b6873', '#9aa7b2': '#6b7785', '#94a3b8': '#64748b', '#6b8aa3': '#5e798f',
  // curve colours of the single-file views (common.ts) and others in use, deepened on their hue
  '#ffa94d': '#a8650f', '#4cc9f0': '#1f7fa3', '#c084fc': '#8f62bc', '#f472b6': '#b65588', '#60a5fa': '#4678b6',
  '#fbbf24': '#947115', '#a3e635': '#5b811e', '#3dd6b0': '#26856d', '#5eead4': '#358377', '#22d3ee': '#158292',
  '#e08a2c': '#a86721', '#d9582a': '#c85127', '#d64545': '#c0392b', '#f87171': '#c0392b', '#d35400': '#ca5000',
  '#3f9c84': '#35836f',
  // colour-map stops: the middle of the MAC scale (white -> pale teal -> teal in the light theme)
  '#2f6f62': '#9fd3c4',
  // live canvases of Data Acquisition: axis text, grid, idle trace
  '#6f8fa8': '#546f84', '#5a7a94': '#7a90a4', '#1e2f40': '#e3e9ef', '#172535': '#eef2f6',
}
FILE_DARK.forEach((c, i) => { LIGHT[c] = FILE_COLORS_LIGHT[i] })
/** light values are returned as they are, so mapping twice (a colour from useCompare drawn by Plot) changes nothing */
const LIGHT_VALUES = new Set(Object.values(LIGHT))
/** named colours: only white text is a theme colour (#ffffff stays: it is a cursor drawn over a colour map) */
const NAMED: Record<string, string> = { white: '#14212d' }

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
function rgbOf(c: string): [number, number, number] | null {
  const h = c.trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(h)) return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
  if (/^#[0-9a-f]{3}$/.test(h)) return [1, 2, 3].map((i) => parseInt(h[i] + h[i], 16)) as [number, number, number]
  return null
}
function luminance([r, g, b]: number[]): number {
  const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
/** a pale colour not in the table: the same hue, darker until it reads at 4.5:1 on white */
function deepen(rgb: [number, number, number]): string {
  for (let k = 1; k > 0.2; k -= 0.01) {
    const c = rgb.map((v) => v * k)
    if (1.05 / (luminance(c) + 0.05) >= 4.5) return '#' + c.map(hex2).join('')
  }
  return '#14212d'
}

/** The colour to draw in the given theme. Dark returns it unchanged; light maps hex, rgb()/rgba() (alpha kept) and white. */
export function themeColor<T>(c: T, theme: Theme): T {
  if (theme === 'dark' || typeof c !== 'string') return c
  const s = c.trim().toLowerCase()
  if (NAMED[s]) return NAMED[s] as T
  const m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/)
  if (m) {
    const key = '#' + [m[1], m[2], m[3]].map((v) => hex2(+v)).join('')
    if (LIGHT_VALUES.has(key) && !LIGHT[key]) return c
    const to = LIGHT[key] ? rgbOf(LIGHT[key])! : luminance([+m[1], +m[2], +m[3]]) > 0.35 ? rgbOf(deepen([+m[1], +m[2], +m[3]]))! : null
    if (!to) return c
    return (m[4] != null ? `rgba(${to.join(',')},${m[4]})` : `rgb(${to.join(',')})`) as T
  }
  // #rrggbbaa (a colour with alpha written as hex, used by legends): map the colour, keep the alpha
  const a8 = s.match(/^(#[0-9a-f]{6})([0-9a-f]{2})$/)
  if (a8) return (themeColor(a8[1], theme) + a8[2]) as T
  const rgb = rgbOf(s)
  if (!rgb) return c
  const key = '#' + rgb.map(hex2).join('')
  if (LIGHT[key]) return LIGHT[key] as T
  if (LIGHT_VALUES.has(key)) return c
  if (key !== '#ffffff' && luminance(rgb) > 0.35) return deepen(rgb) as T
  return c
}

/** colour keys of Plotly (color, bgcolor, bordercolor, fillcolor, gridcolor, colorscale, ...) */
const isColourKey = (k: string) => /colou?r/i.test(k)

function mapColours(v: unknown, theme: Theme): unknown {
  if (typeof v === 'string') return themeColor(v, theme)
  if (FIXED_SCALES.has(v)) return v                     // magma, inferno, plasma: the same on dark and white (#153)
  // a numeric colour array (colour by value) is data: kept as it is, never copied
  if (Array.isArray(v)) return v.some((x) => typeof x !== 'number') ? v.map((x) => (typeof x === 'number' ? x : mapColours(x, theme))) : v
  return v
}

function walk(o: unknown, theme: Theme, depth: number): unknown {
  if (depth > 8 || o == null || typeof o !== 'object') return o
  if (Array.isArray(o)) return o.map((x) => walk(x, theme, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    // numbers and other big arrays (x, y, z, text, customdata) are never copied: only colour keys and objects are visited
    if (isColourKey(k)) out[k] = typeof v === 'object' && v !== null && !Array.isArray(v) ? walk(v, theme, depth + 1) : mapColours(v, theme)
    else if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = walk(v, theme, depth + 1)
    else if (Array.isArray(v) && v.length && typeof v[0] === 'object' && v[0] !== null && !Array.isArray(v[0])) out[k] = walk(v, theme, depth + 1)
    else out[k] = v
  }
  return out
}

/** For HTML next to a chart (legend chips, coloured letters, table cells): `const tc = useThemeColor(); style={{ color: tc(c) }}`. */
export function themeColorFn(theme: Theme): <T>(c: T) => T { return (c) => themeColor(c, theme) }

/** A Plotly figure in the given theme (a new object in light; the same objects in dark). */
export function themeFigure<D, L>(data: D, layout: L, theme: Theme): { data: D; layout: L } {
  if (theme === 'dark') return { data, layout }
  return { data: walk(data, theme, 0) as D, layout: walk(layout, theme, 0) as L }
}
