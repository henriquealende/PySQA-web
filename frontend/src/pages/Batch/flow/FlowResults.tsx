import { useMemo, useState } from 'react'
import { Download, FileBarChart, FileSpreadsheet, Loader2 } from 'lucide-react'
import ReportModal from '../../../components/ReportModal'
import clsx from 'clsx'
import Plot from '../../../components/Plot'
import Card from '../../../components/ui/Card'
import InfoTip from '../../../components/ui/InfoTip'
import { BASE_LAYOUT, PLOT_CONFIG } from '../../../components/plot/common'
import { useT } from '../../../i18n'
import { useThemeColor } from '../../../hooks/useThemeColor'
import { deltaSeries, fileCalibrated, flowCharts, sameScale, type FlowResult } from '../../../utils/batchFlow'
import { deltaToCurve, flowBatch } from '../../../utils/flowBatch'
import { useBatchFlow } from '../../../store/useBatchFlow'
import { groupColor, limitTraces, statTraces, BATCH_COLOR } from './statFigure'
import FlowLimits from './FlowLimits'
import Notice from '../../../components/Notice'
import FlowMaps from './FlowMaps'
import { flowChartCsv, flowMeta, flowSheets } from './exportFlow'
import { exportXlsx } from '../../../api/exportApi'
import { messageOf } from '../../../api/errors'
import { useStore } from '../../../store/useStore'
import { toast } from '../../../store/useToast'
import { useBusyWhile } from '../../../store/useBusy'
import { metricChannel } from '../../../utils/channelState'
import { chartTitle, fileNotes, fileStyle, fileWarnings, fittedText, limitName, passText, scalarText, serverText, setName, tableColumns, verdictWhy } from './labels'
import { provenanceLines } from '../../../api/provenance'

export { fileStyle }


