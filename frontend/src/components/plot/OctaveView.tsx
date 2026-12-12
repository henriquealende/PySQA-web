import { useEffect, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { SessionExpiredError, isAbort, fetchOctave } from '../../api/audioApi'
import { useT } from '../../i18n'
import { LEGEND_INSIDE } from '../plotLegend'
import type { OctaveData, Section } from '../../types'
import SectionBar, { sectionKey, toSection } from '../SectionBar'
import { C_ORANGE, C_RIGHT, PLOT_CONFIG, BASE_LAYOUT } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, SettingsOverlay, GearButton } from './parts'
import { OctaveSettings } from './Settings'

export default function OctaveView({ sessionId, audioId, section }: { sessionId: string; audioId: string; section: Section|null }) {
  const t = useT()
  const { octaveWeighting, setOctaveWeighting, calibrations } = useStore()
  const secKey = sectionKey(section)
  const [data, setData]               = useState<OctaveData|null>(null)
  const [err, setErr]                 = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [pending, setPending]         = useState(octaveWeighting)
  const calKey = calibrations[audioId] ?? null

  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setData(null); setErr('')
    fetchOctave(sessionId, audioId, octaveWeighting, section, ctrl.signal).then(d => { if (alive) setData(d) })
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : e.message) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, octaveWeighting, calKey, secKey])

  const handleApply = () => { setOctaveWeighting(pending); setShowSettings(false) }
  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />

  const octCalibrated = data?.calibrated ?? false
  const octUnit = octCalibrated
    ? (octaveWeighting === 'A' ? 'dB(A) SPL' : octaveWeighting === 'C' ? 'dB(C) SPL' : 'dB SPL re 20 µPa')
    : (octaveWeighting === 'A' ? 'dB(A)' : 'dBFS')
  const yLabel = t('plot.axis.rmsLevel', { unit: octUnit })

  // Bars grow up from the bottom of the axis, so a louder band is a taller bar.
  // (Plotly draws negative values from 0 dB downwards, which inverted the chart.)
  const levels   = data?.levels_db ?? []
  const octCurves = data?.channels && data.channels.length > 1
    ? data.channels.map((c, i) => ({ levels: c.levels_db, color: i === 0 ? C_ORANGE : C_RIGHT, name: t(i === 0 ? 'plot.trace.left' : 'plot.trace.right') }))
    : [{ levels, color: C_ORANGE, name: t('plot.trace.rms') }]
  const valid    = octCurves.flatMap(c => c.levels).filter((v): v is number => v != null)
  const floorDb  = valid.length ? Math.max(-160, Math.floor((Math.min(...valid) - 6) / 10) * 10) : -120
  const topDb    = valid.length ? Math.ceil((Math.max(...valid) + 4) / 10) * 10 : 0

  return (
    <div className="plot-fill w-full">
      <GearButton onClick={() => { setPending(octaveWeighting); setShowSettings(!showSettings) }} />
      {showSettings && (
        <SettingsOverlay onClose={() => setShowSettings(false)}>
          <OctaveSettings weighting={pending} onChange={setPending} />
          <button onClick={handleApply} className="btn btn-primary btn-sm mt-2 w-full">{t('plot.apply')}</button>
        </SettingsOverlay>
      )}
      {!data ? <Spinner /> : (
        <Plot data={octCurves.map(c => ({ x: data.centres_hz.map(String), y: c.levels.map(v => v == null ? null : v - floorDb),
          base: floorDb, customdata: c.levels,
          type: 'bar', marker: { color: c.color, opacity: 0.85 }, name: c.name,
          hovertemplate: `%{x} Hz — %{customdata:.1f} ${octUnit}<extra></extra>` }) as any)}
          layout={{ ...BASE_LAYOUT, barmode: 'group', showlegend: octCurves.length > 1,
            legend: LEGEND_INSIDE,
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.octCentre') }, type: 'category', tickangle: -45, tickfont: { size: 9 } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: yLabel }, range: [floorDb, topDb] }, bargap: 0.15 }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
      )}
    </div>
  )
}
