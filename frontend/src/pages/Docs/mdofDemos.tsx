/** Animated figures of MDOF modal analysis: the stabilization diagram (real pLSCF results) and the mode shapes of the chain. */
import { useState } from 'react'
import { AMBER, BLUE, Chart, GREY, ORANGE, TEAL, ax, line } from './demos'
import { Choice, PlayButton, Range, Stats, useL, useTicker } from './anim'
import { MODAL_DEMO as D } from './demoModal'

const MAX_ORDER = D.orders.length
const CODES = [
  { code: 'o', symbol: 'circle-open', color: BLUE, pt: 'novo', en: 'new' },
  { code: 'f', symbol: 'triangle-up-open', color: ORANGE, pt: 'frequência estável', en: 'stable frequency' },
  { code: 's', symbol: 'cross', color: TEAL, pt: 'estável', en: 'stable' },
]

export function StabilizationDemo() {
  const { l, n } = useL()
  const { ref, t, setT, playing, setPlaying, toggle } = useTicker(5)
  // starts complete; the animation builds it up order by order and holds the full diagram for a while
  const step = Math.floor(t * 4) % (MAX_ORDER + 8)
  const order = t === 0 ? MAX_ORDER : Math.min(MAX_ORDER, step + 1)
  const poles = D.orders.slice(0, order).flatMap((o) => o.fn.map((f, i) => ({ f, order: o.order, z: o.zeta[i], code: o.code[i] })))
  const stable = poles.filter((p) => p.code === 's').length
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <PlayButton playing={playing} onClick={toggle} />
        <div className="flex-1 min-w-56">
          <Range label={l('Ordem do modelo até', 'Model order up to')} value={order} min={1} max={MAX_ORDER} show={n(order)}
            onChange={(v) => { setPlaying(false); setT((v - 1 + 0.01) / 4) }} />
        </div>
      </div>
      <Chart height={340} data={[
        { x: D.f, y: D.sum_db, name: l('Soma das FRFs', 'Sum of the FRFs'), type: 'scatter', mode: 'lines', line: { color: AMBER, width: 1.2 }, yaxis: 'y2', hoverinfo: 'skip' },
        ...CODES.map((c) => {
          const pts = poles.filter((p) => p.code === c.code)
          return { x: pts.map((p) => p.f), y: pts.map((p) => p.order), name: l(c.pt, c.en), type: 'scatter', mode: 'markers',
            marker: { size: 9, color: c.color, symbol: c.symbol, line: { color: c.color, width: 1.5 } },
            text: pts.map((p) => `ζ = ${n(p.z * 100, 2)} %`), hovertemplate: '%{x:.2f} Hz<br>%{text}' }
        }),
      ]} layout={{
        xaxis: ax(l('Frequência (Hz)', 'Frequency (Hz)'), { range: [10, 250] }),
        yaxis: ax(l('Ordem do modelo', 'Model order'), { range: [0, MAX_ORDER + 1] }),
        yaxis2: { overlaying: 'y', side: 'right', showgrid: false, showticklabels: false, zeroline: false },
        shapes: D.exact.fn.map((f) => ({ type: 'line', x0: f, x1: f, yref: 'paper', y0: 0, y1: 1, line: { color: GREY, width: 1, dash: 'dot' } })),
        hovermode: 'closest',
      }} />
      <Stats items={[
        { title: l('Polos no diagrama', 'Poles in the diagram'), value: n(poles.length) },
        { title: l('Estáveis (+)', 'Stable (+)'), value: n(stable) },
        ...D.exact.fn.slice(0, 2).map((f, i) => ({ title: l(`Modo exato ${i + 1}`, `Exact mode ${i + 1}`), value: `${n(f, 1)} Hz`, hint: `ζ = ${n(D.exact.zeta[i] * 100, 2)} %` })),
      ]} />
    </div>
  )
}

export function ModeShapeDemo() {
  const { l, n } = useL()
  const { ref, t, playing, toggle } = useTicker(24)
  const [mode, setMode] = useState(0)
  const shape = D.exact.shapes[mode]
  const phase = Math.sin(2 * Math.PI * t * 0.8)       // slow motion: the real frequencies are too fast to see
  const xs = [190, 340, 490].map((x, i) => x + 42 * shape[i] * (playing || t ? phase : 1))
  const spring = (x0: number, x1: number) => {
    const n0 = 9, pts = [`${x0},60`, `${x0 + 8},60`]
    for (let k = 1; k < n0; k++) pts.push(`${x0 + 8 + (x1 - x0 - 16) * k / n0},${k % 2 ? 48 : 72}`)
    pts.push(`${x1 - 8},60`, `${x1},60`)
    return pts.join(' ')
  }
  const ends = [20, ...xs.map((x) => x + 26)]
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Choice label={l('Modo', 'Mode')} value={mode} onChange={setMode}
          options={D.exact.fn.map((f, i) => ({ value: i, label: `${l('Modo', 'Mode')} ${i + 1}: ${n(f, 1)} Hz` }))} />
        <PlayButton playing={playing} onClick={toggle} />
      </div>
      <div className="overflow-x-auto">
        <svg viewBox="0 0 560 120" className="w-full min-w-[420px]" role="img"
          aria-label={l(`Cadeia de três massas vibrando no modo ${mode + 1}.`, `Chain of three masses vibrating in mode ${mode + 1}.`)}>
          <rect x={8} y={20} width={12} height={80} fill="rgb(var(--c-field))" />
          {xs.map((x, i) => <polyline key={i} points={spring(ends[i], x - 26)} fill="none" stroke="rgb(var(--c-muted))" strokeWidth={1.5} />)}
          {xs.map((x, i) => (
            <g key={i}>
              <line x1={[190, 340, 490][i]} x2={[190, 340, 490][i]} y1={18} y2={102} stroke="rgb(var(--c-field))" strokeDasharray="3 3" />
              <rect x={x - 26} y={36} width={52} height={48} rx={6} fill="rgb(var(--c-teal))" fillOpacity={0.9} />
              <text x={x} y={64} textAnchor="middle" fontSize={12} fill="rgb(var(--c-dark))" fontWeight={600}>m{i + 1}</text>
              <text x={[190, 340, 490][i]} y={116} textAnchor="middle" fontSize={11} fill="rgb(var(--c-muted))">ψ = {n(shape[i], 2)}</text>
            </g>
          ))}
        </svg>
      </div>
      <Chart height={200} data={[
        line([0, 1, 2, 3], [0, ...shape], l('Forma modal', 'Mode shape'), TEAL, { mode: 'lines+markers', marker: { size: 8, color: TEAL } }),
      ]} layout={{ xaxis: ax(l('Ponto (0 = parede)', 'Point (0 = wall)'), { dtick: 1 }), yaxis: ax('ψ', { range: [-1.15, 1.15] }), showlegend: false }} />
    </div>
  )
}
