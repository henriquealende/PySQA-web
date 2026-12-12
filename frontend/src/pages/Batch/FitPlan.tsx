import { AlertTriangle, Scissors } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../i18n'
import type { LimitsTable } from '../../utils/fits'
import { whyText } from '../../components/FitNotice'
import type { PlanFile } from './fitPlan'
import { shortenedSection } from './fitPlan'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'

const fmt = (x: number) => String(Math.round(x * 10) / 10)

/**
 * Before Compute: the files and metrics the server would refuse as they are (marked in a small table, with how long each metric accepts), and the option
 * to calculate those files on the first stretch that fits all their metrics. Not shown when everything fits or the limits are off.
 */
export default function FitPlan({ plan, metricKeys, labelOf, table, shorten, onShorten, disabled }: {
  plan: PlanFile[]; metricKeys: string[]; labelOf: (k: string) => string; table: LimitsTable
  shorten: boolean; onShorten: (v: boolean) => void; disabled: boolean
}) {
  const t = useT()
  const files = plan.filter(p => p.bad.length)
  if (!files.length) return null
  const cols = metricKeys.filter(k => files.some(p => p.bad.includes(k)))
  const why = whyText(t, files[0].cells[files[0].bad[0]].bound, table)
  const usable = files.filter(p => shortenedSection(p) !== undefined)
  return (
    <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-3 flex flex-col gap-2 text-[12px] text-amber-100 shrink-0" data-testid="fit-plan">
      <p className="flex items-start gap-2 font-semibold text-amber-300"><AlertTriangle size={14} className="shrink-0 mt-0.5" aria-hidden="true" /> {t('batch.fits.title', { n: files.length })}</p>
      <p className="text-amber-100/80">{t('batch.fits.intro', { why })}</p>
      <div className="overflow-x-auto">
        <table className="text-[11px] border-collapse">
          <thead>
            <tr className="text-amber-200/80">
              <th className="text-left font-semibold pr-4 pb-1">{t('pp.batch.colFile')}</th>
              <th className="text-right font-semibold pr-4 pb-1">{t('batch.fits.length')}</th>
              {cols.map(k => <th key={k} className="text-right font-semibold pr-4 pb-1 whitespace-nowrap">{labelOf(k)}</th>)}
            </tr>
          </thead>
          <tbody>
            {files.map(p => (
              <tr key={p.file.audio_id} className="border-t border-amber-400/20">
                <td className="pr-4 py-1 text-white">{p.file.name.replace(AUDIO_EXT_RE, '')}</td>
                <td className="pr-4 py-1 text-right tabular-nums">{fmt(p.workS)} s</td>
                {cols.map(k => {
                  const c = p.cells[k]
                  const bad = p.bad.includes(k)
                  return (
                    <td key={k} className={clsx('pr-4 py-1 text-right tabular-nums whitespace-nowrap', bad ? 'text-amber-300 font-semibold' : 'text-teal')}
                      title={bad ? t('batch.fits.cellTip', { x: fmt(c.fitsS ?? 0) }) : undefined}>
                      {bad ? <>⚠ {t('batch.fits.cell', { x: fmt(c.fitsS ?? 0) })}</> : <>✓</>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className={clsx('flex items-start gap-2 cursor-pointer', usable.length === 0 && 'opacity-50')}>
        <input type="checkbox" className="mt-0.5" checked={shorten && usable.length > 0} disabled={disabled || usable.length === 0} onChange={e => onShorten(e.target.checked)} />
        <span className="flex items-start gap-1.5"><Scissors size={12} className="shrink-0 mt-0.5 text-teal" aria-hidden="true" />
          <span>{t('batch.fits.shorten', { n: usable.length })} <span className="text-amber-100/70">{t('batch.fits.shortenNote')}</span></span></span>
      </label>
      {usable.length === 0 && <p className="text-amber-100/70">{t('batch.fits.none')}</p>}
    </div>
  )
}
