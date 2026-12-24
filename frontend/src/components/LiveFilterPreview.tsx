import { useEffect, useState } from 'react'
import { Pause, Play, Square } from 'lucide-react'
import clsx from 'clsx'
import { useLiveFilter } from '../hooks/useLiveFilter'
import { fetchFilterSos } from '../api/processingApi'
import { useT } from '../i18n'
import { messageOf } from '../api/errors'

/**
 * Plays the file in a loop through the filter being set in the Process tab, and follows every change of the values,
 * so the filter can be tuned by ear before it is applied.
 */
export default function LiveFilterPreview({ sessionId, audioId, sampleRate, filterType, cutoff, method, fundamental, qFactor, onDesign, valid = true }: {
  sessionId: string; audioId: string; sampleRate: number
  filterType: string; cutoff?: number | [number, number]; method: string; fundamental?: number; qFactor: number
  valid?: boolean      // false: the values cannot make a filter (said beside the field), so the server is not asked
  onDesign?: (r: { sos: number[][]; passes: number } | null) => void      // the filter as designed, or null while the values are not valid
}) {
  const t = useT()
  const { playing, bypass, error, toggle, stop, setBypass, setFilter } = useLiveFilter(`/api/audio/${sessionId}/${audioId}/stream`, sampleRate)
  const [problem, setProblem] = useState('')

  // Ask the server for the sections of the filter 250 ms after the last change
  const key = JSON.stringify([filterType, cutoff, method, fundamental, qFactor])
  useEffect(() => {
    if (!valid) { onDesign?.(null); setProblem(''); return }
    const ctrl = new AbortController()
    const id = window.setTimeout(async () => {
      try {
        const r = await fetchFilterSos(sessionId, audioId, { filterType, cutoff, method, fundamental, qFactor }, ctrl.signal)
        setFilter(r.sos, r.passes)
        onDesign?.(r)
        setProblem('')
      } catch (e: any) {
        if (e?.name !== 'AbortError') onDesign?.(null)
        if (e?.name !== 'AbortError') setProblem(e ? messageOf(e) : t('pp.proc.live.failed'))
      }
    }, 250)
    return () => { window.clearTimeout(id); ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, key, valid])

  return (
    <div className="border border-border rounded-lg p-3 bg-dark/40 space-y-2" role="group" aria-label={t('pp.proc.live.title')}>
      <p className="text-[11px] text-muted uppercase tracking-wider">{t('pp.proc.live.title')}</p>
      <div className="flex items-center gap-2 flex-wrap">
        <button title={playing ? t('pp.proc.live.pause') : t('pp.proc.live.play')} onClick={toggle} aria-label={playing ? t('pp.proc.live.pause') : t('pp.proc.live.play')}
          className="icon-btn icon-btn-primary">
          {playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
        </button>
        <button title={t('pp.proc.live.stop')} onClick={stop} aria-label={t('pp.proc.live.stop')}
          className="icon-btn icon-btn-ghost">
          <Square size={14} />
        </button>
        <div className="seg" role="group" aria-label={t('pp.proc.live.version')}>
          <button onClick={() => setBypass(false)} aria-pressed={!bypass}>{t('pp.proc.live.with')}</button>
          <button onClick={() => setBypass(true)} aria-pressed={bypass}>{t('pp.proc.live.without')}</button>
        </div>
      </div>
      {(problem || error) && <p className="text-[11px] text-amber-400">{problem || t('pp.proc.live.failed')}</p>}
      <p className="text-[11px] text-muted">{t('pp.proc.live.hint')}</p>
    </div>
  )
}
