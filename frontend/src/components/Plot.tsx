import { createElement, useEffect, useMemo, useState } from 'react'
import createPlotlyComponent from 'react-plotly.js/factory'
import Plotly from 'plotly.js-cartesian-dist-min'
import type ReactPlotly from 'react-plotly.js'
import { normalizeTitles, normalizeTraceTitles } from './plotTitles'

// Cartesian-only Plotly build (scatter, bar, heatmap): about a third of the size of the full one
const RawPlot = createPlotlyComponent(Plotly as any) as unknown as typeof ReactPlotly

// Plotly 3 (and 4) dropped the short form `title: 'text'` of axes and colour bars (only `{ text }` is drawn): every chart goes through this
// wrapper, which converts the short form, so the call sites can keep it (issue #39).
// Plotly 3 also has a "Share chart" button (sendChartToCloud, which sends the data to Chart Studio): never shown here.
const withoutCloudButtons = (config: any) => ({
  ...config,
  modeBarButtonsToRemove: [...new Set([...(config?.modeBarButtonsToRemove ?? []), 'sendDataToCloud', 'sendChartToCloud'])],
})

// A phone (narrower than Tailwind's sm): the mode bar only on a tap (always shown, it covered the legend and the top of the data), and at
// most 6 ticks on an x axis that chooses its own (dozens of labels turned on their side otherwise).
const PHONE = '(max-width: 639px)'
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE).matches)
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE)
    if (!mq) return
    const on = () => setNarrow(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return narrow
}

export function forPhone(layout: any, data?: any[]): any {
  // names on the axis (bars of files, orders, bands): every one is kept
  if (!layout || data?.some((tr) => Array.isArray(tr?.x) && typeof tr.x[0] === 'string')) return layout
  const out = { ...layout }
  for (const k of Object.keys(out)) {
    const ax = out[k]
    if (!/^xaxis\d*$/.test(k) || !ax || typeof ax !== 'object') continue
    if (ax.tickvals || ax.dtick != null || ax.type === 'category' || ax.tickmode === 'array') continue
    out[k] = { ...ax, nticks: Math.min(ax.nticks ?? 6, 6) }
  }
  return out
}

const Plot = ((props: any) => {
  const narrow = useNarrow()
  const layout = useMemo(() => { const l = normalizeTitles(props.layout); return narrow ? forPhone(l, props.data) : l }, [props.layout, props.data, narrow])
  const data = useMemo(() => normalizeTraceTitles(props.data), [props.data])
  const config = useMemo(() => {
    const c = withoutCloudButtons(props.config)
    return narrow && c.displayModeBar === true ? { ...c, displayModeBar: 'hover' } : c
  }, [props.config, narrow])
  return createElement(RawPlot as any, { ...props, layout, data, config })
}) as unknown as typeof ReactPlotly
export default Plot
