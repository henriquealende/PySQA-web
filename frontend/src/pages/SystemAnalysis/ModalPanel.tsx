import { useEffect, useMemo, useState } from 'react'
import { Download, RotateCcw, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import Plot from '../../components/Plot'
import { LEGEND_TOP } from '../../components/plotLegend'
import Card from '../../components/ui/Card'
import Chip from '../../components/ui/Chip'
import InfoTip from '../../components/ui/InfoTip'
import Notice from '../../components/Notice'
import BusyPanel from '../../components/BusyPanel'
import { useFrfStore } from '../../store/useFrfStore'
import { useBusyWhile } from '../../store/useBusy'
import { toast } from '../../store/useToast'
import { AccountRequiredError, messageOf } from '../../api/errors'
import { askForAccount } from '../../api/accountGate'
import AccountNeeded from '../../components/account/AccountNeeded'
import { useGate } from '../../store/useGate'
import { provenanceLines } from '../../api/provenance'
import { useT } from '../../i18n'
import { byCode, CODE_STYLE, CODES, macTextColor, modesCsv, similarPairs, type StabCode } from '../../utils/modal'
import { CURVE_COLORS } from './FrfPlots'
import { useTheme } from '../../store/usePrefs'
import { useThemeColor } from '../../hooks/useThemeColor'

const AXIS = { gridcolor: '#1e2d3d', zerolinecolor: '#2b3c50', color: '#8ab4c9', linecolor: '#2b3c50' }
const BASE: any = {
  paper_bgcolor: 'transparent', plot_bgcolor: '#111c28', autosize: true,
  font: { color: '#e2e8f0', size: 11, family: 'Inter, system-ui, sans-serif' },
  margin: { l: 56, r: 56, t: 44, b: 44 },
  hoverlabel: { bgcolor: '#1c2a38', bordercolor: '#50b89e', font: { color: 'white', size: 11 } },
  legend: LEGEND_TOP,
}
const CONFIG = { displayModeBar: true, displaylogo: false, responsive: true, modeBarButtonsToRemove: ['lasso2d', 'select2d', 'toggleSpikelines'] as any }
const CODE_GLYPH: Record<StabCode, string> = { o: '○', f: '△', d: '□', v: '◇', s: '+' }
const num = 'w-16 bg-panel border border-field rounded px-2 py-0.5 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal'
const btn = 'flex items-center gap-1.5 px-2.5 py-1 text-xs text-muted hover:text-fg rounded hover:bg-panel transition-colors disabled:opacity-40'

function save(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  URL.revokeObjectURL(url)
}

/** MDOF modal analysis of System Analysis (#50): stabilization diagram (pLSCF), poles chosen by a click, mode shapes (LSFD),
 * MAC, synthesized FRFs and the UFF export. Every number comes from the server; this file only draws and asks. */
export default function ModalPanel({ xLog, settingsKey, ready }: { xLog: boolean; settingsKey: string; ready: boolean }) {
  const t = useT()
  const tc = useThemeColor()
  const theme = useTheme()
  const modal = useFrfStore((s) => s.modal)
  const { runStabilization, runFit, pickPole, setPicked, setMaxOrder, setModalAuto } = useFrfStore.getState()
  const { stab, picked, fit } = modal
  const [curve, setCurve] = useState(0)
  const [exporting, setExporting] = useState(false)
  // background of the diagram: the sum of the FRFs or, with several references, the CMIF (#263)
  const [useCmif, setUseCmif] = useState(true)
  useBusyWhile(exporting, t('md.busyExport'))

  // the diagram follows the settings (a moment after the last change), the fit follows the chosen poles
  useEffect(() => {
    if (!ready) return
    const tm = window.setTimeout(() => { void runStabilization() }, 400)
    return () => window.clearTimeout(tm)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey, modal.maxOrder, modal.auto, ready])
  const pickedKey = picked.map((p) => `${p.lambda_re},${p.lambda_im}`).join(';')
  useEffect(() => {
    if (!stab) return
    const tm = window.setTimeout(() => { void runFit() }, 250)
    return () => window.clearTimeout(tm)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedKey, stab])

  const groups = useMemo(() => (stab ? byCode(stab.orders) : null), [stab])
  const codeName = (c: StabCode) => t(`md.code.${c}`)

  const exportUff = async () => {
    setExporting(true)
    try {
      save('pysqa_modal.uff', await useFrfStore.getState().exportUff())
      toast.success(t('md.uffSaved'))
    } catch (e) {
      if (e instanceof AccountRequiredError) void askForAccount('modal', { resume: { do: 'uff', picked } })
      else toast.error(messageOf(e))
    } finally {
      setExporting(false)
    }
  }
  // back from signing in for the UFF file (#383): it is made once the fit is back
  const resumeUff = useGate((s) => s.pending?.tool === 'modal' && s.pending.do === 'uff')
  useEffect(() => {
    if (!resumeUff || !fit) return
    useGate.setState({ pending: null })
    void exportUff()
  }, [resumeUff, fit])   // eslint-disable-line react-hooks/exhaustive-deps
  const exportCsv = async () => {
    if (!fit) return
    const head = await provenanceLines([
      [t('md.meta.method'), 'pLSCF + LSFD'], [t('md.meta.order'), String(stab?.max_order ?? modal.maxOrder)],
      [t('md.meta.matrix'), `${fit.rows.length} × ${fit.refs.length}`], [t('md.meta.refs'), fit.refs.join('; ')],
    ], { app: t('sa.page.meta.app'), date: t('sa.page.meta.date'), libs: t('sa.page.meta.libs') })
    const body = modesCsv(fit.modes, fit.rows, { mode: t('md.csv.mode'), fn: t('md.csv.fn'), zeta: t('md.csv.zeta'), mpc: 'MPC', mag: t('md.csv.mag'), phase: t('md.csv.phase') })
    save('modal_modes.csv', new Blob([head.join('\n') + '\n' + body], { type: 'text/csv;charset=utf-8' }))
    toast.success(t('md.csvSaved'))
  }

  if (!stab) {
    return (
      <Card fill title={t('md.title')} testId="card-mdof">
        {modal.locked ? <div className="plot-box"><AccountNeeded tool="modal" resume={{ tool: 'modal', do: 'fit' }} /></div> : modal.error
          ? <p className="m-3 text-xs text-red-300 bg-red-400/10 border border-red-400/30 rounded px-3 py-2">{modal.error}</p>
          : <div className="plot-box"><BusyPanel label={modal.busy ? t('md.calculating') : t('md.waiting')} /></div>}
      </Card>
    )
  }

  // the diagram's warnings and those only the fit gives (#267: the fit's were never shown)
  const allWarnings = [...stab.warnings, ...(fit?.warnings ?? []).filter((w) => !stab.warnings.includes(w))]

  // ── stabilization diagram ──
  const traces: any[] = []
  const cmif = stab.cmif_db ?? []
  const showCmif = useCmif && cmif.length >= 2
  if (showCmif) {
    cmif.forEach((y, k) => traces.push({ x: stab.freqs, y, yaxis: 'y2', type: 'scatter', mode: 'lines', name: `σ${k + 1}`,
      line: { color: k === 0 ? 'rgba(138,180,201,0.55)' : 'rgba(138,180,201,0.35)', width: k === 0 ? 1.2 : 1, dash: k === 0 ? 'solid' : 'dot' },
      hoverinfo: 'skip' }))
  } else if (stab.indicator_db.length) {
    traces.push({ x: stab.freqs, y: stab.indicator_db, yaxis: 'y2', type: 'scatter', mode: 'lines', name: t('md.indicator'),
      line: { color: 'rgba(138,180,201,0.45)', width: 1.2 }, hoverinfo: 'skip' })
  }
  CODES.forEach((c) => {
    const g = groups![c]
    if (!g.length) return
    const st = CODE_STYLE[c]
    traces.push({
      x: g.map((p) => p.fn_hz), y: g.map((p) => p.order), type: 'scatter', mode: 'markers', name: codeName(c), meta: c,
      marker: { color: st.color, symbol: st.symbol, size: st.size, line: { width: 1.3, color: st.color } },
      customdata: g.map((p) => [(p.zeta * 100).toFixed(2)]),
      hovertemplate: `%{x:.2f} Hz · ζ %{customdata[0]} %<br>${t('md.order')} %{y}<extra>${codeName(c)}</extra>`,
    })
  })
  traces.push({
    x: picked.map((p) => p.fn_hz), y: picked.map((p) => p.order ?? stab.max_order), type: 'scatter', mode: 'markers+text', name: t('md.chosen'),
    marker: { color: 'rgba(0,0,0,0)', symbol: 'circle-open', size: 15, line: { width: 2, color: '#ffa94d' } },
    text: picked.map((_, i) => `${i + 1}`), textposition: 'top center', textfont: { color: '#ffa94d', size: 11 }, hoverinfo: 'skip',
  })
  const stabLayout = {
    ...BASE, hovermode: 'closest', showlegend: false, margin: { ...BASE.margin, t: 16 },
    shapes: picked.map((p) => ({ type: 'line', xref: 'x', yref: 'paper', x0: p.fn_hz, x1: p.fn_hz, y0: 0, y1: 1, line: { color: 'rgba(255,169,77,0.5)', width: 1, dash: 'dot' } })),
    xaxis: { ...AXIS, type: xLog ? 'log' : 'linear', title: { text: t('sa.plots.frequency') } },
    yaxis: { ...AXIS, title: { text: t('md.order') }, rangemode: 'tozero' },
    yaxis2: { ...AXIS, overlaying: 'y', side: 'right', showgrid: false, title: { text: t(showCmif ? 'md.cmifDb' : 'md.indicatorDb') } },
  }
  const onClick = (ev: any) => {
    const pt = ev?.points?.[0]
    const c = pt?.data?.meta as StabCode | undefined
    if (!c || !groups) return
    const p = groups[c][pt.pointIndex]
    if (p) pickPole(p, !!ev?.event?.shiftKey)
  }

  const similar = fit ? similarPairs(fit.automac) : []
  const modeLabel = (i: number) => `${i + 1} · ${fit!.modes[i].fn_hz.toFixed(1)} Hz`
  const cv = fit?.curves[Math.min(curve, (fit?.curves.length ?? 1) - 1)]

  return (
    <div className="flex flex-col gap-2" data-testid="mdof">
      <Card title={t('md.title')} testId="card-mdof" right={
        <>
          <Chip>{t('md.matrix', { o: stab.n_outputs, i: stab.n_inputs })}</Chip>
          {stab.exp_decay_rate > 0 && <Chip tone="warn">{t('md.expCorrected', { k: stab.exp_decay_rate.toFixed(1) })}</Chip>}
          <label className="flex items-center gap-1.5 text-muted">{t('md.maxOrder')}
            <input type="number" className={num} min={4} max={80} value={modal.maxOrder} aria-label={t('md.maxOrder')}
              onChange={(e) => { const v = parseFloat(e.target.value); if (!isNaN(v)) setMaxOrder(v) }} />
          </label>
          <label className="flex items-center gap-1.5 text-muted" title={t('md.autoTitle')}>
            <input type="checkbox" checked={modal.auto} onChange={(e) => setModalAuto(e.target.checked)} aria-label={t('md.auto')} data-testid="md-auto" />
            {t('md.auto')}
          </label>
          {stab.auto && (stab.auto.cut || stab.auto.order_used > stab.auto.order_asked) && (
            <Chip tone="accent" title={t('md.autoUsedTitle')}>
              {t('md.autoUsed', { f: stab.auto.fmax_hz.toFixed(0), n: stab.auto.order_used })}
            </Chip>
          )}
          <InfoTip label={t('md.title')}>{t('md.help')}</InfoTip>
        </>
      }>
        {modal.busy && <p className="px-3 text-[11px] text-teal animate-pulse">{t('md.calculating')}</p>}
        <div className="plot-box sm:!min-h-[380px]">
          <Plot data={traces} layout={stabLayout} config={CONFIG} useResizeHandler onClick={onClick}
            className="w-full h-full" style={{ width: '100%', height: '100%' }} />
        </div>
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-1 text-[11px] text-muted" aria-label={t('md.legend')}>
          {CODES.map((c) => (
            <li key={c} className="flex items-center gap-1">
              <span className="font-mono font-bold" style={{ color: tc(CODE_STYLE[c].color) }} aria-hidden>{CODE_GLYPH[c]}</span>{codeName(c)}
            </li>
          ))}
          <li className="flex items-center gap-1"><span className="font-bold text-amber" aria-hidden>◯</span>{t('md.chosen')}</li>
          <li className="flex items-center gap-1"><span className="inline-block w-4 h-px bg-muted" aria-hidden />{t(showCmif ? 'md.cmif' : 'md.indicator')}</li>
          {cmif.length >= 2 && (
            <li>
              <button className="underline decoration-dotted hover:text-fg" onClick={() => setUseCmif(!useCmif)}
                title={t('md.cmifTitle')} data-testid="md-cmif">
                {t(showCmif ? 'md.showSum' : 'md.showCmif')}
              </button>
            </li>
          )}
        </ul>
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2 text-[11px] text-muted">
          <span>{t('md.clickHint')}</span>
          <div className="flex-1" />
          <button className={btn} onClick={() => setPicked(stab.suggested)} title={t('md.suggestTitle')} data-testid="md-suggest">
            <RotateCcw size={13} />{t('md.suggest', { n: stab.suggested.length })}
          </button>
          <button className={btn} onClick={() => setPicked([])} disabled={!picked.length}><Trash2 size={13} />{t('md.clear')}</button>
        </div>
      </Card>

      {(allWarnings.length > 0 || modal.error) && (
        <Notice id="md.warnings" signature={[...allWarnings, modal.error].join('\n')} tone="warn">
          <div className="space-y-0.5">{[...allWarnings, modal.error].filter(Boolean).map((w, i) => <p key={i}>{w}</p>)}</div>
        </Notice>
      )}

      {modal.locked && <AccountNeeded tool="modal" resume={{ tool: 'modal', do: 'fit', picked }} />}

      <Card title={t('md.modesTitle', { n: picked.length })} testId="card-mdof-modes" right={
        <>
          {modal.fitting && <span className="text-teal animate-pulse">{t('md.fitting')}</span>}
          <button className={btn} onClick={() => void exportCsv()} disabled={!fit}><Download size={13} />{t('md.csv')}</button>
          <button className={btn} onClick={() => void exportUff()} disabled={exporting} data-testid="md-uff" title={t('md.uffTitle')}><Download size={13} />UFF</button>
        </>
      }>
        {!picked.length ? <p className="px-3 pb-3 text-xs text-muted">{t('md.nonePicked')}</p> : (
          <div className="overflow-x-auto pb-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted text-left border-b border-border">
                  <th className="px-2 py-1 font-medium">#</th>
                  <th className="px-2 py-1 font-medium">{t('sa.page.thFrequency')}</th>
                  <th className="px-2 py-1 font-medium">{t('sa.page.thDamping')}</th>
                  <th className="px-2 py-1 font-medium" title={t('md.mpcTitle')}>MPC</th>
                  <th className="px-2 py-1 font-medium" title={t('md.contribTitle')}>{t('md.contrib')}</th>
                  <th className="px-2 py-1 font-medium">{t('md.order')}</th>
                  <th className="px-2 py-1" />
                </tr>
              </thead>
              <tbody>
                {picked.map((p, i) => {
                  const m = fit?.modes[i]
                  const share = m?.contribution ?? p.contribution
                  const why = p.orders_stable != null ? t('md.why', { n: p.orders_stable, seen: p.orders_seen ?? p.orders_stable }) : undefined
                  return (
                    <tr key={`${p.lambda_re},${p.lambda_im}`} className="border-b border-border/50">
                      <td className="px-2 py-1 font-semibold" style={{ color: tc(CURVE_COLORS[i % CURVE_COLORS.length]) }}>{i + 1}</td>
                      <td className={clsx('px-2 py-1 tabular-nums', m?.warnings?.length && 'text-amber')} title={m?.warnings?.join('\n') || undefined}>
                        {(m?.fn_hz ?? p.fn_hz).toFixed(2)}{m?.warnings?.length ? ' !' : ''}
                      </td>
                      <td className="px-2 py-1 tabular-nums text-teal font-semibold">{((m?.zeta ?? p.zeta) * 100).toFixed(2)}</td>
                      <td className={clsx('px-2 py-1 tabular-nums', m && m.mpc < 0.7 && 'text-amber')}>{m ? m.mpc.toFixed(3) : '—'}</td>
                      <td className={clsx('px-2 py-1 tabular-nums', share != null && share < 0.5 && !p.weak && 'text-amber')}>
                        {share != null ? `${Math.round(share * 100)} %` : '—'}
                        {p.weak && <span className="ml-1 text-muted" title={t('md.weakTitle')} data-testid="md-weak">{t('md.weak')}</span>}
                      </td>
                      <td className="px-2 py-1 tabular-nums text-muted" title={why}>{p.order ?? '—'}{p.orders_stable != null ? ` (${p.orders_stable})` : ''}</td>
                      <td className="px-2 py-1 text-right">
                        <button onClick={() => pickPole(p)} className="text-muted hover:text-red-400" title={t('md.remove', { i: i + 1 })} aria-label={t('md.remove', { i: i + 1 })}><X size={12} /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {fit && fit.modes.some((m) => m.warnings?.length) && (
              <div className="mt-2 px-2 space-y-0.5 text-[11px] text-amber" data-testid="md-mode-warnings">
                {fit.modes.flatMap((m, i) => (m.warnings ?? []).map((w, k) => <p key={`${i}-${k}`}>{i + 1}: {w}</p>))}
              </div>
            )}
            {similar.length > 0 && fit && (
              <p className="mt-2 px-2 text-[11px] text-amber">{t('md.similar', { pairs: similar.map(([a, b]) => `${a + 1}–${b + 1} (${fit.automac[a][b].toFixed(2)})`).join(', ') })}</p>
            )}
          </div>
        )}
      </Card>

      {fit && fit.modes.length > 0 && (
        <div className="grid gap-2 lg:grid-cols-2">
          <Card title={t('md.shapes')} testId="card-mdof-shapes" right={<InfoTip label={t('md.shapes')}>{t('md.shapesHelp')}</InfoTip>}>
            <div className="plot-box">
              <Plot data={fit.modes.map((m, i) => ({
                x: fit.rows, y: m.shape_re, type: 'bar', name: modeLabel(i), marker: { color: CURVE_COLORS[i % CURVE_COLORS.length] },
                customdata: m.shape_mag.map((v, k) => [v.toFixed(3), m.shape_phase_deg[k].toFixed(0)]),
                hovertemplate: `%{x}<br>|ψ| %{customdata[0]} · %{customdata[1]}°<extra>${modeLabel(i)}</extra>`,
              }))} layout={{ ...BASE, barmode: 'group', showlegend: true, margin: { ...BASE.margin, r: 16 },
                xaxis: { ...AXIS, type: 'category', title: { text: t('md.points') } }, yaxis: { ...AXIS, title: { text: t('md.shapeAxis') }, range: [-1.1, 1.1] } }}
              config={CONFIG} useResizeHandler className="w-full h-full" style={{ width: '100%', height: '100%' }} />
            </div>
          </Card>
          <Card title={t('md.mac')} testId="card-mdof-mac" right={<InfoTip label={t('md.mac')}>{t('md.macHelp')}</InfoTip>}>
            <div className="plot-box">
              <Plot data={[{
                z: fit.automac, x: fit.modes.map((_, i) => modeLabel(i)), y: fit.modes.map((_, i) => modeLabel(i)), type: 'heatmap',
                zmin: 0, zmax: 1, colorscale: [[0, '#111c28'], [0.5, '#2f6f62'], [1, '#50b89e']], showscale: true,
                colorbar: { thickness: 10, tickfont: { size: 10, color: '#8ab4c9' } }, hovertemplate: '%{y} × %{x}: %{z:.3f}<extra></extra>',
              }]} layout={{ ...BASE, margin: { l: 96, r: 16, t: 16, b: 72 },
                xaxis: { ...AXIS, type: 'category' }, yaxis: { ...AXIS, type: 'category', autorange: 'reversed' },
                annotations: fit.automac.flatMap((row, i) => row.map((v, j) => ({ x: modeLabel(j), y: modeLabel(i), text: v.toFixed(2), showarrow: false,
                  font: { size: 10, color: macTextColor(v, theme) } }))) }}
              config={CONFIG} useResizeHandler className="w-full h-full" style={{ width: '100%', height: '100%' }} />
            </div>
          </Card>
        </div>
      )}

      {fit && cv && (
        <Card title={t('md.synth')} testId="card-mdof-synth" right={
          <>
            {cv.error_modes_pct != null ? (
              <span title={t('md.fitErrorAll', { e: cv.error_pct.toFixed(1) })}>
                <Chip tone={cv.error_modes_pct > 20 ? 'warn' : 'neutral'}>{t('md.fitErrorModes', { e: cv.error_modes_pct.toFixed(1) })}</Chip>
              </span>
            ) : (
              <Chip tone={cv.error_pct > 20 ? 'warn' : 'neutral'}>{t('md.fitError', { e: cv.error_pct.toFixed(1) })}</Chip>
            )}
            <select className="bg-panel border border-field rounded px-2 py-0.5 text-xs text-fg max-w-[16rem]" value={curve}
              onChange={(e) => setCurve(Number(e.target.value))} aria-label={t('md.curve')}>
              {fit.curves.map((c, i) => <option key={i} value={i}>{`${c.row} ← ${c.ref}`}</option>)}
            </select>
            <InfoTip label={t('md.synth')}>{t('md.synthHelp')}</InfoTip>
          </>
        }>
          <div className="plot-box">
            <Plot data={[
              { x: fit.freqs, y: cv.measured_db, type: 'scatter', mode: 'lines', name: t('md.measured'), line: { color: '#50b89e', width: 1.4 } },
              { x: fit.freqs, y: cv.synth_db, type: 'scatter', mode: 'lines', name: t('md.synthesized'), line: { color: '#ffa94d', width: 1.4, dash: 'dash' } },
            ]} layout={{ ...BASE, hovermode: 'x', showlegend: true, margin: { ...BASE.margin, r: 16 },
              shapes: fit.modes.map((m) => ({ type: 'line', xref: 'x', yref: 'paper', x0: m.fn_hz, x1: m.fn_hz, y0: 0, y1: 1, line: { color: 'rgba(255,169,77,0.35)', width: 1, dash: 'dot' } })),
              xaxis: { ...AXIS, type: xLog ? 'log' : 'linear', title: { text: t('sa.plots.frequency') } },
              yaxis: { ...AXIS, title: { text: t('md.magDb') } } }}
            config={CONFIG} useResizeHandler className="w-full h-full" style={{ width: '100%', height: '100%' }} />
          </div>
        </Card>
      )}
    </div>
  )
}
