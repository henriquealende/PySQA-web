import { useState } from 'react'
import { Copy, Check, ChevronDown, ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import { useStore } from '../../store/useStore'
import { useT, currentLocale } from '../../i18n'
import { useMetricStandards } from '../../api/provenance'
import { metricLabel } from '../MetricSelector'
import { fmt, letter } from '../MetricStats'
import type { MetricResult } from '../../types'
import type { CmpFile } from '../../hooks/useCompare'
import { deltaFromReference } from '../../utils/compare'
import { BarkBadge, UncalibratedBadge } from './parts'
import MetricInWords from './MetricInWords'
import Notice from '../Notice'
import { isPhone } from '../../utils/phone'

/** Metrics that take the free / diffuse field option (CLAUDE.md, "Field type"): the others ignore it, so the card does not show it. */
const FIELD_METRICS = new Set(['loudness_zwk', 'loudness_ecma', 'sharpness_din', 'sharpness_aures', 'sharpness_bismarck', 'sharpness_fastl',
  'roughness_ecma', 'fluctuation_ecma', 'tonality_ecma', 'tonality_aures'])

/** What the card shows for a metric: the headline and the secondary values, as getters so the same ones are read from every file. */
interface Def { key: string; label: string; get: (d: MetricResult) => number | undefined; headline?: boolean }
export interface CardRow { f: CmpFile; d: MetricResult | null; status: 'loading' | 'done' | 'error' }

/** The headline of the ISO 532-1 loudness is N5 or the stationary N (the method decides), the others the global value. */
function buildDefs(metricKey: string, A: MetricResult, method: 'stationary' | 'timevarying', t: (k: string, p?: Record<string, string | number>) => string): Def[] {
  const L = letter(metricKey)
  const isZwk = metricKey === 'loudness_zwk'
  const exc = (p: '5' | '10' | '50'): Def['get'] => d => d.stats?.exceeded?.[p]
  if (isZwk && A.stats) {
    const n5: Def = { key: 'n5', label: t('plot.metric.n5'), get: exc('5') }
    const nst: Def = { key: 'nst', label: t('plot.metric.nStationary'), get: d => d.global }
    const useN5 = method === 'timevarying' && n5.get(A) !== undefined
    return [useN5 ? { ...n5, headline: true } : { ...nst, headline: true }, useN5 ? nst : n5, { key: 'max', label: t('plot.metric.nMax'), get: d => d.stats?.max }]
  }
  if (metricKey === 'level_laf' || metricKey === 'level_las') {
    // A sound level meter's readout: LAeq large, then the maximum and minimum of the time-weighted level, the statistical levels, the peak and SEL
    const tw = A.time_weighting ?? (metricKey === 'level_las' ? 'S' : 'F')
    const lv = (k: keyof NonNullable<MetricResult['levels']>): Def['get'] => d => d.levels?.[k] ?? undefined
    return [
      { key: 'laeq', label: 'LAeq', get: lv('laeq'), headline: true },
      { key: 'lmax', label: `LA${tw}max`, get: lv('lmax') }, { key: 'lmin', label: `LA${tw}min`, get: lv('lmin') },
      { key: 'l10', label: 'L10', get: lv('l10') }, { key: 'l50', label: 'L50', get: lv('l50') }, { key: 'l90', label: 'L90', get: lv('l90') },
      { key: 'lcpeak', label: 'LCpeak', get: lv('lcpeak') }, { key: 'sel', label: 'LAE (SEL)', get: lv('sel') }, { key: 'lceq', label: 'LCeq', get: lv('lceq') },
    ]
  }
  if (metricKey === 'tonal_audibility') {
    // ISO/TS 20065: the mean audibility large, then the decisive tone of the most audible spectrum and how many spectra had a tone
    return [
      { key: 'dl', label: 'ΔL', get: d => d.global ?? undefined, headline: true },
      { key: 'fhz', label: t('plot.card.toneHz'), get: d => d.decisive?.f },
      { key: 'lt', label: t('plot.card.toneLt'), get: d => d.decisive?.lt },
      { key: 'lg', label: t('plot.card.toneLg'), get: d => d.decisive?.lg },
      { key: 'av', label: t('plot.card.toneAv'), get: d => d.decisive?.av },
    ]
  }
  if (metricKey === 'tnr_ecma' || metricKey === 'pr_ecma') {
    // ECMA-74 (#145): the largest tone's value, prominent or not, its frequency, and the energy sum of the prominent tones
    return [
      { key: 'global', label: t('plot.card.global'), get: d => d.global ?? undefined, headline: true },
      { key: 'fhz', label: t('plot.card.maxTone'), get: d => d.max_tone_hz ?? undefined },
      { key: 'sum', label: t('plot.card.sumProminent'), get: d => d.total_prominent ?? undefined },
    ]
  }
  if (metricKey === 'modulation_spectrum') {
    return [
      { key: 'm', label: t('plot.card.modDepth'), get: d => d.global, headline: true },
      { key: 'fm', label: t('plot.card.modFreq'), get: d => d.peak_fm_hz },
      { key: 'bandm', label: t('plot.card.bandPeakM'), get: d => d.band_peak_m },
      { key: 'bandhz', label: t('plot.card.bandPeakHz'), get: d => d.band_peak_hz ?? undefined },
    ]
  }
  const defs: Def[] = [{ key: 'global', label: t('plot.card.global'), get: d => d.global, headline: true }]
  if (A.ears) defs.push({ key: 'earL', label: t('plot.card.earL'), get: d => d.ears?.L }, { key: 'earR', label: t('plot.card.earR'), get: d => d.ears?.R })
  if (A.stats) {
    defs.push({ key: 'mean', label: t('plot.stats.mean'), get: d => d.stats?.mean })
    for (const p of ['5', '10', '50'] as const) if (exc(p)(A) !== undefined) defs.push({ key: 'p' + p, label: `${L}${p}`, get: exc(p) })
    defs.push({ key: 'max', label: t('plot.card.max'), get: d => d.stats?.max })
  }
  return defs
}

// a value in dB is shown with at most 2 decimals (#145: "0,0000 dB"); other quantities keep the precision that fits their size
let cardUnit = ''
const fmtU = (v: number, locale: string) => (/^dB/.test(cardUnit) && Math.abs(v) < 10 ? Number(v.toFixed(2)).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : fmt(v, locale))
const num = (v: number | undefined, locale: string) => (v === undefined || !Number.isFinite(v) ? '—' : fmtU(v, locale))
const signed = (v: number, locale: string) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmtU(Math.abs(v), locale)


/**
 * The result of a metric at the top of the metric view: the headline value large, the metric and the standard it implements, the secondary
 * values (N5, mean, maximum...), and what the number depends on (calibration, field type, section). It folds to one line (the choice is kept;
 * folded by default on a phone). With one compared file, A and B sit side by side with the difference B − A (absolute, and relative to A).
 * With more, it is a table: a row per file (A first), the values in columns, and Δ and Δ % of the headline value against A (X − A, relative to A).
 * Every case uses the same convention as the Δ mode of the charts: X − A, with A (the selected file) as the reference.
 */
export default function ResultCard({ metricKey, rows, isBark, isHMS }: { metricKey: string; rows: CardRow[]; isBark: boolean; isHMS: boolean }) {
  const t = useT()
  const locale = currentLocale()
  const standards = useMetricStandards()
  const { calibrations, fsVoltages, fieldType, loudnessMethod, setLoudnessMethod, resultCardOpen, setResultCardOpen } = useStore()
  const [copied, setCopied] = useState(false)
  // Open on a desktop, folded to one line on a phone (the card is ~400 px tall there and pushes the chart below the fold) until the user chooses
  const open = resultCardOpen ?? !isPhone()
  const isZwk = metricKey === 'loudness_zwk'
  const A = rows[0].d as MetricResult
  const fa = rows[0].f
  const defs = buildDefs(metricKey, A, loudnessMethod, t)
  const head = defs.find(i => i.headline) ?? defs[0]
  const rest = defs.filter(i => i !== head)
  const unit = A.unit ?? ''
  cardUnit = unit
  const standard = standards[metricKey]
  const val = (r: CardRow, d: Def) => (r.d && !r.d.error ? d.get(r.d) : undefined)
  const others = rows.slice(1)
  const pair = others.length === 1 ? others[0] : null          // one compared file: the A | B layout
  const several = others.length > 1                              // more: a row per file

  const calText = (id: string) => {
    const s = calibrations[id]
    if (s == null) return null
    const fs = fsVoltages[id] ?? 1
    const short = (v: number) => Number(v.toPrecision(4)).toLocaleString(locale)
    return fs === 1 ? t('plot.card.calibrated', { s: short(s) }) : t('plot.card.calibratedFs', { s: short(s), v: short(fs) })
  }
  const calOf = (r: CardRow) => (r.d?.calibrated === false ? null : calText(r.f.id))
  const sectionOf = (f: CmpFile) => (f.section ? t('plot.card.section', { a: fmt(f.section[0], locale), b: fmt(f.section[1], locale) }) : t('plot.card.sectionWhole'))
  const calA = calOf(rows[0])
  const uncal = rows.some(r => r.d && r.d.calibrated === false)
  const sectionText = sectionOf(fa)

  // X − A in every case, relative to A: B − A for the pair layout, X − A per row for several files. No Δ between a calibrated and an
  // uncalibrated file (#281): their numbers are on different scales (Pa and full scale = 1 Pa), so the difference means nothing
  const sameScale = (r: CardRow | null | undefined) => !!r && (r.d?.calibrated === false) === (rows[0].d?.calibrated === false)
  const dPair = (d: Def) => (sameScale(pair) ? deltaFromReference(val(rows[0], d), pair ? val(pair, d) : undefined).delta : undefined)
  // a percentage of a level in dB has no meaning: it depends on the reference pressure, or on the full scale (#345)
  const inDb = /^dB/.test(unit)
  const pPair = (d: Def) => (sameScale(pair) && !inDb ? deltaFromReference(val(rows[0], d), pair ? val(pair, d) : undefined).percent : undefined)
  const dVs = (r: CardRow) => (sameScale(r) ? deltaFromReference(val(rows[0], head), val(r, head)).delta : undefined)
  const pVs = (r: CardRow) => (sameScale(r) && !inDb ? deltaFromReference(val(rows[0], head), val(r, head)).percent : undefined)

  const copy = async () => {
    const raw = (v: number | undefined) => (v === undefined ? '' : String(Number(v.toPrecision(7))))
    const cols = ['file', 'metric', 'unit', ...defs.map(i => i.label), 'calibration', 'field', 'section']
    const field = FIELD_METRICS.has(metricKey) ? fieldType : ''
    const line = (r: CardRow) => [r.f.name, metricLabel(metricKey as any), unit, ...defs.map(d => raw(val(r, d))), calOf(r) ?? t('plot.card.uncalibrated'), field, sectionOf(r.f)]
    const out = rows.map(line)
    if (pair) {
      out.push(['B − A', '', unit, ...defs.map(d => { const v = dPair(d); return v === undefined ? '' : raw(v) }), '', '', ''])
      if (!inDb) out.push(['(B − A) / A, %', '', '%', ...defs.map(d => { const v = pPair(d); return v === undefined ? '' : raw(v) }), '', '', ''])
    } else if (several) {
      cols.push('Δ (X − A)', ...(inDb ? [] : ['Δ % (relative to A)']))
      out.forEach((r, i) => { r.push(i === 0 ? '' : raw(dVs(rows[i])), ...(inDb ? [] : [i === 0 ? '' : raw(pVs(rows[i]))])) })
    }
    try {
      await navigator.clipboard.writeText([cols, ...out].map(r => r.join('\t')).join('\n'))
      setCopied(true); setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: nothing to do */ }
  }

  if (!open) {
    const d0 = pair ? dPair(head) : undefined, p0 = pair ? pPair(head) : undefined
    return (
      <button onClick={() => setResultCardOpen(true)} aria-expanded={false} title={t('plot.card.expand')} data-testid="result-card-folded"
        className="mx-2 shrink-0 flex items-center gap-2 rounded-lg border border-border bg-panel/50 px-2.5 py-2 text-left">
        <ChevronRight size={14} className="shrink-0 text-muted" aria-hidden="true" />
        {/* compared files: the name on one line, every value and its difference on the next ones, never cut (#347) */}
        <span className={clsx('min-w-0 flex-1 text-[12px] tabular-nums', rows.length > 1 ? 'break-words' : 'truncate')}>
          <span className={clsx(rows.length > 1 && 'block truncate')}>
            <span className="font-semibold text-fg">{t(`mc.${metricKey}.full`)}</span>
            <span className="text-muted">{` · ${head.label} `}</span>
          </span>
          {rows.map((r, i) => (
            <span key={r.f.id} className="whitespace-nowrap">
              {i > 0 && <span className="text-muted"> / </span>}
              {rows.length > 1 && <span className="text-muted">{r.f.letter} </span>}
              <span className="font-semibold" style={{ color: r.f.color }} data-testid={i === 0 ? 'result-value' : undefined}>{num(val(r, head), locale)}</span>
              {several && i > 0 && dVs(r) !== undefined && <span className="text-muted"> ({signed(dVs(r)!, locale)})</span>}
            </span>
          ))}
          <span className="text-muted"> {unit}</span>
          {pair && d0 !== undefined && <span className="text-fg"> · Δ {signed(d0, locale)}{p0 !== undefined ? ` (${signed(p0, locale)}%)` : ''}</span>}
        </span>
        {uncal && <span data-testid="folded-uncal" className="shrink-0 rounded-full border border-amber-700/50 bg-amber-900/40 px-1.5 py-px text-[11px] font-medium text-amber-300">{t('pp.list.uncal')}</span>}
      </button>
    )
  }

  const chip = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border'
  const th = 'py-0.5 px-1.5 sm:px-2 text-right font-medium whitespace-nowrap'
  const td = 'py-0.5 px-1.5 sm:px-2 text-right tabular-nums whitespace-nowrap'

  return (
    <div className="mx-2 shrink-0 rounded-lg border border-border bg-panel/50 px-3 py-2" data-testid="result-card">
      <div className="flex items-start gap-2">
        <button onClick={() => setResultCardOpen(false)} aria-expanded={true} title={t('plot.card.fold')} aria-label={t('plot.card.fold')}
          className="shrink-0 mt-0.5 -ml-1 p-0.5 rounded text-muted hover:text-fg">
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-fg leading-tight">{t(`mc.${metricKey}.full`)}</h2>
          {standard && <p className="text-[11px] leading-snug text-muted line-clamp-1 sm:line-clamp-none" title={standard} data-testid="result-standard">{standard}</p>}
        </div>
        <button onClick={copy} title={t('plot.card.copyTitle')} aria-label={t('plot.card.copyTitle')}
          className="shrink-0 flex items-center gap-1 text-[11px] text-muted hover:text-fg border border-border rounded px-1.5 py-0.5 transition-colors">
          {copied ? <Check size={11} /> : <Copy size={11} />}{copied ? t('plot.stats.copied') : t('plot.stats.copy')}
        </button>
      </div>

      {!pair && !several && (
        <div className="mt-1.5 flex flex-wrap items-end gap-x-4 gap-y-1">
          <div>
            <span className="text-[11px] text-muted mr-1.5">{head.label}</span>
            <span className="text-2xl sm:text-3xl font-semibold tabular-nums text-teal leading-none" data-testid="result-value">{num(val(rows[0], head), locale)}</span>
            <span className="ml-1.5 text-sm text-muted">{unit}</span>
          </div>
          {rest.length > 0 && (
            <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted pb-0.5" data-testid="result-secondary">
              {rest.map(i => (
                <div key={i.key} className="flex gap-1"><dt>{i.label}</dt><dd className="tabular-nums text-fg">{num(val(rows[0], i), locale)}</dd></div>
              ))}
            </dl>
          )}
        </div>
      )}

      <MetricInWords metricKey={metricKey} result={{ ...A, global: val(rows[0], head) }} prefix={others.length ? 'A' : undefined} />

      {/* what in the signal makes the number doubtful (#284): DC, clipping, a file already weighted; per file when compared */}
      {rows.filter(r => r.d?.signal_warnings?.length).map(r => (
        <Notice key={r.f.id} id="metric.signal" signature={`${r.f.id}|${r.d!.signal_warnings!.join('|')}`} tone="warn" className="mt-1.5" testId="signal-warnings">
          {r.d!.signal_warnings!.map((w, i) => <span key={i} className="block">{others.length ? `${r.f.letter}: ` : ''}{w}</span>)}
        </Notice>
      ))}

      {pair && (
        <div className="mt-1.5 overflow-x-auto">
          <table className="text-[11px] sm:text-[12px] border-collapse w-full" data-testid="result-compare">
            <thead>
              <tr className="text-muted">
                <th className="py-0.5 pr-3 text-left font-medium" />
                <th className={th} style={{ color: fa.color }} title={fa.name}><div className="ml-auto max-w-[4.5rem] sm:max-w-[9rem] truncate">A · {fa.short}</div></th>
                <th className={th} style={{ color: pair.f.color }} title={pair.f.name}><div className="ml-auto max-w-[4.5rem] sm:max-w-[9rem] truncate">B · {pair.f.short}</div></th>
                <th className={th} title={t('plot.card.diffTip')}>Δ<span className="hidden sm:inline"> (B − A)</span></th>
                {!inDb && <th className={th} title={t('plot.card.diffTip')}>Δ %</th>}
              </tr>
            </thead>
            <tbody>
              {[head, ...rest].map(i => {
                const big = i === head
                const d = dPair(i), p = pPair(i)
                return (
                  <tr key={i.key} className={clsx(big ? 'border-t border-border' : '')}>
                    <td className="py-0.5 pr-3 text-muted whitespace-nowrap">{i.label}{big && <span className="ml-1 text-[11px]">({unit})</span>}</td>
                    <td className={clsx(td, big ? 'text-lg sm:text-2xl font-semibold' : 'text-fg')} style={big ? { color: fa.color } : undefined} data-testid={big ? 'result-value' : undefined}>{num(val(rows[0], i), locale)}</td>
                    <td className={clsx(td, big ? 'text-lg sm:text-2xl font-semibold' : 'text-fg')} style={big ? { color: pair.f.color } : undefined}>{num(val(pair, i), locale)}</td>
                    <td className={clsx(td, big ? 'text-xs sm:text-sm font-semibold text-fg' : 'text-fg')}>{d === undefined ? '—' : signed(d, locale)}</td>
                    {!inDb && <td className={clsx(td, big ? 'text-xs sm:text-sm font-semibold text-fg' : 'text-fg')}>{p === undefined ? '—' : `${signed(p, locale)}%`}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {several && (
        <div className="mt-1.5 overflow-x-auto">
          <table className="text-[11px] sm:text-[12px] border-collapse w-full" data-testid="result-table">
            <thead>
              <tr className="text-muted">
                <th className="py-0.5 pr-2 text-left font-medium">{t('plot.stats.file')}</th>
                <th className={th}>{head.label} <span className="text-[11px]">({unit})</span></th>
                {rest.map(i => <th key={i.key} className={th}>{i.label}</th>)}
                <th className={th} title={t('cmp.card.deltaTip')}>Δ (X − A)</th>
                {!inDb && <th className={th} title={t('cmp.card.deltaTip')}>Δ %</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => {
                const d = ri === 0 ? undefined : dVs(r), p = ri === 0 ? undefined : pVs(r)
                return (
                  <tr key={r.f.id} className="border-t border-border" data-testid="result-row">
                    <td className="py-0.5 pr-2 text-left whitespace-nowrap" title={r.f.name}>
                      <span className="inline-flex max-w-[7rem] sm:max-w-[14rem] items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.f.color }} aria-hidden="true" />
                        <span className="font-semibold" style={{ color: r.f.color }}>{r.f.letter}</span>
                        <span className="truncate text-fg">{r.f.short}</span>
                      </span>
                    </td>
                    <td className={clsx(td, 'text-sm sm:text-lg font-semibold')} style={{ color: r.f.color }} data-testid={ri === 0 ? 'result-value' : undefined}>
                      {r.status === 'loading' ? '…' : r.status === 'error' || r.d?.error ? '!' : num(val(r, head), locale)}
                    </td>
                    {rest.map(i => <td key={i.key} className={clsx(td, 'text-fg')}>{num(val(r, i), locale)}</td>)}
                    <td className={clsx(td, 'font-semibold text-fg')}>{d === undefined ? '—' : signed(d, locale)}</td>
                    {!inDb && <td className={clsx(td, 'font-semibold text-fg')}>{p === undefined ? '—' : `${signed(p, locale)}%`}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {isZwk && A.stats && (
          <div className="seg" role="group" aria-label={t('plot.metric.method')} title={t('plot.metric.methodTip')}>
            <button onClick={() => setLoudnessMethod('stationary')} aria-pressed={loudnessMethod === 'stationary'}>{t('plot.metric.methodStationary')}</button>
            <button onClick={() => setLoudnessMethod('timevarying')} aria-pressed={loudnessMethod === 'timevarying'}>{t('plot.metric.methodTimeVarying')}</button>
          </div>
        )}
        {uncal && <UncalibratedBadge level={metricKey.startsWith('level_')} />}
        {!uncal && calA && <span className={clsx(chip, 'border-teal/40 bg-teal/10 text-teal')} data-testid="cal-chip">{calA}</span>}
        {others.map(r => {
          const c = calOf(r)
          if (r.d?.calibrated === false) return <span key={r.f.id} className={clsx(chip, 'border-amber-700/50 bg-amber-900/40 text-amber-300')}>{r.f.letter}: {t('plot.card.uncalibrated')}</span>
          return !uncal && c && c !== calA ? <span key={r.f.id} className={clsx(chip, 'border-blue-500/40 bg-blue-500/10 text-blue-300')}>{r.f.letter}: {c}</span> : null
        })}
        {A.channel_name && <span className={clsx(chip, 'border-border text-muted')} data-testid="channel-chip">{others.length ? 'A: ' : ''}{t('pp.ch.chip', { name: A.channel_name })}</span>}
        {others.filter(r => r.d?.channel_name).map(r => <span key={r.f.id} className={clsx(chip, 'border-border text-muted')}>{r.f.letter}: {t('pp.ch.chip', { name: r.d!.channel_name! })}</span>)}
        {FIELD_METRICS.has(metricKey) && <span className={clsx(chip, 'border-border text-muted')}>{fieldType === 'free' ? t('pp.page.freeField') : t('pp.page.diffuse')}</span>}
        <span className={clsx(chip, 'border-border text-muted')}>{sectionText}</span>
        {others.filter(r => r.f.section && sectionOf(r.f) !== sectionText).map(r => <span key={r.f.id} className={clsx(chip, 'border-border text-muted')}>{r.f.letter}: {sectionOf(r.f)}</span>)}
        {isBark && <BarkBadge isHMS={isHMS} />}
      </div>
    </div>
  )
}
