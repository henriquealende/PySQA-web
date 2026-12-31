import { useEffect, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { fetchMetric, isAbort, orderRpmQuery } from '../../api/audioApi'
import { deleteAudio } from '../../api/audioApi'
import { splitOrders } from '../../api/processingApi'
import { toast } from '../../store/useToast'
import { useT } from '../../i18n'
import type { MetricResult, OrderData, OrderParams, Section } from '../../types'
import { metricByRpm } from '../../utils/orderMetric'
import MetricSelector, { metricLabel } from '../MetricSelector'
import MetricOptions from '../MetricOptions'
import { sectionKey } from '../SectionBar'
import { PLOT_CONFIG, BASE_LAYOUT, C_TEAL, C_ORANGE, C_AMBER, C_RIGHT, C_VIOLET, C_PINK } from './common'
import { Spinner, ErrorMsg } from './parts'
import InfoTip from '../ui/InfoTip'
import { useBusyWhile } from '../../store/useBusy'
import { AccountRequiredError, messageOf } from '../../api/errors'
import { askForAccount } from '../../api/accountGate'
import { useGate } from '../../store/useGate'
import { useThemeColor } from '../../hooks/useThemeColor'

export const CUT_COLORS = [C_TEAL, C_ORANGE, C_AMBER, C_RIGHT, C_VIOLET, C_PINK, '#a3e635', '#e2e8f0']
const WHOLE_COLOR = '#94a3b8'
const REST_COLOR = '#64748b'

/** The settings an extraction depends on: the files made with them are reused while they hold. */
export function splitKey(audioId: string, params: OrderParams): string {
  return JSON.stringify({ a: audioId, o: params.cuts.replace(/\s+/g, ''), b: params.vk_bandwidth, p: params.vk_poles,
    j: params.vk_joint !== false, r: orderRpmQuery(audioId, params) })
}

interface Row { id: string; label: string; short: string; color: string; dash?: string }   // short: the bar's name

/** Metrics of the orders (#45, stage 5): the whole file is split once by Vold-Kalman into one file per cut order and one
 *  with the rest (they join the file list, to listen, compare or use in Batch); the metric chosen above is computed on the
 *  whole file and on each part, same section and channel: global values side by side, or each curve against RPM. */
export default function OrderParts({ data, params, sessionId, audioId, section, calKey }: {
  data: OrderData; params: OrderParams; sessionId: string; audioId: string; section: Section | null; calKey: string
}) {
  const t = useT()
  const tc = useThemeColor()
  const { orderMetric: metricKey, setOrderMetric, fieldType, precision, files, orderSplits, setOrderSplit, addFiles, removeFile,
    calibrations, fsVoltages, setCalibration, channelSel, setChannelSel } = useStore()
  const key = splitKey(audioId, params)
  const stored = orderSplits[key]
  const parts = stored?.length && stored.every((p) => files.some((f) => f.audio_id === p.audio_id)) ? stored : null
  const [busy, setBusy] = useState<'' | 'split' | 'remove'>('')
  useBusyWhile(!!busy, t(busy === 'remove' ? 'busy.removeParts' : 'busy.split'))
  const [axis, setAxis] = useState<'global' | 'rpm'>('global')
  const [res, setRes] = useState<Record<string, MetricResult | { failed: string }>>({})

  const rows: Row[] = parts ? [
    { id: audioId, label: t('ord.parts.whole'), short: t('ord.parts.wholeShort'), color: WHOLE_COLOR },
    ...parts.map((p, k) => p.order == null
      ? { id: p.audio_id, label: t('ord.parts.rest'), short: t('ord.parts.restShort'), color: REST_COLOR, dash: 'dot' }
      : { id: p.audio_id, label: t('ord.orderN', { o: p.order }), short: t('ord.orderN', { o: p.order }), color: CUT_COLORS[k % CUT_COLORS.length] }),
  ] : []
  const idsKey = rows.map((r) => r.id).join(',')

  useEffect(() => {
    if (!parts || metricKey === 'none') return
    const ctrl = new AbortController()
    setRes({})
    ;(async () => {
      // one at a time: the server has a single compute slot
      for (const r of rows) {
        if (ctrl.signal.aborted) return
        try {
          const m = await fetchMetric(sessionId, r.id, metricKey, fieldType, section, { signal: ctrl.signal, precision })
          setRes((s) => ({ ...s, [r.id]: m }))
        } catch (e: any) {
          if (isAbort(e)) return
          setRes((s) => ({ ...s, [r.id]: { failed: messageOf(e) } }))
        }
      }
    })()
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, idsKey, metricKey, fieldType, precision, sectionKey(section), calKey])

  const split = async () => {
    setBusy('split')
    try {
      const made = await splitOrders(sessionId, audioId, params)
      addFiles(made)
      // the parts keep the calibration (the server copies it too) and the channel choice of the file they came from
      const cal = calibrations[audioId]
      const sel = channelSel[audioId]
      for (const f of made) {
        if (cal != null) setCalibration(f.audio_id, cal, fsVoltages[audioId] ?? 1)
        useStore.getState().copySensorUses(audioId, f.audio_id)
        if (sel) setChannelSel(f.audio_id, sel)
      }
      setOrderSplit(key, made.map((f) => ({ order: f.order, audio_id: f.audio_id })))
      toast.success(t('ord.parts.made', { n: made.length }))
    } catch (e: any) {
      if (e instanceof AccountRequiredError) void askForAccount('vk', { resume: { do: 'split' } })
      else toast.error(messageOf(e))
    } finally {
      setBusy('')
    }
  }

  // back from signing in (#383)
  const resume = useGate((s) => s.pending?.tool === 'vk' && s.pending.do === 'split')
  useEffect(() => {
    if (!resume) return
    useGate.setState({ pending: null })
    void split()
  }, [resume])   // eslint-disable-line react-hooks/exhaustive-deps

  // the parts stay in the file list until removed here (or one by one there)
  const removeParts = async () => {
    if (!parts || !window.confirm(t('ord.parts.removeConfirm', { n: parts.length }))) return
    setBusy('remove')
    for (const p of parts) {
      try { await deleteAudio(sessionId, p.audio_id) } catch { /* the server may have forgotten it already */ }
      removeFile(p.audio_id)
    }
    setOrderSplit(key, [])
    setRes({})
    setBusy('')
    toast.success(t('ord.parts.removed', { n: parts.length }))
  }

  return (
    <div className="flex w-full flex-col sm:h-full" data-testid="ord-parts">
      <div className="flex flex-wrap items-center gap-2 px-1 pb-1 shrink-0">
        <span className="eyebrow shrink-0">{t('ord.metric.label')}</span>
        <div className="w-72 max-w-full"><MetricSelector value={metricKey} onChange={setOrderMetric} testId="ord-parts-metric" /></div>
        <MetricOptions metric={metricKey} />
        {parts && (
          <div className="seg" role="group" aria-label={t('ord.parts.axis')}>
            <button aria-pressed={axis === 'global'} onClick={() => setAxis('global')} data-testid="ord-parts-global">{t('ord.parts.global')}</button>
            <button aria-pressed={axis === 'rpm'} onClick={() => setAxis('rpm')} data-testid="ord-parts-rpm">{t('ord.parts.byRpm')}</button>
          </div>
        )}
        <InfoTip label={t('ord.parts.title')}>{t('ord.parts.help')}</InfoTip>
        {parts && (
          <button className="btn btn-secondary btn-sm ml-auto" disabled={!!busy} onClick={removeParts} data-testid="ord-parts-remove"
            title={t('ord.parts.removeTip')}>{t('ord.parts.remove')}</button>
        )}
      </div>
      <div className="relative plot-box">{body()}</div>
    </div>
  )

  function body() {
    const note = (text: string) => <div className="px-6 text-center text-sm text-muted" data-testid="ord-parts-note">{text}</div>
    if (!parts) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-3">
          {note(t('ord.parts.intro', { orders: params.cuts }))}
          <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={split} data-testid="ord-parts-split">
            {busy ? t('ord.vk.working') : t('ord.parts.split')}</button>
        </div>
      )
    }
    if (metricKey === 'none') return <div className="flex h-full items-center justify-center">{note(t('ord.parts.pick'))}</div>
    const name = metricLabel(metricKey)
    const done = rows.filter((r) => r.id in res)
    const first = done.map((r) => res[r.id]).find((m): m is MetricResult => !('failed' in m) && !m.error)
    const unit = first?.unit ?? ''
    const value = (r: Row) => {
      const m = res[r.id]
      if (!m) return null
      if ('failed' in m) return { err: m.failed }
      if (m.error) return { err: m.error }
      return { v: m.global ?? null }
    }
    const fmt = (v: number | null) => (v == null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 100 ? v.toFixed(1) : v.toPrecision(3))
    let chart
    if (!first) {
      chart = done.length < rows.length ? <Spinner /> : <ErrorMsg msg={(value(rows[0]) as any)?.err ?? ''} />
    } else if (axis === 'global') {
      const ok = rows.filter((r) => value(r)?.v != null)
      const traces = [{ type: 'bar', x: ok.map((r) => r.short), y: ok.map((r) => value(r)!.v), marker: { color: ok.map((r) => r.color) },
        text: ok.map((r) => fmt(value(r)!.v!)), textposition: 'outside', cliponaxis: false,
        hovertemplate: `%{x}: %{y:.3g} ${unit}<extra></extra>` }]
      const lay: Partial<Plotly.Layout> = { ...BASE_LAYOUT, margin: { l: 60, r: 16, t: 24, b: 48 },
        xaxis: { ...BASE_LAYOUT.xaxis, tickangle: 0, automargin: true },
        yaxis: { ...BASE_LAYOUT.yaxis, title: { text: unit ? `${name} (${unit})` : name } } }
      chart = <Plot data={traces as any[]} layout={lay} config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width: '100%', height: '100%' }} />
    } else {
      const traces = rows.flatMap((r) => {
        const m = res[r.id]
        const td = m && !('failed' in m) && !m.error ? m.time_data : undefined
        if (!td || td.t.length < 2) return []
        const b = metricByRpm(td.t, td.values, data.rpm_curve.t, data.rpm_curve.rpm, data.rpm_axis, data.rpm_step, unit)
        return [{ type: 'scatter', mode: 'lines', x: b.rpm, y: b.mean, connectgaps: false, name: r.label,
          line: { color: r.color, width: 2, dash: r.dash },
          hovertemplate: `${r.label}: %{y:.3g} ${unit} — %{x:.0f} rpm<extra></extra>` }]
      })
      if (!traces.length) chart = <div className="flex h-full items-center justify-center">{note(t('ord.metric.noCurve', { metric: name }))}</div>
      else {
        // the row of values under the chart is its legend (same colours)
        const lay: Partial<Plotly.Layout> = { ...BASE_LAYOUT, margin: { l: 60, r: 16, t: 12, b: 48 }, showlegend: false,
          xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('ord.axis.rpm') } },
          yaxis: { ...BASE_LAYOUT.yaxis, title: { text: unit ? `${name} (${unit})` : name } } }
        chart = <Plot data={traces as any[]} layout={lay} config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width: '100%', height: '100%' }} />
      }
    }
    return (
      <div className="flex h-full flex-col">
        <div className="relative flex-1 min-h-0" data-testid="ord-parts-plot">{chart}</div>
        <div className="shrink-0 flex flex-wrap gap-x-4 gap-y-1 px-2 pt-1 text-xs tabular-nums" data-testid="ord-parts-table">
          {rows.map((r) => {
            const v = value(r)
            return (
              <span key={r.id} className="inline-flex items-center gap-1.5" title={v && 'err' in v ? v.err : undefined}>
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: tc(r.color) }} />
                <span className="text-muted">{r.label}</span>
                <span>{!v ? '…' : 'err' in v ? t('ord.parts.failed') : `${fmt(v.v)} ${unit}`}</span>
              </span>
            )
          })}
        </div>
      </div>
    )
  }
}
