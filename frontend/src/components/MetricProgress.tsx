import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { fetchServerLoad } from '../api/audioApi'
import type { ServerLoad } from '../types'
import { useT } from '../i18n'
import Logo from './Logo'
import { metricLabel } from './MetricSelector'
import type { MetricKey } from '../types'
import { useBusyWhile } from '../store/useBusy'
import { useThemeColor } from '../hooks/useThemeColor'

const fmt = (s: number) => (s < 10 ? s.toFixed(1) : String(Math.round(s)))

/**
 * What a slow calculation is really doing, instead of a bar that only pretends to advance.
 *
 * The server says whether this request is running or how many calculations are ahead of it, how long
 * it has been going, and how long this kind of calculation usually takes there (from its earlier runs).
 * The bar shows time against that estimate, never more than 95% until the answer arrives.
 */
export default function MetricProgress({ label, metricKey, timingKey, job, duration, onCancel }: {
  label: string
  metricKey: string
  timingKey?: string       // which running average gives the estimate, when it is not the metric key (Tonality, Fast)
  job: string                       // the name this request was sent under
  duration: number                  // seconds of audio being calculated
  onCancel: (wasRunning: boolean) => void
}) {
  const t = useT()
  const [elapsed, setElapsed] = useState(0)
  const [load, setLoad] = useState<ServerLoad | null>(null)

  useEffect(() => {
    const t0 = Date.now()
    const id = window.setInterval(() => setElapsed((Date.now() - t0) / 1000), 250)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    let alive = true
    const poll = async () => { const l = await fetchServerLoad(); if (alive && l) setLoad(l) }
    void poll()
    const id = window.setInterval(poll, 1500)
    return () => { alive = false; window.clearInterval(id) }
  }, [])

  const heavy = load?.heavy
  const tracked = !!heavy?.tracked                               // a server with a compute queue (small hosts); a local one has none
  const queued = tracked ? heavy!.queue.indexOf(job) : -1
  const running = tracked && heavy!.running_job === job
  const waiting = queued >= 0
  const beside = tracked ? 0 : Math.max(0, (heavy?.side_by_side ?? 0) - 1)     // a local server runs the others at the same time
  const ahead = waiting ? queued + (heavy!.running_job ? 1 : 0) : 0

  const rate = load?.timing_s_per_audio_s?.[timingKey ?? metricKey]
  const eta = rate && duration > 0 ? rate * duration : null
  const worked = running ? (heavy!.running_for_s ?? 0) : elapsed       // time spent calculating, not waiting
  const pct = eta ? Math.min(95, (worked / eta) * 100) : 0
  const slow = !!eta && worked > eta * 1.3
  useBusyWhile(true, t('plot.progress.calculating', { label }), { blocking: false })   // the header cube works too (#103)

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-10 h-full" data-testid="metric-progress">
      <Logo state="working" intro={false} className="h-14 w-14" />
      <div className="flex items-center gap-2 text-xs text-muted">
        <span>
          {waiting
            ? t(ahead > 1 ? 'plot.progress.waitMany' : 'plot.progress.waitOne', { n: ahead })
            : t('plot.progress.calculating', { label })}
        </span>
      </div>

      {!waiting && (
        <div className="w-full max-w-xs h-1.5 bg-panel rounded-full overflow-hidden border border-border"
          role="progressbar" aria-label={t('plot.progress.calculating', { label })} aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={eta ? Math.round(pct) : undefined}>
          {eta
            ? <div className="h-full rounded-full transition-all duration-300 ease-out"
                style={{ width: `${pct.toFixed(1)}%`, background: 'linear-gradient(90deg, rgb(var(--c-teal)), rgb(var(--c-teal) / 0.7))' }} />
            : <div className="h-full w-1/3 rounded-full bg-teal/70 animate-pulse" />}
        </div>
      )}

      <span className="text-[11px] text-muted/70 tabular-nums text-center">
        {waiting
          ? t('plot.progress.startsSoon')
          : eta
            ? (slow ? t('plot.progress.slow', { worked: fmt(worked), eta: fmt(eta) })
                    : t('plot.progress.normal', { worked: fmt(worked), eta: fmt(eta) }))
            : t('plot.progress.noEstimate', { worked: fmt(worked) })}
      </span>
      {beside > 0 && <span className="text-[11px] text-amber-300 text-center" data-testid="progress-beside">{t(beside > 1 ? 'plot.progress.besideMany' : 'plot.progress.besideOne', { n: beside })}</span>}

      <button
        onClick={() => onCancel(running)}
        className="px-3 py-1 text-xs text-muted hover:text-fg border border-border rounded transition-colors">
        {t('plot.progress.cancel')}
      </button>
    </div>
  )
}

