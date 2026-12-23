import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { ArrowRight, Loader2 } from 'lucide-react'
import type { AudioFile, SpectrumData } from '../types'
import { useStore } from '../store/useStore'
import { toast } from '../store/useToast'
import { useBusyWhile } from '../store/useBusy'
import { useT } from '../i18n'
import { fetchSpectrum, fetchWaveform } from '../api/audioApi'
import { applyFilter, applyLoudnessAdj, applyWeighting, applyWindow } from '../api/processingApi'
import { messageOf } from '../api/errors'
import { AUDIO_EXT_RE } from '../utils/audioFormats'
import { THIRD_OCT, computeWindow, eqGainDb, notchGainDb, sosGainDb, toSamples, weightingDb, type ProcTool } from '../utils/processPreview'
import LiveFilterPreview from './LiveFilterPreview'
import Plot from './Plot'
import Card from './ui/Card'
import InfoTip from './ui/InfoTip'

const C_TEAL = '#50b89e'
const C_ORANGE = '#ed693b'
const C_BEFORE = '#8ab4c9'

const FILTERS: { type: string; label: string }[] = [
  { type: 'Low-pass', label: 'pp.proc.ftLowPass' }, { type: 'High-pass', label: 'pp.proc.ftHighPass' },
  { type: 'Band-pass', label: 'pp.proc.ftBandPass' }, { type: 'Band-reject', label: 'pp.proc.ftBandReject' },
  { type: 'Harmonic Notch', label: 'pp.proc.ftHarmonic' },
]
const WINDOWS = ['Hanning', 'Hamming', 'Blackman', 'Bartlett', 'Kaiser']

/** The file each processed one was made from, to compare with the original of the whole chain (this visit only). */
const madeFrom = new Map<string, string>()

/** The settings of every tool. Kept for the visit, so going to a chart and back does not lose them. */
interface Settings {
  type: string; low: number; high: number; method: string; f0: number; q: number
  gains: number[]; curve: 'A' | 'C'; window: string
  range: { id: string; t: [number, number] } | null
  refId: string
}
let kept: Settings = {
  type: 'Low-pass', low: 500, high: 2000, method: 'Butterworth', f0: 50, q: 30,
  gains: Array(THIRD_OCT.length).fill(0), curve: 'A', window: 'Hanning', range: null, refId: '',
}

const inputCls = 'bg-panel border border-field rounded px-2 py-1.5 text-xs text-fg w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal'
const labelCls = 'text-[11px] text-muted mb-1 flex items-center gap-1'

function NumberField({ label, value, onChange, min, step, testId }: { label: string; value: number; onChange: (v: number) => void; min?: number; step?: number; testId?: string }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <input type="number" value={Number.isFinite(value) ? value : ''} min={min} step={step} data-testid={testId}
        onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} className={inputCls} />
    </label>
  )
}

