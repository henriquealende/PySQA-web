import { useEffect, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { SessionExpiredError, isAbort, fetchSpectrogram } from '../../api/audioApi'
import { useT } from '../../i18n'
import type { SpectrogramData, Section } from '../../types'
import SectionBar, { sectionKey, toSection } from '../SectionBar'
import { PLOT_CONFIG, BASE_LAYOUT } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, SettingsOverlay, GearButton, ChannelToggle } from './parts'
import { SpectrogramSettings } from './Settings'

export default function SpectrogramView({ sessionId, audioId, section }: { sessionId: string; audioId: string; section: Section|null }) {
  const t = useT()
  const { spectrogramParams, setSpectrogramParams } = useStore()
  const secKey = sectionKey(section)
  const [data, setData]               = useState<SpectrogramData|null>(null)
  const [err, setErr]                 = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [pending, setPending]         = useState(spectrogramParams)
  const [applied, setApplied]         = useState(spectrogramParams)

  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setData(null); setErr('')
    fetchSpectrogram(sessionId, audioId, applied, section, ctrl.signal).then(d => { if (alive) setData(d) })
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : e.message) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, applied, secKey])

  const handleApply = () => { setSpectrogramParams(pending); setApplied({...pending}); setShowSettings(false) }
  const chooseChannel = (channel: number) => { setSpectrogramParams({ channel }); setApplied(a => ({ ...a, channel })) }
  const stereo = (useStore.getState().files.find(f => f.audio_id === audioId)?.channels ?? 1) > 1
  const channel = applied.channel ?? 0

  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />

  const cmapMap: Record<string,string> = { magma:'Magma', viridis:'Viridis', inferno:'Inferno', plasma:'Plasma', hot:'Hot', jet:'Jet', greys:'Greys' }
  const colorscale = data ? (cmapMap[data.cmap ?? applied.cmap] ?? 'Magma') : 'Magma'
  const yAxisType  = data ? ((data.freq_scale ?? applied.freq_scale)==='log' ? 'log' : 'linear') : 'log'

  return (
    <div className="plot-fill w-full">
      <GearButton onClick={() => { setPending({...applied}); setShowSettings(!showSettings) }} />
      {stereo && <ChannelToggle channel={channel} onChange={chooseChannel} />}
      {showSettings && (
        <SettingsOverlay onClose={() => setShowSettings(false)}>
          <SpectrogramSettings params={pending} onChange={p => setPending(prev => ({...prev,...p}))} />
          <button onClick={handleApply} className="btn btn-primary btn-sm mt-2 w-full">{t('plot.apply')}</button>
        </SettingsOverlay>
      )}
      {!data ? <Spinner /> : (
        <Plot data={[{ x: data.t, y: data.f, z: data.power_db, type: 'heatmap', colorscale,
          zmin: data.z_min, zmax: data.z_max,
          colorbar: { title: { text: data.unit ?? 'dB' }, thickness: 12, len: 0.8, tickfont: { size: 9, color: '#8ab4c9' } },
          hovertemplate: `%{x:.3f} s — %{y:.0f} Hz — %{z:.1f} ${data.unit ?? 'dB'}<extra></extra>` } as any]}
          layout={{ ...BASE_LAYOUT, margin: { l: 58, r: 64, t: 32, b: 48 },
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.time') } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('plot.axis.frequency') }, type: yAxisType as any } }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
      )}
    </div>
  )
}
