/** Animated figures of the Post-Processing documentation: ramps, orders, batch flow and the robust batch reference. */
import { useMemo, useState } from 'react'
import { AMBER, Chart, ORANGE, TEAL, ax, line } from './demos'
import { PlayButton, Range, Stats, fft, useL, useTicker } from './anim'
import { refValue } from '../../utils/flowBatch'

// ── Ramps (fade): why a hard cut clicks ───────────────────────────────────────

const FS = 48000, TONE = 1000, BURST_MS = 40

/** Raised cosine up and down, sampled at the middle of each interval, as `fade_window` of the server. */
function fadeWindow(n: number, nRamp: number) {
  return Array.from({ length: n }, (_, i) => {
    const k = Math.min(i, n - 1 - i)
    return k < nRamp ? 0.5 * (1 - Math.cos(Math.PI * (k + 0.5) / nRamp)) : 1
  })
}

export function RampDemo() {
  const { l, n } = useL()
  const [ms, setMs] = useState(0)
  const d = useMemo(() => {
    const len = Math.round(BURST_MS * FS / 1000), w = fadeWindow(len, Math.round(ms * FS / 1000))
    const x = w.map((g, i) => g * Math.cos(2 * Math.PI * TONE * i / FS))        // starts on a crest: the worst cut
    const N = 16384, re = new Float64Array(N), im = new Float64Array(N)
    x.forEach((v, i) => { re[i] = v })
    fft(re, im)
    const f: number[] = [], mag: number[] = []
    for (let k = 0; k <= Math.round(8000 * N / FS); k++) { f.push(k * FS / N); mag.push(Math.hypot(re[k], im[k])) }
    const peak = Math.max(...mag)
    const db = mag.map((m) => Math.max(-120, 20 * Math.log10(m / peak + 1e-12)))
    return { x, w, f, db, far: Math.max(...db.filter((_, k) => f[k] >= 4000)) }
  }, [ms])
  const t = d.x.map((_, i) => i * 1000 / FS)
  return (
    <div className="flex flex-col gap-3">
      <Range label={l('Duração de cada rampa', 'Length of each ramp')} value={ms} min={0} max={15} step={0.5} show={`${n(ms, 1)} ms`} onChange={setMs} />
      <div className="grid md:grid-cols-2 gap-3">
        <Chart height={240} data={[
          line(t, d.x, l('Tom com rampas', 'Tone with ramps'), TEAL, { line: { color: TEAL, width: 1 } }),
          line(t, d.w, l('Janela da rampa', 'Ramp window'), AMBER, { line: { color: AMBER, width: 2, dash: 'dash' } }),
        ]} layout={{ xaxis: ax(l('Tempo (ms)', 'Time (ms)')), yaxis: ax(l('Amplitude', 'Amplitude'), { range: [-1.15, 1.25] }) }} />
        <Chart height={240} data={[line(d.f, d.db, l('Espectro', 'Spectrum'), ORANGE, { line: { color: ORANGE, width: 1.2 } })]}
          layout={{ xaxis: ax(l('Frequência (Hz)', 'Frequency (Hz)')), yaxis: ax(l('Nível re pico (dB)', 'Level re peak (dB)'), { range: [-100, 5] }), showlegend: false }} />
      </div>
      <Stats items={[
        { title: l('Maior nível acima de 4 kHz', 'Highest level above 4 kHz'), value: `${n(d.far)} dB`, hint: l('energia espalhada pelo corte: é o clique', 'energy spread by the cut: this is the click') },
        { title: l('Parte não atenuada', 'Untouched part'), value: `${n(BURST_MS - 2 * ms, 1)} ms`, hint: l(`de ${BURST_MS} ms de tom`, `of a ${BURST_MS} ms tone`) },
      ]} />
    </div>
  )
}

// ── Orders: the same run-up in Hz and in orders ───────────────────────────────

