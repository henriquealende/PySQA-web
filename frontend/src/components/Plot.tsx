import { createElement, useMemo } from 'react'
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

const Plot = ((props: any) => {
  const layout = useMemo(() => normalizeTitles(props.layout), [props.layout])
  const data = useMemo(() => normalizeTraceTitles(props.data), [props.data])
  const config = useMemo(() => withoutCloudButtons(props.config), [props.config])
  return createElement(RawPlot as any, { ...props, layout, data, config })
}) as unknown as typeof ReactPlotly
export default Plot
