import { useEffect, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { SessionExpiredError, isAbort, fetchOrders, fetchMetric, fetchOrderVk } from '../../api/audioApi'
import { applyOrderFilter } from '../../api/processingApi'
import { toast } from '../../store/useToast'
import { useT } from '../../i18n'
import { channelStamp } from '../../utils/channelState'
import type { MetricResult, OrderData, OrderParams, Section, VkData } from '../../types'
import { metricByRpm } from '../../utils/orderMetric'
import MetricSelector, { metricLabel } from '../MetricSelector'
import MetricOptions from '../MetricOptions'
import { sectionKey } from '../SectionBar'
import { PLOT_CONFIG, BASE_LAYOUT, C_TEAL, C_AMBER } from './common'
import OrderParts, { CUT_COLORS } from './OrderParts'
import { Spinner, ErrorMsg, SessionExpiredMsg, SettingsOverlay, GearButton, selectCls } from './parts'
import { OrderSettings } from './Settings'
import Chip from '../ui/Chip'
import InfoTip from '../ui/InfoTip'
import { useBusyWhile } from '../../store/useBusy'
import { AccountRequiredError, messageOf } from '../../api/errors'
import { askForAccount } from '../../api/accountGate'
import AccountNeeded from '../account/AccountNeeded'
import { useGate } from '../../store/useGate'
import { colorscaleOf } from '../../utils/colormaps'

export type OrderChart = 'order' | 'freq' | 'cuts' | 'vk' | 'metric' | 'parts' | 'rpm'
const CHARTS: OrderChart[] = ['order', 'freq', 'cuts', 'vk', 'metric', 'parts', 'rpm']
const SUB_VIEWS: OrderChart[] = ['vk', 'metric', 'parts']   // charts with their own controls row, which sizes their plot itself

/** Order and RPM analysis (#45): RPM from a tachometer channel or from the sound, RPM x order and RPM x frequency maps, order
 *  cuts and the RPM curve. One file at a time (A), on its metric channel. */
export default function OrderView({ sessionId, audioId, section }: { sessionId: string; audioId: string; section: Section | null }) {
  const t = useT()
  const { orderParams, setOrderParams, calibrations, fsVoltages, files } = useStore()
  const nCh = files.find((f) => f.audio_id === audioId)?.channels ?? 1
  const calKey = `${calibrations[audioId] ?? ''}|${fsVoltages[audioId] ?? ''}|${channelStamp(audioId)}`
  const secKey = sectionKey(section)
  const [data, setData] = useState<OrderData | null>(null)
  const [err, setErr] = useState('')
  const [chart, setChart] = useState<OrderChart>('order')
  // back from signing in for Vold-Kalman (#383): the chart it was asked from; the action itself is taken by that chart
  const resume = useGate((s) => (s.pending?.tool === 'vk' ? s.pending.do : null))
  useEffect(() => {
    if (!resume) return
    setChart(resume === 'split' ? 'parts' : 'vk')
    if (resume === 'chart') useGate.setState({ pending: null })
  }, [resume])
  const [showSettings, setShowSettings] = useState(false)
  const [pending, setPending] = useState(orderParams)
  // A tachometer needs a second channel: a mono file always uses the sound
  const params = nCh < 2 && orderParams.rpm_source === 'tacho' ? { ...orderParams, rpm_source: 'sound' as const } : orderParams
  const pKey = JSON.stringify(params)

  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setData(null); setErr('')
    fetchOrders(sessionId, audioId, params, section, ctrl.signal).then((d) => { if (alive) setData(d) })
      .catch((e) => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : messageOf(e)) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, pKey, secKey, calKey])

  const apply = () => { setOrderParams(pending); setShowSettings(false) }
  const openSettings = () => { setPending({ ...params }); setShowSettings(!showSettings) }

  if (err === '__session_expired__') return <SessionExpiredMsg />

  return (
    // a phone: the controls stack above a chart of the usual phone height (the page scrolls); from sm up the view fills its panel
    <div className="relative w-full flex flex-col sm:h-full" data-testid="order-view">
      <GearButton onClick={openSettings} />
      <div className="flex flex-wrap items-center gap-2 px-1 pr-8 pb-1 shrink-0">
        {/* seven charts: a list on a phone, where the buttons would take three rows from the chart */}
        <select className={`${selectCls} sm:hidden py-1.5`} value={chart} onChange={(e) => setChart(e.target.value as OrderChart)} aria-label={t('ord.chartPick')}
          data-testid="ord-chart-select">
          {CHARTS.map((c) => <option key={c} value={c}>{t(`ord.chart.${c}`)}</option>)}
        </select>
        <div className="seg hidden sm:inline-flex" role="group" aria-label={t('ord.chartPick')}>
          {CHARTS.map((c) => (
            <button key={c} onClick={() => setChart(c)} aria-pressed={chart === c} data-testid={`ord-chart-${c}`}>{t(`ord.chart.${c}`)}</button>
          ))}
        </div>
        {data && <Summary data={data} onOpenSettings={openSettings}
          onUseTacho={(ch) => setOrderParams({ ...orderParams, rpm_source: 'tacho', tacho_channel: ch })} />}
        <InfoTip label={t('ord.title')}>{t('ord.help')}</InfoTip>
      </div>
      {showSettings && (
        <SettingsOverlay onClose={() => setShowSettings(false)}>
          <OrderSettings params={pending} nChannels={nCh} onChange={(p) => setPending((prev) => ({ ...prev, ...p }))} />
          <button onClick={apply} className="btn btn-primary btn-sm mt-2 w-full" data-testid="ord-apply">{t('plot.apply')}</button>
        </SettingsOverlay>
      )}
      <div className={data && !err && SUB_VIEWS.includes(chart) ? 'relative flex flex-col sm:flex-1 sm:min-h-0' : 'relative plot-box'}>
        {err ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <ErrorMsg msg={err} />
            <button className="btn btn-secondary btn-sm" onClick={openSettings}>{t('ord.openSettings')}</button>
          </div>
        ) : !data ? <Spinner /> : chart === 'metric'
          ? <MetricRpm data={data} sessionId={sessionId} audioId={audioId} section={section} calKey={calKey} />
          : chart === 'parts' ? <OrderParts data={data} params={params} sessionId={sessionId} audioId={audioId} section={section} calKey={calKey} />
          : chart === 'vk' ? <VoldKalman params={params} sessionId={sessionId} audioId={audioId} section={section} calKey={calKey} />
          : <OrderChartPlot data={data} chart={chart} cmap={params.cmap} />}
      </div>
    </div>
  )
}

