import { useEffect, useState } from 'react'

// ─── Colors ─────────────────────────────────────────────────────────────────
export const C_TEAL   = '#50b89e'   // primary time
export const C_ORANGE = '#ed693b'   // primary freq
export const C_AMBER  = '#ffa94d'   // envelope
export const C_RIGHT  = '#4cc9f0'   // right channel in the frequency charts (the left one is C_ORANGE)
export const C_VIOLET = '#c084fc'   // right channel in the time charts (the left one is C_TEAL)
export const C_PINK   = '#f472b6'   // right-channel envelope (the left one is C_AMBER)
export const C_BLUE   = '#60a5fa'   // compare time
export const C_YELLOW = '#fbbf24'   // compare freq

// Per-file colours when several files are compared (A, B, C ...): see FILE_COLORS / FILE_DASH in utils/compare.ts. They were picked by a search that
// keeps every pair of colours distinguishable under normal vision, protanopia, deuteranopia and tritanopia (CIE76 distance) with contrast >= 4.5 on the
// chart background; slots 0 and 1 are the app's teal and orange, slots 4-7 are also drawn dashed. The single-file views keep the colours above.
export { FILE_COLORS, FILE_DASH } from '../../utils/compare'

// ─── Layout base ────────────────────────────────────────────────────────────
export const BASE_LAYOUT: Partial<Plotly.Layout> = {
  paper_bgcolor: 'transparent',
  plot_bgcolor: '#111c28',
  font: { color: '#e2e8f0', size: 11, family: 'Inter, system-ui, sans-serif' },
  margin: { l: 58, r: 16, t: 32, b: 48 },
  xaxis: { gridcolor: '#1e2d3d', zerolinecolor: '#2b3c50', color: '#8ab4c9' },
  yaxis: { gridcolor: '#1e2d3d', zerolinecolor: '#2b3c50', color: '#8ab4c9' },
  autosize: true,
  hovermode: 'x unified',
  hoverlabel: { bgcolor: '#1c2a38', bordercolor: '#50b89e', font: { color: 'white', size: 11 } },
  modebar: {
    orientation: 'h',
    bgcolor: 'rgba(17,28,40,0.75)',
    color: '#8ab4c9',
    activecolor: '#50b89e',
  } as any,
}

export const PLOT_CONFIG = {
  displayModeBar: true,
  modeBarButtonsToRemove: [
    'sendDataToCloud', 'lasso2d', 'select2d',
    'toggleSpikelines', 'hoverClosestCartesian', 'hoverCompareCartesian',
  ] as any,
  displaylogo: false,
  responsive: true,
}

// ─── Bark ↔ Hz ──────────────────────────────────────────────────────────────
export function hz2bark(f: number): number {
  // Traunmüller (1990) — inverse: Hz → Bark
  return (26.28 * f - 0.53 * 1960) / (f + 1960)
}
export function hz2barkHMS(f: number): number {
  // ECMA-418-2 inverse: Hz → Bark HMS
  return Math.asinh(f / 81.9289) / 0.1618
}

// Octave-band centre frequencies (ISO 266)
export const OCTAVE_HZ = [16, 31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000, 20000]

export function barkTicksHz(barkValues: number[], isHMS = false): { tickvals: number[]; ticktext: string[] } {
  if (!barkValues.length) return { tickvals: [], ticktext: [] }
  const toBark = isHMS ? hz2barkHMS : hz2bark
  const minB = Math.min(...barkValues), maxB = Math.max(...barkValues)
  const tickvals: number[] = [], ticktext: string[] = []
  for (const hz of OCTAVE_HZ) {
    const b = toBark(hz)
    if (b < minB || b > maxB) continue          // outside data range
    tickvals.push(b)
    ticktext.push(hz >= 1000 ? `${hz/1000}k` : `${hz}`)
  }
  return { tickvals, ticktext }
}

/** Plotly also starts a zoom when the right button is dragged. That button is kept for the cursor menu, so it never reaches the chart. */
export const rightButtonFree = {
  onMouseDownCapture: (e: React.MouseEvent) => { if (e.button === 2) e.stopPropagation() },
  onMouseUpCapture: (e: React.MouseEvent) => { if (e.button === 2) e.stopPropagation() },
}

