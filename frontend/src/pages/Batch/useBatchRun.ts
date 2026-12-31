import { useEffect, useRef, useState } from 'react'
import { useStore } from '../../store/useStore'
import { checkBatchAccess, fetchMetric, fetchServerLoad, isAbort, SessionExpiredError } from '../../api/audioApi'
import { askForAccount } from '../../api/accountGate'
import { useAccount } from '../../store/useAccount'
import { newClientId } from '../../api/http'
import { toast } from '../../store/useToast'
import { logEvent } from '../../store/useEventLog'
import { useT } from '../../i18n'
import type { AudioFile, BatchRow, BatchSkip, MetricKey, Section } from '../../types'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'
import { channelName } from '../../utils/channels'
import { metricChannel } from '../../utils/channelState'
import { AccountRequiredError, messageOf } from '../../api/errors'

export interface BatchProgressState { step: number; total: number; label: string; startedAt: number; etaTotal: number | null }

/**
 * Runs the batch: one calculation per file and metric, so the bar moves for real and Cancel stops at the next boundary.
 * Results are shared with the single-file views through the same cache on the server. The finished rows go to the store, so they survive
 * a visit to another page. `sectionOf` is the part of each file to use (null: the whole file).
 */
export function useBatchRun() {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<BatchProgressState>({ step: 0, total: 0, label: '', startedAt: 0, etaTotal: null })
  const [, tick] = useState(0)
  const ctrlRef = useRef<AbortController | null>(null)
  const asking = useRef(false)

  useEffect(() => {
    if (!busy) return
    const id = window.setInterval(() => tick(n => n + 1), 500)
    return () => window.clearInterval(id)
  }, [busy])
  useEffect(() => () => ctrlRef.current?.abort(), [])        // leaving the page stops what is still on its way

  const cancel = () => ctrlRef.current?.abort()

  /** `shorten` is only kept to go on with the same choice after a sign-in (#403). */
  const run = async (opts: {
    files: AudioFile[]; metrics: MetricKey[]; sectionOf: (f: AudioFile) => Section | null; keyLabel: (k: string) => string; shorten?: boolean
  }) => {
    const { files, metrics, sectionOf, keyLabel } = opts
    if (!metrics.length || !files.length || asking.current) return
    const ask = () => void askForAccount('batch', { resume: { do: 'run', shorten: opts.shorten } })
    // asked once, before anything is calculated or the table on screen is replaced (#403)
    if (useAccount.getState().status !== 'off') {
      asking.current = true
      try { await checkBatchAccess(useStore.getState().sessionId, files.map(f => f.audio_id)) } catch (e) {
        if (e instanceof AccountRequiredError) { ask(); return }
        if (e instanceof SessionExpiredError) { setError(t('pp.batch.sessionLost')); return }
        // no answer: the calculations say what is wrong
      } finally { asking.current = false }
    }
    const { sessionId, fieldType, precision, calibrations, setBatchResult } = useStore.getState()
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setBusy(true); setError(''); setBatchResult(null)
    const total = files.length * metrics.length
    setProgress({ step: 0, total, label: t('pp.batch.starting'), startedAt: Date.now(), etaTotal: null })
    const load = await fetchServerLoad()
    if (load?.timing_s_per_audio_s) {
      let eta = 0, known = true
      for (const f of files) for (const m of metrics) {
        const rate = load.timing_s_per_audio_s[m === 'tonality_ecma' && precision === 'fast' ? 'tonality_ecma_fast' : m]
        if (rate == null) { known = false; continue }
        const sec = sectionOf(f)
        eta += rate * (sec ? sec[1] - sec[0] : f.duration_s)
      }
      if (known && eta > 0) setProgress(p => ({ ...p, etaTotal: eta }))
    }
    const out: BatchRow[] = []
    const skip: BatchSkip[] = []
    const startedAt = Date.now()
    // The Batch in the event log (issue #82): one summary line; each calculation that was not done is already there (fetchMetric and errorText log it)
    const logBatch = (skipped: BatchSkip[], nFiles: number, nMetrics: number, since: number) => {
      logEvent('calc', t('log.batchDone', { files: nFiles, metrics: nMetrics, s: ((Date.now() - since) / 1000).toFixed(1), skipped: skipped.length }))
    }
    let step = 0
    try {
      for (const f of files) {
        const sec = sectionOf(f)
        // Calibration at the time of the calculation (mV/Pa); without it full scale was taken as 1 Pa
        const row: BatchRow = { audio_id: f.audio_id, name: f.name, section: sec, calSens: calibrations[f.audio_id] ?? null, uncalibrated: !calibrations[f.audio_id],
          ...(f.channels > 1 ? { channelIndex: metricChannel(f.audio_id), channel: channelName(metricChannel(f.audio_id), f.channels) } : {}) }
        for (const m of metrics) {
          if (ctrl.signal.aborted) throw new DOMException('cancelled', 'AbortError')
          setProgress(p => ({ ...p, label: `${f.name.replace(AUDIO_EXT_RE, '')} · ${keyLabel(m)}` }))
          try {
            const res = await fetchMetric(sessionId, f.audio_id, m, fieldType, sec, { signal: ctrl.signal, job: newClientId(), precision, batch: true })
            row[m] = res.global ?? null
            // the server answered with a reason instead of a value (a file shorter than the metric needs, a sample rate it cannot use...)
            if (res.global == null && res.error) skip.push({ audio_id: f.audio_id, name: f.name, metric: m, reason: res.error, failed: true })
            // every statistic is kept, so the column can be switched afterwards without computing again
            row.raw = { ...row.raw, [m]: { global: res.global ?? null, n5: res.stats?.exceeded?.['5'] ?? null, n10: res.stats?.exceeded?.['10'] ?? null, max: res.stats?.max ?? null } }
            if (res.calibrated === false) row.uncalibrated = true
            if (res.unit === 'dBFS') row.dbfs = true
            if (res.section !== undefined) row.section = res.section
          } catch (e: any) {
            if (isAbort(e) || e instanceof SessionExpiredError || e instanceof AccountRequiredError) throw e
            row[m] = null
            skip.push({ audio_id: f.audio_id, name: f.name, metric: m, reason: e ? messageOf(e) : t('pp.batch.failed') })
          }
          setProgress(p => ({ ...p, step: ++step }))
        }
        out.push(row)
      }
      setBatchResult({ rows: out, keys: metrics, skipped: skip })
      logBatch(skip, out.length, metrics.length, startedAt)
      toast.success(t('pp.batch.complete'))
    } catch (e: any) {
      if (isAbort(e)) {
        // Keep what was finished: the rows already done are shown, the rest is left out
        if (out.length) setBatchResult({ rows: out, keys: metrics, skipped: skip })
        logBatch(skip, out.length, metrics.length, startedAt)
        toast.info(t('pp.batch.cancelledAfter', { step, total }))
      } else if (e instanceof AccountRequiredError) {      // the session ended on the way: keep what was finished
        if (out.length) setBatchResult({ rows: out, keys: metrics, skipped: skip })
        ask()
      } else if (e instanceof SessionExpiredError) {
        setError(t('pp.batch.sessionLost'))
      } else {
        setError(messageOf(e)); toast.error(t('pp.batch.batchFailed'))
      }
    } finally {
      setBusy(false)
      setProgress(p => ({ ...p, label: '' }))
    }
  }

  return { busy, error, progress, run, cancel }
}