/** Metrics against RPM (#45, stage 2): the time curve of the metric chosen above the chart (store `orderMetric`), grouped by the RPM steps of the analysis
 *  (mean of each step, energy mean for a level in dB, and the largest value). Same file, channel and section as the order analysis. */
function MetricRpm({ data, sessionId, audioId, section, calKey }: { data: OrderData; sessionId: string; audioId: string; section: Section | null; calKey: string }) {
  const t = useT()
  const { orderMetric: metricKey, setOrderMetric, fieldType, precision } = useStore()
  const [res, setRes] = useState<MetricResult | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (metricKey === 'none') return
    let alive = true
    const ctrl = new AbortController()
    setRes(null); setErr('')
    fetchMetric(sessionId, audioId, metricKey, fieldType, section, { signal: ctrl.signal, precision }).then((r) => { if (alive) setRes(r) })
      .catch((e) => { if (alive && !isAbort(e)) setErr(messageOf(e)) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, metricKey, fieldType, precision, sectionKey(section), calKey])

  return (
    <div className="flex w-full flex-col sm:h-full">
      <div className="flex flex-wrap items-center gap-2 px-1 pb-1 shrink-0">
        <span className="eyebrow shrink-0">{t('ord.metric.label')}</span>
        <div className="w-72 max-w-full"><MetricSelector value={metricKey} onChange={setOrderMetric} testId="ord-metric" /></div>
        <MetricOptions metric={metricKey} />
      </div>
      <div className="relative plot-box">{body()}</div>
    </div>
  )

  function body() {
  const note = (text: string) => <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted" data-testid="ord-metric-note">{text}</div>
  if (metricKey === 'none') return note(t('ord.metric.pick'))
  if (err) return <ErrorMsg msg={err} />
  if (!res) return <Spinner />
  if (res.error) return <ErrorMsg msg={res.error} />
  const name = metricLabel(metricKey)
  const td = res.time_data
  if (!td || td.t.length < 2) return note(t('ord.metric.noCurve', { metric: name }))
  const b = metricByRpm(td.t, td.values, data.rpm_curve.t, data.rpm_curve.rpm, data.rpm_axis, data.rpm_step, res.unit)
  if (!b.count.some((c) => c > 0)) return note(t('ord.metric.noOverlap'))
  const unit = res.unit ?? ''
  const traces = [
    { type: 'scatter', mode: 'lines+markers', x: b.rpm, y: b.mean, customdata: b.count, connectgaps: false, name: t('ord.metric.mean'),
      line: { color: C_TEAL, width: 2 }, marker: { size: 4 },
      hovertemplate: `${t('ord.metric.mean')}: %{y:.3g} ${unit} — %{x:.0f} rpm (n = %{customdata})<extra></extra>` },
    { type: 'scatter', mode: 'lines', x: b.rpm, y: b.max, connectgaps: false, name: t('ord.metric.max'),
      line: { color: C_AMBER, width: 1.5, dash: 'dot' }, hovertemplate: `${t('ord.metric.max')}: %{y:.3g} ${unit} — %{x:.0f} rpm<extra></extra>` },
  ]
  const lay: Partial<Plotly.Layout> = {
    ...BASE_LAYOUT, margin: { l: 60, r: 16, t: 28, b: 48 }, showlegend: true,
    legend: { orientation: 'h', y: 1.02, yanchor: 'bottom', x: 0, font: { size: 11, color: '#cbd5e1' } },
    xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('ord.axis.rpm') } },
    yaxis: { ...BASE_LAYOUT.yaxis, title: { text: unit ? `${name} (${unit})` : name } },
  }
  return <div className="h-full w-full" data-testid="ord-metric-plot"><Plot data={traces as any[]} layout={lay} config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width: '100%', height: '100%' }} /></div>
  }
}

