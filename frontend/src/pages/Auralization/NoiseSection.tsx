import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { useStore } from '../../store/useStore'
import { useAuralStore } from '../../store/useAuralStore'
import { useT } from '../../i18n'
import { isAbort } from '../../api/audioApi'
import { fetchNoiseSpectrum, NoiseSpectrum, NoiseType } from '../../api/auralizationApi'
import { envInUse } from './synthRoom'
import NoisePlot from './NoisePlot'

const TYPES: NoiseType[] = ['none', 'white', 'pink', 'brown']

/** Background noise at a chosen signal-to-noise ratio (the car's rolling noise, the cruise noise of a plane). */
export default function NoiseSection() {
  const t = useT()
  const sessionId = useStore((s) => s.sessionId)
  const { noise, setNoise, sourceId, hrtf, env, synthAssetId, synthUsed, assets } = useAuralStore()
  const [data, setData] = useState<NoiseSpectrum | null>(null)
  const envEff = useMemo(() => envInUse(env, synthAssetId, synthUsed, assets), [env, synthAssetId, synthUsed, assets])

  // the curves follow the source, the room, the head position and the noise settings
  useEffect(() => {
    if (!sourceId) { setData(null); return }
    const ctrl = new AbortController()
    const id = window.setTimeout(() => {
      fetchNoiseSpectrum(sessionId, sourceId, hrtf, envEff, noise, ctrl.signal).then(setData).catch((e) => { if (!isAbort(e)) setData(null) })
    }, 400)
    return () => { window.clearTimeout(id); ctrl.abort() }
  }, [sessionId, sourceId, hrtf, envEff, noise])
  return (
    <section className="rounded-xl border border-border bg-surface p-4 space-y-3" aria-labelledby="aur-noise">
      <h2 id="aur-noise" className="text-sm font-semibold">{t('aur.noise.title')}</h2>
      <div className="seg flex-wrap" role="radiogroup" aria-label={t('aur.noise.title')}>
        {TYPES.map((ty) => (
          <button
            key={ty} role="radio" aria-checked={noise.type === ty} onClick={() => setNoise({ type: ty })}
          >
            {t(`aur.noise.type.${ty}`)}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-muted">{t('aur.noise.help')}</p>
      {noise.type !== 'none' && (
        <>
          <div className="flex items-center gap-3">
            <label htmlFor="aur-snr" className="text-xs text-muted w-36 shrink-0">{t('aur.noise.snr')}</label>
            <input
              id="aur-snr" type="range" min={-10} max={40} step={1} value={noise.snr_db}
              onChange={(e) => setNoise({ snr_db: Number(e.target.value) })} className="flex-1 accent-teal"
            />
            <span className="text-xs tabular-nums w-14 text-right">{noise.snr_db} dB</span>
          </div>
          <p className="text-[11px] text-muted">{t('aur.noise.snrNote')}</p>
        </>
      )}
      {sourceId ? (
        <div className="space-y-1">
          <NoisePlot data={data} />
          <p className="text-[11px] text-muted">{t('aur.noise.plot.note')}</p>
        </div>
      ) : <p className="text-xs text-muted">{t('aur.noise.plot.noSource')}</p>}
    </section>
  )
}
