import { AlertTriangle, Scissors } from 'lucide-react'
import { useT } from '../i18n'
import type { LimitsTable } from '../utils/fits'
import { firstThatFits, selectFirstThatFits, type FitItem } from '../hooks/useFits'

const fmt = (x: number) => String(Math.round(x * 10) / 10)

/** Why this server stops there: the time one calculation may take, or the memory that is free now. */
export function whyText(t: ReturnType<typeof useT>, bound: 'time' | 'memory' | null, table: LimitsTable): string {
  return bound === 'time'
    ? t('fits.whyTime', { s: table.max_compute_s ?? 0 })
    : t('fits.whyMemory', { mb: table.free_mb ?? 0 })
}

/**
 * Said before the calculation starts: this metric accepts only about X s of this file here, and the file (or section) is longer. Offers the first X s as a section
 * (the Section bar does the rest) or to try anyway, because the estimate is a cautious one and the memory free on the server changes.
 */
export default function FitNotice({ metricLabel, items, table, onForce }: {
  metricLabel: string; items: FitItem[]; table: LimitsTable; onForce: () => void
}) {
  const t = useT()
  const first = items[0]
  const canSelect = items.some(i => firstThatFits(i) !== undefined)
  const x = first.fitsS
  return (
    <div className="flex h-full items-center justify-center p-4" data-testid="fit-notice">
      <div className="max-w-xl rounded-lg border border-amber-400/40 bg-amber-400/10 px-5 py-4 text-sm text-amber-100 flex flex-col gap-3" role="status">
        <p className="flex items-start gap-2 font-semibold text-amber-300">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
          <span>{t('fits.title', { metric: metricLabel, x: fmt(x) })}</span>
        </p>
        <p className="text-[13px] leading-relaxed text-amber-100/90">
          {items.length === 1
            ? t('fits.body', { name: first.name, y: fmt(first.workS), why: whyText(t, first.bound, table) })
            : t('fits.bodyMany', { why: whyText(t, first.bound, table) })}
        </p>
        {items.length > 1 && (
          <ul className="text-[13px] space-y-0.5">
            {items.map(i => <li key={i.id}>{i.letter ? `${i.letter} · ` : ''}{i.name}: {t('fits.itemLine', { y: fmt(i.workS), x: fmt(i.fitsS) })}</li>)}
          </ul>
        )}
        <p className="text-[12px] text-amber-100/70">{t(canSelect ? 'fits.hint' : 'fits.hintNone')}</p>
        <div className="flex flex-wrap gap-2">
          {canSelect && (
            <button onClick={() => selectFirstThatFits(items)} className="btn btn-primary btn-sm" title={t('fits.selectFirstTip')}>
              <Scissors size={13} aria-hidden="true" /> {items.length === 1 ? t('fits.selectFirst', { x: fmt(Math.floor(first.fitsS * 0.95 * 10) / 10) }) : t('fits.selectFirstMany')}
            </button>
          )}
          <button onClick={onForce} className="btn btn-secondary btn-sm" title={t('fits.tryAnywayTip')}>{t('fits.tryAnyway')}</button>
        </div>
      </div>
    </div>
  )
}
