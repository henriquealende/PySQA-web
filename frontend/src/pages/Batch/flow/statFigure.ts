import { FILE_COLORS } from '../../../utils/compare'
import type { LimitResult, StatSet } from '../../../utils/flowBatch'

// Plotly traces of the batch blocks (#188, #189), shared by the result view and the report.

export const LIMIT_COLOR = '#f87171'             // the limit lines (red; the light theme deepens it)
export const BATCH_COLOR = '#e2e8f0'             // the batch mean when there are no groups (the main text colour)
/** The colour of the i-th group (the file palette, so a group of one file looks like a file). */
export const groupColor = (i: number): string => FILE_COLORS[i % FILE_COLORS.length]

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

/** The mean or median (thick), the P10–P90 band (#223), the ± standard deviation band and the min/max envelope of each set. `name(set)` labels a set. */
export function statTraces(sets: StatSet[], band: string, colorOf: (set: StatSet) => string, name: (set: StatSet) => string, bands: boolean, unit: string): any[] {
  const out: any[] = []
  const shape = bands ? 'hvh' : 'linear'
  for (const s of sets) {
    const c = colorOf(s)
    const label = name(s)
    if (band === 'pct') {
      out.push({ x: s.x, y: s.p10, type: 'scatter', mode: 'lines', line: { width: 0, shape }, hoverinfo: 'skip', showlegend: false, name: `${label} P10` })
      out.push({ x: s.x, y: s.p90, type: 'scatter', mode: 'lines', line: { width: 0, shape }, fill: 'tonexty', fillcolor: rgba(c, 0.2), name: `${label} P10–P90`,
        customdata: s.p10.map(v => v ?? NaN), hovertemplate: `${label} P10–P90: %{customdata:.2f} – %{y:.2f} ${unit}<extra></extra>` })
    }
    if (band === 'std' || band === 'both') {
      const lo = s.mean.map((m, i) => (m == null || s.std[i] == null ? null : m - s.std[i]!))
      const hi = s.mean.map((m, i) => (m == null || s.std[i] == null ? null : m + s.std[i]!))
      out.push({ x: s.x, y: lo, type: 'scatter', mode: 'lines', line: { width: 0, shape }, hoverinfo: 'skip', showlegend: false, name: `${label} −σ` })
      out.push({ x: s.x, y: hi, type: 'scatter', mode: 'lines', line: { width: 0, shape }, fill: 'tonexty', fillcolor: rgba(c, 0.2), hoverinfo: 'skip', name: `${label} ±σ` })
    }
    if (band === 'minmax' || band === 'both') {
      for (const [y, k] of [[s.min, 'min'], [s.max, 'max']] as const)
        out.push({ x: s.x, y, type: 'scatter', mode: 'lines', line: { color: c, width: 1, dash: 'dot', shape }, name: `${label} ${k}`,
          hovertemplate: `${label} ${k}: %{y:.2f} ${unit}<extra></extra>` })
    }
    out.push({ x: s.x, y: s.mean, type: 'scatter', mode: 'lines', line: { color: c, width: 3, shape }, name: label,
      customdata: s.std.map((d, i) => [d ?? NaN, s.n[i]]),
      hovertemplate: `${label}: %{y:.2f} ${unit} (σ %{customdata[0]:.2f}, n %{customdata[1]})<extra></extra>` })
  }
  return out
}

/** The upper and lower lines of a limit. */
export function limitTraces(l: LimitResult, name: string, bands: boolean, unit: string): any[] {
  if (!l.line) return []
  const shape = bands && l.block.params.limit_mode !== 'mask' ? 'hvh' : 'linear'
  const out: any[] = []
  if (l.line.up.some(v => v != null))
    out.push({ x: l.line.x, y: l.line.up, type: 'scatter', mode: 'lines', line: { color: LIMIT_COLOR, width: 2, dash: 'dash', shape }, name: `${name} ↑`,
      hovertemplate: `${name} ↑: %{y:.2f} ${unit}<extra></extra>` })
  if (l.line.lo.some(v => v != null))
    out.push({ x: l.line.x, y: l.line.lo, type: 'scatter', mode: 'lines', line: { color: LIMIT_COLOR, width: 2, dash: 'dashdot', shape }, name: `${name} ↓`,
      hovertemplate: `${name} ↓: %{y:.2f} ${unit}<extra></extra>` })
  return out
}
