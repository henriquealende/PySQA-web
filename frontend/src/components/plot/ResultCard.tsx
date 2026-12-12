import { useState } from 'react'
import { Copy, Check, ChevronDown, ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import { useStore } from '../../store/useStore'
import { useT, currentLocale } from '../../i18n'
import { useMetricStandards } from '../../api/provenance'
import { metricLabel } from '../MetricSelector'
import { fmt, letter } from '../MetricStats'
import type { MetricResult, Section } from '../../types'
import { C_TEAL, C_BLUE } from './common'
import { BarkBadge, UncalibratedBadge } from './parts'

/** Metrics that take the free / diffuse field option (CLAUDE.md, "Field type"): the others ignore it, so the card does not show it. */
const FIELD_METRICS = new Set(['loudness_zwk', 'loudness_ecma', 'sharpness_din', 'sharpness_aures', 'sharpness_bismarck', 'sharpness_fastl',
  'roughness_ecma', 'fluctuation_ecma', 'tonality_ecma'])

interface Item { key: string; label: string; a?: number; b?: number; headline?: boolean }

/** One number from a result: the headline of the ISO 532-1 loudness is N5 or the stationary N (the method decides), the others the global value. */
function buildItems(metricKey: string, A: MetricResult, B: MetricResult | null, method: 'stationary' | 'timevarying', t: (k: string, p?: Record<string, string | number>) => string): Item[] {
  const L = letter(metricKey)
  const isZwk = metricKey === 'loudness_zwk'
  const exc = (d: MetricResult | null, p: '5' | '10' | '50') => d?.stats?.exceeded?.[p]
  const pair = (key: string, label: string, get: (d: MetricResult) => number | undefined, headline = false): Item =>
    ({ key, label, a: get(A), b: B ? get(B) : undefined, headline })
  const items: Item[] = []
  if (isZwk && A.stats) {
    const n5 = pair('n5', t('plot.metric.n5'), d => d.stats?.exceeded?.['5'])
    const nst = pair('nst', t('plot.metric.nStationary'), d => d.global)
    const useN5 = method === 'timevarying' && n5.a !== undefined
    items.push(useN5 ? { ...n5, headline: true } : { ...nst, headline: true })
    items.push(useN5 ? nst : n5)
    items.push(pair('max', t('plot.metric.nMax'), d => d.stats?.max))
    return items
  }
  items.push(pair('global', t('plot.card.global'), d => d.global, true))
  if (A.stats) {
    items.push(pair('mean', t('plot.stats.mean'), d => d.stats?.mean))
    for (const p of ['5', '10', '50'] as const) if (exc(A, p) !== undefined) items.push(pair('p' + p, `${L}${p}`, d => d.stats?.exceeded?.[p]))
    items.push(pair('max', t('plot.card.max'), d => d.stats?.max))
  }
  return items
}

const num = (v: number | undefined, locale: string) => (v === undefined || !Number.isFinite(v) ? '—' : fmt(v, locale))
const signed = (v: number, locale: string) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), locale)

/**
 * The result of a metric at the top of the metric view: the headline value large, the metric and the standard it implements, the
 * secondary values (N5, mean, maximum...), and what the number depends on (calibration, field type, section). When a file is
 * being compared, both values sit side by side with the difference A - B (absolute and relative to B).
 */
