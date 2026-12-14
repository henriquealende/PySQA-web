import { useEffect, useState } from 'react'
import { useCompare } from '../../hooks/useCompare'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { SessionExpiredError, isAbort, fetchSpectrogram } from '../../api/audioApi'
import { useT } from '../../i18n'
import { channelName } from '../../utils/channels'
import { channelStamp, selOf } from '../../utils/channelState'
import type { SpectrogramData, Section } from '../../types'
import SectionBar, { sectionKey, toSection } from '../SectionBar'
import { PLOT_CONFIG, BASE_LAYOUT } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, SettingsOverlay, GearButton, ChannelToggle } from './parts'
import { SpectrogramSettings } from './Settings'
import { messageOf } from '../../api/errors'

export default function SpectrogramView({ sessionId, audioId: refId }: { sessionId: string; audioId: string; section: Section|null }) {
  const t = useT()
  const { spectrogramParams, setSpectrogramParams, calibrations, fsVoltages } = useStore()
  // The spectrogram shows one file at a time: A, or one of the files compared with it (picked here), each with its own section
  const cmp = useCompare()
  const [picked, setPicked] = useState<string | null>(null)
  const audioId = picked && cmp.ids.includes(picked) ? picked : refId
  const section = cmp.byId[audioId]?.section ?? null
  const secKey = sectionKey(section)
  const calKey = `${calibrations[audioId] ?? ''}|${fsVoltages[audioId] ?? ''}|${channelStamp(audioId)}`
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
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : messageOf(e)) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, applied, secKey, calKey])

  const handleApply = () => { setSpectrogramParams(pending); setApplied({...pending}); setShowSettings(false) }
  const chooseChannel = (channel: number) => { setSpectrogramParams({ channel }); setApplied(a => ({ ...a, channel })) }
  // The channels the file shows (the choice of the sidebar): the toggle picks one of them
  const nCh = useStore.getState().files.find(f => f.audio_id === audioId)?.channels ?? 1
  const shown = (selOf(audioId)?.view ?? [0]).map(c => channelName(c, nCh))
  const channel = applied.channel ?? 0

  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />

  const cmapMap: Record<string,string> = { magma:'Magma', viridis:'Viridis', inferno:'Inferno', plasma:'Plasma', hot:'Hot', jet:'Jet', greys:'Greys' }
  const colorscale = data ? (cmapMap[data.cmap ?? applied.cmap] ?? 'Magma') : 'Magma'
  const yAxisType  = data ? ((data.freq_scale ?? applied.freq_scale)==='log' ? 'log' : 'linear') : 'log'

  return (
    <div className="plot-fill w-full">
      <GearButton onClick={() => { setPending({...applied}); setShowSettings(!showSettings) }} />
      {shown.length > 1 && <ChannelToggle channel={Math.min(channel, shown.length - 1)} names={shown} onChange={chooseChannel} />}
      {cmp.multi && (
        <div className="absolute left-0 right-9 top-7 z-10 flex gap-1 overflow-x-auto px-1" role="group" aria-label={t('cmp.spectrogramOf')} data-testid="spectrogram-files">
          {cmp.list.map(f => (
            <button key={f.id} onClick={() => setPicked(f.id)} aria-pressed={f.id === audioId} title={f.name}
              className="shrink-0 flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] backdrop-blur-sm"
              style={{ borderColor: f.color + (f.id === audioId ? 'ff' : '60'), background: f.id === audioId ? f.color + '40' : 'rgba(17,28,40,0.75)', color: '#e2e8f0' }}>
              <span className="h-2 w-2 rounded-full" style={{ background: f.color }} aria-hidden="true" />
              <span className="font-semibold">{f.letter}</span><span className="max-w-[8rem] truncate">{f.short}</span>
            </button>
          ))}
        </div>
      )}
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
          layout={{ ...BASE_LAYOUT, margin: { l: 58, r: 64, t: cmp.multi ? 58 : 32, b: 48 },
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.time') } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('plot.axis.frequency') }, type: yAxisType as any } }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
      )}
    </div>
  )
}
