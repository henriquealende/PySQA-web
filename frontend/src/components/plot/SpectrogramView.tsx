import { useEffect, useMemo, useRef, useState } from 'react'
import { colorscaleOf } from '../../utils/colormaps'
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
import { isPhone } from '../../utils/phone'
import { lineOfRow, poolRows } from '../../utils/poolRows'
import TfCursorBar, { CURSOR_COLORS } from './TfCursorBar'
import { nearestIndex, place, readAt, type Cursors, type TfGrid } from '../../utils/tfCursor'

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
  // Cursors (#55): absolute time and frequency, kept when another compared file is shown
  const [cursors, setCursors] = useState<Cursors>([null, null])
  // The zoom (kept while a cursor is placed) and the height of the plot, in pixels
  const [zoom, setZoom] = useState<{ t: [number, number] | null; f: [number, number] | null }>({ t: null, f: null })
  const [height, setHeight] = useState(isPhone() ? 200 : 500)
  const sizeOf = (gd: any) => { const h = Math.round(gd?._fullLayout?.yaxis?._length ?? 0); if (h > 40 && Math.abs(h - height) > 4) setHeight(h) }
  const [active, setActive]   = useState<0 | 1>(0)
  // Spectrograms of the other compared files, fetched only once a cursor is placed, to read their level under it
  const stampOf = (id: string) => `${JSON.stringify(applied)}|${sectionKey(cmp.byId[id]?.section ?? null)}|${calibrations[id] ?? ''}|${fsVoltages[id] ?? ''}|${channelStamp(id)}`
  const [grids, setGrids] = useState<Record<string, { stamp: string; grid: TfGrid }>>({})

  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setData(null); setErr(''); setZoom({ t: null, f: null })
    fetchSpectrogram(sessionId, audioId, applied, section, ctrl.signal).then(d => {
      if (!alive) return
      setData(d)
      setGrids(g => ({ ...g, [audioId]: { stamp: stampOf(audioId), grid: { t: d.t, f: d.f, z: d.power_db } } }))
    })
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : messageOf(e)) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, applied, secKey, calKey])

  const anyCursor = !!(cursors[0] || cursors[1])
  const missing = cmp.multi && anyCursor ? cmp.ids.filter(id => grids[id]?.stamp !== stampOf(id)) : []
  const missingKey = missing.join(',')
  useEffect(() => {
    if (!missing.length) return
    let alive = true
    const ctrl = new AbortController()
    ;(async () => {
      for (const id of missing) {   // one at a time: the server has one compute slot
        if (!alive) return
        try {
          const d = await fetchSpectrogram(sessionId, id, applied, cmp.byId[id]?.section ?? null, ctrl.signal)
          if (alive) setGrids(g => ({ ...g, [id]: { stamp: stampOf(id), grid: { t: d.t, f: d.f, z: d.power_db } } }))
        } catch { /* a file that fails reads "—" */ if (!alive) return }
      }
    })()
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, missingKey])

  const handleApply = () => { setSpectrogramParams(pending); setApplied({...pending}); setShowSettings(false) }
  const chooseChannel = (channel: number) => { setSpectrogramParams({ channel }); setApplied(a => ({ ...a, channel })) }
  // The channels the file shows (the choice of the sidebar): the toggle picks one of them
  const nCh = useStore.getState().files.find(f => f.audio_id === audioId)?.channels ?? 1
  const shown = (selOf(audioId)?.view ?? [0]).map(c => channelName(c, nCh))
  const channel = applied.channel ?? 0

  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />

  const colorscale = colorscaleOf(data ? (data.cmap ?? applied.cmap) : 'magma')
  const yAxisType  = data ? ((data.freq_scale ?? applied.freq_scale)==='log' ? 'log' : 'linear') : 'log'
  const logF = yAxisType === 'log'
  const unit = data?.unit ?? 'dB'
  const shownGrid: TfGrid | null = data ? { t: data.t, f: data.f, z: data.power_db } : null
  // Crosshairs at the cell each cursor reads (annotations on a log axis take log10 of the value)
  const marks = useMemo(() => {
    const shapes: any[] = [], notes: any[] = []
    cursors.forEach((c, k) => {
      const r = readAt(shownGrid, c, logF)
      if (!r) return
      const line = { color: CURSOR_COLORS[k], width: 1.2, dash: k ? 'dash' : 'solid' }
      shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: r.t, x1: r.t, y0: 0, y1: 1, line })
      shapes.push({ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: r.f, y1: r.f, line })
      notes.push({ x: r.t, y: logF ? Math.log10(Math.max(r.f, 1e-6)) : r.f, text: String(k + 1), showarrow: false, xanchor: 'left', yanchor: 'bottom',
        xshift: 3, font: { size: 11, color: '#000000' }, bgcolor: CURSOR_COLORS[k], borderpad: 1 })
    })
    return { shapes, notes }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursors, data, logF])
  // What is drawn: one row per pixel of height, with the loudest of the lines it stands for, for the frequencies on screen (#344)
  const pooled = useMemo(() => data && poolRows(data.f, data.power_db, height, logF, zoom.f), [data, height, logF, zoom.f])
  const onClick = (e: any) => {
    const p = e?.points?.[0]
    if (Date.now() < quiet.current || !data || !pooled || !p || typeof p.x !== 'number' || typeof p.y !== 'number') return
    // the cursor goes to the line that gave the colour clicked
    const r0 = nearestIndex(pooled.f, p.y, logF), c0 = nearestIndex(data.t, p.x)
    const r = place(cursors, active, { t: p.x, f: r0 < 0 || c0 < 0 ? p.y : data.f[lineOfRow(pooled, data.power_db, r0, c0)] })
    clicks.current = [...clicks.current.filter(c => Date.now() - c.at < 700), { at: Date.now(), cursors, active }]
    setCursors(r.cursors); setActive(r.active)
  }
  // The two clicks of a double click (which undoes the zoom) placed cursors too: put back the ones from before it
  const clicks = useRef<{ at: number; cursors: Cursors; active: 0 | 1 }[]>([])
  const quiet = useRef(0)
  const onDoubleClick = () => {
    const first = clicks.current.filter(c => Date.now() - c.at < 700)[0]
    if (first) { setCursors(first.cursors); setActive(first.active) }
    clicks.current = []
    quiet.current = Date.now() + 300                     // Plotly sends the second click after the double click
  }
  const cursorFiles = (cmp.multi ? cmp.list : cmp.list.filter(f => f.id === audioId)).map(f => {
    const g = f.id === audioId ? shownGrid : (grids[f.id]?.stamp === stampOf(f.id) ? grids[f.id].grid : null)
    return { id: f.id, letter: f.letter, color: f.color, short: f.short, grid: g, loading: !g }
  })

  return (
    // a phone: the chart keeps its plot-box height and the cursor bar goes below it (#97); from sm up the view fills the panel
    <div className="relative w-full flex flex-col sm:h-full">
      <GearButton onClick={() => { setPending({...applied}); setShowSettings(!showSettings) }} />
      {shown.length > 1 && <ChannelToggle channel={Math.min(channel, shown.length - 1)} names={shown} onChange={chooseChannel} />}
      {cmp.multi && (
        <div className="flex shrink-0 gap-1 overflow-x-auto pb-1.5 pl-1 pr-10 sm:absolute sm:left-0 sm:right-9 sm:top-7 sm:z-10 sm:px-1 sm:pb-0" role="group" aria-label={t('cmp.spectrogramOf')} data-testid="spectrogram-files">
          {cmp.list.map(f => (
            <button key={f.id} onClick={() => setPicked(f.id)} aria-pressed={f.id === audioId} title={f.name}
              className={`shrink-0 flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] text-fg backdrop-blur-sm ${f.id === audioId ? '' : 'bg-surface/75'}`}
              style={{ borderColor: f.color + (f.id === audioId ? 'ff' : '60'), background: f.id === audioId ? f.color + '40' : undefined }}>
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
      {!data || !pooled ? <div className="plot-box"><Spinner /></div> : (<>
        <div className="plot-box">
        <Plot data={[{ x: data.t, y: pooled.f, z: pooled.z, type: 'heatmap', colorscale,
          zmin: data.z_min, zmax: data.z_max,
          colorbar: { title: { text: data.unit ?? 'dB' }, thickness: 12, len: 0.8, tickfont: { size: 9, color: '#8ab4c9' } },
          hovertemplate: `%{x:.3f} s — %{y:.0f} Hz — %{z:.1f} ${data.unit ?? 'dB'}<extra></extra>` } as any]}
          onClick={onClick} onDoubleClick={onDoubleClick}
          onInitialized={(_f: any, gd: any) => sizeOf(gd)} onUpdate={(_f: any, gd: any) => sizeOf(gd)}
          onRelayout={(e: any) => {
            const rx = e?.['xaxis.range[0]'] != null, ry = e?.['yaxis.range[0]'] != null
            const hz = (v: number) => (logF ? 10 ** v : v)
            if (rx || ry) setZoom(z => ({ t: rx ? [e['xaxis.range[0]'], e['xaxis.range[1]']] : z.t, f: ry ? [hz(e['yaxis.range[0]']), hz(e['yaxis.range[1]'])] : z.f }))
            else if (e?.['xaxis.autorange'] || e?.['yaxis.autorange']) setZoom({ t: null, f: null })
          }}
          layout={{ ...BASE_LAYOUT, margin: { l: 58, r: 64, t: cmp.multi ? 58 : 32, b: 48 },
            shapes: marks.shapes, annotations: marks.notes, clickmode: 'event', hovermode: 'closest',
            xaxis: { ...BASE_LAYOUT.xaxis, title: { text: t('plot.axis.time') }, ...(zoom.t ? { range: zoom.t, autorange: false } : {}) },
            yaxis: { ...BASE_LAYOUT.yaxis, title: { text: t('plot.axis.frequency') }, type: yAxisType as any,
              ...(zoom.f ? { range: logF ? zoom.f.map(Math.log10) : zoom.f, autorange: false } : {}) } }}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler style={{ width:'100%', height:'100%' }} />
        </div>
        <TfCursorBar cursors={cursors} active={active} onActive={setActive} onClear={() => { setCursors([null, null]); setActive(0) }}
          files={cursorFiles} shownId={audioId} unit={unit} logF={logF} />
      </>)}
    </div>
  )
}