const ORDERS = [{ k: 1, db: 62 }, { k: 2, db: 74 }, { k: 4, db: 66 }]
const F_RES = 180, F_MAX = 420, RPM_LO = 900, RPM_HI = 6000
const orderLevel = (db: number, f: number) => db + 12 / (1 + ((f - F_RES) / 10) ** 2)

/** A line of a spectrum: a narrow stem from the floor. */
const stems = (peaks: { x: number; y: number }[], color: string, name: string) => ({
  x: peaks.flatMap((p) => [p.x, p.x, null]), y: peaks.flatMap((p) => [30, p.y, null]), name, type: 'scatter', mode: 'lines', line: { color, width: 4 },
})

export function OrdersDemo() {
  const { l, n } = useL()
  const { ref, t, setT, playing, setPlaying, toggle } = useTicker(15)
  const cycle = (t / 9) % 1
  const rpm = Math.round((RPM_LO + (RPM_HI - RPM_LO) * cycle) / 10) * 10
  const fr = rpm / 60
  const peaks = ORDERS.map((o) => ({ k: o.k, f: o.k * fr, db: orderLevel(o.db, o.k * fr) }))
  const resDb = 58
  const rpms = [RPM_LO, RPM_HI]
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <PlayButton playing={playing} onClick={toggle} />
        <div className="flex-1 min-w-56">
          <Range label={l('Rotação', 'Speed')} value={rpm} min={RPM_LO} max={RPM_HI - 10} step={10} show={`${n(rpm)} rpm`}
            onChange={(v) => { setPlaying(false); setT(9 * (v - RPM_LO) / (RPM_HI - RPM_LO)) }} />
        </div>
      </div>
      <Chart height={250} data={[
        ...ORDERS.map((o) => line(rpms, rpms.map((r) => o.k * r / 60), l(`Ordem ${o.k}`, `Order ${o.k}`), TEAL)),
        line(rpms, [F_RES, F_RES], l('Ressonância (180 Hz)', 'Resonance (180 Hz)'), AMBER, { line: { color: AMBER, width: 2, dash: 'dash' } }),
        line([rpm, rpm], [0, F_MAX], l('Rotação agora', 'Speed now'), ORANGE),
      ]} layout={{ xaxis: ax(l('Rotação (rpm)', 'Speed (rpm)'), { range: rpms }), yaxis: ax(l('Frequência (Hz)', 'Frequency (Hz)'), { range: [0, F_MAX] }), hovermode: 'closest' }} />
      <div className="grid md:grid-cols-2 gap-3">
        <Chart height={220} data={[
          stems(peaks.filter((p) => p.f <= F_MAX).map((p) => ({ x: p.f, y: p.db })), TEAL, l('Ordens', 'Orders')),
          stems([{ x: F_RES, y: resDb }], AMBER, l('Ressonância', 'Resonance')),
        ]} layout={{ xaxis: ax(l('Frequência (Hz): as ordens andam', 'Frequency (Hz): orders move'), { range: [0, F_MAX] }), yaxis: ax('dB', { range: [30, 92] }), showlegend: false }} />
        <Chart height={220} data={[
          stems(peaks.map((p) => ({ x: p.k, y: p.db })), TEAL, l('Ordens', 'Orders')),
          stems([{ x: F_RES / fr, y: resDb }].filter((p) => p.x <= 8), AMBER, l('Ressonância', 'Resonance')),
        ]} layout={{ xaxis: ax(l('Ordem: as ordens ficam paradas', 'Order: orders stand still'), { range: [0, 8] }), yaxis: ax('dB', { range: [30, 92] }), showlegend: false }} />
      </div>
      <Stats items={[
        { title: l('Frequência de rotação', 'Rotation frequency'), value: `${n(fr, 1)} Hz`, hint: 'rpm / 60' },
        ...ORDERS.map((o) => ({ title: l(`Ordem ${o.k}`, `Order ${o.k}`), value: `${n(o.k * fr, 0)} Hz` })),
      ]} />
    </div>
  )
}

