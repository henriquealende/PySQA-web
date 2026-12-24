import { useEffect, useRef, useState } from 'react'
import Plot from '../Plot'
import { useStore } from '../../store/useStore'
import { audioElementRef, audioTimeListeners } from '../../hooks/useAudioPlayer'
import { fetchWaveform, fetchSpectrum } from '../../api/audioApi'
import { useCompare } from '../../hooks/useCompare'
import { useMultiFetch, slotData } from '../../hooks/useMultiFetch'
import { deltaOnAxis } from '../../utils/compare'
import { useT } from '../../i18n'
import { channelLabel } from '../../utils/channels'
import { channelStamp } from '../../utils/channelState'
import { LEGEND_TOP } from '../plotLegend'
import type { WaveformData, SpectrumData, Section } from '../../types'
import SectionBar, { sectionKey, toSection } from '../SectionBar'
import WaveStatsTable from '../WaveStatsTable'
import SpectrumBar, { SpectrumSummary } from '../SpectrumBar'
import Card from '../ui/Card'
import PlotMenu, { type MenuItem } from '../PlotMenu'
import { C_TEAL, C_ORANGE, C_RIGHT, C_VIOLET, PLOT_CONFIG, harmonicShapes, harmonicLabels, nearestPoint, nearestPeak, makePinAnnotation, useChartPick, pickCls, BASE_LAYOUT, rightButtonFree } from './common'
import { Spinner, ErrorMsg, SessionExpiredMsg, ChartSwitch } from './parts'
import { CompareLegend, FileErrors, MixedUnitsNote, useHiddenFiles, lineOf } from './compareParts'