/** Vold-Kalman order tracking (#45, stage 3): the RMS level of each cut order against RPM or time, from its envelope, and a
 *  new file (whole file) with only those orders or without them. */
function VoldKalman({ params, sessionId, audioId, section, calKey }: { params: OrderParams; sessionId: string; audioId: string; section: Section | null; calKey: string }) {
  const t = useT()
  const { addFiles, selectFile, calibrations, fsVoltages, setCalibration } = useStore()
  const [d, setD] = useState<VkData | null>(null)
  const [err, setErr] = useState('')
  const [axis, setAxis] = useState<'rpm' | 'time'>('rpm')
  const [busy, setBusy] = useState<'' | 'extract' | 'remove'>('')
  const [locked, setLocked] = useState(false)
  useBusyWhile(!!busy, t('busy.vkFile'))
  const pKey = JSON.stringify(params)
  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setD(null); setErr(''); setLocked(false)
    fetchOrderVk(sessionId, audioId, params, section, ctrl.signal).then((r) => { if (alive) setD(r) })
      .catch((e) => {
        if (!alive || isAbort(e)) return
        if (!(e instanceof AccountRequiredError)) { setErr(messageOf(e)); return }
        setLocked(true)
        void askForAccount('vk', { auto: `vk:${audioId}`, resume: { do: 'chart' } })
      })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, pKey, sectionKey(section), calKey])

  const makeFile = async (mode: 'extract' | 'remove') => {
    setBusy(mode)
    try {
      const f = await applyOrderFilter(sessionId, audioId, mode, params)
      addFiles([f])
      // the new file keeps the calibration of the one it was made from (the server copies it too)
      const cal = calibrations[audioId]
      if (cal != null) setCalibration(f.audio_id, cal, fsVoltages[audioId] ?? 1)
      useStore.getState().copySensorUses(audioId, f.audio_id)
      selectFile(f.audio_id)
      toast.success(t('ord.vk.created', { name: f.name }))
    } catch (e: any) {
      if (e instanceof AccountRequiredError) void askForAccount('vk', { resume: { do: mode } })
      else toast.error(messageOf(e))
    } finally {
      setBusy('')
    }
  }
  const back = useGate((s) => (s.pending?.tool === 'vk' && (s.pending.do === 'extract' || s.pending.do === 'remove') ? s.pending.do : null))
  useEffect(() => {
    if (!back || !d) return
    useGate.setState({ pending: null })
    void makeFile(back)
  }, [back, d])   // eslint-disable-line react-hooks/exhaustive-deps

  const unit = d?.unit ?? ''
  const byRpm = axis === 'rpm'
  const x = d ? (byRpm ? d.rpm_axis : d.t) : []
  const traces = d ? [
    ...d.orders.map((o, k) => ({ type: 'scatter', mode: 'lines', x, y: byRpm ? o.rpm_level_db : o.level_db, connectgaps: false,
      name: t('ord.orderN', { o: o.order }), line: { color: CUT_COLORS[k % CUT_COLORS.length], width: 2 },
      hovertemplate: `${t('ord.orderN', { o: o.order })}: %{y:.1f} ${unit} — %{x:${byRpm ? '.0f' : '.2f'}} ${byRpm ? 'rpm' : 's'}<extra></extra>` })),
    { type: 'scatter', mode: 'lines', x, y: byRpm ? d.total_rpm_db : d.total_db, name: t('ord.overall'), connectgaps: false,
      line: { color: '#94a3b8', width: 1.5, dash: 'dash' }, hovertemplate: `${t('ord.overall')}: %{y:.1f} ${unit}<extra></extra>` },
  ] : []
  const lay: Partial<Plotly.Layout> = {
    ...BASE_LAYOUT, margin: { l: 60, r: 16, t: 28, b: 48 }, showlegend: true,
    legend: { orientation: 'h', y: 1.02, yanchor: 'bottom', x: 0, font: { size: 11, color: '#cbd5e1' } },
    xaxis: { ...BASE_LAYOUT.xaxis, title: { text: byRpm ? t('ord.axis.rpm') : t('plot.axis.time') } },
    yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('ord.axis.level', { unit }) } },
    // the filter settles over about 1/B at each end: shaded on the time axis
    ...(d && !byRpm && d.t.length ? { shapes: [
      { type: 'rect', xref: 'x', yref: 'paper', x0: d.t[0], x1: d.t[0] + d.edge_s, y0: 0, y1: 1, fillcolor: '#64748b', opacity: 0.15, line: { width: 0 } },
      { type: 'rect', xref: 'x', yref: 'paper', x0: d.t[d.t.length - 1] - d.edge_s, x1: d.t[d.t.length - 1], y0: 0, y1: 1, fillcolor: '#64748b', opacity: 0.15, line: { width: 0 } },
    ] } : {}),
  }
  return (
    <div className="flex w-full flex-col sm:h-full" data-testid="ord-vk">
      <div className="flex flex-wrap items-center gap-2 px-1 pb-1 shrink-0">
        <div className="seg" role="group" aria-label={t('ord.vk.axis')}>
          <button aria-pressed={byRpm} onClick={() => setAxis('rpm')} data-testid="ord-vk-rpm">{t('ord.vk.byRpm')}</button>
          <button aria-pressed={!byRpm} onClick={() => setAxis('time')} data-testid="ord-vk-time">{t('ord.vk.byTime')}</button>
        </div>
        {d && <Chip>{t('ord.vk.settings', { bw: d.bandwidth, poles: d.poles })}</Chip>}
        {d && d.joint && <Chip tone={d.converged ? undefined : 'warn'} title={t(d.converged ? 'ord.vk.jointHelp' : 'ord.vk.notConverged')} testId="ord-vk-joint-chip">
          {t('ord.vk.joint', { n: d.sweeps })}</Chip>}
        <span className="flex-1" />
        <button className="btn btn-secondary btn-sm" disabled={!!busy || !d} onClick={() => makeFile('extract')} data-testid="ord-vk-extract"
          title={t('ord.vk.extractHelp')}>{busy === 'extract' ? t('ord.vk.working') : t('ord.vk.extract')}</button>
        <button className="btn btn-secondary btn-sm" disabled={!!busy || !d} onClick={() => makeFile('remove')} data-testid="ord-vk-remove"
          title={t('ord.vk.removeHelp')}>{busy === 'remove' ? t('ord.vk.working') : t('ord.vk.remove')}</button>
        <InfoTip label={t('ord.vk.title')}>{t('ord.vk.help')}</InfoTip>
      </div>
      <div className="relative plot-box">
        {locked ? <AccountNeeded tool="vk" resume={{ tool: 'vk', do: 'chart' }} /> : err ? <ErrorMsg msg={err} /> : !d ? <Spinner /> : (
          <div className="h-full w-full" data-testid="ord-vk-plot"><Plot data={traces as any[]} layout={lay} config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width: '100%', height: '100%' }} /></div>
        )}
      </div>
    </div>
  )
}