export interface FileProgress {
  id: string
  letter: string
  name: string
  color: string
  job: string | undefined          // the name the request was sent under (undefined: not sent yet, it waits its turn in the browser)
  duration: number                 // seconds of audio of this file
  status: 'loading' | 'done' | 'error'
}

/**
 * Progress of the metric of several files, one row each, in the style of MetricProgress: whether the file is calculating (with the bar against the
 * usual time) or how many calculations are ahead of it. The server runs one at a time, and the browser keeps two requests on their way (the one
 * being calculated and the next one in the queue), so every file shows its real turn. `compact` is the strip above the charts once A is ready:
 * only the files still to come are listed.
 */
export function MetricMultiProgress({ rows, metricKey, timingKey, compact, onCancel }: {
  rows: FileProgress[]
  metricKey: string
  timingKey?: string
  compact?: boolean
  onCancel: (wasRunning: boolean) => void
}) {
  const tc = useThemeColor()
  const t = useT()
  const [load, setLoad] = useState<ServerLoad | null>(null)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const t0 = Date.now()
    const id = window.setInterval(() => setElapsed((Date.now() - t0) / 1000), 500)
    return () => window.clearInterval(id)
  }, [])
  useEffect(() => {
    let alive = true
    const poll = async () => { const l = await fetchServerLoad(); if (alive && l) setLoad(l) }
    void poll()
    const id = window.setInterval(poll, 1500)
    return () => { alive = false; window.clearInterval(id) }
  }, [])

  const heavy = load?.heavy
  const tracked = !!heavy?.tracked
  const rate = load?.timing_s_per_audio_s?.[timingKey ?? metricKey]
  const shown = compact ? rows.filter(r => r.status !== 'done') : rows
  useBusyWhile(shown.length > 0, t('plot.progress.calculatingFiles', { label: metricLabel(metricKey as MetricKey) }), { blocking: false })
  if (!shown.length) return null
  const runningNow = tracked && rows.some(r => r.job && heavy!.running_job === r.job)

  const line = (r: FileProgress) => {
    if (r.status === 'done') return { text: t('plot.progress.fileDone'), pct: 100, running: false }
    if (r.status === 'error') return { text: t('plot.progress.fileError'), pct: 0, running: false }
    const queued = tracked && r.job ? heavy!.queue.indexOf(r.job) : -1
    const running = tracked && !!r.job && heavy!.running_job === r.job
    const eta = rate && r.duration > 0 ? rate * r.duration : null
    if (queued >= 0) {
      const ahead = queued + (heavy!.running_job ? 1 : 0)
      return { text: t(ahead > 1 ? 'plot.progress.waitMany' : 'plot.progress.waitOne', { n: ahead }), pct: 0, running: false }
    }
    if (tracked && !running) return { text: t('plot.progress.waitTurn'), pct: 0, running: false }
    const worked = running ? (heavy!.running_for_s ?? 0) : elapsed
    return {
      text: eta ? t('plot.progress.normal', { worked: fmt(worked), eta: fmt(eta) }) : t('plot.progress.noEstimate', { worked: fmt(worked) }),
      pct: eta ? Math.min(95, (worked / eta) * 100) : 0, running: true,
    }
  }

  return (
    <div className={compact ? 'mx-2 shrink-0 rounded-lg border border-border bg-panel/50 px-3 py-2' : 'flex flex-1 flex-col items-center justify-center gap-3 px-6 h-full'} data-testid="metric-multi-progress">
      {!compact && <Logo state="working" intro={false} className="h-14 w-14" />}
      <div className={compact ? 'w-full' : 'w-full max-w-md'}>
        <div className="mb-1.5 flex items-center gap-2 text-xs text-muted">
          {compact && <Loader2 size={14} className="animate-spin text-teal shrink-0" aria-hidden="true" />}
          <span className="flex-1">{t('plot.progress.calculatingFiles', { label: metricLabel(metricKey as MetricKey) })}</span>
          <button onClick={() => onCancel(runningNow)}
            className="px-2 py-0.5 text-[11px] text-muted hover:text-fg border border-border rounded transition-colors">{t('plot.progress.cancel')}</button>
        </div>
        <ul className="space-y-1.5">
          {shown.map(r => {
            const l = line(r)
            return (
              <li key={r.id} className="text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tc(r.color) }} aria-hidden="true" />
                  <span className="font-semibold" style={{ color: tc(r.color) }}>{r.letter}</span>
                  <span className="min-w-0 flex-1 truncate text-fg" title={r.name}>{r.name}</span>
                  <span className="shrink-0 tabular-nums text-muted">{l.text}</span>
                </div>
                {(l.running || r.status === 'done') && (
                  <div className="mt-0.5 h-1 overflow-hidden rounded-full border border-border bg-panel" role="progressbar" aria-label={r.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(l.pct)}>
                    <div className="h-full rounded-full transition-all duration-300" style={{ width: `${l.pct}%`, background: tc(r.color) }} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
