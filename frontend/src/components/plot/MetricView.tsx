import { useEffect, useMemo, useRef, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { SessionExpiredError, isAbort, fetchMetric } from '../../api/audioApi'
import { newClientId } from '../../api/http'
import { useT } from '../../i18n'
import { serverLabel } from '../../i18n/serverLabels'
import { LEGEND_INSIDE } from '../plotLegend'
import type { MetricResult, Section } from '../../types'
import SectionBar, { sectionKey, toSection } from '../SectionBar'
import MetricProgress from '../MetricProgress'
import MetricStats from '../MetricStats'
import { C_TEAL, C_ORANGE, C_BLUE, C_YELLOW, PLOT_CONFIG, barkTicksHz, useChartPick, pickCls, BASE_LAYOUT } from './common'
import { ErrorMsg, SessionExpiredMsg, CancelledPanel, CompareBadge, ChartSwitch, BarkBadge, UncalibratedBadge } from './parts'

export default function MetricView({ sessionId, audioId, metricKey, compareId, compareName, section }: {
  sessionId: string; audioId: string; metricKey: string; compareId: string|null; compareName: string; section: Section|null
}) {
  const t = useT()
  const [mv, setMv] = useChartPick()
  const { fieldType, precision, files, setMetricKey, loudnessMethod, setLoudnessMethod } = useStore()
  const secKey = sectionKey(section)
  const workSeconds = section ? section[1] - section[0] : (files.find(f => f.audio_id === audioId)?.duration_s ?? 0)
  // `job` is this request's name on the server (it tells where it is in the queue); `retry` asks again after a cancel
  const [job, setJob] = useState('')
  const [retry, setRetry] = useState(0)
  const [cancelled, setCancelled] = useState<{ wasRunning: boolean } | null>(null)
  const ctrlRef = useRef<AbortController | null>(null)
  const [rawData,  setData]    = useState<MetricResult|null>(null)
  // the server names the axes in English; they are shown in the language of the interface
  const data = useMemo(() => (rawData ? { ...rawData, y_label: serverLabel(rawData.y_label, t), t_label: serverLabel(rawData.t_label, t), threshold_label: serverLabel(rawData.threshold_label, t) } : null), [rawData, t])
  const [dataCmp,  setDataCmp] = useState<MetricResult|null>(null)
  const [err,      setErr]     = useState('')
  const [freqPins, setFreqPins] = useState<{x: number; y: number}[]>([])
  const freqZoom  = useRef<{ x?: [number,number]; y?: [number,number] }>({})

  // Reset zoom + pins when metric/file changes
  useEffect(() => { freqZoom.current = {}; setFreqPins([]) }, [sessionId, audioId, metricKey])

  // ESC clears pins
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFreqPins([]) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    let alive = true      // a slow answer for an old section must not replace the newer one
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    const name = newClientId()
    setJob(name); setCancelled(null)
    setData(null); setDataCmp(null); setErr('')
    const primary = fetchMetric(sessionId, audioId, metricKey as any, fieldType, section, { signal: ctrl.signal, job: name, precision }).then(d => { if (alive) setData(d) })
    const compare = compareId
      ? fetchMetric(sessionId, compareId, metricKey as any, fieldType, section, { signal: ctrl.signal, precision }).then(d => { if (alive) setDataCmp(d) })
      : Promise.resolve()
    Promise.all([primary, compare])
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : e.message) })
    return () => { alive = false; ctrl.abort() }       // leaving (or a new section) cancels what is still on its way
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, metricKey, fieldType, precision, compareId, secKey, retry])

  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />
  if (cancelled) return <CancelledPanel wasRunning={cancelled.wasRunning} onRetry={() => setRetry(n => n + 1)} onBack={() => setMetricKey('none')} />
  if (!data) return (
    <MetricProgress label={metricKey.replace(/_/g, ' ')} metricKey={metricKey} timingKey={metricKey === 'tonality_ecma' && precision === 'fast' ? 'tonality_ecma_fast' : undefined} job={job} duration={workSeconds}
      onCancel={(wasRunning) => { setCancelled({ wasRunning }); ctrlRef.current?.abort() }} />
  )
  if (data.error) return <ErrorMsg msg={data.error + (data.requires ? ` ${t('plot.metric.requires', { what: data.requires })}` : '')} />

  const xLabel   = (data.x_label ?? '').toLowerCase()
  const isBark   = xLabel.includes('bark')
  const isHMS    = xLabel.includes('hms')
  const barkTicks = isBark && data.x_axis ? barkTicksHz(data.x_axis, isHMS) : null
  const showLegend = !!compareId

  // ISO 532-1 loudness: the stationary N, N5 (time-varying) and Nmax are all shown; the method picks the main number.
  // N5 is the loudness exceeded in 5 % of the time, the value ISO 532-1 recommends for time-varying sounds.
  const isZwk = metricKey === 'loudness_zwk'
  const n5Of = (d: MetricResult | null) => d?.stats?.exceeded?.['5']
  const useN5 = isZwk && loudnessMethod === 'timevarying' && n5Of(data) !== undefined
  const unitOf = (d: MetricResult) => d.unit ?? ''
  const globalLabel = data.global !== undefined
    ? (useN5
        ? `${t('plot.metric.n5')} ${n5Of(data)!.toFixed(3)} ${unitOf(data)}`
        : `${isZwk ? t('plot.metric.nStationary') : t('plot.metric.global')} ${data.global.toFixed(3)} ${unitOf(data)}`)
    : ''
  const zwkExtras = isZwk && data.stats
    ? (useN5
        ? [`${t('plot.metric.nStationary')} ${data.global?.toFixed(3)}`, `${t('plot.metric.nMax')} ${data.stats.max.toFixed(3)}`]
        : [`${t('plot.metric.n5')} ${n5Of(data)?.toFixed(3)}`, `${t('plot.metric.nMax')} ${data.stats.max.toFixed(3)}`]).join(' · ')
    : ''
  const cmpValue = (d: MetricResult) => (useN5 && n5Of(d) !== undefined ? n5Of(d)! : d.global!)
  const globalCmpLabel = dataCmp?.global !== undefined
    ? ` · ${t('plot.metric.compare')} ${cmpValue(dataCmp).toFixed(3)} ${dataCmp.unit ?? ''}`
    : ''

  const isBar  = data.plot_type === 'bar'
  const isLine = data.plot_type === 'line'
  const isStem = data.plot_type === 'stem'
  const noTonesNote: any[] = isStem && !data.x_axis?.length
    ? [{ text: t('plot.metric.noTones'), xref: 'paper', yref: 'paper', x: 0.5, y: 0.5, showarrow: false, font: { size: 13, color: '#8ab4c9' } }]
    : []

  const makeFreqTrace = (d: MetricResult, color: string, name: string, dash?: string): Plotly.Data => {
    const lineStyle: any = { color, width: 1.5, ...(dash ? { dash } : {}) }
    if (isStem) {
      // TNR / PR: a vertical line from 0 to the value for every prominent tone, a lone grey dot for the tones that are not prominent
      const xs: (number | null)[] = [], ys: (number | null)[] = [], colors: string[] = [], sizes: number[] = []
      ;(d.x_axis ?? []).forEach((f, i) => {
        const v = d.y_axis?.[i] ?? 0
        if (d.prominent ? d.prominent[i] : true) { xs.push(f, f, null); ys.push(0, v, null); colors.push(color, color, color); sizes.push(0, 9, 0) }
        else { xs.push(f, null); ys.push(v, null); colors.push('#64748b', '#64748b'); sizes.push(6, 0) }
      })
      return { x: xs, y: ys, type: 'scatter', mode: 'lines+markers', line: { ...lineStyle, width: 2 }, marker: { color: colors, size: sizes }, name,
        hovertemplate: `%{x:.0f} Hz — %{y:.2f} ${d.unit ?? ''}<extra></extra>` }
    }
    if (isBar) return { x: d.x_axis, y: d.y_axis, type: 'bar', marker: { color, opacity: 0.7 }, name,
      hovertemplate: `%{x} — %{y:.4f}<extra></extra>` }
    if (isLine) return { x: d.x_axis, y: d.y_axis, type: 'scatter', mode: 'lines+markers',
      line: lineStyle, marker: { size: 5, color }, name,
      hovertemplate: `%{x:.2f} ${d.x_label??''} — %{y:.4f}<extra></extra>` }
    return { x: d.x_axis, y: d.y_axis, type: 'scatter', mode: 'lines',
      fill: dash ? undefined : 'tozeroy',
      fillcolor: dash ? undefined : `${color}18`,
      line: lineStyle, name,
      hovertemplate: `%{x:.2f} ${d.x_label??''} — %{y:.4f}<extra></extra>` }
  }

  const freqTraces: Plotly.Data[] = [
    makeFreqTrace(data, C_ORANGE, data.y_label ?? metricKey),
    ...(dataCmp && dataCmp.x_axis ? [makeFreqTrace(dataCmp, C_YELLOW, `${data.y_label ?? metricKey} (${compareName})`, 'dot')] : []),
  ]

  if (data.threshold !== undefined && data.x_axis?.length) {
    freqTraces.push({
      x: [Math.min(...data.x_axis), Math.max(...data.x_axis)],
      y: [data.threshold, data.threshold],
      type: 'scatter', mode: 'lines',
      line: { color: '#d35400', width: 2, dash: 'dash' },
      name: data.threshold_label ?? t('plot.trace.threshold'),
    } as any)
  }

  const timeTraces: Plotly.Data[] = data.time_data ? [
    { x: data.time_data.t, y: data.time_data.values, type: 'scatter', mode: 'lines',
      line: { color: C_TEAL, width: 1.5 }, name: t('plot.trace.timeVarying'),
      hovertemplate: `%{x:.2f} s — %{y:.4f} ${data.unit??''}<extra></extra>` },
    ...(dataCmp?.time_data ? [{
      x: dataCmp.time_data.t, y: dataCmp.time_data.values, type: 'scatter' as const, mode: 'lines' as const,
      line: { color: C_BLUE, width: 1.5, dash: 'dot' as const },
      name: `${t('plot.trace.timeVarying')} (${compareName})`,
      hovertemplate: `%{x:.2f} s — %{y:.4f} ${dataCmp.unit??''}<extra></extra>`,
    }] : []),
  ] : []

  // The quantity over time has its own name from the server ("Loudness N(t)"); an older result falls back to the axis label cut at the parenthesis
  const timeYLabel = (data.t_label ?? (data.y_label ?? '').split('(')[0].trim()) + ` (${data.unit ?? ''})`

  return (
    <div className="flex flex-col h-full gap-1 overflow-y-auto sm:overflow-visible">
      <div className="flex items-center gap-3 px-2 py-1 shrink-0 flex-wrap">
        {globalLabel && <span className="text-xs text-teal font-semibold">{globalLabel}{globalCmpLabel && <span className="text-blue-400 font-normal">{globalCmpLabel}</span>}</span>}
        {zwkExtras && <span className="text-[11px] text-muted" data-testid="zwk-extras">{zwkExtras}</span>}
        {isZwk && data.stats && (
          <div className="seg" role="group" aria-label={t('plot.metric.method')} title={t('plot.metric.methodTip')}>
            <button onClick={() => setLoudnessMethod('stationary')} aria-pressed={loudnessMethod === 'stationary'}>{t('plot.metric.methodStationary')}</button>
            <button onClick={() => setLoudnessMethod('timevarying')} aria-pressed={loudnessMethod === 'timevarying'}>{t('plot.metric.methodTimeVarying')}</button>
          </div>
        )}
        {(data.calibrated === false || dataCmp?.calibrated === false) && <UncalibratedBadge />}
        {isBark && <BarkBadge isHMS={isHMS} />}
        {compareId && <CompareBadge name={compareName} color={C_BLUE} />}
      </div>

      <MetricStats metricKey={metricKey} rows={[
        ...(data.stats ? [{ name: files.find(f => f.audio_id === audioId)?.name ?? '', color: C_TEAL, stats: data.stats, unit: data.unit ?? '' }] : []),
        ...(dataCmp?.stats ? [{ name: compareName, color: C_BLUE, stats: dataCmp.stats, unit: dataCmp.unit ?? '' }] : []),
      ]} />

      {data.time_data && <ChartSwitch value={mv} onChange={setMv} />}

      {data.time_data && (
        <div className={pickCls(mv === 'time')}>
        <Plot data={timeTraces}
          layout={{ ...BASE_LAYOUT, margin: { ...BASE_LAYOUT.margin, t: 8 },
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.time') } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: timeYLabel } },
            showlegend: showLegend, legend: LEGEND_INSIDE }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
        </div>
      )}

      <div className={pickCls(!data.time_data || mv === 'freq')}>
      <Plot data={[...freqTraces, ...(barkTicks && data.x_axis?.length ? [{
          x: [Math.min(...data.x_axis), Math.max(...data.x_axis)],
          y: [null, null], type: 'scatter' as const, mode: 'lines' as const,
          xaxis: 'x2', yaxis: 'y', showlegend: false,
          hoverinfo: 'skip' as const, line: { color: 'transparent', width: 0 },
        }] : [])]}
        layout={{
          ...BASE_LAYOUT, margin: { ...BASE_LAYOUT.margin, t: isBark ? 52 : 8 },
          xaxis: { ...BASE_LAYOUT.xaxis, title: { text: data.x_label }, ...(data.x_scale === 'log' ? { type: 'log' as const } : {}) },
          yaxis: { ...BASE_LAYOUT.yaxis, title: { text: data.y_label } },
          shapes: [],
          annotations: noTonesNote.concat(freqPins.map(p => ({
            x: p.x, y: p.y, xref: 'x' as const, yref: 'y' as const,
            text: `${typeof p.x === 'number' ? p.x.toFixed(2) : p.x}, ${p.y.toFixed(3)}`,
            showarrow: true, arrowhead: 2, arrowsize: 0.8, arrowcolor: '#8ab4c9',
            font: { size: 9, color: '#e2e8f0' }, bgcolor: 'rgba(17,28,40,0.85)',
            bordercolor: '#8ab4c9', borderwidth: 1, borderpad: 3,
          }))),
          bargap: 0.1, showlegend: showLegend,
          legend: LEGEND_INSIDE,
          ...(barkTicks ? {
            xaxis2: {
              overlaying: 'x', side: 'top',
              range: data.x_axis?.length ? [Math.min(...data.x_axis), Math.max(...data.x_axis)] : undefined,
              tickvals: barkTicks.tickvals, ticktext: barkTicks.ticktext,
              title: { text: t('plot.axis.frequency'), font: { color: '#8ab4c9', size: 10 } },
              color: '#8ab4c9', gridcolor: 'transparent', showgrid: false,
              zeroline: false, fixedrange: true,
            } as any,
          } : {}),
        }}
        config={PLOT_CONFIG} className="flex-1 w-full" useResizeHandler
        onClick={(evt: any) => {
          const pt = evt.points?.[0]; if (!pt) return
          setFreqPins(p => [...p, { x: pt.x, y: pt.y }])
        }}
        onRelayout={(evt: any) => {
          if (evt['xaxis.range[0]'] != null) freqZoom.current = { x: [evt['xaxis.range[0]'], evt['xaxis.range[1]']], y: freqZoom.current.y }
          if (evt['yaxis.range[0]'] != null) freqZoom.current = { x: freqZoom.current.x, y: [evt['yaxis.range[0]'], evt['yaxis.range[1]']] }
          if (evt['xaxis.autorange'] || evt['yaxis.autorange']) freqZoom.current = {}
        }}
        style={{ width:'100%', height:'100%' }} />
      </div>

      {freqPins.length > 0 && (
        <div className="flex items-center px-2 shrink-0">
          <button onClick={() => setFreqPins([])}
            className="text-[11px] text-muted hover:text-white border border-border rounded px-2 py-0.5 transition-colors">
            {t(freqPins.length > 1 ? 'plot.pins.clearMany' : 'plot.pins.clearOne', { n: freqPins.length })}
          </button>
        </div>
      )}
    </div>
  )
}
