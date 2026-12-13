import clsx from 'clsx'
import NumberInput from './NumberInput'
import { useT, currentLocale } from '../i18n'
import InfoTip from './ui/InfoTip'
import type { SpectrumParams, SpectrumUsed } from '../types'

type Range = [number, number] | null

const PRESETS: { label: string; short: string; range: [number, number] }[] = [
  { label: '20 Hz–20 kHz', short: '20–20k', range: [20, 20000] },
  { label: '20 Hz–10 kHz', short: '20–10k', range: [20, 10000] },
  { label: '100 Hz–5 kHz', short: '100–5k', range: [100, 5000] },
]

const round = (v: number) => Number(v.toPrecision(4))

const BLOCKS = [1024, 2048, 4096, 8192, 16384, 32768, 65536]
const WINDOWS = ['hann', 'hamming', 'blackman', 'flattop', 'rect']
const OVERLAPS = [0, 25, 50, 75]
const selectCls = 'bg-field border border-border rounded px-1 py-0.5 text-[11px] text-white'

/**
 * The controls of the spectrum chart in one row: the frequency range (typed or from a preset), the level range, the
 * fundamental of the harmonic cursor and the marks. Cursors themselves are placed with the right click on the chart.
 */
export default function SpectrumBar({ x, y, nyquist, unit, f0, pins, onX, onY, onF0, onClearPins, spectrum, used, onSpectrum }: {
  x: Range; y: Range; nyquist: number; unit: string; f0: number | null; pins: number
  onX: (r: Range) => void; onY: (r: Range) => void; onF0: (v: number | null) => void; onClearPins: () => void
  spectrum: SpectrumParams; used?: SpectrumUsed; onSpectrum: (p: Partial<SpectrumParams>) => void
}) {
  const t = useT()
  // A side typed alone completes the other one with the whole range
  const setX = (lo: number | null, hi: number | null) => {
    const nlo = lo ?? x?.[0] ?? Math.min(20, nyquist / 2)
    const nhi = hi ?? x?.[1] ?? nyquist
    if (nlo > 0 && nhi > nlo) onX([nlo, nhi])
  }
  const setY = (lo: number | null, hi: number | null) => {
    if (lo == null && hi == null) return
    const cur = y ?? [-120, 0]
    const nlo = lo ?? cur[0]
    const nhi = hi ?? cur[1]
    if (nhi > nlo) onY([nlo, nhi])
  }
  const sameRange = (a: Range, b: [number, number]) => !!a && Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5
  const chip = (active: boolean) => clsx('px-1.5 py-0.5 rounded border transition-colors',
    active ? 'bg-teal/20 border-teal/50 text-teal' : 'border-border text-muted hover:text-white')
  const lbl = 'text-muted'
  const fs = used?.fs ?? 48000
  const fmt = (v: number) => String(Number(v.toPrecision(3)))
  const blockValue = spectrum.nperseg == null ? 'auto' : String(spectrum.nperseg)

  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-x-4 sm:gap-y-1 sm:flex-wrap px-2 shrink-0 text-[11px]" role="group" aria-label={t('plot.sp.bar')}>
      <div className="flex items-center gap-x-1.5 gap-y-1 flex-wrap">
        <span className={lbl}>{t('plot.sp.axisF')}</span>
        <NumberInput value={x ? round(x[0]) : null} onChange={v => setX(v, null)} placeholder={t('plot.sp.auto')} title={t('plot.sp.fmin')} className="w-14 !py-0.5 !text-[11px]" />
        <span className={lbl}>–</span>
        <NumberInput value={x ? round(x[1]) : null} onChange={v => setX(null, v)} placeholder={t('plot.sp.auto')} title={t('plot.sp.fmax')} className="w-14 !py-0.5 !text-[11px]" />
        <span className={lbl}>Hz</span>
        <div className="grid grid-cols-4 gap-1 w-full sm:w-auto sm:flex sm:items-center sm:contents">
          {PRESETS.map(p => {
            const range: [number, number] = [p.range[0], Math.min(p.range[1], nyquist)]
            return (
              <button key={p.label} onClick={() => onX(range)} aria-pressed={sameRange(x, range)} aria-label={p.label} className={clsx(chip(sameRange(x, range)), 'text-center whitespace-nowrap')}>
                <span className="sm:hidden">{p.short}</span><span className="hidden sm:inline">{p.label}</span>
              </button>
            )
          })}
          <button onClick={() => { onX(null); onY(null) }} disabled={!x && !y} className={clsx(chip(false), 'text-center disabled:opacity-40')}>{t('plot.sp.auto')}</button>
        </div>
      </div>

      <div className="flex items-center gap-x-4 gap-y-1.5 flex-wrap sm:contents">
      <div className="flex items-center gap-1.5">
        <span className={lbl}>{t('plot.sp.axisY', { unit })}</span>
        <NumberInput value={y ? round(y[0]) : null} onChange={v => setY(v, null)} placeholder={t('plot.sp.auto')} title={t('plot.sp.ymin')} className="w-14 !py-0.5 !text-[11px]" />
        <span className={lbl}>–</span>
        <NumberInput value={y ? round(y[1]) : null} onChange={v => setY(null, v)} placeholder={t('plot.sp.auto')} title={t('plot.sp.ymax')} className="w-14 !py-0.5 !text-[11px]" />
      </div>

      <div className="flex items-center gap-1.5">
        <span className={lbl} title={t('plot.sp.f0Title')}>f₀</span>
        <NumberInput value={f0 ? round(f0) : null} onChange={v => onF0(v != null && v > 0 ? v : null)} placeholder="Hz" title={t('plot.sp.f0Title')} className="w-14 !py-0.5 !text-[11px]" />
        {f0 != null && <button onClick={() => onF0(null)} aria-label={t('plot.sp.f0Clear')} className="px-1 text-muted hover:text-white">✕</button>}
      </div>
      </div>

      <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap w-full" role="group" aria-label={t('plot.sp.scaling')}>
        <label className="flex items-center gap-1.5" title={t('plot.sp.scalingTitle')}>
          <span className={lbl}>{t('plot.sp.scaling')}</span>
          <select className={selectCls} value={spectrum.scaling} onChange={e => onSpectrum({ scaling: e.target.value as SpectrumParams['scaling'] })}>
            <option value="spectrum">{t('plot.sp.scalingSpectrum')}</option>
            <option value="psd">{t('plot.sp.scalingPsd')}</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5" title={t('plot.sp.blockTitle')}>
          <span className={lbl}>{t('plot.sp.block')}</span>
          <select className={selectCls} value={blockValue}
            onChange={e => onSpectrum({ nperseg: e.target.value === 'auto' ? null : Number(e.target.value) })}>
            <option value="auto">{t('plot.sp.blockAuto')}</option>
            {BLOCKS.map(b => <option key={b} value={b}>{b} · Δf {fmt(fs / b)} Hz</option>)}
            <option value="0">{t('plot.sp.blockWhole')}</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5" title={t('plot.sp.overlapTitle')}>
          <span className={lbl}>{t('plot.sp.overlap')}</span>
          <select className={selectCls} value={spectrum.overlap} onChange={e => onSpectrum({ overlap: Number(e.target.value) })}>
            {(OVERLAPS.includes(spectrum.overlap) ? OVERLAPS : [...OVERLAPS, spectrum.overlap]).map(o => <option key={o} value={o}>{o} %</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5" title={t('plot.sp.windowTitle')}>
          <span className={lbl}>{t('plot.sp.window')}</span>
          <select className={selectCls} value={spectrum.window} onChange={e => onSpectrum({ window: e.target.value })}>
            {WINDOWS.map(w => <option key={w} value={w}>{w}</option>)}
          </select>
        </label>
        {used && (
          <span className="text-muted/80" data-testid="spectrum-caption">
            {t(used.single_block ? 'plot.sp.captionOne' : 'plot.sp.caption', {
              df: fmt(used.df_hz), n: used.n_averages, window: used.window, enbw: fmt(used.enbw_hz), overlap: used.overlap_pct,
            })}
          </span>
        )}
      </div>

    </div>
  )
}

/**
 * What the spectrum is drawn with, in one line of chips (issue #84): scaling, block, overlap, window, the frequency range and Δf; the fundamental and
 * the marks when there are any; "Adjust" opens the whole SpectrumBar. The chart's right-click help is on demand.
 */
export function SpectrumSummary({ x, f0, pins, onF0, onClearPins, spectrum, used, open, onToggle }: {
  x: Range; f0: number | null; pins: number; onF0: (v: number | null) => void; onClearPins: () => void
  spectrum: SpectrumParams; used?: SpectrumUsed; open: boolean; onToggle: () => void
}) {
  const t = useT()
  const locale = currentLocale()
  const fmt = (v: number) => Number(v.toPrecision(3)).toLocaleString(locale)
  const hz = (v: number) => (v >= 1000 ? `${fmt(v / 1000)} kHz` : `${fmt(v)} Hz`)
  const pill = 'inline-flex items-center h-6 px-2.5 rounded-full border border-border text-slate-300 whitespace-nowrap tabular-nums'
  const block = used ? (used.single_block ? t('plot.sp.sumWhole') : t('plot.sp.sumBlock', { n: used.nperseg })) : spectrum.nperseg == null ? t('plot.sp.auto') : String(spectrum.nperseg)
  return (
    <div className="flex items-center gap-1.5 flex-wrap justify-end text-[11px]" data-testid="spectrum-summary">
      {!open && <>
        <span className={pill}>{spectrum.scaling === 'psd' ? t('plot.sp.scalingPsd') : t('plot.sp.scalingSpectrum')}</span>
        <span className={pill}>{block}</span>
        {!used?.single_block && <span className={pill}>{(used?.overlap_pct ?? spectrum.overlap)} %</span>}
        <span className={pill}>{used?.window ?? spectrum.window}</span>
        {x && <span className={pill}>{hz(x[0])} – {hz(x[1])}</span>}
        {used && <span className="text-muted/80 tabular-nums px-1">Δf {fmt(used.df_hz)} Hz{used.single_block ? '' : ` · ${t('plot.sp.sumAvg', { n: used.n_averages })}`}</span>}
      </>}
      {f0 != null && (
        <span className={clsx(pill, 'border-orange/50 text-orange gap-1')}>f₀ {fmt(f0)} Hz
          <button onClick={() => onF0(null)} aria-label={t('plot.sp.f0Clear')} className="info-tip hover:text-white">✕</button>
        </span>
      )}
      {pins > 0 && (
        <button onClick={onClearPins} className="h-6 px-2 text-muted hover:text-white border border-border rounded transition-colors">
          {t(pins > 1 ? 'plot.pins.clearMany' : 'plot.pins.clearOne', { n: pins })}
        </button>
      )}
      <button type="button" onClick={onToggle} aria-expanded={open} data-testid="spectrum-adjust"
        className={clsx('h-6 px-2.5 rounded-md border transition-colors whitespace-nowrap', open ? 'border-teal/60 text-teal bg-teal/10' : 'border-border text-slate-200 hover:border-teal')}>
        {open ? t('plot.sp.adjustClose') : t('plot.sp.adjust')}
      </button>
      <span className="[@media(hover:none)]:hidden"><InfoTip label={t('plot.sp.bar')} align="right">{t('plot.sp.hint')}</InfoTip></span>
    </div>
  )
}