function Summary({ data, onOpenSettings, onUseTacho }: { data: OrderData; onOpenSettings: () => void; onUseTacho: (ch: number) => void }) {
  const t = useT()
  const i = data.rpm_info
  const rpm = data.rpm_curve.rpm
  const lo = Math.min(...rpm), hi = Math.max(...rpm)
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="ord-summary">
      <Chip tone="accent">{i.source === 'tacho'
        ? t('ord.sum.tacho', { ch: i.tacho_channel_name ?? '', ppr: i.ppr ?? 1 })
        : t('ord.sum.sound', { order: i.ref_order ?? 1 })}</Chip>
      <Chip>{`${Math.round(lo)}–${Math.round(hi)} rpm`}</Chip>
      <Chip>{t('ord.sum.res', { o: data.order_map.order_resolution, df: data.freq_map.df.toFixed(1) })}</Chip>
      {(data.close_cuts?.length ?? 0) > 0 && <Chip tone="warn" title={t('ord.sum.closeHelp')} testId="ord-close">
        {t('ord.sum.close', { a: data.close_cuts![0][0], b: data.close_cuts![0][1] })}</Chip>}
      {i.source === 'tacho' && (i.n_dropped ?? 0) > 0 && <Chip tone="warn">{t('ord.sum.dropped', { n: i.n_dropped ?? 0 })}</Chip>}
      {i.source === 'sound' && (i.strength_db ?? 99) < 6 && <Chip tone="warn" title={t('ord.sum.weakHelp')}>{t('ord.sum.weak')}</Chip>}
      {i.source === 'sound' && (i.jumps ?? 0) > 0 && <Chip tone="warn" title={t('ord.sum.jumpsHelp')} testId="ord-jumps">{t('ord.sum.jumps')}</Chip>}
      {i.source === 'sound' && (i.at_edge ?? 0) > 0.1 && <Chip tone="warn" title={t('ord.sum.edgeHelp')} testId="ord-edge">{t('ord.sum.edge')}</Chip>}
      {i.source === 'sound' && subRatio(i.sub) > 0 && <Chip tone="warn" title={t('ord.sum.subHelp', { m: subRatio(i.sub), o: i.ref_order ?? 1 })} testId="ord-sub">
        {t('ord.sum.sub', { m: subRatio(i.sub) })}</Chip>}
      {data.max_order_raised && <Chip tone="warn" title={t('ord.sum.raisedHelp')} testId="ord-raised">
        {t('ord.sum.raised', { from: data.max_order_raised[0], to: data.max_order_raised[1] })}</Chip>}
      {/* #144: the fix next to the warning, not only behind the gear */}
      {i.source === 'sound' && i.tacho_suggest != null && (
        <button className="btn btn-primary btn-sm h-6 py-0" title={t('ord.sum.useTachoHelp', { ch: i.tacho_suggest_name ?? String(i.tacho_suggest) })} data-testid="ord-use-tacho"
          onClick={() => onUseTacho(i.tacho_suggest!)}>{t('ord.sum.useTacho', { ch: i.tacho_suggest_name ?? String(i.tacho_suggest) })}</button>
      )}
      {i.source === 'sound' && i.tacho_suggest == null && ((i.jumps ?? 0) > 0 || (i.at_edge ?? 0) > 0.1 || subRatio(i.sub) > 0) && (
        <button className="btn btn-secondary btn-sm h-6 py-0" data-testid="ord-fix-rpm" onClick={onOpenSettings}>{t('ord.sum.fixRpm')}</button>
      )}
    </div>
  )
}

