import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { fetchMetric } from '../../api/audioApi'
import { BINAURAL_METRICS, channelStamp } from '../../utils/channelState'
import { newClientId } from '../../api/http'
import { useT } from '../../i18n'
import { serverLabel } from '../../i18n/serverLabels'
import { LEGEND_TOP } from '../plotLegend'
import type { MetricKey, MetricResult, Section } from '../../types'
import { sectionKey } from '../SectionBar'
import MetricProgress, { MetricMultiProgress } from '../MetricProgress'
import MetricStats from '../MetricStats'
import { useCompare, type CmpFile } from '../../hooks/useCompare'
import { useMultiFetch, slotData } from '../../hooks/useMultiFetch'
import { deltaOnAxis } from '../../utils/compare'
import { C_TEAL, C_ORANGE, PLOT_CONFIG, barkTicksHz, useChartPick, pickCls, BASE_LAYOUT } from './common'
import { ErrorMsg, SessionExpiredMsg, CancelledPanel, ChartSwitch } from './parts'
import { CompareLegend, useHiddenFiles } from './compareParts'
import ResultCard, { type CardRow } from './ResultCard'
import FitNotice from '../FitNotice'
import { useLimits } from '../../api/limitsApi'
import { misfits } from '../../hooks/useFits'
import { metricLabel } from '../MetricSelector'
import Card from '../ui/Card'