// ─── Harmonic cursor ────────────────────────────────────────────────────────
export const MAX_HARMONICS = 40
export const LABELLED_HARMONICS = 10
/** Lines at f0, 2·f0, 3·f0 … up to the top of the axis (at most MAX_HARMONICS), the first one solid. */
export function harmonicCount(f0: number, fMax: number): number {
  return Math.max(1, Math.min(MAX_HARMONICS, Math.floor(fMax / f0)))
}
export function harmonicShapes(f0: number, fMax: number, color = C_ORANGE): any[] {
  return Array.from({ length: harmonicCount(f0, fMax) }, (_, i) => ({
    type: 'line', xref: 'x', yref: 'paper',
    x0: f0*(i+1), x1: f0*(i+1), y0: 0, y1: 1,
    line: { color, width: i===0 ? 1.5 : 1, dash: i===0 ? 'solid' : 'dot' },
  }))
}
/** "f₀, 2×, 3× …" above the first lines, so it is clear which line is which. */
export function harmonicLabels(f0: number, fMax: number, color = C_ORANGE): any[] {
  return Array.from({ length: Math.min(LABELLED_HARMONICS, harmonicCount(f0, fMax)) }, (_, i) => ({
    x: Math.log10(f0*(i+1)), xref: 'x', y: 1, yref: 'paper', yanchor: 'bottom', showarrow: false,
    text: i === 0 ? 'f₀' : `${i+1}×`, font: { size: 10, color },
  }))
}

/** The point of the curve nearest (in log frequency) to f. */
export function nearestPoint(freqs: number[], mags: number[], f: number): { x: number; y: number } | null {
  let best = -1, bd = Infinity
  for (let i = 0; i < freqs.length; i++) {
    if (freqs[i] <= 0) continue
    const d = Math.abs(Math.log(freqs[i] / f))
    if (d < bd) { bd = d; best = i }
  }
  return best < 0 ? null : { x: freqs[best], y: mags[best] }
}
/** The highest point of the curve within 1/3 octave around f (1/6 each side): the peak the user is pointing at. */
export function nearestPeak(freqs: number[], mags: number[], f: number): { x: number; y: number } | null {
  const lo = f * 2 ** (-1 / 6), hi = f * 2 ** (1 / 6)
  let best = -1
  for (let i = 0; i < freqs.length; i++) {
    if (freqs[i] < lo || freqs[i] <= 0) continue
    if (freqs[i] > hi) break
    if (best < 0 || mags[i] > mags[best]) best = i
  }
  return best < 0 ? nearestPoint(freqs, mags, f) : { x: freqs[best], y: mags[best] }
}



// ── Pin annotation builder ───────────────────────────────────────────────────
export function makePinAnnotation(p: {x: number; y: number}, isLogX: boolean, xFmt: string, yFmt: string, unit = '') {
  const xVal = isLogX ? Math.log10(p.x) : p.x
  const label = isLogX
    ? `${p.x.toFixed(0)} Hz, ${p.y.toFixed(1)} ${unit}`
    : `${p.x.toFixed(3)} s, ${p.y.toFixed(4)}`
  return {
    x: xVal, y: p.y, xref: 'x' as const, yref: 'y' as const,
    text: label, showarrow: true, arrowhead: 2, arrowsize: 0.8, arrowcolor: '#8ab4c9',
    font: { size: 10, color: '#e2e8f0' }, bgcolor: 'rgba(17,28,40,0.9)',
    bordercolor: '#8ab4c9', borderwidth: 1, borderpad: 3,
    ax: 20, ay: -20,
  }
}

/** On a phone two charts are not shown together: one is picked here and fills the standard height. From sm up this is not used. */
export function useChartPick(): ['time' | 'freq', (v: 'time' | 'freq') => void] {
  const [mv, setMv] = useState<'time' | 'freq'>('time')
  useEffect(() => {
    const id = window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))   // Plotly measures a chart again once it is shown
    return () => window.cancelAnimationFrame(id)
  }, [mv])
  return [mv, setMv]
}
export const pickCls = (shown: boolean) => `plot-box ${shown ? '' : 'hidden sm:block'}`