export default function ResultCard({ metricKey, data, dataCmp, name, compareName, audioId, compareId, section, isBark, isHMS }: {
  metricKey: string; data: MetricResult; dataCmp: MetricResult | null; name: string; compareName: string
  audioId: string; compareId: string | null; section: Section | null; isBark: boolean; isHMS: boolean
}) {
  const t = useT()
  const locale = currentLocale()
  const standards = useMetricStandards()
  const { calibrations, fsVoltages, fieldType, loudnessMethod, setLoudnessMethod, resultCardOpen, setResultCardOpen } = useStore()
  // Open on a desktop, folded to one line on a phone (the card is ~400 px tall there and pushes the chart below the fold) until the user chooses
  const open = resultCardOpen ?? window.matchMedia('(min-width: 640px)').matches
  const [copied, setCopied] = useState(false)
  const isZwk = metricKey === 'loudness_zwk'
  const cmp = compareId && dataCmp ? dataCmp : null
  const items = buildItems(metricKey, data, cmp, loudnessMethod, t)
  const head = items.find(i => i.headline) ?? items[0]
  const rest = items.filter(i => i !== head)
  const unit = data.unit ?? ''
  const standard = standards[metricKey]

  const calText = (id: string) => {
    const s = calibrations[id]
    if (s == null) return null
    const fs = fsVoltages[id] ?? 1
    const short = (v: number) => Number(v.toPrecision(4)).toLocaleString(locale)
    return fs === 1 ? t('plot.card.calibrated', { s: short(s) }) : t('plot.card.calibratedFs', { s: short(s), v: short(fs) })
  }
  const calA = data.calibrated === false ? null : calText(audioId)
  const calB = cmp ? (cmp.calibrated === false ? null : calText(compareId!)) : null
  const uncal = data.calibrated === false || cmp?.calibrated === false
  const sectionText = section ? t('plot.card.section', { a: fmt(section[0], locale), b: fmt(section[1], locale) }) : t('plot.card.sectionWhole')

  const diff = (i: Item) => (i.a !== undefined && i.b !== undefined ? i.a - i.b : undefined)
  const pct = (i: Item) => (i.a !== undefined && i.b ? ((i.a - i.b) / Math.abs(i.b)) * 100 : undefined)

  const copy = async () => {
    const raw = (v: number | undefined) => (v === undefined ? '' : String(Number(v.toPrecision(7))))
    const cols = ['file', 'metric', 'unit', ...items.map(i => i.label), 'calibration', 'field', 'section']
    const common = [FIELD_METRICS.has(metricKey) ? fieldType : '', sectionText]
    const rows = [[name, metricLabel(metricKey as any), unit, ...items.map(i => raw(i.a)), calA ?? t('plot.card.uncalibrated'), ...common]]
    if (cmp) {
      rows.push([compareName, metricLabel(metricKey as any), unit, ...items.map(i => raw(i.b)), calB ?? t('plot.card.uncalibrated'), ...common])
      rows.push(['A − B', '', unit, ...items.map(i => (i.a !== undefined && i.b !== undefined ? raw(i.a - i.b) : '')), '', '', ''])
      rows.push(['(A − B) / B, %', '', '%', ...items.map(i => (i.a !== undefined && i.b ? raw(((i.a - i.b) / Math.abs(i.b)) * 100) : '')), '', '', ''])
    }
    try {
      await navigator.clipboard.writeText([cols, ...rows].map(r => r.join('\t')).join('\n'))
      setCopied(true); setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: nothing to do */ }
  }

  const chip = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border'

  if (!open) {
    const d0 = head ? diff(head) : undefined, p0 = head ? pct(head) : undefined
    return (
      <button onClick={() => setResultCardOpen(true)} aria-expanded={false} title={t('plot.card.expand')} data-testid="result-card-folded"
        className="mx-2 shrink-0 flex items-center gap-2 rounded-lg border border-border bg-panel/50 px-2.5 py-2 text-left">
        <ChevronRight size={14} className="shrink-0 text-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-[12px] tabular-nums">
          <span className="font-semibold text-white">{metricLabel(metricKey as any)}</span>
          <span className="text-muted">{head ? ` · ${head.label} ` : ''}</span>
          <span className="font-semibold" style={{ color: C_TEAL }} data-testid="result-value">{num(head?.a, locale)}</span>
          {cmp && <><span className="text-muted"> / </span><span className="font-semibold" style={{ color: C_BLUE }}>{num(head?.b, locale)}</span></>}
          <span className="text-muted"> {unit}</span>
          {cmp && d0 !== undefined && <span className="text-white"> · Δ {signed(d0, locale)}{p0 !== undefined ? ` (${signed(p0, locale)}%)` : ''}</span>}
        </span>
      </button>
    )
  }

  return (
    <div className="mx-2 shrink-0 rounded-lg border border-border bg-panel/50 px-3 py-2" data-testid="result-card">
      <div className="flex items-start gap-2">
        <button onClick={() => setResultCardOpen(false)} aria-expanded={true} title={t('plot.card.fold')} aria-label={t('plot.card.fold')}
          className="shrink-0 mt-0.5 -ml-1 p-0.5 rounded text-muted hover:text-white">
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-white leading-tight">{metricLabel(metricKey as any)}</h2>
          {standard && <p className="text-[11px] leading-snug text-muted line-clamp-1 sm:line-clamp-none" title={standard} data-testid="result-standard">{standard}</p>}
        </div>
        <button onClick={copy} title={t('plot.card.copyTitle')} aria-label={t('plot.card.copyTitle')}
          className="shrink-0 flex items-center gap-1 text-[11px] text-muted hover:text-white border border-border rounded px-1.5 py-0.5 transition-colors">
          {copied ? <Check size={11} /> : <Copy size={11} />}{copied ? t('plot.stats.copied') : t('plot.stats.copy')}
        </button>
      </div>

      {head && !cmp && (
        <div className="mt-1.5 flex flex-wrap items-end gap-x-4 gap-y-1">
          <div>
            <span className="text-[11px] text-muted mr-1.5">{head.label}</span>
            <span className="text-2xl sm:text-3xl font-semibold tabular-nums text-teal leading-none" data-testid="result-value">{num(head.a, locale)}</span>
            <span className="ml-1.5 text-sm text-muted">{unit}</span>
          </div>
          {rest.length > 0 && (
            <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted pb-0.5" data-testid="result-secondary">
              {rest.map(i => (
                <div key={i.key} className="flex gap-1"><dt>{i.label}</dt><dd className="tabular-nums text-slate-200">{num(i.a, locale)}</dd></div>
              ))}
            </dl>
          )}
        </div>
      )}

      {head && cmp && (
        <div className="mt-1.5 overflow-x-auto">
          <table className="text-[10px] sm:text-[11px] border-collapse w-full" data-testid="result-compare">
            <thead>
              <tr className="text-muted">
                <th className="py-0.5 pr-3 text-left font-medium" />
                <th className="py-0.5 px-1.5 sm:px-2 text-right font-medium" style={{ color: C_TEAL }} title={name}><div className="ml-auto max-w-[4.5rem] sm:max-w-[9rem] truncate">A · {name}</div></th>
                <th className="py-0.5 px-1.5 sm:px-2 text-right font-medium" style={{ color: C_BLUE }} title={compareName}><div className="ml-auto max-w-[4.5rem] sm:max-w-[9rem] truncate">B · {compareName}</div></th>
                <th className="py-0.5 px-1.5 sm:px-2 text-right font-medium whitespace-nowrap" title={t('plot.card.diffTip')}>Δ<span className="hidden sm:inline"> (A − B)</span></th>
                <th className="py-0.5 pl-1.5 sm:pl-2 text-right font-medium whitespace-nowrap" title={t('plot.card.diffTip')}>Δ %</th>
              </tr>
            </thead>
            <tbody>
              {[head, ...rest].map(i => {
                const big = i === head
                const d = diff(i), p = pct(i)
                return (
                  <tr key={i.key} className={clsx(big ? 'border-t border-border' : '')}>
                    <td className="py-0.5 pr-3 text-muted whitespace-nowrap">{i.label}{big && <span className="ml-1 text-[10px]">({unit})</span>}</td>
                    <td className={clsx('py-0.5 px-1.5 sm:px-2 text-right tabular-nums whitespace-nowrap', big ? 'text-lg sm:text-2xl font-semibold text-teal' : 'text-slate-200')} data-testid={big ? 'result-value' : undefined}>{num(i.a, locale)}</td>
                    <td className={clsx('py-0.5 px-1.5 sm:px-2 text-right tabular-nums whitespace-nowrap', big ? 'text-lg sm:text-2xl font-semibold text-blue-400' : 'text-slate-200')}>{num(i.b, locale)}</td>
                    <td className={clsx('py-0.5 px-1.5 sm:px-2 text-right tabular-nums whitespace-nowrap', big ? 'text-xs sm:text-sm font-semibold text-white' : 'text-slate-200')}>{d === undefined ? '—' : signed(d, locale)}</td>
                    <td className={clsx('py-0.5 pl-1.5 sm:pl-2 text-right tabular-nums whitespace-nowrap', big ? 'text-xs sm:text-sm font-semibold text-white' : 'text-slate-200')}>{p === undefined ? '—' : `${signed(p, locale)}%`}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {isZwk && data.stats && (
          <div className="seg" role="group" aria-label={t('plot.metric.method')} title={t('plot.metric.methodTip')}>
            <button onClick={() => setLoudnessMethod('stationary')} aria-pressed={loudnessMethod === 'stationary'}>{t('plot.metric.methodStationary')}</button>
            <button onClick={() => setLoudnessMethod('timevarying')} aria-pressed={loudnessMethod === 'timevarying'}>{t('plot.metric.methodTimeVarying')}</button>
          </div>
        )}
        {uncal && <UncalibratedBadge />}
        {!uncal && calA && <span className={clsx(chip, 'border-teal/40 bg-teal/10 text-teal')} data-testid="cal-chip">{calA}</span>}
        {!uncal && calB && calB !== calA && <span className={clsx(chip, 'border-blue-500/40 bg-blue-500/10 text-blue-300')}>B: {calB}</span>}
        {FIELD_METRICS.has(metricKey) && <span className={clsx(chip, 'border-border text-muted')}>{fieldType === 'free' ? t('pp.page.freeField') : t('pp.page.diffuse')}</span>}
        <span className={clsx(chip, 'border-border text-muted')}>{sectionText}</span>
        {isBark && <BarkBadge isHMS={isHMS} />}
      </div>
    </div>
  )
}
