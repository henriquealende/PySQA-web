import { AlertTriangle, Clock } from 'lucide-react'
import { useStore } from '../store/useStore'
import { useLimits } from '../api/limitsApi'
import { useT } from '../i18n'
import { estimateSeconds } from '../utils/fits'
import { misfits, workSeconds } from '../hooks/useFits'
import { whyText } from './FitNotice'

const fmt = (x: number) => String(Math.round(x * 10) / 10)

/**
 * Under the metric selector: how much of the selected file the chosen metric accepts on this server, or how long it is expected to take.
 * Silent when the metric fits and is quick, and when the limits are off (a local run).
 */
export default function FitHint() {
  const t = useT()
  const table = useLimits()
  const { files, selectedId, metricKey, precision, sections } = useStore()
  const file = files.find(f => f.audio_id === selectedId)
  if (!table || !file || metricKey === 'none') return null
  const section = sections[file.audio_id] ?? null
  const bad = misfits(table, metricKey, precision, [{ file, section }])
  if (bad.length) {
    const i = bad[0]
    return (
      <p className="flex items-start gap-1.5 text-[11px] leading-snug text-amber-300" data-testid="fit-hint">
        <AlertTriangle size={12} className="shrink-0 mt-0.5" aria-hidden="true" />
        <span>{t('fits.hint1', { x: fmt(i.fitsS), y: fmt(i.workS), why: whyText(t, i.bound, table) })}</span>
      </p>
    )
  }
  const est = estimateSeconds(table, metricKey, workSeconds(file, section), file.sample_rate, precision)
  if (est && est.s >= 10) {
    return (
      <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted" data-testid="fit-estimate">
        <Clock size={12} className="shrink-0 mt-0.5" aria-hidden="true" />
        <span>{t(est.recorded ? 'fits.estimateRecorded' : 'fits.estimate', { s: Math.round(est.s) })}</span>
      </p>
    )
  }
  return null
}
