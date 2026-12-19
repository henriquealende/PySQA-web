import { useCallback, useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { useT } from '../../i18n'

/** What the recorder worklet reports about the last ~50 ms of sound. */
export interface LevelMsg {
  peak: number        // highest absolute sample (full scale = 1), loudest channel
  peaks?: number[]    // the same per channel (#148)
  rms: number         // unweighted RMS
  rmsA: number        // A-weighted RMS
  seconds: number     // how long the figures cover
  recorded: number
  recording: boolean
}

// The page hands every report to the meter without going through React state: the page does not
// re-render 20 times a second, only the meter redraws (10 times a second).
const listeners = new Set<(m: LevelMsg) => void>()
export const levelBus = {
  emit: (m: LevelMsg) => listeners.forEach((f) => f(m)),
  on: (f: (m: LevelMsg) => void) => { listeners.add(f); return () => { listeners.delete(f) } },
}

const P0 = 20e-6        // reference pressure, Pa
const FAST_TAU = 0.125  // "Fast" time weighting, s

const fresh = () => ({ fastZ: 0, fastA: 0, sumZ: 0, sumA: 0, secs: 0, maxZ: 0, maxA: 0, peak: 0, seen: false })

/** Mean square in full-scale units → dB SPL (calibrated) or dBFS (not). */
function level(meanSquare: number, calibrationPa: number | null): number | null {
  if (!(meanSquare > 0)) return null
  const k = calibrationPa ? (calibrationPa * calibrationPa) / (P0 * P0) : 1
  return 10 * Math.log10(meanSquare * k)
}

const fmt = (v: number | null) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(1))

/**
 * A sound level meter for the microphone that is open: level with Fast time weighting, the equivalent
 * level (Leq) and the maximum since monitoring began, or since the take started, and the highest peak.
 * In dB SPL when the microphone is calibrated (A-weighted or not), in dBFS when it is not.
 */
export default function SplMeter({ calibrationPa, workletActive, recording }: {
  calibrationPa: number | null
  workletActive: boolean
  recording: boolean
}) {
  const t = useT()
  const [weighting, setWeighting] = useState<'A' | 'Z'>('A')
  const acc = useRef(fresh())
  const [shown, setShown] = useState<{ lp: number | null; leq: number | null; max: number | null; peak: number | null }>(
    { lp: null, leq: null, max: null, peak: null })
  const reset = useCallback(() => { acc.current = fresh() }, [])

  useEffect(() => levelBus.on((m) => {
    const a = acc.current
    const dt = m.seconds > 0 ? m.seconds : 0.05
    const alpha = 1 - Math.exp(-dt / FAST_TAU)
    const z = m.rms * m.rms, w = m.rmsA * m.rmsA
    a.fastZ += alpha * (z - a.fastZ)
    a.fastA += alpha * (w - a.fastA)
    a.sumZ += z * dt
    a.sumA += w * dt
    a.secs += dt
    if (a.fastZ > a.maxZ) a.maxZ = a.fastZ
    if (a.fastA > a.maxA) a.maxA = a.fastA
    if (m.peak > a.peak) a.peak = m.peak
    a.seen = true
  }), [])

  // Leq and Max then cover the take
  useEffect(() => { if (recording) reset() }, [recording, reset])

  const useA = weighting === 'A' && !!calibrationPa
  useEffect(() => {
    const id = window.setInterval(() => {
      const a = acc.current
      if (!a.seen) return
      setShown({
        lp: level(useA ? a.fastA : a.fastZ, calibrationPa),
        leq: a.secs > 0 ? level((useA ? a.sumA : a.sumZ) / a.secs, calibrationPa) : null,
        max: level(useA ? a.maxA : a.maxZ, calibrationPa),
        peak: a.peak > 0 ? 20 * Math.log10(a.peak * (calibrationPa ? calibrationPa / P0 : 1)) : null,
      })
    }, 100)
    return () => window.clearInterval(id)
  }, [useA, calibrationPa])

  if (!workletActive) {
    return <p className="text-[11px] text-muted">{t('cal.meter.needsWorklet')}</p>
  }

  const unit = !calibrationPa ? 'dBFS' : useA ? 'dB(A)' : 'dB SPL'
  const num = 'font-semibold tabular-nums text-fg'

  return (
    <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-[11px]" aria-label={t('cal.meter.aria')}>
      <span className="flex items-baseline gap-1.5" title={t('cal.meter.fastTip')}>
        <span className="text-[11px] uppercase tracking-wider text-muted">{calibrationPa ? t('cal.meter.soundLevel') : t('cal.meter.levelUncal')}</span>
        <span className="text-base font-semibold tabular-nums text-fg" data-testid="spl-now">{fmt(shown.lp)}</span>
        <span className="text-muted">{unit}</span>
      </span>
      <span title={recording ? t('cal.meter.leqTipRec') : t('cal.meter.leqTipMic')}>
        <span className="text-muted">Leq </span><span className={num} data-testid="spl-leq">{fmt(shown.leq)}</span>
      </span>
      <span title={t('cal.meter.maxTip')}>
        <span className="text-muted">{t('cal.meter.max')} </span><span className={num} data-testid="spl-max">{fmt(shown.max)}</span>
      </span>
      {calibrationPa && (
        <span title={t('cal.meter.peakTip')}>
          <span className="text-muted">{t('cal.meter.peak')} </span><span className={num} data-testid="spl-peak">{fmt(shown.peak)}</span><span className="text-muted"> dB SPL</span>
        </span>
      )}
      {calibrationPa && (
        <span className="flex items-center gap-1" role="group" aria-label={t('cal.meter.weightingAria')}>
          {(['A', 'Z'] as const).map((w) => (
            <button key={w} onClick={() => setWeighting(w)} aria-pressed={weighting === w}
              title={w === 'A' ? t('cal.meter.tipA') : t('cal.meter.tipZ')}
              className={`px-1.5 py-0.5 rounded border transition-colors ${weighting === w ? 'bg-teal/20 border-teal/50 text-teal' : 'border-border text-muted hover:text-fg'}`}>
              {w === 'A' ? 'dB(A)' : 'dB SPL'}
            </button>
          ))}
        </span>
      )}
      <button onClick={reset} title={t('cal.meter.resetTip')}
        className="flex items-center gap-1 text-muted hover:text-fg transition-colors">
        <RotateCcw size={11} /> {t('cal.meter.reset')}
      </button>
      {!calibrationPa && (
        <span className="text-muted/80">{t('cal.meter.calibrateHint')}</span>
      )}
    </div>
  )
}
