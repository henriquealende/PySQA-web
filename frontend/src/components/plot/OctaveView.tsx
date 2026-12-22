import { useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { fetchOctave } from '../../api/audioApi'
import { useT } from '../../i18n'
import { channelLabel } from '../../utils/channels'
import { channelStamp } from '../../utils/channelState'
import { LEGEND_TOP } from '../plotLegend'
import type { OctaveData, Section } from '../../types'
import { sectionKey } from '../SectionBar'
import { useCompare } from '../../hooks/useCompare'
import { useMultiFetch, slotData } from '../../hooks/useMultiFetch'
import { deltaByCentre } from '../../utils/compare'
import { C_ORANGE, C_RIGHT, PLOT_CONFIG, BASE_LAYOUT } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, SettingsOverlay, GearButton } from './parts'
import { CompareLegend, FileErrors, MixedUnitsNote, useHiddenFiles } from './compareParts'
import { OctaveSettings } from './Settings'

const unitOf = (w: string, calibrated: boolean) => calibrated
  ? (w === 'A' ? 'dB(A) SPL' : w === 'C' ? 'dB(C) SPL' : 'dB SPL re 20 µPa')
  : (w === 'A' ? 'dB(A)' : 'dBFS')

export default function OctaveView({ sessionId, audioId }: { sessionId: string; audioId: string; section: Section|null }) {
  const t = useT()
  const { octaveWeighting, setOctaveWeighting, calibrations, fsVoltages, deltaMode, setDeltaMode } = useStore()
  const cmp = useCompare()
  const [hidden, toggleHidden] = useHiddenFiles()
  const [showSettings, setShowSettings] = useState(false)
  const [pending, setPending]         = useState(octaveWeighting)

  // Every file of the comparison, each with its own calibration and its own section
  const slots = useMultiFetch(cmp.ids, id => `${sessionId}|${octaveWeighting}|${calibrations[id] ?? ''}|${fsVoltages[id] ?? ''}|${channelStamp(id)}|${sectionKey(cmp.byId[id]?.section ?? null)}`,
    (id, signal) => fetchOctave(sessionId, id, octaveWeighting, cmp.byId[id]?.section ?? null, signal))
  const data = slotData(slots[audioId])
  const mainErr = slots[audioId]?.status === 'error' ? slots[audioId] : null
  const expired = cmp.ids.some(id => { const x = slots[id]; return x?.status === 'error' && x.expired })
  const loading = new Set(cmp.ids.filter(id => slots[id]?.status === 'loading'))

  const handleApply = () => { setOctaveWeighting(pending); setShowSettings(false) }
  if (expired) return <SessionExpiredMsg />
  if (mainErr && mainErr.status === 'error') return <ErrorMsg msg={mainErr.error} />

  const octUnit = unitOf(octaveWeighting, data?.calibrated ?? false)
  const delta = cmp.multi && deltaMode
  const yLabel = delta ? t('cmp.deltaAxis', { unit: 'dB' }) : t('plot.axis.rmsLevel', { unit: octUnit })
  const units = new Set(cmp.list.flatMap(f => { const d = slotData(slots[f.id]); return d ? [unitOf(octaveWeighting, d.calibrated ?? false)] : [] }))

  // One file: bars grow up from the bottom of the axis, so a louder band is a taller bar (Plotly draws negative values from 0 dB downwards,
  // which inverted the chart). Several files: one line per file, which stays readable with eight of them where grouped bars do not.
  const first = (d: OctaveData) => (d.channels && d.channels.length > 1 ? d.channels[0].levels_db : d.levels_db)
  const octCurves = data?.channels && data.channels.length > 1
    ? data.channels.map((c, i) => ({ levels: c.levels_db, color: i === 0 ? C_ORANGE : C_RIGHT, name: channelLabel(c.name, t) }))
    : [{ levels: data?.levels_db ?? [], color: C_ORANGE, name: data?.channel_name ? channelLabel(data.channel_name, t) : t('plot.trace.rms') }]
  const lineCurves = data ? cmp.list.flatMap((f, fi) => {
    const d = slotData(slots[f.id])
    if (!d || hidden.has(f.id)) return []
    const base = { x: d.centres_hz.map(String), type: 'scatter' as const, mode: 'lines+markers' as const, marker: { size: 5, color: f.color },
      line: { color: f.color, width: 1.5, ...(f.dash === 'dash' ? { dash: 'dash' as const } : {}) } }
    if (delta) {
      if (fi === 0) return []
      if ((d.calibrated ?? false) !== (data.calibrated ?? false)) return []     // no Δ between dB SPL and dBFS (#281)
      const diff = deltaByCentre(data.centres_hz, first(data), d.centres_hz, first(d))      // matched by band centre
      return [{ ...base, x: data.centres_hz.map(String), y: diff, name: `${f.letter} − A`, connectgaps: false, hovertemplate: '%{x} Hz — %{y:.2f} dB<extra></extra>' }]
    }
    const chans = d.channels && d.channels.length > 1 ? d.channels.map((c, i) => ({ y: c.levels_db, tag: ` · ${c.name}`, dot: i === 1 })) : [{ y: d.levels_db, tag: d.channel_name ? ` · ${d.channel_name}` : '', dot: false }]
    return chans.map(c => ({ ...base, ...(c.dot ? { line: { ...base.line, dash: 'dot' as const } } : {}), y: c.y, name: `${f.letter} · ${f.short}${c.tag}`,
      hovertemplate: `%{x} Hz — %{y:.1f} ${unitOf(octaveWeighting, d.calibrated ?? false)}<extra></extra>` }))
  }) : []
  const valid    = (cmp.multi && !delta ? cmp.list.flatMap(f => { const d = slotData(slots[f.id]); return d ? (d.channels && d.channels.length > 1 ? d.channels.flatMap(c => c.levels_db) : d.levels_db) : [] }) : octCurves.flatMap(c => c.levels))
    .filter((v): v is number => v != null)
  const floorDb  = valid.length ? Math.max(-160, Math.floor((Math.min(...valid) - 6) / 10) * 10) : -120
  const topDb    = valid.length ? Math.ceil((Math.max(...valid) + 4) / 10) * 10 : 0

  return (
    <div className="relative flex flex-col h-full gap-1 overflow-y-auto sm:overflow-visible">
      <GearButton onClick={() => { setPending(octaveWeighting); setShowSettings(!showSettings) }} />
      {showSettings && (
        <SettingsOverlay onClose={() => setShowSettings(false)}>
          <OctaveSettings weighting={pending} onChange={setPending} />
          <button onClick={handleApply} className="btn btn-primary btn-sm mt-2 w-full">{t('plot.apply')}</button>
        </SettingsOverlay>
      )}
      {cmp.multi && (
        <div className="pr-8 shrink-0 space-y-1">
          <CompareLegend cmp={cmp} hidden={hidden} onToggle={toggleHidden} loading={loading}
            delta={{ on: deltaMode, onChange: setDeltaMode, title: t('cmp.deltaTip.octave') }} />
          <FileErrors cmp={cmp} slots={slots} />
          <MixedUnitsNote show={units.size > 1} delta={delta} />
        </div>
      )}
      <div className="plot-box">
      {!data ? <Spinner /> : cmp.multi ? (
        <Plot data={lineCurves}
          layout={{ ...BASE_LAYOUT, showlegend: false,
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.octCentre') }, type: 'category', tickangle: -45, tickfont: { size: 9 } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: yLabel },
              ...(delta ? { zeroline: true, zerolinecolor: cmp.ref?.color, zerolinewidth: 1.5 } : { range: [floorDb, topDb] }) } }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
      ) : (
        <Plot data={octCurves.map(c => ({ x: data.centres_hz.map(String), y: c.levels.map(v => v == null ? null : v - floorDb),
          base: floorDb, customdata: c.levels,
          type: 'bar', marker: { color: c.color, opacity: 0.85 }, name: c.name,
          hovertemplate: `%{x} Hz — %{customdata:.1f} ${octUnit}<extra></extra>` }) as any)}
          layout={{ ...BASE_LAYOUT, barmode: 'group', showlegend: octCurves.length > 1,
            legend: LEGEND_TOP,
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.octCentre') }, type: 'category', tickangle: -45, tickfont: { size: 9 } },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: yLabel }, range: [floorDb, topDb] }, bargap: 0.15 }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
      )}
      </div>
    </div>
  )
}
