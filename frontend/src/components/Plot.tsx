import { createElement, useEffect, useMemo, useState } from 'react'
import createPlotlyComponent from 'react-plotly.js/factory'
import Plotly from 'plotly.js-cartesian-dist-min'
import type ReactPlotly from 'react-plotly.js'
import { normalizeTitles, normalizeTraceTitles } from './plotTitles'
import { useTheme } from '../store/usePrefs'
import { useLang } from '../i18n'
import { themeFigure } from '../utils/chartTheme'

// Cartesian-only Plotly build (scatter, bar, heatmap): about a third of the size of the full one
const RawPlot = createPlotlyComponent(Plotly as any) as unknown as typeof ReactPlotly

// Plotly 3 (and 4) dropped the short form `title: 'text'` of axes and colour bars (only `{ text }` is drawn): every chart goes through this
// wrapper, which converts the short form, so the call sites can keep it (issue #39).
// Plotly 3 also has a "Share chart" button (sendChartToCloud, which sends the data to Chart Studio): never shown here.
const withoutCloudButtons = (config: any) => ({
  ...config,
  modeBarButtonsToRemove: [...new Set([...(config?.modeBarButtonsToRemove ?? []), 'sendDataToCloud', 'sendChartToCloud'])],
})

// A phone (narrower than Tailwind's sm): the mode bar only on a tap (always shown, it covered the legend and the top of the data), at
// most 6 ticks on an x axis that chooses its own (dozens of labels turned on their side otherwise), and room for the mode bar above a top legend.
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
  if (!layout) return layout
  // names on the axis (bars of files, orders, bands): every one is kept
  const named = !!data?.some((tr) => Array.isArray(tr?.x) && typeof tr.x[0] === 'string')
  const out = { ...layout }
  for (const k of named ? [] : Object.keys(out)) {
    const ax = out[k]
    if (!/^xaxis\d*$/.test(k) || !ax || typeof ax !== 'object') continue
    if (ax.tickvals || ax.dtick != null || ax.type === 'category' || ax.tickmode === 'array') continue
    out[k] = { ...ax, nticks: Math.min(ax.nticks ?? 6, 6) }
  }
  // a legend on the line above the plot: room above it for the mode bar a tap brings up, so it never covers the legend
  if (out.showlegend !== false && out.legend?.orientation === 'h' && out.legend?.yanchor === 'bottom')
    out.margin = { ...(out.margin ?? {}), t: Math.max(out.margin?.t ?? 0, 64) }
  return out
}

const Plot = ((props: any) => {
  const narrow = useNarrow()
  // #56: every chart is written in the dark-theme colours; the light theme maps them here (utils/chartTheme.ts)
  const theme = useTheme()
  const fig = useMemo(() => themeFigure(normalizeTraceTitles(props.data), normalizeTitles(props.layout), theme), [props.data, props.layout, theme])
  const layout = useMemo(() => (narrow ? forPhone(fig.layout, fig.data) : fig.layout), [fig, narrow])
  const data = fig.data
  const config = useMemo(() => {
    const c = withoutCloudButtons(props.config)
    return narrow && c.displayModeBar === true ? { ...c, displayModeBar: 'hover' } : c
  }, [props.config, narrow])
  // A new language changes only the axis titles: Plotly then redraws the axes alone, with the placeholder range ([-1, 6]) an autorange axis
  // keeps in its layout, under a curve that has not moved (3 kHz read 18 kHz). A new language draws a new chart.
  const lang = useLang((s) => s.lang)
  return createElement(RawPlot as any, { ...props, key: lang, layout, data, config })
}) as unknown as typeof ReactPlotly
export default Plot