// ── Batch flow: trunk, branches and batch blocks ──────────────────────────────

const BOX_W = 112, BOX_H = 34
type Node = { x: number; y: number; pt: string; en: string; kind: 'src' | 'proc' | 'ana' | 'batch' }
const NODES: Node[] = [
  { x: 4, y: 58, pt: 'Arquivos', en: 'Files', kind: 'src' },
  { x: 134, y: 58, pt: 'Recorte', en: 'Trim', kind: 'proc' },
  { x: 264, y: 58, pt: 'Passa-alta 10 Hz', en: 'High-pass 10 Hz', kind: 'proc' },
  { x: 402, y: 16, pt: 'Ponderação A', en: 'A-weighting', kind: 'proc' },
  { x: 532, y: 16, pt: 'Espectro 1/3', en: '1/3 spectrum', kind: 'ana' },
  { x: 402, y: 100, pt: 'Loudness', en: 'Loudness', kind: 'ana' },
  { x: 532, y: 100, pt: 'Limite / alvo', en: 'Limit / target', kind: 'batch' },
]
const PATHS = [[0, 1, 2, 3, 4], [0, 1, 2, 5, 6]]
const KIND = { src: 'rgb(var(--c-field))', proc: 'rgb(var(--c-teal))', ana: 'rgb(var(--c-orange))', batch: 'rgb(var(--c-amber))' }

export function FlowDiagram() {
  const { l } = useL()
  const { ref, t, playing, toggle } = useTicker(30)
  const at = (path: number[], u: number) => {
    const pts = path.map((i) => [NODES[i].x + BOX_W / 2, NODES[i].y + BOX_H / 2])
    const s = u * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(s)), a = s - i
    return [pts[i][0] + a * (pts[i + 1][0] - pts[i][0]), pts[i][1] + a * (pts[i + 1][1] - pts[i][1])]
  }
  const center = (i: number) => `${NODES[i].x + BOX_W / 2},${NODES[i].y + BOX_H / 2}`
  return (
    <div ref={ref} className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <svg viewBox="0 0 648 150" className="w-full min-w-[520px]" role="img"
          aria-label={l('Fluxo: os arquivos passam pelo tronco (recorte e passa-alta) e se dividem em dois ramos.',
            'Flow: the files go through the trunk (trim and high-pass) and split into two branches.')}>
          {PATHS.map((p, i) => <polyline key={i} points={p.map(center).join(' ')} fill="none" stroke="rgb(var(--c-field))" strokeWidth={2} />)}
          {PATHS.flatMap((p, b) => [0, 1, 2].map((k) => {
            const [x, y] = at(p, (t / 4 + k / 3 + b / 9) % 1)
            return <circle key={`${b}-${k}`} cx={x} cy={y} r={4.5} fill="rgb(var(--c-fg))" />
          }))}
          {NODES.map((nd) => (
            <g key={nd.pt}>
              <rect x={nd.x} y={nd.y} width={BOX_W} height={BOX_H} rx={8} fill="rgb(var(--c-surface))" stroke={KIND[nd.kind]} strokeWidth={2} />
              <text x={nd.x + BOX_W / 2} y={nd.y + BOX_H / 2 + 4} textAnchor="middle" fontSize={11} fill="rgb(var(--c-fg))">{l(nd.pt, nd.en)}</text>
            </g>
          ))}
          <text x={197} y={50} textAnchor="middle" fontSize={11} fill="rgb(var(--c-muted))">{l('tronco comum', 'common trunk')}</text>
          <text x={523} y={11} textAnchor="middle" fontSize={11} fill="rgb(var(--c-muted))">{l('ramo 1', 'branch 1')}</text>
          <text x={523} y={147} textAnchor="middle" fontSize={11} fill="rgb(var(--c-muted))">{l('ramo 2', 'branch 2')}</text>
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
        <PlayButton playing={playing} onClick={toggle} />
        {([['proc', 'Processamento', 'Processing'], ['ana', 'Análise', 'Analysis'], ['batch', 'Lote inteiro', 'Whole batch']] as const).map(([k, pt, en]) => (
          <span key={k} className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border-2" style={{ borderColor: KIND[k] }} />{l(pt, en)}</span>
        ))}
      </div>
    </div>
  )
}