export default function NormalView({ sessionId, audioId, section }: {
  sessionId: string; audioId: string; section: Section|null
}) {
  const t = useT()
  const { calibrations, fsVoltages, audioIsPlaying, setSection, spectrumParams, setSpectrumParams, deltaMode, setDeltaMode } = useStore()
  const cmp = useCompare()
  const spKey = JSON.stringify(spectrumParams)
  const isCalibrated = !!calibrations[audioId]
  const [hidden, toggleHidden] = useHiddenFiles()
  const [f0,    setF0]    = useState<number|null>(null)
  const [mv, setMv] = useChartPick()
  // The spectrum's parameters: a line of chips, opened with "Adjust" (issue #84); remembered in this browser
  const [spOpen, setSpOpen] = useState(() => { try { return localStorage.getItem('pysqa.spAdjust') === '1' } catch { return false } })
  const toggleSp = () => setSpOpen(o => { try { localStorage.setItem('pysqa.spAdjust', o ? '0' : '1') } catch { /* not remembered */ } return !o })
  // Range of the spectrum's axes, kept here because every re-render hands Plotly a fresh layout (null: automatic)
  const [spX, setSpX] = useState<[number, number] | null>(null)
  const [spY, setSpY] = useState<[number, number] | null>(null)
  const spGraph = useRef<any>(null)                       // the spectrum's Plotly graph
  const spWrap = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ left: number; top: number; f: number; level: number } | null>(null)
  const [spPins, setSpPins] = useState<{x: number; y: number}[]>([])
  const [wfPins, setWfPins] = useState<{x: number; y: number}[]>([])
  // What dragging on the waveform does: mark a section to analyse (default), or zoom / pan
  const [wfTouch, setWfTouch] = useState(false)      // a phone: the fingers move the waveform instead of the page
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

  // Every file of the comparison is loaded in parallel; each one keeps its own calibration and its own section
  const calStamp = (id: string) => `${sessionId}|${calibrations[id] ?? ''}|${fsVoltages[id] ?? ''}|${channelStamp(id)}`
  const wfSlots = useMultiFetch(cmp.ids, id => `${calStamp(id)}|${sectionKey(cmp.byId[id]?.section ?? null)}`,
    (id, signal) => fetchWaveform(sessionId, id, signal, cmp.byId[id]?.section ?? null))
  const spSlots = useMultiFetch(cmp.ids, id => `${calStamp(id)}|${sectionKey(cmp.byId[id]?.section ?? null)}|${spKey}`,
    (id, signal) => fetchSpectrum(sessionId, id, cmp.byId[id]?.section ?? null, spectrumParams, signal))
  const wf = slotData(wfSlots[audioId]), sp = slotData(spSlots[audioId])
  const mainSlot = [wfSlots[audioId], spSlots[audioId]].find(x => x?.status === 'error')
  const expired = cmp.ids.some(id => [wfSlots[id], spSlots[id]].some(x => x?.status === 'error' && x.expired))
  const err = expired ? '__session_expired__' : mainSlot?.status === 'error' ? mainSlot.error : ''
  const loadingIds = new Set(cmp.ids.filter(id => wfSlots[id]?.status === 'loading' || spSlots[id]?.status === 'loading'))

  if (err === '__session_expired__') return <SessionExpiredMsg />
  if (err) return <ErrorMsg msg={err} />
  if (!wf || !sp) return <Spinner />

  // Waveform. One file: both channels of a stereo file (left teal, right violet). Several files: every file in its own colour, overlaid with some
  // transparency (stacking one chart per file would not leave room for the spectrum, and the point of the overlay is to see the levels on one scale);
  // the right channel of a stereo file is dotted.
  const wfStereo = !!wf.channels && wf.channels.length > 1
  const wfTraces = (f: typeof cmp.list[number], d: WaveformData): Plotly.Data[] => {
    const stereo = !!d.channels && d.channels.length > 1
    const curves = stereo
      ? d.channels!.map((c, i) => ({ y: c.amplitude, color: i === 0 ? C_TEAL : C_VIOLET, tag: c.name, dot: i === 1 }))
      : [{ y: d.amplitude, color: C_TEAL, tag: d.channel_name ?? '', dot: false }]
    return curves.map(c => ({
      x: d.t, y: c.y, type: 'scatter' as const, mode: 'lines' as const,
      line: cmp.multi ? { color: f.color, width: 1, ...(c.dot ? { dash: 'dot' as const } : {}) } : { color: c.color, width: 1 },
      opacity: cmp.multi ? 0.6 : 1,
      name: cmp.multi ? `${f.letter} · ${f.short}${c.tag ? ` · ${c.tag}` : ''}` : c.tag ? channelLabel(c.tag, t) : t('plot.trace.waveform'),
      hovertemplate: '%{x:.3f} s — %{y:.4f}<extra></extra>',
    }))
  }
  // The loudest file is drawn first, so that a quieter one stays visible on top of it
  const wfData: Plotly.Data[] = cmp.list
    .flatMap(f => { const d = slotData(wfSlots[f.id]); return d && !hidden.has(f.id) ? [{ f, d }] : [] })
    .sort((x, y) => (y.d.peak ?? 0) - (x.d.peak ?? 0))
    .flatMap(({ f, d }) => wfTraces(f, d))

  const specCalibrated = sp.calibrated ?? false
  const specUnit = sp.unit ?? (specCalibrated ? 'dB SPL' : 'dBFS')
  // The label of the level axis states what the numbers are (the unit comes from the server, which knows the scaling it used)
  const specAxisUnit = specUnit === 'dB SPL' ? 'dB SPL re 20 µPa' : specUnit

  // A file with two channels draws one curve each (left orange, right blue); a mono file draws one.
  const stereo = !!sp.channels && sp.channels.length > 1
  const spCurves = stereo
    ? sp.channels!.map((c, i) => ({ x: c.peak_freqs ?? sp.freqs, y: c.magnitude_db, color: i === 0 ? C_ORANGE : C_RIGHT, name: channelLabel(c.name, t) }))
    : [{ x: sp.peak_freqs ?? sp.freqs, y: sp.magnitude_db, color: C_ORANGE, name: sp.channel_name ? channelLabel(sp.channel_name, t) : t('plot.trace.spectrum') }]
  const firstCurve = (d: SpectrumData) => (d.channels && d.channels.length > 1 ? d.channels[0].magnitude_db : d.magnitude_db)
  const spUnits = new Set(cmp.list.flatMap(f => { const d = slotData(spSlots[f.id]); return d ? [d.unit ?? (d.calibrated ? 'dB SPL' : 'dBFS')] : [] }))
  const mixedUnits = cmp.multi && spUnits.size > 1
  const delta = cmp.multi && deltaMode                       // every compared file minus A, in dB
  const spHover = (u: string) => `%{x:.1f} Hz — %{y:.${delta ? 2 : 1}f} ${u}<extra></extra>`
  const spData: Plotly.Data[] = !cmp.multi
    ? spCurves.map(c => ({
        x: c.x, y: c.y, type: 'scatter' as const, mode: 'lines' as const,
        line: { color: c.color, width: 1.2 }, name: c.name, hovertemplate: spHover(specUnit),
      }))
    : cmp.list.flatMap((f, fi): Plotly.Data[] => {
        const d = slotData(spSlots[f.id])
        if (!d || hidden.has(f.id)) return []
        const base = { type: 'scatter' as const, mode: 'lines' as const, line: lineOf(cmp, f, C_ORANGE, 1.3) }
        if (delta) {
          // Δ (X − A): the file's level minus A's, on A's frequency axis (the file is interpolated onto it); A itself is the zero line
          if (fi === 0) return []
          if ((d.calibrated ?? false) !== specCalibrated) return []     // no Δ between dB SPL and dBFS (#281): the note says why
          const diff = deltaOnAxis(sp.freqs, firstCurve(sp), d.freqs, firstCurve(d))
          return [{ ...base, x: sp.freqs, y: diff, name: `${f.letter} − A`, hovertemplate: spHover('dB') }]
        }
        const chans = d.channels && d.channels.length > 1 ? d.channels.map((c, i) => ({ x: c.peak_freqs ?? d.freqs, y: c.magnitude_db, tag: ` · ${c.name}`, dot: i === 1 })) : [{ x: d.peak_freqs ?? d.freqs, y: d.magnitude_db, tag: d.channel_name ? ` · ${d.channel_name}` : '', dot: false }]
        return chans.map(c => ({ ...base, ...(c.dot ? { line: { ...base.line, dash: 'dot' as const } } : {}), x: c.x, y: c.y, name: `${f.letter} · ${f.short}${c.tag}`, hovertemplate: spHover(d.unit ?? (d.calibrated ? 'dB SPL' : 'dBFS')) }))
      })


  // Statistics of the waveform: one row per channel of every file shown
  const statRows = (data: WaveformData, name: string, colors: string[]) => {
    const chans = data.channels && data.channels.length > 1 ? data.channels : null
    return chans
      ? chans.flatMap((c, i) => c.stats ? [{ name: `${name} · ${c.name}`, color: colors[i] ?? colors[0], stats: c.stats }] : [])
      : data.stats ? [{ name: data.channel_name ? `${name} · ${data.channel_name}` : name, color: colors[0], stats: data.stats }] : []
  }
  const fileName = cmp.ref?.name ?? ''
  const waveStatRows = cmp.multi
    ? cmp.list.flatMap(f => { const d = slotData(wfSlots[f.id]); return d ? statRows(d, `${f.letter} · ${f.short}`, [f.color, f.color]) : [] })
    : statRows(wf, fileName, [C_TEAL, C_VIOLET])

  // ── Cursors of the spectrum: right click opens a menu at the point pointed to ──────────────────────
  const spMags = spCurves[0].y, spFreqs = spCurves[0].x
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
    const pt = nearestPoint(spFreqs, spMags, m.f)
    const pk = nearestPeak(spFreqs, spMags, m.f)
    const hz = (v: number) => v.toFixed(v < 100 ? 1 : 0)
    return [
      // The pins read A's level, which is not what the chart shows in delta mode
      { label: pt ? t('plot.menu.pin', { f: hz(pt.x), y: pt.y.toFixed(1), unit: specUnit }) : '', disabled: !pt || delta, onClick: () => pt && setSpPins(p => [...p, pt]) },
      { label: pk ? t('plot.menu.peak', { f: hz(pk.x), y: pk.y.toFixed(1), unit: specUnit }) : '', disabled: !pk || delta, onClick: () => pk && setSpPins(p => [...p, pk]) },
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
    <div className="flex flex-col sm:h-full gap-1.5">
      <WaveStatsTable rows={waveStatRows} calibrated={!!wf.calibrated} section={wf.stats_section ?? null} />
      <CompareLegend cmp={cmp} hidden={hidden} onToggle={toggleHidden} loading={loadingIds}
        delta={{ on: deltaMode, onChange: setDeltaMode, title: t('cmp.deltaTip.spectrum') }} />
      <FileErrors cmp={cmp} slots={{ ...wfSlots, ...spSlots }} />
      <MixedUnitsNote show={mixedUnits} delta={delta} />
      <ChartSwitch value={mv} onChange={setMv} />
      <Card fill title={t('plot.card.waveform')} testId="card-waveform" className={mv === 'time' ? '' : 'hidden sm:flex'}
        right={
      <div className="flex items-center gap-2 flex-wrap justify-end">
        <span ref={cursorClock} className="font-mono tabular-nums text-orange shrink-0" style={{ display: 'none' }} />
        {/* a phone: only while the fingers move the chart */}
        <div className={`${wfTouch ? 'flex' : 'hidden sm:flex'} items-center gap-1`} role="group" aria-label={t('plot.normal.dragAria')}>
          <span className="text-muted">{t('plot.normal.dragTo')}</span>
          {(['select', 'zoom'] as const).map(m => (
            <button key={m} onClick={() => setWfDrag(m)} aria-pressed={wfDrag === m}
              className={`px-1.5 py-0.5 rounded border transition-colors ${wfDrag === m ? 'bg-teal/20 border-teal/50 text-teal' : 'border-border text-muted hover:text-fg'}`}>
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
            className="ml-auto px-2 py-0.5 text-muted hover:text-fg border border-border rounded transition-colors">
            {t(wfPins.length > 1 ? 'plot.pins.clearMany' : 'plot.pins.clearOne', { n: wfPins.length })}
          </button>
        )}
      </div>}>
      <div className={pickCls(true)} {...rightButtonFree}>
      <Plot data={wfData}
        layout={{ ...BASE_LAYOUT,
          xaxis: { ...BASE_LAYOUT.xaxis, title: t('plot.axis.time'), ...(wfRange.current ? { range: wfRange.current, autorange: false } : {}) },
          yaxis: { ...BASE_LAYOUT.yaxis, title: isCalibrated ? t('plot.axis.pressure') : t('plot.axis.amplitude') },
          shapes: sectionShape,
          annotations: wfPins.map(p => makePinAnnotation(p, false, '.3f', '.4f')),
          dragmode: wfDrag, selectdirection: 'h',
          newselection: { mode: 'gradual' },
          activeselection: { fillcolor: 'rgba(80,184,158,0.10)', opacity: 0.3 },
          showlegend: wfStereo && !cmp.multi, legend: LEGEND_TOP } as any}
        config={PLOT_CONFIG} className="w-full h-full" useResizeHandler
        touchOn={wfTouch} onTouchOn={setWfTouch}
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
      </Card>
      <Card fill title={t('plot.card.spectrum')} testId="card-spectrum" className={mv === 'freq' ? '' : 'hidden sm:flex'}
        right={<SpectrumSummary x={spX} f0={f0} pins={spPins.length} onF0={setF0} onClearPins={() => setSpPins([])}
          spectrum={spectrumParams} used={sp.params} open={spOpen} onToggle={toggleSp} />}>
      {spOpen && (
        <div className="pb-1.5 pt-0.5 border-b border-border/60 mb-1">
          <SpectrumBar
            x={spX} y={spY} nyquist={sp.freqs[sp.freqs.length - 1] ?? 20000} unit={specUnit} f0={f0} pins={spPins.length}
            onX={setSpX} onY={setSpY} onF0={setF0} onClearPins={() => setSpPins([])}
            spectrum={spectrumParams} used={sp.params} onSpectrum={setSpectrumParams}
          />
        </div>
      )}
      <div ref={spWrap} className={pickCls(true)} onContextMenu={openMenu} {...rightButtonFree}>
        <Plot data={spData}
          layout={{ ...BASE_LAYOUT,
            xaxis: { ...BASE_LAYOUT.xaxis, title: t('plot.axis.frequency'), type: 'log',
              ...(spX ? { range: [Math.log10(spX[0]), Math.log10(spX[1])], autorange: false } : {}) },
            yaxis: { ...BASE_LAYOUT.yaxis,
              title: delta ? t('cmp.deltaAxis', { unit: 'dB' }) : t(sp.scaling === 'psd' ? 'plot.axis.psd' : 'plot.axis.level', { unit: specAxisUnit }),
              ...(delta ? { zeroline: true, zerolinecolor: cmp.ref?.color, zerolinewidth: 1.5 } : {}),
              ...(spY ? { range: spY, autorange: false } : {}) },
            shapes: f0 ? harmonicShapes(f0, spFMax, C_ORANGE) : [],
            annotations: [
              ...spPins.map(p => makePinAnnotation(p, true, '.0f', '.1f', specUnit)),
              ...(f0 ? harmonicLabels(f0, spFMax, C_ORANGE) : []),
            ],
            showlegend: stereo && !cmp.multi,
            legend: LEGEND_TOP } as any}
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
      </Card>
    </div>
  )
}