export default function MetricView({ sessionId, audioId, metricKey, section }: {
  sessionId: string; audioId: string; metricKey: string; section: Section|null
}) {
  const t = useT()
  const [mv, setMv] = useChartPick()
  const { fieldType, precision, binaural, files, setMetricKey, calibrations, fsVoltages, deltaMode, setDeltaMode } = useStore()
  const cmp = useCompare()
  const [hidden, toggleHidden] = useHiddenFiles()
  const workSeconds = (f: CmpFile) => (f.section ? f.section[1] - f.section[0] : (files.find(x => x.audio_id === f.id)?.duration_s ?? 0))
  // `jobs` are the names the requests are sent under on the server (they tell where each one is in the queue); `retry` asks again after a cancel
  const [jobs, setJobs] = useState<Record<string, string>>({})
  const [retry, setRetry] = useState(0)
  const [cancelled, setCancelled] = useState<{ wasRunning: boolean } | null>(null)
  // Before anything is sent: a file or section longer than this metric accepts on this server is announced (with the length that fits) instead of failing after the wait.
  const limitsTable = useLimits()
  const fitList = useMemo(() => misfits(limitsTable, metricKey, precision, cmp.list.flatMap(f => { const file = files.find(x => x.audio_id === f.id); return file ? [{ file, section: f.section, letter: cmp.multi ? f.letter : undefined, name: f.short }] : [] })),
    [limitsTable, metricKey, precision, cmp.list, cmp.multi, files])
  const fitKey = `${metricKey}|${precision}|${cmp.list.map(f => `${f.id}:${sectionKey(f.section)}`).join(',')}`
  const [forced, setForced] = useState('')                // the fitKey the user chose to try anyway
  const blocked = limitsTable === undefined || (fitList.length > 0 && forced !== fitKey)       // undefined: the first answer of the server is still on its way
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

  // One request per file, A first. The server runs one calculation at a time and queues the others, so the browser keeps two on their way (the one
  // being calculated and the next in the queue) instead of all of them: the queue wait of the last file would otherwise grow with the number of files.
  // Leaving the view, a new section or a cancel aborts what is still on its way (and takes it out of the server's queue).
  const stamp = (id: string) => `${sessionId}|${metricKey}|${fieldType}|${metricKey === 'tonality_ecma' ? precision : ''}|${calibrations[id] ?? ''}|${fsVoltages[id] ?? ''}|${channelStamp(id)}|${binaural && BINAURAL_METRICS.includes(metricKey) ? 'bin' : ''}|${sectionKey(cmp.byId[id]?.section ?? null)}|${retry}`
  const slots = useMultiFetch(cancelled || blocked ? [] : cmp.ids, stamp, (id, signal) => {
    const job = newClientId()
    setJobs(j => ({ ...j, [id]: job }))
    return fetchMetric(sessionId, id, metricKey as any, fieldType, cmp.byId[id]?.section ?? null, { signal, job, precision })
  }, { limit: 2 })
  const slotA = slots[audioId]

  // The server names the axes in English; they are shown in the language of the interface
  const localise = (r: MetricResult): MetricResult => ({ ...r, x_label: serverLabel(r.x_label, t), y_label: serverLabel(r.y_label, t), t_label: serverLabel(r.t_label, t), threshold_label: serverLabel(r.threshold_label, t) })
  const results = useMemo(() => {
    const out: Record<string, MetricResult | null> = {}
    for (const f of cmp.list) { const d = slotData(slots[f.id]); out[f.id] = d ? localise(d) : null }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, cmp.list, t])
  const data = results[audioId] ?? null

  if (limitsTable && fitList.length > 0 && forced !== fitKey) return <FitNotice metricLabel={metricLabel(metricKey as any)} items={fitList} table={limitsTable} onForce={() => setForced(fitKey)} />
  const expired = cmp.list.some(f => { const x = slots[f.id]; return x?.status === 'error' && x.expired })
  if (expired) return <SessionExpiredMsg />
  if (slotA?.status === 'error') return <ErrorMsg msg={slotA.error} />
  if (cancelled) return <CancelledPanel wasRunning={cancelled.wasRunning} onRetry={() => { setCancelled(null); setRetry(n => n + 1) }} onBack={() => setMetricKey('none')} />

  const progressRows = cmp.list.map(f => ({ id: f.id, letter: f.letter, name: f.short, color: f.color, job: jobs[f.id], duration: workSeconds(f),
    status: slots[f.id]?.status === 'done' ? (results[f.id]?.error ? 'error' as const : 'done' as const) : slots[f.id]?.status === 'error' ? 'error' as const : 'loading' as const }))
  const timingKey = metricKey === 'tonality_ecma' && precision === 'fast' ? 'tonality_ecma_fast' : undefined
  const onCancel = (wasRunning: boolean) => setCancelled({ wasRunning })
  if (!data) {
    return cmp.multi
      ? <MetricMultiProgress rows={progressRows} metricKey={metricKey} timingKey={timingKey} onCancel={onCancel} />
      : <MetricProgress label={metricLabel(metricKey as MetricKey)} metricKey={metricKey} timingKey={timingKey} job={jobs[audioId] ?? ''} duration={workSeconds(cmp.list[0])} onCancel={onCancel} />
  }
  if (data.error) return <ErrorMsg msg={data.error + (data.requires ? ` ${t('plot.metric.requires', { what: data.requires })}` : '')} />

  // The files drawn: A and the compared files whose result arrived without error; the others are listed by the progress strip and the notes below
  const shown = cmp.list.filter(f => { const d = results[f.id]; return d && !d.error && !hidden.has(f.id) })
  const failed = cmp.list.filter(f => f.id !== audioId && (slots[f.id]?.status === 'error' || results[f.id]?.error))
  const cardRows: CardRow[] = cmp.list.map(f => ({ f, d: results[f.id], status: progressRows.find(r => r.id === f.id)!.status }))

  const xLabel   = (data.x_label ?? '').toLowerCase()
  const isBark   = xLabel.includes('bark')
  const isHMS    = xLabel.includes('hms')
  const barkTicks = isBark && data.x_axis ? barkTicksHz(data.x_axis, isHMS) : null
  const isBar  = data.plot_type === 'bar'
  const isLine = data.plot_type === 'line'
  const isStem = data.plot_type === 'stem'
  // Modulation spectrum: one file shows its map (band x modulation frequency); compared files show each one's whole-signal curve, which has a common axis
  const isHeat = data.plot_type === 'heatmap'
  const heatSingle = isHeat && !cmp.multi && !!data.map
  // Delta mode: every file minus A, on A's axes. A stem plot (TNR, PR) lists the tones of each file, which are not on a common axis: no delta there.
  const deltaAvailable = cmp.multi && !isStem
  const delta = deltaAvailable && deltaMode
  const noTonesNote: any[] = isStem && !data.x_axis?.length
    ? [{ text: t('plot.metric.noTones'), xref: 'paper', yref: 'paper', x: 0.5, y: 0.5, showarrow: false, font: { size: 13, color: '#8ab4c9' } }]
    : []

  /** The look of a file's curve: the old single-file colours alone, the file's own colour and dash when files are compared. */
  const styleOf = (f: CmpFile, single: string): { color: string; dash?: 'dash' } => ({ color: cmp.multi ? f.color : single, dash: cmp.multi && f.dash === 'dash' ? 'dash' : undefined })
  const nameOf = (f: CmpFile, base: string) => (cmp.multi ? `${f.letter} · ${f.short}` : base)

  const makeFreqTrace = (d: MetricResult, f: CmpFile, name: string): Plotly.Data => {
    const { color, dash } = styleOf(f, C_ORANGE)
    const lineStyle: any = { color, width: 1.5, ...(dash ? { dash } : {}) }
    if (isStem) {
      // TNR / PR: a vertical line from 0 to the value for every prominent tone, a lone grey dot for the tones that are not prominent
      const xs: (number | null)[] = [], ys: (number | null)[] = [], colors: string[] = [], sizes: number[] = []
      ;(d.x_axis ?? []).forEach((fr, i) => {
        const v = d.y_axis?.[i] ?? 0
        if (d.prominent ? d.prominent[i] : true) { xs.push(fr, fr, null); ys.push(0, v, null); colors.push(color, color, color); sizes.push(0, 9, 0) }
        else { xs.push(fr, null); ys.push(v, null); colors.push('#64748b', '#64748b'); sizes.push(6, 0) }
      })
      return { x: xs, y: ys, type: 'scatter', mode: 'lines+markers', line: { ...lineStyle, width: 2 }, marker: { color: colors, size: sizes }, name,
        hovertemplate: `%{x:.0f} Hz — %{y:.2f} ${d.y_unit ?? d.unit ?? ''}<extra></extra>` }
    }
    if (isBar) return { x: d.x_axis, y: d.y_axis, type: 'bar', marker: { color, opacity: cmp.multi ? 0.55 : 0.7 }, name,
      hovertemplate: `%{x} — %{y:.4f}<extra></extra>` }
    if (isLine || isHeat) return { x: d.x_axis, y: d.y_axis, type: 'scatter', mode: 'lines+markers',
      line: lineStyle, marker: { size: 5, color }, name,
      hovertemplate: `%{x:.2f} ${d.x_label??''} — %{y:.4f}<extra></extra>` }
    return { x: d.x_axis, y: d.y_axis, type: 'scatter', mode: 'lines',
      fill: cmp.multi ? undefined : 'tozeroy',
      fillcolor: cmp.multi ? undefined : `${color}18`,
      line: lineStyle, name,
      hovertemplate: `%{x:.2f} ${d.x_label??''} — %{y:.4f}<extra></extra>` }
  }
  const deltaLine = (f: CmpFile, x: number[], y: (number | null)[], unit: string, xLabel: string): Plotly.Data => ({
    x, y, type: 'scatter', mode: 'lines', line: { color: f.color, width: 1.5, ...(f.dash === 'dash' ? { dash: 'dash' } : {}) }, name: `${f.letter} − A`, connectgaps: false,
    hovertemplate: `%{x:.2f} ${xLabel} — %{y:.4f} ${unit}<extra></extra>`,
  } as Plotly.Data)

  // Specific curves (by band): one trace per file, or the difference of each file from A on A's axis
  // no Δ between a calibrated and an uncalibrated file (#281): their values are on different scales
  const sameScale = (f: CmpFile) => (results[f.id]?.calibrated === false) === (data.calibrated === false)
  const freqTraces: Plotly.Data[] = delta
    ? shown.filter(f => f.id !== audioId && results[f.id]?.x_axis && data.x_axis && sameScale(f)).map(f => {
        const d = results[f.id]!
        return deltaLine(f, data.x_axis!, deltaOnAxis(data.x_axis!, data.y_axis ?? [], d.x_axis!, d.y_axis ?? []), data.unit ?? '', data.x_label ?? '')
      })
    : shown.filter(f => results[f.id]?.x_axis).map(f => makeFreqTrace(results[f.id]!, f, nameOf(f, data.y_label ?? metricKey)))

  if (!delta && data.criterion?.f?.length) {
    // TNR / PR (#145): the ECMA-74 criterion; a tone above it is prominent
    freqTraces.push({
      x: data.criterion.f, y: data.criterion.values, type: 'scatter', mode: 'lines',
      line: { color: '#d35400', width: 1.5, dash: 'dash' },
      name: t('plot.trace.ecmaCriterion'), hovertemplate: `%{x:.0f} Hz — %{y:.1f} dB<extra></extra>`,
    } as any)
  }
  if (!delta && data.threshold !== undefined && data.x_axis?.length) {
    freqTraces.push({
      x: [Math.min(...data.x_axis), Math.max(...data.x_axis)],
      y: [data.threshold, data.threshold],
      type: 'scatter', mode: 'lines',
      line: { color: '#d35400', width: 2, dash: 'dash' },
      name: data.threshold_label ?? t('plot.trace.threshold'),
    } as any)
  }

  // Time curves: one per file, or the difference of each file from A after resampling it onto A's time axis (files of different length overlap where both exist)
  const timeTraces: Plotly.Data[] = !data.time_data ? [] : delta
    ? shown.filter(f => f.id !== audioId && results[f.id]?.time_data && sameScale(f)).map(f =>
        deltaLine(f, data.time_data!.t, deltaOnAxis(data.time_data!.t, data.time_data!.values, results[f.id]!.time_data!.t, results[f.id]!.time_data!.values), data.unit ?? '', 's'))
    : shown.filter(f => results[f.id]?.time_data).map(f => {
        const d = results[f.id]!
        const { color, dash } = styleOf(f, C_TEAL)
        return { x: d.time_data!.t, y: d.time_data!.values, type: 'scatter' as const, mode: 'lines' as const,
          line: { color, width: 1.5, ...(dash ? { dash } : {}) }, name: nameOf(f, t('plot.trace.timeVarying')),
          hovertemplate: `%{x:.2f} s — %{y:.4f} ${d.unit ?? ''}<extra></extra>` }
      })
  // Sound levels of one file: LAeq per interval as steps over the time-weighted level
  const intervalTrace: Plotly.Data[] = !delta && !cmp.multi && data.interval?.t.length ? [{
    x: data.interval.t, y: data.interval.values, type: 'scatter', mode: 'lines', line: { color: C_ORANGE, width: 1.5, shape: 'hvh', dash: 'dot' },
    name: `${t('plot.trace.interval')} (${data.interval.seconds} s)`, hovertemplate: `%{x:.2f} s — LAeq %{y:.2f} dB<extra></extra>`,
  } as Plotly.Data] : []
  const heatTrace: Plotly.Data[] = heatSingle ? [{
    type: 'heatmap', x: data.map!.x, y: data.map!.y, z: data.map!.z, customdata: data.map!.z.map(() => data.map!.y_hz) as any,
    zmin: 0, zmax: Math.max(1, ...data.map!.z.flat().filter((v): v is number => v != null)), colorscale: 'Viridis', hoverongaps: false,
    colorbar: { title: { text: 'm' }, thickness: 12, tickfont: { color: '#cbd5e1', size: 10 } },
    hovertemplate: `fm %{x:.1f} Hz · %{y} Bark — m %{z:.3f}<extra></extra>`,
  } as Plotly.Data] : []

  // The quantity over time has its own name from the server ("Loudness N(t)"); an older result falls back to the axis label cut at the parenthesis
  const timeYLabel = delta
    ? t('cmp.deltaAxis', { unit: data.unit ?? '' })
    : (data.t_label ?? (data.y_label ?? '').split('(')[0].trim()) + ` (${data.unit ?? ''})`
  const freqYLabel = delta ? t('cmp.deltaAxis', { unit: data.unit ?? '' }) : data.y_label
  const zero = delta ? { zeroline: true, zerolinecolor: cmp.ref?.color, zerolinewidth: 1.5 } : {}
  const loading = new Set(progressRows.filter(r => r.status === 'loading').map(r => r.id))

  return (
    // each chart keeps at least 300 px (#106): when the card, the statistics and the legend take more, the column overflows and the panel scrolls
    <div className="flex flex-col h-full gap-1 overflow-y-auto sm:overflow-visible">
      <ResultCard metricKey={metricKey} rows={cardRows} isBark={isBark} isHMS={isHMS} />

      {cmp.multi && loading.size > 0 && <MetricMultiProgress rows={progressRows} metricKey={metricKey} timingKey={timingKey} compact onCancel={onCancel} />}
      {failed.length > 0 && (
        <div className="px-2 shrink-0 space-y-0.5">
          {failed.map(f => {
            const sl = slots[f.id]
            const msg = sl?.status === 'error' ? sl.error : results[f.id]?.error ?? ''
            return <p key={f.id} className="text-[11px] text-red-400"><strong style={{ color: f.color }}>{f.letter} · {f.short}</strong>: {msg}</p>
          })}
        </div>
      )}

      <CompareLegend cmp={cmp} hidden={hidden} onToggle={toggleHidden} loading={loading}
        delta={deltaAvailable ? { on: deltaMode, onChange: setDeltaMode, title: t('cmp.deltaTip.metric') } : undefined} />

      <MetricStats metricKey={metricKey} rows={shown.flatMap(f => { const d = results[f.id]; return d?.stats ? [{ name: cmp.multi ? `${f.letter} · ${f.short}` : f.name, color: cmp.multi ? f.color : C_TEAL, stats: d.stats, unit: d.unit ?? '' }] : [] })} />

      {data.time_data && <ChartSwitch value={mv} onChange={setMv} />}

      {data.time_data && (
        <Card fill title={t('plot.card.overTime')} testId="card-metric-time" className={clsx('sm:!min-h-[300px]', mv === 'time' ? '' : 'hidden sm:flex')}>
        <div className={pickCls(true)}>
        <Plot data={[...timeTraces, ...intervalTrace]}
          layout={{ ...BASE_LAYOUT, margin: { ...BASE_LAYOUT.margin, t: 8 },
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.time') } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: timeYLabel }, ...zero },
            showlegend: intervalTrace.length > 0, legend: LEGEND_TOP }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
        </div>
        </Card>
      )}

      {isHeat && cmp.multi && <p className="px-2 text-[11px] text-muted shrink-0">{t('plot.metric.heatmapCompare')}</p>}
      <Card fill testId="card-metric-freq" className={clsx('sm:!min-h-[300px]', !data.time_data || mv === 'freq' ? '' : 'hidden sm:flex')}
        title={isHeat ? t('plot.card.modMap') : isBark ? t('plot.card.specific') : t('plot.card.vsX', { x: data.x_label ?? '' })}
        right={freqPins.length > 0 ? (
          <button onClick={() => setFreqPins([])}
            className="text-[11px] text-muted hover:text-fg border border-border rounded px-2 py-0.5 transition-colors">
            {t(freqPins.length > 1 ? 'plot.pins.clearMany' : 'plot.pins.clearOne', { n: freqPins.length })}
          </button>) : undefined}>
      <div className={pickCls(true)}>
      {heatSingle ? (
        <Plot data={heatTrace}
          layout={{ ...BASE_LAYOUT, margin: { ...BASE_LAYOUT.margin, t: 8 },
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: data.x_label }, type: 'log' as const },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('plot.metric.modBand') } },
            showlegend: false }}
          config={PLOT_CONFIG} className="flex-1 w-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
      ) : (
      <Plot data={[...freqTraces, ...(barkTicks && data.x_axis?.length ? [{
          x: [Math.min(...data.x_axis), Math.max(...data.x_axis)],
          y: [null, null], type: 'scatter' as const, mode: 'lines' as const,
          xaxis: 'x2', yaxis: 'y', showlegend: false,
          hoverinfo: 'skip' as const, line: { color: 'transparent', width: 0 },
        }] : [])]}
        layout={{
          ...BASE_LAYOUT, margin: { ...BASE_LAYOUT.margin, t: isBark ? 52 : 8 },
          xaxis: { ...BASE_LAYOUT.xaxis, title: { text: data.x_label }, ...(data.x_scale === 'log' ? { type: 'log' as const } : {}) },
          yaxis: { ...BASE_LAYOUT.yaxis, title: { text: freqYLabel }, ...zero },
          shapes: [],
          annotations: noTonesNote.concat(freqPins.map(p => ({
            x: p.x, y: p.y, xref: 'x' as const, yref: 'y' as const,
            text: `${typeof p.x === 'number' ? p.x.toFixed(2) : p.x}, ${p.y.toFixed(3)}`,
            showarrow: true, arrowhead: 2, arrowsize: 0.8, arrowcolor: '#8ab4c9',
            font: { size: 9, color: '#e2e8f0' }, bgcolor: 'rgba(17,28,40,0.85)',
            bordercolor: '#8ab4c9', borderwidth: 1, borderpad: 3,
          }))),
          bargap: 0.1, barmode: cmp.multi ? 'group' : undefined, showlegend: false,
          legend: LEGEND_TOP,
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
      )}
      </div>
      </Card>
    </div>
  )
}