// ── Robust reference: median against energy mean with bad parts in the batch ──

const GOOD = [60.2, 59.4, 60.9, 59.8, 60.4, 59.1, 60.7, 59.6, 60.1, 59.9, 60.5, 59.3, 60.0]
const BAD_AT = [2, 9, 5, 12, 0, 7]

export function RobustReferenceDemo() {
  const { l, n } = useL()
  const [bad, setBad] = useState(2)
  const [tol, setTol] = useState(3)
  const values = GOOD.map((v, i) => (BAD_AT.slice(0, bad).includes(i) ? v + 8 : v))
  const isBad = GOOD.map((_, i) => BAD_AT.slice(0, bad).includes(i))
  const run = (stat: 'median' | 'energy', reject: boolean) => {
    const ref = values.map((_, i) => refValue(values.filter((__, j) => j !== i), stat, reject, 'dB')!)
    const pass = values.map((v, i) => Math.abs(v - ref[i]) <= tol)
    return { ref, pass, escaped: pass.filter((p, i) => p && isBad[i]).length, rejected: pass.filter((p, i) => !p && !isBad[i]).length }
  }
  const panels = [
    { title: l('Média energética, sem regra de outlier', 'Energy mean, no outlier rule'), r: run('energy', false) },
    { title: l('Mediana, com regra de 3 MAD (padrão)', 'Median with the 3 MAD rule (default)'), r: run('median', true) },
  ]
  const x = values.map((_, i) => i + 1)
  return (
    <div className="flex flex-col gap-3">
      <Range label={l('Peças ruins no lote (+8 dB)', 'Bad parts in the batch (+8 dB)')} value={bad} min={0} max={6} show={`${bad} / ${GOOD.length}`} onChange={setBad} />
      <Range label={l('Tolerância do limite', 'Limit tolerance')} value={tol} min={1} max={6} step={0.5} show={`± ${n(tol, 1)} dB`} onChange={setTol} />
      <div className="grid md:grid-cols-2 gap-3">
        {panels.map(({ title, r }) => (
          <div key={title} className="flex flex-col gap-2">
            <p className="text-xs text-fg font-medium">{title}</p>
            <Chart height={230} data={[
              line(x, r.ref.map((v) => v + tol), l('Referência + tolerância', 'Reference + tolerance'), AMBER, { line: { color: AMBER, width: 1.5, dash: 'dash' } }),
              line(x, r.ref.map((v) => v - tol), l('Referência − tolerância', 'Reference − tolerance'), AMBER, { line: { color: AMBER, width: 1.5, dash: 'dash' } }),
              { x, y: values, name: l('Peça', 'Part'), type: 'scatter', mode: 'markers', marker: { size: 9, color: r.pass.map((p) => (p ? TEAL : ORANGE)), symbol: isBad.map((b) => (b ? 'x' : 'circle')) } },
            ]} layout={{ xaxis: ax(l('Peça', 'Part'), { dtick: 2 }), yaxis: ax('N5 (dB)', { range: [52, 76] }), showlegend: false, hovermode: 'closest' }} />
            <Stats items={[
              { title: l('Ruins aprovadas', 'Bad parts passed'), value: `${r.escaped} / ${bad}` },
              { title: l('Boas reprovadas', 'Good parts failed'), value: `${r.rejected} / ${GOOD.length - bad}` },
            ]} />
          </div>
        ))}
      </div>
    </div>
  )
}