/** The curves of every file overlaid, one chart at a time, and the single values. */
export default function FlowResults({ result, stale }: { result: FlowResult; stale: boolean }) {
  const t = useT()
  const tc = useThemeColor()
  const charts = useMemo(() => flowCharts(result), [result])
  const [pick, setPick] = useState<string | null>(null)
  const [delta, setDelta] = useState(false)
  const [refId, setRefId] = useState<string | null>(null)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [report, setReport] = useState(false)
  useBusyWhile(saving, t('busy.export'))
  const saveXlsx = async () => {
    setSaving(true)
    try {
      const sheets = flowSheets(result, t, c => chartTitle(t, result, c), (k, l) => scalarText(t, k, l), s => serverText(t, s), batch)
      await exportXlsx(useStore.getState().sessionId, result.files.map(f => f.audio_id), sheets, 'pysqa-fluxo.xlsx', flowMeta(result, t, metricChannel))
    } catch (e) { toast.error(messageOf(e)) } finally { setSaving(false) }
  }
  const chart = charts.find(c => c.id === pick) ?? charts[0]
  const index = useMemo(() => Object.fromEntries(result.files.map((f, i) => [f.audio_id, i])), [result])
  const edFlow = useBatchFlow(s => s.flow)
  const setFlow = useBatchFlow(s => s.setFlow)
  const groupEdits = useBatchFlow(s => s.groupEdits)
  const setGroupEdit = useBatchFlow(s => s.setGroupEdit)
  // the batch blocks and groups of the editor's flow: recomputed here, no new run (#188, #189)
  const batch = useMemo(() => flowBatch(result, edFlow, groupEdits), [result, edFlow, groupEdits])
  const cols = useMemo(() => tableColumns(t, result, batch), [result, batch, t])
  const st = chart ? batch.stats[chart.id] : undefined
  const sets = st?.sets ?? []
  const grouped = sets.some(s => s.group)
  const gIndex = (g: string) => Math.max(0, batch.groupNames.indexOf(g))
  const limits = chart ? batch.limits.filter(l => l.chartId === chart.id) : []
  const failing = new Set(limits.flatMap(l => l.files.filter(f => f.pass === false).map(f => f.audio_id)))

  const showDelta = !!chart && delta && chart.delta === 'diff'
  const meanRef = showDelta && refId?.startsWith('mean:') ? sets.find(s => `mean:${s.group}` === refId) : undefined
  const ref = chart ? (chart.series.find(s => s.audio_id === refId) ?? chart.series[0]) : undefined
  const series = chart ? (showDelta ? (meanRef ? deltaToCurve(chart, { x: meanRef.x, y: meanRef.mean, unit: meanRef.unit, calibrated: meanRef.calibrated }) : deltaSeries(chart, ref?.audio_id)) : chart.series) : []
  const uncal = useMemo(() => new Set(result.files.filter(f => !fileCalibrated(result, f.audio_id)).map(f => f.audio_id)), [result])
  const anyCal = uncal.size < result.files.length
  // files on another scale than the reference get no Δ (#180): another unit, or uncalibrated against calibrated
  const scaleRef = meanRef ?? ref
  const offScale = showDelta && scaleRef ? chart!.series.filter(s => !sameScale(s, scaleRef)).map(s => fileStyle(index[s.audio_id]).letter) : []
  // the server's warnings and the batch's plausibility checks (#221), then the notes that do not block a verdict (#222)
  const serverWarnings = useMemo(() => result.files.flatMap(f => fileWarnings(t, result, batch, f.audio_id).map(w => `${f.name}: ${w}`)), [result, batch, t])
  const serverNotes = useMemo(() => result.files.flatMap(f => fileNotes(result, f.audio_id).map(w => `${f.name}: ${w}`)), [result])
  const hideFiles = !!st?.block.params.hide_files && !showDelta
  // #229: a file with a warning is drawn faint and dotted, and does not set the scale (a dead channel would squash the others)
  const warnedHere = new Set(chart ? batch.warned?.[chart.jobId] ?? [] : [])
  const data: any[] = hideFiles ? [] : series.filter(s => !hidden.has(s.audio_id)).map(s => {
    const fs = fileStyle(index[s.audio_id])
    // with statistics by group, each file takes its group's colour, thinner, so the means stand out
    const g = grouped ? batch.groups[s.audio_id] : ''
    const color = grouped ? (g ? groupColor(gIndex(g)) : BATCH_COLOR) : fs.color
    const bars = chart!.kind === 'bands'
    const w = warnedHere.has(s.audio_id)
    return {
      x: s.x, y: s.y, name: `${fs.letter} · ${s.name}`, type: 'scatter', opacity: w ? 0.3 : sets.length && !showDelta ? 0.55 : 1, _warned: w,
      mode: chart!.kind === 'stem' ? 'markers' : bars ? 'lines+markers' : 'lines',
      line: { color, dash: w ? 'dot' : grouped ? 'solid' : fs.dash, width: failing.has(s.audio_id) && !showDelta ? 2.4 : sets.length ? 1.1 : 1.6, shape: bars ? 'hvh' : 'linear' },
      marker: { color, size: chart!.kind === 'stem' ? 7 : 4 },
      connectgaps: chart!.kind === 'line',          // an RPM step or a frame without data is a gap of the analysis, not of the sound
      hovertemplate: `${fs.letter}: %{y:.2f} ${showDelta && /^dB/.test(s.unit) ? 'dB' : s.unit}${uncal.has(s.audio_id) && anyCal ? ` (${t('flow.uncalShort')})` : ''}<extra></extra>`,
    }
  })
  if (chart && !showDelta) {
    const unit = chart.unit
    data.push(...statTraces(sets, String(st?.block.params.band ?? 'std'), s => (s.group ? groupColor(gIndex(s.group)) : BATCH_COLOR), s => setName(t, s), chart.kind === 'bands', unit))
    for (const l of limits) data.push(...limitTraces(l, limitName(t, result, l, batch.limits), chart.kind === 'bands', unit))
  }
  // the y range without the warned files (only when some are drawn and others are left to scale on)
  let yRange: [number, number] | undefined
  if (data.some(d => d._warned) && data.some(d => !d._warned)) {
    let lo = Infinity, hi = -Infinity
    for (const d of data) if (!d._warned && Array.isArray(d.y)) for (const v of d.y) if (typeof v === 'number' && Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v }
    if (hi >= lo) { const pad = (hi - lo) * 0.06 || 1; yRange = [lo - pad, hi + pad] }
  }
  for (const d of data) delete d._warned
  const yUnit = chart ? (showDelta && scaleRef ? (/^dB/.test(scaleRef.unit) ? 'dB' : scaleRef.unit) : chart.unit) : ''
  const yTitle = chart ? `${showDelta ? 'Δ ' : ''}${serverText(t, chart.y_label)}${yUnit ? ` (${yUnit})` : ''}` : ''
  const layout = chart && {
    ...BASE_LAYOUT,
    margin: { l: 56, r: 12, t: 12, b: 44 },
    showlegend: false,
    xaxis: { ...BASE_LAYOUT.xaxis, title: { text: serverText(t, chart.x_label) }, type: chart.x_scale === 'log' ? 'log' : 'linear' },
    yaxis: { ...BASE_LAYOUT.yaxis, title: { text: yTitle }, ...(yRange ? { range: yRange, autorange: false } : {}) },
  }

  const failed = result.jobs.reduce((n, j) => n + result.files.filter(f => result.cells[j.id]?.[f.audio_id]?.ok === false).length, 0)
  const reduced = chart ? Math.max(0, ...result.files.map(f => { const c = result.cells[chart.jobId]?.[f.audio_id]; return c?.ok ? (c.answer.curves.find(x => x.key === chart.curveKey)?.n_points ?? 0) : 0 })) : 0
  const download = async () => {
    if (!chart) return
    const head = await provenanceLines([], { app: t('sa.page.meta.app'), date: t('sa.page.meta.date'), libs: t('sa.page.meta.libs') })
    const blob = new Blob([flowChartCsv(chart, result, chartTitle(t, result, chart), { t, labelOf: s => serverText(t, s), head })], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `pysqa-fluxo-${chart.curveKey}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return (
    <div className="flex flex-col gap-3" data-testid="flow-results">
      {stale && <p className="text-[11px] text-amber-400">{t('flow.stale')}</p>}
      {failed > 0 && (
        <p className="text-[11px] text-orange flex items-center gap-1.5">{t(failed === 1 ? 'flow.failedCellsOne' : 'flow.failedCells', { n: failed })}<InfoTip label={t('flow.failedTip')}>{t('flow.failedTip')}</InfoTip></p>
      )}
      {serverWarnings.length > 0 && (
        <Notice id="flow-run-warnings" signature={serverWarnings.join('|')} tone="warn" testId="flow-run-warning">
          <ul className="flex flex-col gap-1">{serverWarnings.map(w => <li key={w}>{w}</li>)}</ul>
        </Notice>
      )}
      {serverNotes.length > 0 && (
        <Notice id="flow-run-notes" signature={serverNotes.join('|')} tone="info" hideable testId="flow-run-note">
          <ul className="flex flex-col gap-1">{serverNotes.map(w => <li key={w}>{w}</li>)}</ul>
        </Notice>
      )}
      <div className="flex items-center gap-2">
        <p className="eyebrow flex-1">{t('flow.view.results')}</p>
        <button type="button" className="btn btn-secondary" onClick={saveXlsx} disabled={saving} title={t('flow.xlsxTip')} data-testid="flow-xlsx">
          {saving ? <Loader2 size={12} className="animate-spin" /> : <FileSpreadsheet size={12} />} {t('flow.xlsx')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setReport(true)} title={t('flow.reportTip')} data-testid="flow-report">
          <FileBarChart size={12} /> {t('rep.batchButton')}
        </button>
        {report && (
          <ReportModal defaultTitle={t('flow.reportTitle')} onClose={() => setReport(false)}
            build={async (opts) => (await import('../../../api/report')).buildFlowReport(result, opts)} />
        )}
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label={t('flow.chartPick')}>
        {charts.map(c => (
          <button key={c.id} type="button" role="tab" aria-selected={c.id === chart?.id} onClick={() => setPick(c.id)} data-testid="flow-chart-tab"
            className={clsx('shrink-0 rounded-full border px-3 py-1 text-xs', c.id === chart?.id ? 'border-teal text-fg bg-teal/10' : 'border-border bg-panel text-muted hover:text-fg')}>
            {chartTitle(t, result, c)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <label htmlFor="flow-groups" className="flex items-center gap-1.5">{t('flow.groups')}
          <input id="flow-groups" value={edFlow.groups ?? ''} placeholder={t('flow.groupsPlaceholder')} data-testid="flow-groups"
            onChange={e => setFlow({ ...edFlow, groups: e.target.value.slice(0, 200) })}
            className="w-44 bg-panel border border-border rounded px-2 py-0.5 text-xs text-fg" />
        </label>
        <InfoTip label={t('flow.groups')}>{t('flow.groupsTip')}</InfoTip>
        {batch.groupNames.length > 0 && <span data-testid="flow-group-names">{batch.groupNames.map(g => `${g} (${Object.values(batch.groups).filter(x => x === g).length})`).join(' · ')}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {result.files.map((f, i) => {
          const st = fileStyle(i)
          const off = hidden.has(f.audio_id)
          return (
            <button key={f.audio_id} type="button" onClick={() => setHidden(h => { const n = new Set(h); n.has(f.audio_id) ? n.delete(f.audio_id) : n.add(f.audio_id); return n })}
              title={t('flow.showFile', { name: f.name })} aria-label={t('flow.showFile', { name: f.name })} aria-pressed={!off}
              className={clsx('flex items-center gap-1.5 rounded-full border border-border bg-panel px-2 py-0.5 text-[11px] text-fg-soft', off && 'opacity-40')}>
              <b className="text-muted">{st.letter}</b>
              {failing.has(f.audio_id) && <span className="text-red-400" title={t('flow.lim.failTip')}>✗</span>}
              {anyCal && uncal.has(f.audio_id) && <span className="text-amber-400" title={t('flow.uncalTip')}>{t('flow.uncalShort')}</span>}
              <svg width="14" height="4" aria-hidden="true"><line x1="0" y1="2" x2="14" y2="2" stroke={tc(st.color)} strokeWidth="2.5" strokeDasharray={st.dash === 'dash' ? '4 2' : st.dash === 'dot' ? '1.5 2' : undefined} /></svg>
              <span className="max-w-[140px] truncate">{f.name}</span>
            </button>
          )
        })}
      </div>
      {chart && (
        <Card title={chartTitle(t, result, chart)} right={<>
          {chart.delta === 'diff' && (
            <button type="button" onClick={() => setDelta(d => !d)} aria-pressed={delta} title={t('flow.deltaTip')} data-testid="flow-delta"
              className={clsx('rounded-full border px-2.5 py-0.5', delta ? 'border-teal text-fg' : 'border-border text-muted hover:text-fg')}>{showDelta && meanRef ? `Δ vs ${setName(t, meanRef)}` : showDelta && ref ? `Δ vs ${fileStyle(index[ref.audio_id]).letter}` : t('flow.delta')}</button>
          )}
          {showDelta && chart.series.length > 1 && (
            <select value={meanRef ? `mean:${meanRef.group}` : ref?.audio_id ?? ''} onChange={e => setRefId(e.target.value)} data-testid="flow-delta-ref"
              title={t('flow.deltaRefTip')} aria-label={t('flow.deltaRefTip')}
              className="bg-panel border border-border rounded px-1 py-0.5 text-[11px] text-fg max-w-[160px]">
              {sets.map(s => <option key={`mean:${s.group}`} value={`mean:${s.group}`}>{t('flow.deltaRef', { file: setName(t, s) })}</option>)}
              {chart.series.map(s => <option key={s.audio_id} value={s.audio_id}>{t('flow.deltaRef', { file: `${fileStyle(index[s.audio_id]).letter} · ${s.name}` })}</option>)}
            </select>
          )}
          <button type="button" onClick={download} title={t('flow.csvTip')} aria-label={t('flow.csvTip')} className="text-muted hover:text-fg inline-flex items-center gap-1"><Download size={12} /> {t('flow.csv')}</button>
        </>}>
          {sets.some(s => s.excluded.length) && (
            <p className="px-3 pb-1 text-[11px] text-amber-400" data-testid="flow-stat-excluded">
              {t('flow.st.excluded', { files: [...new Set(sets.flatMap(s => s.excluded))].map(id => fileStyle(index[id]).letter).join(', ') })}
            </p>
          )}
          {sets.some(s => s.warned?.length) && (
            <p className="px-3 pb-1 text-[11px] text-amber-400" data-testid="flow-stat-warned">
              {t('flow.st.warned', { files: [...new Set(sets.flatMap(s => s.warned ?? []))].map(id => fileStyle(index[id]).letter).join(', ') })}
            </p>
          )}
          {reduced > 0 && (
            <p className="px-3 pb-1 text-[11px] text-muted flex items-center gap-1" data-testid="flow-reduced">
              {t('flow.reducedNote', { n: reduced })}<InfoTip label={t('flow.reducedNote', { n: reduced })}>{t('flow.reducedTip')}</InfoTip>
            </p>
          )}
          {(chart.mixed || offScale.length > 0) && (
            <p className="px-3 pb-1 text-[11px] text-amber-400" data-testid="flow-mixed-scale">
              {offScale.length ? t('flow.deltaOffScale', { files: offScale.join(', ') }) : t('flow.mixedScale', { units: chart.unit })}
            </p>
          )}
          <div className="relative h-[320px] sm:h-[380px] px-1 pb-1">
            <Plot data={data} layout={layout} config={PLOT_CONFIG} useResizeHandler style={{ width: '100%', height: '100%' }} />
          </div>
        </Card>
      )}
      <FlowLimits result={result} batch={batch} />
      {result.files.some(f => fittedText(result, f.audio_id)) && <p className="text-[11px] text-muted"><span className="text-amber-400">*</span> {t('flow.fittedNote')}</p>}
      <FlowMaps result={result} />
      {(cols.columns.length > 0 || batch.groupNames.length > 0 || !!edFlow.groups) && (
        <Card title={t('flow.values')}>
          <div className="overflow-x-auto px-3 pb-3">
            <table className="w-full text-xs" data-testid="flow-values">
              <thead>
                <tr className="text-muted">
                  <th className="text-left font-normal py-1 pr-2" />
                  <th className="text-left font-normal py-1 px-2">{t('flow.group')}</th>
                  {cols.columns.map(c => <th key={c.key} className="text-right font-normal py-1 px-2 whitespace-nowrap">{c.label}{c.unit ? ` (${c.unit})` : ''}</th>)}
                </tr>
              </thead>
              <tbody>
                {result.files.map((f, i) => (
                  <tr key={f.audio_id} className="border-t border-border">
                    <td className="py-1 pr-2 whitespace-nowrap"><b style={{ color: tc(fileStyle(i).color) }}>{fileStyle(i).letter}</b> <span className="text-fg-soft">{f.name}</span>
                      {anyCal && uncal.has(f.audio_id) && <span className="ml-1 text-amber-400" title={t('flow.uncalTip')}>{t('flow.uncalShort')}</span>}</td>
                    <td className="px-2">
                      <input value={batch.groups[f.audio_id] ?? ''} list="flow-group-list" aria-label={t('flow.groupOf', { name: f.name })} title={t('flow.groupEditTip')}
                        onChange={e => setGroupEdit(f.audio_id, e.target.value)} data-testid="flow-group-input"
                        className="w-24 bg-panel border border-border rounded px-1.5 py-0.5 text-xs text-fg" />
                      {Object.prototype.hasOwnProperty.call(groupEdits, f.audio_id) && (
                        <button type="button" onClick={() => setGroupEdit(f.audio_id, null)} title={t('flow.groupReset')} aria-label={t('flow.groupReset')} className="ml-1 text-muted hover:text-fg">↺</button>
                      )}
                    </td>
                    {cols.columns.map(c => {
                      const v = cols.values[f.audio_id]?.[c.key]
                      if (c.pass) {
                        const why = c.key === 'flow:verdict:pass' ? verdictWhy(t, result, batch, f.audio_id) : ''
                        return <td key={c.key} title={why || undefined} data-testid={c.key === 'flow:verdict:pass' ? 'flow-verdict' : undefined}
                          className={clsx('text-right px-2 whitespace-nowrap font-semibold', v == null ? 'text-muted' : v ? 'text-teal' : 'text-red-400')}>{passText(t, v)}</td>
                      }
                      // a value computed on a shorter stretch than the file's section (#206)
                      const cell = result.cells[c.jobId]?.[f.audio_id]
                      const fit = cell?.ok ? cell.answer.fitted : undefined
                      return <td key={c.key} className="text-right tabular-nums px-2 text-fg">{v == null ? '—' : Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2)}
                        {fit && <sup className="text-amber-400 ml-0.5" title={t('flow.fittedTip', { a: fit[0], b: fit[1] })} data-testid="flow-fitted">*</sup>}</td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <datalist id="flow-group-list">{batch.groupNames.map(g => <option key={g} value={g} />)}</datalist>
          </div>
        </Card>
      )}
    </div>
  )
}
