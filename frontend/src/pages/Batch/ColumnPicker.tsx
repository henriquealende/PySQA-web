import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X, Pencil, Plus, Cloud } from 'lucide-react'
import clsx from 'clsx'
import type { MetricKey, BatchModel } from '../../types'
import { useLocale, useT } from '../../i18n'
import { describeModel } from '../../utils/batchModels'
import { ANNOYANCE_MODELS, ANNOYANCE_NEEDS, BATCH_METRICS } from './config'
import { BATCH_GROUPS, BATCH_PRESETS, extraFor, matches, presetActive } from './columnGroups'

interface Props {
  metrics: MetricKey[]
  annoyance: string[]
  models: BatchModel[]
  onMetrics: (m: MetricKey[]) => void
  onAnnoyance: (a: string[]) => void
  onPreset: (id: string) => void
  onToggleModel: (id: string) => void
  onEditModel: (id: string) => void
  onNewModel: () => void
  /** Open the models saved in the account; absent without an account. */
  onAccountModels?: () => void
  onClear: () => void
  onClose: () => void
}

const metricOf = (k: MetricKey) => BATCH_METRICS.find((m) => m.key === k)!
/** Which picker column each group goes in on a wide screen (the fourth column is Annoyance + My models). */
const LAYOUT: string[][] = [['loudness', 'sharpness'], ['modulation', 'level'], ['tonality', 'other']]

/** The panel opened by "+ Add column" in Batch: every metric by group, the annoyance models, the user's own models, a search and ready-made sets.
 *  On a phone it fills the screen. Esc, the close button or a click outside closes it. */
