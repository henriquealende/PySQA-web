import { useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { fetchEnvelope } from '../../api/audioApi'
import { channelStamp } from '../../utils/channelState'
import { useT } from '../../i18n'
import { LEGEND_TOP } from '../plotLegend'
import type { Section } from '../../types'
import { sectionKey } from '../SectionBar'
import { useCompare } from '../../hooks/useCompare'
import { useMultiFetch, slotData } from '../../hooks/useMultiFetch'
import { C_TEAL, C_ORANGE, C_AMBER, C_RIGHT, C_VIOLET, C_PINK, PLOT_CONFIG, useChartPick, pickCls, BASE_LAYOUT } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, SettingsOverlay, GearButton, ChartSwitch } from './parts'
import { CompareLegend, FileErrors, MixedUnitsNote, useHiddenFiles } from './compareParts'
import { EnvelopeSettings } from './Settings'

export default function EnvelopeView({ sessionId, audioId }: { sessionId: string; audioId: string; section: Section|null }) {
  const t = useT()
  const [mv, setMv] = useChartPick()
  const { envelopeParams, setEnvelopeParams, calibrations, fsVoltages } = useStore()
  const cmp = useCompare()
  const [hidden, toggleHidden] = useHiddenFiles()
  const [showSettings, setShowSettings] = useState(false)
  const [pending, setPending]         = useState(envelopeParams)
  const [applied, setApplied]         = useState(envelopeParams)

  const slots = useMultiFetch(cmp.ids, id => `${sessionId}|${JSON.stringify(applied)}|${calibrations[id] ?? ''}|${fsVoltages[id] ?? ''}|${channelStamp(id)}|${sectionKey(cmp.byId[id]?.section ?? null)}`,
    (id, signal) => fetchEnvelope(sessionId, id, applied, cmp.byId[id]?.section ?? null, signal))
  const data = slotData(slots[audioId])
  const mainErr = slots[audioId]?.status === 'error' ? slots[audioId] : null
  const expired = cmp.ids.some(id => { const x = slots[id]; return x?.status === 'error' && x.expired })
  const loading = new Set(cmp.ids.filter(id => slots[id]?.status === 'loading'))

  const handleApply = () => { setEnvelopeParams(pending); setApplied({...pending}); setShowSettings(false) }
  if (expired) return <SessionExpiredMsg />
  if (mainErr && mainErr.status === 'error') return <ErrorMsg msg={mainErr.error} />

  // One file, two channels: left in teal / amber / orange, right in violet / pink / blue. Several files: each file in its own colour
  // (its signal faint, its envelope and envelope spectrum strong); the right channel of a stereo file is dotted.
  interface Curve { signal: number[]; envelope: number[]; f_env: number[]; env_spec_db: number[]; t: number[]; tag: string; dot: boolean
    sigColor: string; envColor: string; specColor: string; dash?: 'dash'; fid?: string }
  const curvesOf = (d: NonNullable<typeof data>, f: typeof cmp.list[number] | null): Curve[] => {
    const chans = d.channels && d.channels.length > 1 ? d.channels : null
    const mk = (c: { signal: number[]; envelope: number[]; f_env: number[]; env_spec_db: number[] }, i: number): Curve => {
      const tag = chans ? chans[i].name : (d.channel_name ?? '')
      return f && cmp.multi
        ? { ...c, t: d.t, tag, dot: i === 1, sigColor: f.color, envColor: f.color, specColor: f.color, dash: f.dash === 'dash' ? 'dash' : undefined, fid: f.id }
        : { ...c, t: d.t, tag, dot: false, sigColor: i === 0 ? C_TEAL : C_VIOLET, envColor: i === 0 ? C_AMBER : C_PINK, specColor: i === 0 ? C_ORANGE : C_RIGHT }
    }
    return (chans ?? [d]).map(mk)
  }
  const curves: Curve[] = cmp.multi
    ? cmp.list.flatMap(f => { const d = slotData(slots[f.id]); return d && !hidden.has(f.id) ? curvesOf(d, f).map(c => ({ ...c, name: `${f.letter} · ${f.short}` })) : [] })
    : data ? curvesOf(data, null).map(c => ({ ...c, name: '' })) : []
  type Named = Curve & { name: string }
  // the axes say the scale (#291): Pa and dB SPL for a calibrated file, full scale and dBFS otherwise; with both kinds compared, a note
  const shown = (cmp.multi ? cmp.list.filter(f => !hidden.has(f.id)).map(f => slotData(slots[f.id])) : [data]).filter(Boolean)
  const cals = new Set(shown.map(d => !!d!.calibrated))
  const mixedUnits = cals.size > 1
  const calAll = !mixedUnits && cals.has(true)
  const ampUnit = mixedUnits ? '' : calAll ? ' (Pa)' : ' (FS)'
  const specUnit = mixedUnits ? ' (dB)' : calAll ? ' (dB SPL)' : ' (dBFS)'
  const label = (c: Named, base: string) => (cmp.multi ? `${c.name}${c.tag ? ` · ${c.tag}` : ''}` : `${base}${c.tag ? ` ${c.tag}` : ''}`)
  const lineStyle = (c: Named, color: string, width: number) => ({ color, width, ...(c.dash ? { dash: c.dash } : {}), ...(cmp.multi && c.dot ? { dash: 'dot' as const } : {}) })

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
          {cmp.multi && (
            <div className="pr-8 shrink-0 space-y-1">
              <CompareLegend cmp={cmp} hidden={hidden} onToggle={toggleHidden} loading={loading} />
              <FileErrors cmp={cmp} slots={slots} />
              <MixedUnitsNote show={mixedUnits} />
            </div>
          )}
          <div className={pickCls(mv === 'time')}>
          <Plot data={(curves as Named[]).flatMap(c => [
            { x: c.t, y: c.signal,   type: 'scatter' as const, mode: 'lines' as const, line: { color: c.sigColor, width: 0.8 }, opacity: cmp.multi ? 0.3 : 1, name: cmp.multi ? `${label(c, '')} (${t('plot.trace.signal')})` : label(c, t('plot.trace.signal')), showlegend: !cmp.multi, hovertemplate: '%{x:.3f} s — %{y:.4f}<extra></extra>' },
            { x: c.t, y: c.envelope, type: 'scatter' as const, mode: 'lines' as const, line: lineStyle(c, c.envColor, 1.5), name: label(c, t('plot.trace.envelope')), hovertemplate: '%{x:.3f} s — %{y:.4f}<extra></extra>' },
          ])}
            layout={{ ...BASE_LAYOUT,
              xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.time') } },
              yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('plot.axis.amplitude') + ampUnit } },
              showlegend: !cmp.multi, legend: LEGEND_TOP }}
            config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
          </div>
          <div className={pickCls(mv === 'freq')}>
          <Plot data={(curves as Named[]).map(c => ({ x: c.f_env, y: c.env_spec_db, type: 'scatter' as const, mode: 'lines' as const,
            line: lineStyle(c, c.specColor, 1.2), name: label(c, t('plot.trace.envSpectrum')),
            hovertemplate: '%{x:.1f} Hz — %{y:.1f} dB<extra></extra>' }))}
            layout={{ ...BASE_LAYOUT, showlegend: !cmp.multi && curves.length > 1,
              legend: LEGEND_TOP,
              xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.frequency') }, type: 'log' },
              yaxis: { ...BASE_LAYOUT.yaxis, title: { text: 'Magnitude' + specUnit } } }}
            config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
          </div>
        </>
      )}
    </div>
  )
}