function OctaveEq({ gains, onChange }: { gains: number[]; onChange: (g: number[]) => void }) {
  return (
    <div className="overflow-x-auto">
      <div className="flex gap-1 min-w-max pb-1">
        {THIRD_OCT.map((fc, i) => (
          <div key={fc} className="flex flex-col items-center gap-0.5" style={{ width: 28 }}>
            <span className="text-[10px] text-teal tabular-nums">{gains[i] > 0 ? `+${gains[i]}` : gains[i]}</span>
            <input type="range" min={-24} max={24} step={1} value={gains[i]} aria-label={`${fc} Hz`}
              onChange={(e) => onChange(gains.map((g, j) => (j === i ? Number(e.target.value) : g)))}
              className="eq-slider" />
            <span className="text-[10px] text-muted tabular-nums leading-none">{fc >= 1000 ? `${fc / 1000}k` : fc}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const axis = (title: string) => ({ gridcolor: '#1e2d3d', color: '#8ab4c9', title: { text: title, font: { size: 11 } } })
const LAYOUT = {
  paper_bgcolor: 'transparent', plot_bgcolor: '#111c28', font: { color: '#e2e8f0', size: 11, family: 'Inter, sans-serif' },
  margin: { l: 56, r: 12, t: 8, b: 44 }, autosize: true,
}
const Waiting = ({ text }: { text: string }) => (
  <div className="flex h-full items-center justify-center gap-2 text-xs text-muted"><Loader2 size={14} className="animate-spin text-teal" />{text}</div>
)

/** The spectrum of the file now and with the gain of the tool added: what the new file will measure, before it is made. */
function SpectrumPreview({ sessionId, file, gain }: { sessionId: string; file: AudioFile; gain: ((f: number[]) => number[]) | null }) {
  const t = useT()
  const [sp, setSp] = useState<SpectrumData | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    setSp(null); setErr('')
    fetchSpectrum(sessionId, file.audio_id).then((r) => { if (alive) setSp(r) }).catch((e) => { if (alive) setErr(messageOf(e)) })
    return () => { alive = false }
  }, [sessionId, file.audio_id])
  const after = useMemo(() => {
    if (!sp || !gain) return null
    const g = gain(sp.freqs)
    return sp.magnitude_db.map((v, i) => v + g[i])
  }, [sp, gain])
  if (err) return <p className="p-3 text-xs text-red-400">{err}</p>
  if (!sp) return <Waiting text={t('pr.loading')} />
  let top = -Infinity
  sp.freqs.forEach((f, i) => { if (f >= 20) top = Math.max(top, sp.magnitude_db[i], after?.[i] ?? -Infinity) })
  const fMax = file.sample_rate / 2
  return (
    <Plot
      data={[
        { x: sp.freqs, y: sp.magnitude_db, type: 'scatter', mode: 'lines', name: t('pr.before'), line: { color: C_BEFORE, width: 1 }, hovertemplate: '%{y:.1f}<extra>%{fullData.name}</extra>' },
        ...(after ? [{ x: sp.freqs, y: after, type: 'scatter' as const, mode: 'lines' as const, name: t('pr.after'), line: { color: C_ORANGE, width: 1.4 }, hovertemplate: '%{y:.1f}<extra>%{fullData.name}</extra>' }] : []),
      ]}
      layout={{
        ...LAYOUT, hovermode: 'x unified', showlegend: true, legend: { orientation: 'h', x: 0, y: 1, yanchor: 'bottom' }, margin: { ...LAYOUT.margin, t: 28 },
        xaxis: { ...axis(t('pr.axisFreq')), type: 'log', range: [Math.log10(20), Math.log10(fMax)] },
        yaxis: { ...axis(sp.unit ?? 'dB'), range: [Math.ceil(top + 5) - 100, Math.ceil(top + 5)] },
      } as any}
      config={{ displayModeBar: false, responsive: true }} style={{ width: '100%', height: '100%' }} useResizeHandler
    />
  )
}

/** The waveform with the stretch that stays; with a window, the windowed signal and the shape over it. A drag chooses the stretch. */
function RangePreview({ sessionId, file, range, window: win, onRange }: {
  sessionId: string; file: AudioFile; range: [number, number]; window: string | null; onRange: (r: [number, number]) => void
}) {
  const t = useT()
  const [wf, setWf] = useState<{ t: number[]; amplitude: number[] } | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    setWf(null); setErr('')
    fetchWaveform(sessionId, file.audio_id).then((r) => { if (alive) setWf(r) }).catch((e) => { if (alive) setErr(messageOf(e)) })
    return () => { alive = false }
  }, [sessionId, file.audio_id])
  const over = useMemo(() => {
    if (!wf) return []
    const idx = wf.t.map((x, i) => (x >= range[0] && x <= range[1] ? i : -1)).filter((i) => i >= 0)
    if (!idx.length) return []
    const x = idx.map((i) => wf.t[i]), y = idx.map((i) => wf.amplitude[i])
    const w = computeWindow(win ?? 'Rectangular', x.length)
    const peak = y.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1
    const line = (yy: number[], color: string, name: string, dash?: string) =>
      ({ x, y: yy, type: 'scatter' as const, mode: 'lines' as const, name, hoverinfo: 'skip' as const, line: { color, width: 1.2, ...(dash ? { dash } : {}) }, showlegend: !dash })
    return [line(y.map((v, i) => v * w[i]), C_TEAL, t('pr.after')),
      ...(win ? [line(w.map((v) => v * peak), C_ORANGE, '', 'dot'), line(w.map((v) => -v * peak), C_ORANGE, '', 'dot')] : [])]
  }, [wf, range[0], range[1], win, t])      // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p className="p-3 text-xs text-red-400">{err}</p>
  if (!wf) return <Waiting text={t('pp.proc.loadingWaveform')} />
  return (
    <Plot
      data={[{ x: wf.t, y: wf.amplitude, type: 'scatter', mode: 'lines', name: t('pr.before'), opacity: 0.45, line: { color: C_BEFORE, width: 0.8 }, hovertemplate: '%{x:.3f} s<extra></extra>' }, ...over] as any}
      layout={{
        ...LAYOUT, showlegend: true, legend: { orientation: 'h', x: 0, y: 1, yanchor: 'bottom' }, margin: { ...LAYOUT.margin, t: 28 },
        xaxis: axis(t('pp.proc.axisTime')), yaxis: axis(t('pp.proc.axisAmp')), dragmode: 'select', selectdirection: 'h',
      } as any}
      config={{ displayModeBar: false, responsive: true }} style={{ width: '100%', height: '100%' }} useResizeHandler
      onSelected={(e: any) => {
        const r = e?.range?.x
        if (r) onRange([Math.max(0, +Math.min(r[0], r[1]).toFixed(3)), Math.min(file.duration_s, +Math.max(r[0], r[1]).toFixed(3))])
      }}
    />
  )
}

/** The Process tab: the settings of the chosen tool, what it will do to the file, and Apply, which makes a new file and shows it. */
export default function ProcessPanel({ tool, file, others }: { tool: ProcTool; file: AudioFile; others: AudioFile[] }) {
  const t = useT()
  const { sessionId, files, sections, calibrations, fsVoltages, addFiles, selectFile, setCalibration, setCompareIds, openViews, setViewMode, setMetricKey } = useStore()
  const [s, setS] = useState(kept)
  const set = (patch: Partial<Settings>) => setS((old) => (kept = { ...old, ...patch }))
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.process'))
  const [error, setError] = useState('')
  const [sos, setSos] = useState<{ sos: number[][]; passes: number } | null>(null)
  useEffect(() => setError(''), [tool, file.audio_id])

  const isBand = s.type === 'Band-pass' || s.type === 'Band-reject'
  const isNotch = s.type === 'Harmonic Notch'
  const cutoff: number | [number, number] | undefined = isNotch ? undefined : isBand ? [s.low, s.high] : s.low
  const range = s.range?.id === file.audio_id ? s.range.t : sections[file.audio_id] ?? [0, +file.duration_s.toFixed(3)] as [number, number]
  const samples = toSamples([range[0], range[1]], file.sample_rate, file.duration_s)
  const setRange = (r: [number, number]) => set({ range: { id: file.audio_id, t: r } })
  const refId = others.some((f) => f.audio_id === s.refId) ? s.refId : others[0]?.audio_id ?? ''

  const gain = useMemo(() => {
    if (tool === 'eq') return (f: number[]) => eqGainDb(s.gains, f)
    if (tool === 'weighting') return (f: number[]) => weightingDb(s.curve, f)
    if (tool === 'filter' && s.type === 'Harmonic Notch') return (f: number[]) => notchGainDb(s.f0, s.q, file.sample_rate, f)
    if (tool === 'filter' && sos) return (f: number[]) => sosGainDb(sos.sos, sos.passes, file.sample_rate, f)
    return null
  }, [tool, s.type, s.f0, s.q, s.gains, s.curve, sos, file.sample_rate])

  const ready = tool === 'filter' ? [isNotch ? s.f0 : s.low, isBand ? s.high : 1, isNotch ? s.q : 1].every((v) => v > 0)
    : tool === 'eq' ? s.gains.some((g) => g !== 0)
    : tool === 'window' || tool === 'trim' ? samples != null
    : tool === 'loudness' ? !!refId : tool === 'weighting'

  const run = async () => {
    setBusy(true); setError('')
    try {
      const id = file.audio_id
      const r = tool === 'filter' ? await applyFilter(sessionId, id, s.type, cutoff, s.method, isNotch ? s.f0 : undefined, isNotch ? s.q : 30)
        : tool === 'eq' ? await applyFilter(sessionId, id, '1/3-Octave band', undefined, s.method, undefined, 30, s.gains)
        : tool === 'weighting' ? await applyWeighting(sessionId, id, s.curve)
        : tool === 'loudness' ? await applyLoudnessAdj(sessionId, id, refId)
        : await applyWindow(sessionId, id, samples![0], samples![1], tool === 'trim' ? 'Rectangular' : s.window)
      madeFrom.set(r.audio_id, id)
      addFiles([r]); selectFile(r.audio_id)
      // the server copies the calibration of the file it was made from into the new one
      if (calibrations[id] != null) setCalibration(r.audio_id, calibrations[id], fsVoltages[id] ?? 1)
      toast.success(t('pp.proc.applied'))
    } catch (e) { setError(messageOf(e)) } finally { setBusy(false) }
  }

  // the first file of the chain that is still in the list
  let source: AudioFile | undefined
  for (let id = madeFrom.get(file.audio_id); id; id = madeFrom.get(id)) source = files.find((f) => f.audio_id === id) ?? source
  const short = (f: AudioFile) => f.name.replace(AUDIO_EXT_RE, '')
  const spectral = tool === 'filter' || tool === 'eq' || tool === 'weighting'

  return (
    <div className="flex flex-col gap-2 p-1 pb-3 sm:h-full sm:overflow-y-auto" data-testid="process-panel">
      {source && (
        <div role="status" data-testid="process-made" className="flex flex-wrap items-center gap-2 rounded-lg border border-teal/40 bg-teal/10 px-3 py-2 text-xs text-fg">
          <span className="min-w-0 flex-1 basis-52 break-words">{t('pr.made', { name: short(file) })}</span>
          <button type="button" className="btn btn-primary btn-sm" data-testid="process-compare"
            onClick={() => { setCompareIds([source.audio_id]); openViews(); setViewMode('normal'); setMetricKey('none') }}>{t('pr.compare')}</button>
        </div>
      )}
      {tool === 'orders' ? (
        <Card title={t('pr.tool.orders')} bodyClassName="p-3 pt-1 space-y-3">
          <p className="max-w-prose text-xs text-fg-soft">{t('pr.orders')}</p>
          <button type="button" className="btn btn-primary" onClick={() => { setMetricKey('none'); setViewMode('orders') }}>{t('pr.ordersOpen')}<ArrowRight size={14} aria-hidden="true" /></button>
        </Card>
      ) : (
        <div className={clsx('flex flex-col gap-2 lg:flex-1', tool === 'loudness' ? 'max-w-lg' : tool !== 'eq' && 'lg:flex-row lg:items-stretch')}>
          <Card title={t(`pr.tool.${tool}`)} className={tool !== 'eq' && tool !== 'loudness' ? 'lg:w-80 lg:shrink-0 lg:self-start' : 'shrink-0'} bodyClassName="p-3 pt-1 space-y-3">
            <p className="text-xs text-muted">{t(`pr.desc.${tool}`)}</p>
            {tool === 'filter' && <>
              <label className="block"><span className={labelCls}>{t('pp.proc.filterType')}</span>
                <select value={s.type} onChange={(e) => set({ type: e.target.value })} className={inputCls} data-testid="proc-filter-type">
                  {FILTERS.map((f) => <option key={f.type} value={f.type}>{t(f.label)}</option>)}
                </select></label>
              {isNotch ? (
                <div className="grid grid-cols-2 gap-2">
                  <NumberField label={t('pp.proc.fundamental')} value={s.f0} min={1} onChange={(f0) => set({ f0 })} />
                  <NumberField label={t('pp.proc.qFactor')} value={s.q} min={1} onChange={(q) => set({ q })} />
                </div>
              ) : (
                <div className={isBand ? 'grid grid-cols-2 gap-2' : ''}>
                  <NumberField label={t(isBand ? 'pp.proc.lowFreq' : 'pp.proc.cutoffFreq')} value={s.low} min={1} onChange={(low) => set({ low })} testId="proc-cutoff" />
                  {isBand && <NumberField label={t('pp.proc.highFreq')} value={s.high} min={1} onChange={(high) => set({ high })} />}
                </div>
              )}
              {!isNotch && (
                <div><div className={labelCls}><span id="proc-design">{t('pp.proc.design')}</span><InfoTip label={t('pp.proc.design')}>{t('pp.proc.designTip')}</InfoTip></div>
                  <select value={s.method} onChange={(e) => set({ method: e.target.value })} className={inputCls} aria-labelledby="proc-design">
                    <option value="Butterworth">Butterworth</option><option value="Linkwitz">Linkwitz-Riley</option>
                  </select></div>
              )}
              <LiveFilterPreview sessionId={sessionId} audioId={file.audio_id} sampleRate={file.sample_rate} filterType={s.type}
                cutoff={cutoff} method={s.method} fundamental={isNotch ? s.f0 : undefined} qFactor={s.q} onDesign={setSos} />
            </>}
            {tool === 'eq' && <>
              <p className={labelCls}>{t('pp.proc.octaveGain')}</p>
              <OctaveEq gains={s.gains} onChange={(gains) => set({ gains })} />
              <button type="button" onClick={() => set({ gains: s.gains.map(() => 0) })} className="btn btn-secondary btn-sm">{t('pp.proc.resetAll')}</button>
              <p className="text-[11px] text-muted">{t('pp.proc.live.octaveNone')}</p>
            </>}
            {tool === 'weighting' && <>
              <div className="seg seg-fill" role="group" aria-label={t('pp.proc.weightCurve')}>
                {(['A', 'C'] as const).map((c) => <button key={c} type="button" aria-pressed={s.curve === c} onClick={() => set({ curve: c })}>{t(`pp.proc.w${c}`)}</button>)}
              </div>
              <p className="text-xs text-muted">{t(s.curve === 'A' ? 'pp.proc.descA' : 'pp.proc.descC')}</p>
            </>}
            {tool === 'window' && (
              <label className="block"><span className={labelCls}>{t('pp.proc.windowType')}</span>
                <select value={s.window} onChange={(e) => set({ window: e.target.value })} className={inputCls}>
                  {WINDOWS.map((w) => <option key={w}>{w}</option>)}
                </select></label>
            )}
            {(tool === 'window' || tool === 'trim') && <>
              <div className="grid grid-cols-2 gap-2">
                <NumberField label={t('pr.start')} value={range[0]} min={0} step={0.001} onChange={(v) => setRange([v, range[1]])} testId="proc-start" />
                <NumberField label={t('pr.end')} value={range[1]} min={0} step={0.001} onChange={(v) => setRange([range[0], v])} testId="proc-end" />
              </div>
              <p className="text-[11px] text-muted">{samples ? t('pr.length', { s: ((samples[1] - samples[0]) / file.sample_rate).toFixed(3) }) : t('pp.proc.errRegion')} {t('pp.proc.dragHint')}</p>
            </>}
            {tool === 'loudness' && (others.length === 0 ? <p className="text-xs text-fg-soft">{t('pp.proc.needRef')}</p> : (
              <label className="block"><span className={labelCls}>{t('pp.proc.refFile')}</span>
                <select value={refId} onChange={(e) => set({ refId: e.target.value })} className={inputCls}>
                  {others.map((f) => <option key={f.audio_id} value={f.audio_id}>{short(f)}</option>)}
                </select></label>
            ))}
            {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
            <button type="button" onClick={run} disabled={busy || !ready} className="btn btn-primary w-full" data-testid="process-apply">{t('pp.proc.apply')}</button>
            <p className="text-[11px] text-muted">{t('pr.newFile', { name: short(file) })}</p>
          </Card>
          {tool !== 'loudness' && (
            <Card title={t(spectral ? 'pr.previewSpec' : 'pr.previewWave')} className="order-first shrink-0 sm:order-none lg:flex-1" bodyClassName="relative h-52 sm:h-72 lg:h-auto lg:min-h-[18rem] lg:flex-1" testId="process-preview">
              <div className="absolute inset-0">
                {spectral ? <SpectrumPreview sessionId={sessionId} file={file} gain={gain} />
                  : <RangePreview sessionId={sessionId} file={file} range={[range[0], range[1]]} window={tool === 'window' ? s.window : null} onRange={setRange} />}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
