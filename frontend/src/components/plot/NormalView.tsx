import { useEffect, useRef, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { audioElementRef, audioTimeListeners } from '../../hooks/useAudioPlayer'
import { SessionExpiredError, isAbort, fetchWaveform, fetchSpectrum } from '../../api/audioApi'
import { useT } from '../../i18n'
import { LEGEND_INSIDE } from '../plotLegend'
import type { WaveformData, SpectrumData, Section } from '../../types'
import SectionBar, { sectionKey, toSection } from '../SectionBar'
import WaveStatsTable from '../WaveStatsTable'
import SpectrumBar from '../SpectrumBar'
import PlotMenu, { type MenuItem } from '../PlotMenu'
import { C_TEAL, C_ORANGE, C_RIGHT, C_VIOLET, C_BLUE, C_YELLOW, PLOT_CONFIG, harmonicShapes, harmonicLabels, nearestPoint, nearestPeak, makePinAnnotation, useChartPick, pickCls, BASE_LAYOUT, rightButtonFree } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, CompareBadge, ChartSwitch } from './parts'

export default function NormalView({ sessionId, audioId, compareId, compareName, section }: {
  sessionId: string; audioId: string; compareId: string|null; compareName: string; section: Section|null
}) {
  const t = useT()
  const { calibrations, audioIsPlaying, setSection, files, spectrumParams, setSpectrumParams } = useStore()
  const secKey = sectionKey(section)
  const spKey = JSON.stringify(spectrumParams)
  const isCalibrated = !!calibrations[audioId]
  const [wf,    setWf]    = useState<WaveformData|null>(null)
  const [sp,    setSp]    = useState<SpectrumData|null>(null)
  const [wfCmp, setWfCmp] = useState<WaveformData|null>(null)
  const [spCmp, setSpCmp] = useState<SpectrumData|null>(null)
  const [err,   setErr]   = useState('')
  const [f0,    setF0]    = useState<number|null>(null)
  const [mv, setMv] = useChartPick()
  // Range of the spectrum's axes, kept here because every re-render hands Plotly a fresh layout (null: automatic)
  const [spX, setSpX] = useState<[number, number] | null>(null)
  const [spY, setSpY] = useState<[number, number] | null>(null)
  const spGraph = useRef<any>(null)                       // the spectrum's Plotly graph
  const spWrap = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ left: number; top: number; f: number; level: number } | null>(null)
  const [spPins, setSpPins] = useState<{x: number; y: number}[]>([])
  const [wfPins, setWfPins] = useState<{x: number; y: number}[]>([])
  // What dragging on the waveform does: mark a section to analyse (default), or zoom / pan
  const [wfDrag, setWfDrag] = useState<'select'|'zoom'|'pan'>('select')
  // Zoom of the waveform's time axis, kept here because every re-render hands Plotly a fresh layout
  const wfRange = useRef<[number, number] | null>(null)
  // Playback cursor. It is moved straight on the page (a thin line over the waveform and a clock in the
  // toolbar), not through React and Plotly: redrawing both charts every frame just to move a line made
  // playback choppy, and the time it read only changed a few times a second anyway.
  const wfGraph = useRef<any>(null)                       // the waveform's Plotly graph
  const cursorLine = useRef<HTMLDivElement>(null)
  const cursorClock = useRef<HTMLSpanElement>(null)
  const drawCursor = useRef<() => void>(() => {})

  useEffect(() => {
    const draw = () => {
      const gd = wfGraph.current, line = cursorLine.current, clock = cursorClock.current
      const t = audioElementRef.current?.currentTime ?? 0
      const xa = gd?._fullLayout?.xaxis, ya = gd?._fullLayout?.yaxis
      // With autorange Plotly leaves `range` at its placeholder ([-1, 6]); the span really drawn is `_rl`
      const rng: [number, number] | undefined = xa?._rl ?? xa?.range
      const shown = !!(rng && ya && (audioIsPlaying || t > 0))
      const x = shown ? xa._offset + ((t - rng![0]) / (rng![1] - rng![0])) * xa._length : 0
      const inside = shown && x >= xa._offset - 1 && x <= xa._offset + xa._length + 1       // zoomed past it: hidden
      if (line) {
        line.style.display = inside ? 'block' : 'none'
        if (inside) {
          line.style.transform = `translateX(${x}px)`
          line.style.top = `${ya._offset}px`
          line.style.height = `${ya._length}px`
        }
      }
      if (clock) {
        clock.style.display = shown ? '' : 'none'
        if (shown) clock.textContent = `▶ ${t.toFixed(2)} s`
      }
    }
    drawCursor.current = draw
    draw()
    audioTimeListeners.add(draw)           // a seek while paused
    let raf = 0
    if (audioIsPlaying) {
      const tick = () => { draw(); raf = requestAnimationFrame(tick) }
      raf = requestAnimationFrame(tick)
    }
    return () => { audioTimeListeners.delete(draw); cancelAnimationFrame(raf) }
  }, [audioIsPlaying])

  // New file: forget the zoom
  useEffect(() => { wfRange.current = null }, [sessionId, audioId])

  // ESC clears all pins
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setSpPins([]); setWfPins([]) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Reset pins when file changes
  useEffect(() => { setSpPins([]); setWfPins([]) }, [sessionId, audioId])

  const calKey = calibrations[audioId] ?? null

  // Waveform: re-fetch when the file or its calibration changes (the server scales it to Pa when calibrated)
  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setWf(null); setWfCmp(null)
    const primary  = fetchWaveform(sessionId, audioId, ctrl.signal).then(d => { if (alive) setWf(d) })
    const compare  = compareId ? fetchWaveform(sessionId, compareId, ctrl.signal).then(d => { if (alive) setWfCmp(d) }) : Promise.resolve()
    Promise.all([primary, compare])
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : e.message) })
    return () => { alive = false; ctrl.abort() }
  }, [sessionId, audioId, compareId, calKey])

  // Spectrum: re-fetch when calibration or the section changes (backend applies calibration_pa and the section)
  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    setSp(null); setSpCmp(null); setErr('')
    const primary  = fetchSpectrum(sessionId, audioId, section, spectrumParams, ctrl.signal).then(d => { if (alive) setSp(d) })
    const compare  = compareId ? fetchSpectrum(sessionId, compareId, section, spectrumParams, ctrl.signal).then(d => { if (alive) setSpCmp(d) }) : Promise.resolve()
    Promise.all([primary, compare])
      .catch(e => { if (alive && !isAbort(e)) setErr(e instanceof SessionExpiredError ? '__session_expired__' : e.message) })
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, audioId, compareId, calKey, secKey, spKey])

  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />
  if (!wf || !sp) return <Spinner />

  // A file with two channels draws both (left teal, right violet)
  const wfStereo = !!wf.channels && wf.channels.length > 1
  const wfCurves = wfStereo
    ? wf.channels!.map((c, i) => ({ y: c.amplitude, color: i === 0 ? C_TEAL : C_VIOLET, name: t(i === 0 ? 'plot.trace.left' : 'plot.trace.right') }))
    : [{ y: wf.amplitude, color: C_TEAL, name: t('plot.trace.waveform') }]
  const wfData: Plotly.Data[] = [
    ...wfCurves.map(c => ({
      x: wf.t, y: c.y, type: 'scatter' as const, mode: 'lines' as const,
      line: { color: c.color, width: 1 }, name: c.name,
      hovertemplate: '%{x:.3f} s — %{y:.4f}<extra></extra>',
    })),
    ...(wfCmp ? [{
      x: wfCmp.t, y: wfCmp.amplitude, type: 'scatter' as const, mode: 'lines' as const,
      line: { color: C_BLUE, width: 1, dash: 'dot' as const }, name: `${t('plot.trace.waveform')} (${compareName})`,
      hovertemplate: '%{x:.3f} s — %{y:.4f}<extra></extra>',
    }] : []),
  ]

  const specCalibrated = sp.calibrated ?? false
  const specUnit = sp.unit ?? (specCalibrated ? 'dB SPL' : 'dBFS')
  // The label of the level axis states what the numbers are (the unit comes from the server, which knows the scaling it used)
  const specAxisUnit = specUnit === 'dB SPL' ? 'dB SPL re 20 µPa' : specUnit

  // A file with two channels draws one curve each (left orange, right blue); a mono file draws one.
  const stereo = !!sp.channels && sp.channels.length > 1
  const spCurves = stereo
    ? sp.channels!.map((c, i) => ({ y: c.magnitude_db, color: i === 0 ? C_ORANGE : C_RIGHT, name: t(i === 0 ? 'plot.trace.left' : 'plot.trace.right') }))
    : [{ y: sp.magnitude_db, color: C_ORANGE, name: t('plot.trace.spectrum') }]
  const spData: Plotly.Data[] = [
    ...spCurves.map(c => ({
      x: sp.freqs, y: c.y, type: 'scatter' as const, mode: 'lines' as const,
      line: { color: c.color, width: 1.2 }, name: c.name,
      hovertemplate: `%{x:.1f} Hz — %{y:.1f} ${specUnit}<extra></extra>`,
    })),
    ...(spCmp ? [{
      x: spCmp.freqs, y: spCmp.magnitude_db, type: 'scatter' as const, mode: 'lines' as const,
      line: { color: C_YELLOW, width: 1, dash: 'dot' as const }, name: `${t('plot.trace.spectrum')} (${compareName})`,
      hovertemplate: `%{x:.1f} Hz — %{y:.1f} ${specUnit}<extra></extra>`,
    }] : []),
  ]

  const showLegend = !!compareId

  // Statistics of the waveform: one row per channel of the file, plus one per channel of the compared file
  const fileName = files.find(f => f.audio_id === audioId)?.name ?? ''
  const statRows = (data: WaveformData, name: string, colors: string[]) => {
    const chans = data.channels && data.channels.length > 1 ? data.channels : null
    return chans
      ? chans.flatMap((c, i) => c.stats ? [{ name: `${name} · ${c.name}`, color: colors[i] ?? colors[0], stats: c.stats }] : [])
      : data.stats ? [{ name, color: colors[0], stats: data.stats }] : []
  }
  const waveStatRows = [
    ...statRows(wf, fileName, [C_TEAL, C_VIOLET]),
    ...(wfCmp ? statRows(wfCmp, compareName, [C_BLUE, C_BLUE]) : []),
  ]

  // ── Cursors of the spectrum: right click opens a menu at the point pointed to ──────────────────────
  const spMags = spCurves[0].y
  const spFMax = spX?.[1] ?? sp.freqs[sp.freqs.length - 1] ?? 20000
  const closeMenu = () => setMenu(null)
  const openMenu = (e: React.MouseEvent) => {
    const gd = spGraph.current, box = spWrap.current?.getBoundingClientRect()
    const xa = gd?._fullLayout?.xaxis, ya = gd?._fullLayout?.yaxis
    if (!gd || !box || !xa || !ya) return
    const g = gd.getBoundingClientRect()
    const px = e.clientX - g.left - xa._offset, py = e.clientY - g.top - ya._offset
    if (px < 0 || px > xa._length || py < 0 || py > ya._length) return        // outside the plot area: leave the browser's menu
    e.preventDefault()
    const f = xa.p2d(px), level = ya.p2d(py)
    if (!(f > 0)) return
    setMenu({
      left: Math.max(0, Math.min(e.clientX - box.left, box.width - 330)),
      top: Math.max(0, Math.min(e.clientY - box.top, box.height - 230)),
      f, level,
    })
  }
  const menuItems = (m: { f: number; level: number }): MenuItem[] => {
    const pt = nearestPoint(sp.freqs, spMags, m.f)
    const pk = nearestPeak(sp.freqs, spMags, m.f)
    const hz = (v: number) => v.toFixed(v < 100 ? 1 : 0)
    return [
      { label: pt ? t('plot.menu.pin', { f: hz(pt.x), y: pt.y.toFixed(1), unit: specUnit }) : '', disabled: !pt, onClick: () => pt && setSpPins(p => [...p, pt]) },
      { label: pk ? t('plot.menu.peak', { f: hz(pk.x), y: pk.y.toFixed(1), unit: specUnit }) : '', disabled: !pk, onClick: () => pk && setSpPins(p => [...p, pk]) },
      { label: t('plot.menu.f0here', { f: hz(m.f) }), divider: true, onClick: () => setF0(Number(m.f.toFixed(1))) },
      { label: pk ? t('plot.menu.f0peak', { f: hz(pk.x) }) : '', disabled: !pk, onClick: () => pk && setF0(Number(pk.x.toFixed(1))) },
      { label: t('plot.menu.axisFrom', { f: hz(m.f) }), divider: true, onClick: () => setSpX([m.f, Math.max(spX?.[1] ?? 0, m.f * 1.01, sp.freqs[sp.freqs.length - 1] ?? 20000)]) },
      { label: t('plot.menu.axisTo', { f: hz(m.f) }), onClick: () => setSpX([Math.min(spX?.[0] ?? 20, m.f * 0.99), m.f]) },
      { label: t('plot.menu.clear'), divider: true, disabled: !f0 && spPins.length === 0, onClick: () => { setF0(null); setSpPins([]) } },
    ]
  }

  // The section being analysed, shaded on the (always whole) waveform
  const sectionShape: any[] = section
    ? [{
        type: 'rect', xref: 'x', yref: 'paper', x0: section[0], x1: section[1], y0: 0, y1: 1,
        fillcolor: 'rgba(80,184,158,0.16)', line: { color: C_TEAL, width: 1, dash: 'dot' }, layer: 'below',
      }]
    : []

  // A drag on the waveform marks the section (a drag that covers the file clears it; a tiny one is ignored)
  const dragSection = (e: any) => {
    const r = e?.range?.x
    if (!r) return
    const next = toSection(r[0], r[1], wf.duration_s, Math.max(0.01, wf.duration_s * 0.005))   // a drag near an edge means the edge
    if (next !== undefined) setSection(audioId, next)
  }

  return (
    <div className="flex flex-col h-full gap-1 overflow-y-auto sm:overflow-visible">
      <WaveStatsTable rows={waveStatRows} calibrated={!!wf.calibrated} />
      <ChartSwitch value={mv} onChange={setMv} />
      <div className={`items-center gap-2 px-2 shrink-0 flex-wrap text-[11px] ${mv === 'time' ? 'flex' : 'hidden sm:flex'}`}>
        {compareId && <CompareBadge name={compareName} color={C_BLUE} />}
        <span ref={cursorClock} className="font-mono tabular-nums text-orange shrink-0" style={{ display: 'none' }} />
        <div className="flex items-center gap-1" role="group" aria-label={t('plot.normal.dragAria')}>
          <span className="text-muted">{t('plot.normal.dragTo')}</span>
          {(['select', 'zoom'] as const).map(m => (
            <button key={m} onClick={() => setWfDrag(m)} aria-pressed={wfDrag === m}
              className={`px-1.5 py-0.5 rounded border transition-colors ${wfDrag === m ? 'bg-teal/20 border-teal/50 text-teal' : 'border-border text-muted hover:text-white'}`}>
              {m === 'select' ? t('plot.normal.select') : t('plot.normal.zoom')}
            </button>
          ))}
        </div>
        {wf.peak !== undefined && (
          <span
            className={`tabular-nums ${wf.peak >= 0.999 ? 'text-orange font-semibold' : 'text-muted'}`}
            title={t('plot.normal.peakTitle')}>
            {t('plot.normal.peakLevel', { db: wf.peak > 0 ? (20 * Math.log10(wf.peak)).toFixed(1) : '−∞' })}{wf.peak >= 0.999 ? ` · ${t('plot.normal.clipping')}` : ''}
          </span>
        )}
        {wfPins.length > 0 && (
          <button onClick={() => setWfPins([])}
            className="ml-auto px-2 py-0.5 text-muted hover:text-white border border-border rounded transition-colors">
            {t(wfPins.length > 1 ? 'plot.pins.clearMany' : 'plot.pins.clearOne', { n: wfPins.length })}
          </button>
        )}
      </div>
      <div className={pickCls(mv === 'time')} {...rightButtonFree}>
      <Plot data={wfData}
        layout={{ ...BASE_LAYOUT,
          xaxis: { ...BASE_LAYOUT.xaxis, title: t('plot.axis.time'), ...(wfRange.current ? { range: wfRange.current, autorange: false } : {}) },
          yaxis: { ...BASE_LAYOUT.yaxis, title: isCalibrated ? t('plot.axis.pressure') : t('plot.axis.amplitude') },
          shapes: sectionShape,
          annotations: wfPins.map(p => makePinAnnotation(p, false, '.3f', '.4f')),
          dragmode: wfDrag, selectdirection: 'h',
          newselection: { mode: 'gradual' },
          activeselection: { fillcolor: 'rgba(80,184,158,0.10)', opacity: 0.3 },
          showlegend: showLegend || wfStereo, legend: LEGEND_INSIDE } as any}
        config={PLOT_CONFIG} className="w-full h-full" useResizeHandler
        onClick={(evt: any) => { const pt = evt.points?.[0]; if (!pt) return; setWfPins(p => [...p, {x: pt.x, y: pt.y}]) }}
        onSelected={dragSection}
        onInitialized={(_f: any, gd: any) => { wfGraph.current = gd; drawCursor.current() }}
        onUpdate={(_f: any, gd: any) => { wfGraph.current = gd; drawCursor.current() }}
        onRelayout={(e: any) => {
          if (e?.dragmode === 'select' || e?.dragmode === 'zoom' || e?.dragmode === 'pan') setWfDrag(e.dragmode)
          if (e?.['xaxis.range[0]'] != null) wfRange.current = [e['xaxis.range[0]'], e['xaxis.range[1]']]
          else if (e?.['xaxis.range']) wfRange.current = e['xaxis.range']
          else if (e?.['xaxis.autorange']) wfRange.current = null
          drawCursor.current()
        }}
        style={{ width:'100%', height:'100%' }} />
      <div ref={cursorLine} className="absolute left-0 w-[1.5px] bg-orange pointer-events-none"
        style={{ display: 'none', top: 0, height: 0 }} />
      </div>
      <div className={mv === 'freq' ? '' : 'hidden sm:block'}>
        <SpectrumBar
          x={spX} y={spY} nyquist={sp.freqs[sp.freqs.length - 1] ?? 20000} unit={specUnit} f0={f0} pins={spPins.length}
          onX={setSpX} onY={setSpY} onF0={setF0} onClearPins={() => setSpPins([])}
          spectrum={spectrumParams} used={sp.params} onSpectrum={setSpectrumParams}
        />
      </div>
      <div ref={spWrap} className={pickCls(mv === 'freq')} onContextMenu={openMenu} {...rightButtonFree}>
        <Plot data={spData}
          layout={{ ...BASE_LAYOUT,
            xaxis: { ...BASE_LAYOUT.xaxis, title: t('plot.axis.frequency'), type: 'log',
              ...(spX ? { range: [Math.log10(spX[0]), Math.log10(spX[1])], autorange: false } : {}) },
            yaxis: { ...BASE_LAYOUT.yaxis, title: t(sp.scaling === 'psd' ? 'plot.axis.psd' : 'plot.axis.level', { unit: specAxisUnit }),
              ...(spY ? { range: spY, autorange: false } : {}) },
            shapes: f0 ? harmonicShapes(f0, spFMax, C_ORANGE) : [],
            annotations: [
              ...spPins.map(p => makePinAnnotation(p, true, '.0f', '.1f', specUnit)),
              ...(f0 ? harmonicLabels(f0, spFMax, C_ORANGE) : []),
            ],
            showlegend: showLegend || stereo,
            legend: LEGEND_INSIDE } as any}
          config={PLOT_CONFIG} className="w-full h-full" useResizeHandler
          onInitialized={(_f: any, gd: any) => { spGraph.current = gd }}
          onUpdate={(_f: any, gd: any) => { spGraph.current = gd }}
          onRelayout={(e: any) => {
            if (e?.['xaxis.range[0]'] != null) setSpX([10 ** e['xaxis.range[0]'], 10 ** e['xaxis.range[1]']])
            else if (e?.['xaxis.autorange']) setSpX(null)
            if (e?.['yaxis.range[0]'] != null) setSpY([e['yaxis.range[0]'], e['yaxis.range[1]']])
            else if (e?.['yaxis.autorange']) setSpY(null)
          }}
          style={{ width:'100%', height:'100%' }} />
        {menu && (
          <PlotMenu left={menu.left} top={menu.top} items={menuItems(menu)} label={t('plot.menu.label')} onClose={closeMenu} />
        )}
      </div>
    </div>
  )
}