/** The smallest m with a line at 1/m of the ridge in half the frames or more (#205; the same rule as the flow's warning), or 0. */
const subRatio = (sub?: Record<string, number>): number =>
  Object.entries(sub ?? {}).filter(([, v]) => v >= 0.5).map(([m]) => Number(m)).sort((a, b) => a - b)[0] ?? 0

export function OrderChartPlot({ data, chart, cmap }: { data: OrderData; chart: OrderChart; cmap: string }) {
  const t = useT()
  const unit = data.unit
  const rpmLabel = t('ord.axis.rpm')
  const layout = (x: string, y: string, extra: Partial<Plotly.Layout> = {}): Partial<Plotly.Layout> => ({
    ...BASE_LAYOUT, margin: { l: 60, r: 64, t: 12, b: 48 },
    xaxis: { ...BASE_LAYOUT.xaxis, title: { text: x } }, yaxis: { ...BASE_LAYOUT.yaxis, title: { text: y } }, ...extra,
  })
  const colorbar = { title: { text: unit }, thickness: 12, len: 0.8, tickfont: { size: 10, color: '#8ab4c9' } }
  const cuts = data.cuts.map((c) => c.order)

  let traces: any[] = []
  let lay: Partial<Plotly.Layout>
  if (chart === 'order') {
    traces = [{ type: 'heatmap', x: data.order_map.order, y: data.rpm_axis, z: data.order_map.level_db, colorscale: colorscaleOf(cmap) as any,
      zmin: data.z_min, zmax: data.z_max, colorbar, hoverongaps: false,
      hovertemplate: `${t('ord.axis.orderShort')} %{x:.2f} — %{y:.0f} rpm — %{z:.1f} ${unit}<extra></extra>` }]
    lay = layout(t('ord.axis.order'), rpmLabel)
  } else if (chart === 'freq') {
    const rpmLo = data.rpm_axis[0], rpmHi = data.rpm_axis[data.rpm_axis.length - 1]
    traces = [{ type: 'heatmap', x: data.freq_map.f, y: data.rpm_axis, z: data.freq_map.level_db, colorscale: colorscaleOf(cmap) as any,
      zmin: data.z_min, zmax: data.z_max, colorbar, hoverongaps: false,
      hovertemplate: `%{x:.1f} Hz — %{y:.0f} rpm — %{z:.1f} ${unit}<extra></extra>` },
      // the cut orders drawn on the frequency map: f = order x rpm / 60
      ...cuts.map((o, k) => ({ type: 'scatter', mode: 'lines', x: [o * rpmLo / 60, o * rpmHi / 60], y: [rpmLo, rpmHi], hoverinfo: 'skip',
        name: t('ord.orderN', { o }), showlegend: false, line: { color: CUT_COLORS[k % CUT_COLORS.length], width: 1, dash: 'dot' } }))]
    const fMax = data.freq_map.f[data.freq_map.f.length - 1]
    lay = layout(t('plot.axis.frequency'), rpmLabel, { xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.frequency') }, range: [0, fMax] } })
  } else if (chart === 'cuts') {
    traces = [
      ...data.cuts.map((c, k) => ({ type: 'scatter', mode: 'lines', x: data.rpm_axis, y: c.level_db, connectgaps: false,
        name: t('ord.orderN', { o: c.order }), line: { color: CUT_COLORS[k % CUT_COLORS.length], width: 2 },
        hovertemplate: `${t('ord.orderN', { o: c.order })}: %{y:.1f} ${unit} — %{x:.0f} rpm<extra></extra>` })),
      { type: 'scatter', mode: 'lines', x: data.rpm_axis, y: data.overall_db, name: t('ord.overall'), connectgaps: false,
        line: { color: '#94a3b8', width: 1.5, dash: 'dash' }, hovertemplate: `${t('ord.overall')}: %{y:.1f} ${unit} — %{x:.0f} rpm<extra></extra>` },
    ]
    lay = layout(rpmLabel, t('ord.axis.level', { unit }), { showlegend: true, legend: { orientation: 'h', y: 1.02, yanchor: 'bottom', x: 0, font: { size: 11, color: '#cbd5e1' } }, margin: { l: 60, r: 16, t: 28, b: 48 } })
  } else {
    traces = [{ type: 'scatter', mode: 'lines', x: data.rpm_curve.t, y: data.rpm_curve.rpm, line: { color: C_TEAL, width: 2 },
      hovertemplate: `%{x:.3f} s — %{y:.0f} rpm<extra></extra>` }]
    lay = layout(t('plot.axis.time'), rpmLabel, { margin: { l: 60, r: 16, t: 12, b: 48 } })
  }
  return <Plot data={traces} layout={lay} config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width: '100%', height: '100%' }} />
}