export default function ColumnPicker(p: Props) {
  const t = useT()
  const locale = useLocale()
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    search.current?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); p.onClose() } }
    const down = (e: MouseEvent) => {
      const target = e.target as Element
      if (box.current && !box.current.contains(target) && !target.closest('[data-picker-toggle]')) p.onClose()
    }
    document.addEventListener('keydown', key, true)
    document.addEventListener('mousedown', down)
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('mousedown', down) }
  }, [p.onClose])   // eslint-disable-line react-hooks/exhaustive-deps

  const short = (k: MetricKey) => metricOf(k)?.short ?? k
  const toggleMetric = (k: MetricKey) => p.onMetrics(p.metrics.includes(k) ? p.metrics.filter((x) => x !== k) : [...p.metrics, k])
  const toggleAnn = (k: string) => p.onAnnoyance(p.annoyance.includes(k) ? p.annoyance.filter((x) => x !== k) : [...p.annoyance, k])

  const groupTitle = (id: string) => t(BATCH_GROUPS.find((g) => g.id === id)!.titleKey)
  const metricHit = (k: MetricKey, gid: string) => { const m = metricOf(k); return matches(q, [m.label, m.short, m.unit, t('bp.hint.' + k), groupTitle(gid)]) }
  const annHit = (k: string) => matches(q, [t('bp.ann.' + k), t('bp.g.annoyance'), ANNOYANCE_MODELS.find((a) => a.key === k)?.label, t('pp.batch.ann' + k[0].toUpperCase() + k.slice(1))])
  const modelHit = (m: BatchModel) => matches(q, [m.name, m.unit, t('bp.g.models')])

  const groups = useMemo(() => new Map(BATCH_GROUPS.map((g) => [g.id, g.keys.filter((k) => metricHit(k, g.id))])), [q, t])   // eslint-disable-line react-hooks/exhaustive-deps
  const anns = ANNOYANCE_MODELS.filter((a) => annHit(a.key))
  const shownModels = p.models.filter(modelHit)
  const nothing = [...groups.values()].every((l) => !l.length) && !anns.length && !shownModels.length
  const nOn = p.models.filter((m) => m.on).length

  const Check = ({ on, amber }: { on: boolean; amber?: boolean }) => (
    <span aria-hidden="true" className={clsx('mt-0.5 w-3.5 h-3.5 rounded-[3px] border shrink-0 flex items-center justify-center text-[10px] leading-none text-dark font-bold',
      on ? (amber ? 'bg-amber-500 border-amber-500' : 'bg-teal border-teal') : 'border-field')}>{on ? '✓' : ''}</span>
  )

  const metricItem = (k: MetricKey) => {
    const m = metricOf(k); const on = p.metrics.includes(k)
    return (
      <button key={k} type="button" role="checkbox" aria-checked={on} onClick={() => toggleMetric(k)} data-testid={`pick-${k}`}
        className={clsx('w-full text-left flex gap-2 px-1.5 py-1 rounded hover:bg-fg/5', on && 'text-fg')}>
        <Check on={on} />
        <span className="min-w-0">
          <span className="block text-xs">{m.label}</span>
          <span className="block text-[11px] text-muted leading-snug">{[m.unit, t('bp.hint.' + k)].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    )
  }

  const group = (id: string) => {
    const list = groups.get(id) ?? []
    if (!list.length) return null
    return (
      <div key={id} className="mb-3">
        <h4 className="text-[11px] text-muted uppercase tracking-wider border-b border-border pb-1 mb-1">{groupTitle(id)}</h4>
        {list.map(metricItem)}
      </div>
    )
  }

  return (
    <div ref={box} role="dialog" aria-label={t('bp.title')} data-testid="column-picker"
      className="fixed inset-0 z-[60] flex flex-col bg-panel sm:absolute sm:z-40 sm:inset-auto sm:left-0 sm:right-0 sm:top-full sm:mt-2 sm:max-w-[1100px] sm:max-h-[min(72vh,640px)] sm:rounded-lg sm:border sm:border-field sm:shadow-2xl">
      <div className="flex items-center gap-2 p-3 border-b border-border">
        <div className="relative flex-1">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('bp.search')} aria-label={t('bp.search')}
            className="w-full bg-dark border border-border rounded pl-8 pr-2 py-1.5 text-xs text-fg placeholder:text-muted/70 focus:outline-none focus:border-teal" />
        </div>
        <button type="button" onClick={p.onClose} aria-label={t('bp.close')} title={t('bp.close')} className="p-1.5 text-muted hover:text-fg"><X size={16} /></button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5">
        <span className="text-[11px] text-muted mr-1">{t('bp.presets')}</span>
        {BATCH_PRESETS.map((s) => {
          const active = presetActive(p.metrics, p.annoyance, s.id)
          return (
            <button key={s.id} type="button" onClick={() => p.onPreset(s.id)} disabled={active} data-testid={`preset-${s.id}`}
              title={active ? t('bp.presetIn') : t('bp.presetAdd')}
              className={clsx('text-[11px] px-2.5 py-0.5 rounded-full border', active ? 'border-teal/50 text-teal/80 cursor-default' : 'border-border text-fg/90 hover:border-teal hover:text-teal')}>
              {active ? '✓ ' : '+ '}{t(s.titleKey)}
            </button>
          )
        })}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pt-3 pb-1 grid gap-x-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        {nothing && <p className="text-xs text-muted col-span-full py-6 text-center">{t('bp.none', { q })}</p>}
        {LAYOUT.map((ids, i) => <div key={i}>{ids.map(group)}</div>)}
        <div>
          {anns.length > 0 && (
            <div className="mb-3">
              <h4 className="text-[11px] text-amber-400 uppercase tracking-wider border-b border-border pb-1 mb-1">{t('bp.g.annoyance')}</h4>
              {anns.map((a) => {
                const on = p.annoyance.includes(a.key)
                const extra = extraFor(a.key, p.metrics)
                return (
                  <button key={a.key} type="button" role="checkbox" aria-checked={on} onClick={() => toggleAnn(a.key)} title={t(a.tipKey)} data-testid={`pick-ann-${a.key}`}
                    className={clsx('w-full text-left flex gap-2 px-1.5 py-1 rounded hover:bg-fg/5', on && 'text-fg')}>
                    <Check on={on} amber />
                    <span className="min-w-0">
                      <span className="block text-xs">{t('bp.ann.' + a.key)}</span>
                      <span className="block text-[11px] text-muted leading-snug">
                        {t('bp.uses', { list: (ANNOYANCE_NEEDS[a.key] ?? []).map(short).join(', ') })}
                        {on && extra.length > 0 && <span className="block text-amber-300">{t('bp.alsoComputed', { list: extra.map(short).join(', ') })}</span>}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {(shownModels.length > 0 || !q) && (
            <div className="mb-3">
              <h4 className="text-[11px] text-amber-400 uppercase tracking-wider border-b border-border pb-1 mb-1">{t('bp.g.models')}</h4>
              {shownModels.map((m) => (
                <div key={m.id} className="flex items-start gap-1">
                  <button type="button" role="checkbox" aria-checked={m.on} onClick={() => p.onToggleModel(m.id)}
                    className={clsx('flex-1 min-w-0 text-left flex gap-2 px-1.5 py-1 rounded hover:bg-fg/5', m.on && 'text-fg')}>
                    <Check on={m.on} amber />
                    <span className="min-w-0">
                      <span className="block text-xs truncate">{m.name || t('pp.batch.modelUnnamed')}</span>
                      <span className="block text-[11px] text-muted leading-snug break-words">{describeModel(m, short, locale)}</span>
                    </span>
                  </button>
                  <button type="button" onClick={() => p.onEditModel(m.id)} aria-label={t('pp.batch.modelEdit')} title={t('pp.batch.modelEdit')}
                    className="p-1.5 text-muted hover:text-fg"><Pencil size={12} /></button>
                </div>
              ))}
              {!q && (
                <button type="button" onClick={p.onNewModel} disabled={p.models.length >= 20}
                  className="flex items-center gap-1 px-1.5 py-1 text-xs text-teal hover:underline disabled:opacity-40"><Plus size={12} /> {t('pp.batch.modelNew')}</button>
              )}
              {!q && p.onAccountModels && (
                <button type="button" onClick={p.onAccountModels} data-testid="picker-account-models"
                  className="flex items-center gap-1 px-1.5 py-1 text-xs text-teal hover:underline"><Cloud size={12} aria-hidden="true" /> {t('acc.items.fromAccount')}</button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3 px-3 py-2.5 border-t border-border">
        <span className="text-[11px] text-muted flex-1" data-testid="picker-count">
          {t('bp.count', { m: p.metrics.length, a: p.annoyance.length + nOn })}
        </span>
        <button type="button" onClick={p.onClear} disabled={!p.metrics.length && !p.annoyance.length && !nOn} className="btn btn-secondary btn-sm">{t('bp.clear')}</button>
        <button type="button" onClick={p.onClose} className="btn btn-primary btn-sm">{t('bp.done')}</button>
      </div>
    </div>
  )
}
