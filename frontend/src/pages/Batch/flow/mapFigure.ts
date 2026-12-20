import { BASE_LAYOUT, C_RIGHT } from '../../../components/plot/common'
import { colorscaleOf } from '../../../utils/colormaps'
import type { FlowMapSet } from '../../../utils/batchFlow'
import { serverText } from './labels'

/** Plotly traces of one file's map (#187): orders or frequency across, RPM up, the batch's colour range; on the RPM × frequency
 *  map the cut orders are drawn as lines f = order × RPM / 60 (a Campbell diagram). */
export function mapTraces(set: FlowMapSet, i: number, cmap: string | null | undefined, orderLine: string): any[] {
  const fm = set.files[i]
  if (!fm) return []
  const m = fm.map
  const traces: any[] = [{ type: 'heatmap', x: m.y, y: m.x, z: m.z, transpose: true, zmin: set.zmin, zmax: set.zmax, zsmooth: false,
    colorscale: colorscaleOf(cmap) as any, colorbar: { title: { text: set.unit }, thickness: 12 },
    hovertemplate: `%{x:.3g}, %{y:.0f} rpm: %{z:.1f} ${set.unit}<extra></extra>` }]
  if (set.key === 'freq_map') {
    const fTop = m.y[m.y.length - 1]
    for (const o of fm.cuts) {
      const rpm = m.x.filter(r => (o * r) / 60 <= fTop)
      if (rpm.length < 2) continue
      traces.push({ type: 'scatter', mode: 'lines', x: rpm.map(r => (o * r) / 60), y: rpm, name: orderLine.replace('{o}', String(o)),
        line: { color: C_RIGHT, width: 1.2, dash: 'dot' }, hovertemplate: `${orderLine.replace('{o}', String(o))}<extra></extra>`, showlegend: false })
    }
  }
  return traces
}

export function mapLayout(set: FlowMapSet, t: (k: string, v?: Record<string, string | number>) => string): any {
  const m = set.files[0]?.map
  return {
    ...BASE_LAYOUT,
    margin: { l: 60, r: 12, t: 12, b: 44 },
    showlegend: false,
    xaxis: { ...BASE_LAYOUT.xaxis, title: { text: serverText(t, m?.y_label ?? '') } },
    yaxis: { ...BASE_LAYOUT.yaxis, title: { text: 'RPM' } },
  }
}
