import { useEffect, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { SessionExpiredError, isAbort, fetchEnvelope } from '../../api/audioApi'
import { useT } from '../../i18n'
import { LEGEND_INSIDE } from '../plotLegend'
import type { EnvelopeData, Section } from '../../types'
import SectionBar, { sectionKey, toSection } from '../SectionBar'
import { C_TEAL, C_ORANGE, C_AMBER, C_RIGHT, C_VIOLET, C_PINK, PLOT_CONFIG, useChartPick, pickCls, BASE_LAYOUT } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, SettingsOverlay, GearButton, ChartSwitch } from './parts'
import { EnvelopeSettings } from './Settings'

export default function EnvelopeView({ sessionId, audioId, section }: { sessionId: string; audioId: string; section: Section|null }) {
  const t = useT()
  const [mv, setMv] = useChartPick()
  const { envelopeParams, setEnvelopeParams } = useStore()
  const secKey = sectionKey(section)
  const [data, setData]               = useState<EnvelopeData|null>(null)
  const [err, setErr]                 = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [pending, setPending]         = useState(envelopeParams)
  const [applied, setApplied]         = useState(envelopeParams)

  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setData(null); setErr('')
    fetchEnvelope(sessionId, audioId, applied, section, ctrl.signal).then(d => { if (alive) setData(d) })
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : e.message) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, applied, secKey])

  const handleApply = () => { setEnvelopeParams(pending); setApplied({...pending}); setShowSettings(false) }
  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />

  // Two channels: left in teal / amber / orange, right in violet / pink / blue
  const envStereo = !!data?.channels && data.channels.length > 1
  const envCurves = data
    ? (envStereo
        ? data.channels!.map((c, i) => ({ ...c, tag: i === 0 ? ' L' : ' R',
            sigColor: i === 0 ? C_TEAL : C_VIOLET, envColor: i === 0 ? C_AMBER : C_PINK, specColor: i === 0 ? C_ORANGE : C_RIGHT }))
        : [{ signal: data.signal, envelope: data.envelope, f_env: data.f_env, env_spec_db: data.env_spec_db, tag: '',
            sigColor: C_TEAL, envColor: C_AMBER, specColor: C_ORANGE }])
    : []

  return (
    <div className="relative flex flex-col h-full gap-1 overflow-y-auto sm:overflow-visible">
      <GearButton onClick={() => { setPending({...applied}); setShowSettings(!showSettings) }} />
      {showSettings && (
        <SettingsOverlay onClose={() => setShowSettings(false)}>
          <EnvelopeSettings params={pending} onChange={p => setPending(prev => ({...prev,...p}))} />
          <button onClick={handleApply} className="btn btn-primary btn-sm mt-2 w-full">{t('plot.apply')}</button>
        </SettingsOverlay>
      )}
      {!data ? <Spinner /> : (
        <>
          <div className="pt-8 sm:pt-0 shrink-0"><ChartSwitch value={mv} onChange={setMv} /></div>
          <div className={pickCls(mv === 'time')}>
          <Plot data={envCurves.flatMap(c => [
            { x: data.t, y: c.signal,   type: 'scatter' as const, mode: 'lines' as const, line: { color: c.sigColor, width: 0.8 }, name: `${t('plot.trace.signal')}${c.tag}`,   hovertemplate: '%{x:.3f} s — %{y:.4f}<extra></extra>' },
            { x: data.t, y: c.envelope, type: 'scatter' as const, mode: 'lines' as const, line: { color: c.envColor, width: 1.5 }, name: `${t('plot.trace.envelope')}${c.tag}`, hovertemplate: '%{x:.3f} s — %{y:.4f}<extra></extra>' },
          ])}
            layout={{ ...BASE_LAYOUT,
              xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.time') } },
              yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('plot.axis.amplitude') } },
              legend: LEGEND_INSIDE }}
            config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
          </div>
          <div className={pickCls(mv === 'freq')}>
          <Plot data={envCurves.map(c => ({ x: c.f_env, y: c.env_spec_db, type: 'scatter' as const, mode: 'lines' as const,
            line: { color: c.specColor, width: 1 }, name: `${t('plot.trace.envSpectrum')}${c.tag}`,
            hovertemplate: '%{x:.1f} Hz — %{y:.1f} dB<extra></extra>' }))}
            layout={{ ...BASE_LAYOUT, showlegend: envCurves.length > 1,
              legend: LEGEND_INSIDE,
              xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.frequency') }, type: 'log' },
              yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('plot.axis.magnitudeDb') } } }}
            config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
          </div>
        </>
      )}
    </div>
  )
}

