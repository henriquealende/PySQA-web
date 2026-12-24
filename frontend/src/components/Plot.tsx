import { createElement, useEffect, useMemo, useRef, useState } from 'react'
import { Hand } from 'lucide-react'
import createPlotlyComponent from 'react-plotly.js/factory'
import Plotly from 'plotly.js-cartesian-dist-min'
import type ReactPlotly from 'react-plotly.js'
import type { PlotParams } from 'react-plotly.js'
import type { ComponentType } from 'react'
import { normalizeTitles, normalizeTraceTitles } from './plotTitles'
import { useTheme } from '../store/usePrefs'
import { useLang, useT } from '../i18n'
import { themeFigure } from '../utils/chartTheme'
import { spacedTicks } from '../utils/ticks'
import { PHONE, isPhone } from '../utils/phone'

// Cartesian-only Plotly build (scatter, bar, heatmap): about a third of the size of the full one
const RawPlot = createPlotlyComponent(Plotly as any) as unknown as typeof ReactPlotly

// Plotly 3 (and 4) dropped the short form `title: 'text'` of axes and colour bars (only `{ text }` is drawn): every chart goes through this
// wrapper, which converts the short form, so the call sites can keep it (issue #39).
// Plotly 3 also has a "Share chart" button (sendChartToCloud, which sends the data to Chart Studio): never shown here.
const withoutCloudButtons = (config: any) => ({
  ...config,
  modeBarButtonsToRemove: [...new Set([...(config?.modeBarButtonsToRemove ?? []), 'sendDataToCloud', 'sendChartToCloud'])],
})

// A phone (narrower than Tailwind's sm): at most 6 ticks on an x axis that chooses its own (dozens of labels turned on their side
// otherwise), given ticks too close to each other left out, and the touch rules of `PhonePlot` below.
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(isPhone)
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
    if (ax.side === 'top' && ax.tickvals && ax.range) { out[k] = { ...ax, ...spacedTicks(ax), tickangle: 0 }; continue }
    if (ax.tickvals || ax.dtick != null || ax.type === 'category' || ax.tickmode === 'array') continue
    out[k] = { ...ax, nticks: Math.min(ax.nticks ?? 6, 6) }
  }
  // the room the mode bar needs above the chart on a wider screen (it is under the chart here); a legend on the line above keeps its line
  const legendAbove = out.showlegend !== false && out.legend?.orientation === 'h' && out.legend?.yanchor === 'bottom'
  const topAxis = Object.keys(out).some((k) => /^xaxis\d*$/.test(k) && out[k]?.side === 'top')
  if (!topAxis && !out.title?.text && out.margin?.t != null) out.margin = { ...out.margin, t: Math.min(out.margin.t, legendAbove ? 30 : 12) }
  return out
}

/**
 * A chart on a phone (#341). Plotly cancels every touch that starts on a chart, so a finger on it could not scroll the page. Here touches
 * do not reach Plotly until the button under the chart turns them on: the page scrolls, and a tap still shows the values and places
 * markers (the browser sends it as a mouse click). The button's row also holds Plotly's mode bar, which covered the top of the chart.
 */
function PhonePlot({ className, style, interactive, on, onChange, children }: {
  className?: string; style?: any; interactive: boolean; on: boolean; onChange: (v: boolean) => void; children: any
}) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el || on) return
    const keep = (e: Event) => e.stopPropagation()
    // Plotly closes the readout of a point on the click that ends the tap: the pointer comes back to it just after
    const read = (e: MouseEvent) => {
      const area = e.target as Element, at = { clientX: e.clientX, clientY: e.clientY, bubbles: true }
      if (e.isTrusted && area.closest?.('.nsewdrag')) window.setTimeout(() => area.dispatchEvent(new MouseEvent('mousemove', at)), 120)
    }
    el.addEventListener('touchstart', keep, { capture: true, passive: true })
    el.addEventListener('click', read)
    return () => { el.removeEventListener('touchstart', keep, { capture: true }); el.removeEventListener('click', read) }
  }, [on])
  return (
    <div className={`${className ?? ''} phone-plot flex flex-col`} style={style} data-touch={on ? 'on' : 'off'}>
      <div ref={box} className="min-h-0 flex-1">{children}</div>
      {interactive && (
        <div className="flex h-11 shrink-0 scroll-mb-20 items-center pl-1">
          <button type="button" aria-pressed={on} onClick={() => onChange(!on)} data-testid="plot-touch"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 text-[11px] font-medium ${on ? 'border-teal bg-teal text-dark' : 'border-field text-muted'}`}>
            <Hand size={13} aria-hidden="true" />{t(on ? 'plot.touch.off' : 'plot.touch.on')}
          </button>
        </div>
      )}
    </div>
  )
}

// `touchOn` / `onTouchOn`: for a view that wants to know whether the fingers move the chart; the chart keeps it by itself otherwise
let revision = 0

const Plot = (({ touchOn, onTouchOn, ...props }: any) => {
  const narrow = useNarrow()
  const [ownTouch, setOwnTouch] = useState(false)
  // #56: every chart is written in the dark-theme colours; the light theme maps them here (utils/chartTheme.ts)
  const theme = useTheme()
  const fig = useMemo(() => themeFigure(normalizeTraceTitles(props.data), normalizeTitles(props.layout), theme), [props.data, props.layout, theme])
  // A new `datarevision` makes Plotly work the axes out again. When only a marker moved it redrew the marker alone, over the placeholder range
  // ([-1, 6]) an autorange axis keeps in its layout: the spectrogram then read the next click at another point (#343).
  const layout = useMemo(() => ({ ...(narrow ? forPhone(fig.layout, fig.data) : fig.layout), datarevision: ++revision }), [fig, narrow])
  const data = fig.data
  const config = useMemo(() => {
    const c = withoutCloudButtons(props.config)
    return narrow && c.displayModeBar === 'hover' ? { ...c, displayModeBar: true } : c      // shown by `.phone-plot` while touch is on
  }, [props.config, narrow])
  // A new language changes only the axis titles: Plotly then redraws the axes alone, with the placeholder range ([-1, 6]) an autorange axis
  // keeps in its layout, under a curve that has not moved (3 kHz read 18 kHz). A new language draws a new chart.
  const lang = useLang((s) => s.lang)
  if (!narrow) return createElement(RawPlot as any, { ...props, key: lang, layout, data, config })
  return (
    <PhonePlot className={props.className} style={props.style} interactive={!!config.displayModeBar} on={touchOn ?? ownTouch} onChange={onTouchOn ?? setOwnTouch}>
      {createElement(RawPlot as any, { ...props, key: lang, layout, data, config, className: 'w-full h-full', style: { width: '100%', height: '100%' } })}
    </PhonePlot>
  )
}) as unknown as ComponentType<PlotParams & { touchOn?: boolean; onTouchOn?: (v: boolean) => void }>
export default Plot
