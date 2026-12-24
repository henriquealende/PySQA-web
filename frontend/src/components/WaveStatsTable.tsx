import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { WaveStats } from '../types'
import { useT, currentLocale } from '../i18n'
import { fmt } from './MetricStats'
import InfoTip from './ui/InfoTip'
import { isPhone } from '../utils/phone'

interface Row { name: string; color: string; stats: WaveStats }

/**
 * Mean, standard deviation, minimum and maximum of the waveform and, when the file is calibrated,
 * LZeq, LAeq, LZmax, LAmax and Lpeak. One row per file (and per channel of a stereo file).
 */
export default function WaveStatsTable({ rows, calibrated, section }: { rows: Row[]; calibrated: boolean; section?: [number, number] | null }) {
  const t = useT()
  const locale = currentLocale()
  const [open, setOpen] = useState(() => !isPhone())
  if (rows.length === 0) return null

  const th = 'px-2 py-1 text-right font-medium text-muted whitespace-nowrap'
  const td = 'px-2 py-1 text-right tabular-nums whitespace-nowrap'
  const lv = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
  const named = rows.length > 1
  return (
    <div className="px-2 shrink-0">
      <div className="flex items-center gap-1.5">
        <button onClick={() => setOpen(o => !o)} aria-expanded={open}
          className="flex items-center gap-1 text-[11px] text-muted hover:text-fg transition-colors">
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          {t('plot.wstats.title')}
          {/* what the numbers cover, in sight (#282): the section, as the spectrum beside it, or the whole file */}
          <span className="text-muted" data-testid="wstats-span">
            {' · '}{section ? t('plot.wstats.section', { a: section[0].toFixed(2), b: section[1].toFixed(2) }) : t('plot.wstats.whole')}
          </span>
        </button>
        {/* What the columns are: on demand (issue #84) */}
        <InfoTip label={t('plot.wstats.title')} testId="wstats-help">
          {t('plot.wstats.note', { unit: calibrated ? t('plot.wstats.unitPa') : t('plot.wstats.unitFs') })}
          {!calibrated && ` ${t('plot.wstats.noCal')}`}
        </InfoTip>
      </div>
      {open && (
        <div className="overflow-x-auto mt-1">
          <table className="text-[11px] border-collapse">
            <thead>
              <tr className="border-b border-border">
                <th className="px-2 py-1 text-left font-medium text-muted">{named ? t('plot.stats.file') : ''}</th>
                <th className={th}>{t('plot.stats.mean')}</th>
                <th className={th}>{t('plot.stats.std')}</th>
                <th className={th}>{t('plot.stats.min')}</th>
                <th className={th}>{t('plot.stats.max')}</th>
                {calibrated && <>
                  <th className={th}>LZeq</th>
                  <th className={th}>LAeq</th>
                  <th className={th} title={t('plot.wstats.lzmaxTitle')}>LZmax</th>
                  <th className={th} title={t('plot.wstats.lamaxTitle')}>LAmax</th>
                  <th className={th} title={t('plot.wstats.lpeakTitle')}>Lpeak</th>
                </>}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.name}>
                  <td className="px-2 py-1 text-left max-w-[10rem] truncate" style={{ color: r.color }} title={r.name}>{r.name}</td>
                  <td className={td}>{fmt(r.stats.mean, locale)}</td>
                  <td className={td}>{fmt(r.stats.std, locale)}</td>
                  <td className={td}>{fmt(r.stats.min, locale)}</td>
                  <td className={td}>{fmt(r.stats.max, locale)}</td>
                  {calibrated && <>
                    <td className={td}>{lv(r.stats.levels?.lzeq)}</td>
                    <td className={td}>{lv(r.stats.levels?.laeq)}</td>
                    <td className={td}>{lv(r.stats.levels?.lzmax)}</td>
                    <td className={td}>{lv(r.stats.levels?.lamax)}</td>
                    <td className={td}>{lv(r.stats.levels?.lpeak)}</td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
