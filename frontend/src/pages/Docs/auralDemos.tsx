/** Animated figures of the Audio Preparation documentation. */
import { useMemo, useState } from 'react'
import { AMBER, BLUE, Chart, ORANGE, TEAL, ax, line } from './demos'
import { PlayButton, Range, Stats, gaussian, useL, useTicker } from './anim'

// ── The processing chain ──────────────────────────────────────────────────────

const BLOCKS = [
  { pt: 'Fonte', en: 'Source', dpt: 'A sua gravação; vários canais são somados em um.', den: 'Your recording; several channels are summed into one.' },
  { pt: 'Ambiente', en: 'Environment', dpt: 'A resposta ao impulso da sala acrescenta reflexões e reverberação.', den: 'The room impulse response adds reflections and reverberation.' },
  { pt: 'HRTF', en: 'HRTF', dpt: 'Um filtro para cada orelha dá a direção do som. Daqui em diante são dois canais.', den: 'One filter per ear gives the sound its direction. From here on there are two channels.' },
  { pt: 'Ruído', en: 'Noise', dpt: 'Ruído de fundo somado, diferente em cada orelha, na relação sinal-ruído escolhida.', den: 'Background noise added, different in each ear, at the chosen signal-to-noise ratio.' },
  { pt: 'Fone', en: 'Headphone', dpt: 'Compensa ou simula a resposta de um fone medido.', den: 'Compensates or simulates the response of a measured headphone.' },
  { pt: 'Nível', en: 'Level', dpt: 'O ganho final, para o arquivo tocar no nível-alvo no seu equipamento.', den: 'The final gain, so the file plays at the target level on your equipment.' },
]

export function ChainDemo() {
  const { l } = useL()
  const { ref, t, setT, playing, setPlaying, toggle } = useTicker(4)
  const PER = 2.5
  const i = Math.floor(t / PER) % BLOCKS.length
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <ol className="flex flex-wrap items-center gap-1.5 list-none">
        {BLOCKS.map((b, k) => (
          <li key={b.pt} className="flex items-center gap-1.5">
            {k > 0 && <span className={k <= i ? 'text-teal' : 'text-muted'} aria-hidden="true">→</span>}
            <button type="button" aria-current={k === i ? 'step' : undefined} onClick={() => { setPlaying(false); setT(k * PER + 0.01) }}
              className={`rounded-lg border px-3 py-2 text-xs ${k === i ? 'border-teal bg-teal text-dark font-semibold' : k < i ? 'border-teal/60 text-fg' : 'border-border text-muted'}`}>
              {l(b.pt, b.en)}
            </button>
          </li>
        ))}
      </ol>
      <p className="text-[13px] text-fg min-h-[40px]" aria-live={playing ? 'off' : 'polite'}>{l(BLOCKS[i].dpt, BLOCKS[i].den)}</p>
      <div><PlayButton playing={playing} onClick={toggle} /></div>
    </div>
  )
}

// ── Direction: time and level differences between the ears ────────────────────

const HEAD_A = 0.0875, C0 = 343

export function HrtfDemo() {
  const { l, n } = useL()
  const { ref, t, playing, toggle } = useTicker(24)
  const [az, setAz] = useState(60)
  const rad = az * Math.PI / 180
  const lateral = Math.asin(Math.abs(Math.sin(rad)))
  const itd = (HEAD_A / C0) * (lateral + Math.sin(lateral))              // Woodworth, seconds
  const side = Math.sin(rad) >= 0 ? 1 : -1                                // +1: source on the right
  const ildIllus = 8 * Math.abs(Math.sin(rad))                            // illustrative only
  const cx = 150, cy = 120, R = 95
  const sx = cx + R * Math.sin(rad), sy = cy - R * Math.cos(rad)
  const time = Array.from({ length: 400 }, (_, i) => -0.5 + i * 3 / 399)   // ms
  const burst = (delayMs: number, gain: number) => time.map((x) => {
    const u = x - delayMs
    return u < 0 ? 0 : gain * Math.exp(-u / 0.35) * Math.sin(2 * Math.PI * 2.5 * u)
  })
  const near = burst(0, 1), far = burst(itd * 1000, 10 ** (-ildIllus / 20))
  const right = side > 0 ? near : far, left = side > 0 ? far : near
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <Range label={l('Azimute da fonte', 'Source azimuth')} value={az} min={-180} max={180} step={5} show={`${az}°`} onChange={setAz} />
      <div className="grid md:grid-cols-2 gap-3 items-center">
        <div className="flex flex-col items-center gap-2">
          <svg viewBox="0 0 300 240" className="w-full max-w-[320px]" role="img"
            aria-label={l(`Cabeça vista de cima com a fonte a ${az} graus.`, `Head seen from above with the source at ${az} degrees.`)}>
            {[0, 1, 2].map((k) => {
              const u = ((t / 1.6) + k / 3) % 1
              return <circle key={k} cx={sx} cy={sy} r={12 + 110 * u} fill="none" stroke="rgb(var(--c-teal))" strokeOpacity={0.55 * (1 - u)} strokeWidth={2} />
            })}
            <path d={`M${cx - 7} ${cy - 22}L${cx} ${cy - 36}L${cx + 7} ${cy - 22}`} fill="rgb(var(--c-field))" />
            <circle cx={cx} cy={cy} r={24} fill="rgb(var(--c-surface))" stroke="rgb(var(--c-fg-soft))" strokeWidth={2} />
            <ellipse cx={cx - 27} cy={cy} rx={4} ry={9} fill="rgb(var(--c-orange))" />
            <ellipse cx={cx + 27} cy={cy} rx={4} ry={9} fill="rgb(var(--c-teal))" />
            <circle cx={sx} cy={sy} r={9} fill="rgb(var(--c-amber))" />
            <text x={cx} y={16} textAnchor="middle" fontSize={11} fill="rgb(var(--c-muted))">0° {l('(frente)', '(front)')}</text>
            <text x={286} y={cy + 4} textAnchor="end" fontSize={11} fill="rgb(var(--c-muted))">+90°</text>
            <text x={14} y={cy + 4} fontSize={11} fill="rgb(var(--c-muted))">−90°</text>
          </svg>
          <PlayButton playing={playing} onClick={toggle} />
        </div>
        <Chart height={260} data={[
          line(time, right.map((v) => v + 1.2), l('Orelha direita', 'Right ear'), TEAL),
          line(time, left.map((v) => v - 1.2), l('Orelha esquerda', 'Left ear'), ORANGE),
        ]} layout={{ xaxis: ax(l('Tempo (ms)', 'Time (ms)')), yaxis: ax(l('Sinal (deslocado)', 'Signal (offset)'), { showticklabels: false }), hovermode: 'closest' }} />
      </div>
      <Stats items={[
        { title: 'ITD (Woodworth)', value: `${n(itd * 1000, 2)} ms`, hint: l('diferença de tempo', 'time difference') },
        { title: l('Chega primeiro', 'Arrives first'), value: az === 0 || Math.abs(az) === 180 ? l('Juntas', 'Together') : side > 0 ? l('Direita', 'Right') : l('Esquerda', 'Left') },
        { title: l('Frente ou atrás?', 'Front or back?'), value: Math.abs(az) === 90 ? l('Ao lado', 'To the side') : Math.abs(az) < 90 ? l('À frente', 'In front') : l('Atrás', 'Behind'), hint: l('o ITD é igual dos dois jeitos', 'the ITD is the same both ways') },
      ]} />
    </div>
  )
}

// ── Room response and Schroeder decay ─────────────────────────────────────────

const RT = 4000, VOLUME = 45

export function DecayDemo() {
  const { l, n } = useL()
  const [t60, setT60] = useState(0.5)
  const [dist, setDist] = useState(1)
  const d = useMemo(() => {
    const len = Math.round(RT * t60 * 1.3), noise = gaussian(5)
    const dc = 0.057 * Math.sqrt(VOLUME / t60)
    const tail = Array.from({ length: len }, (_, i) => (i < 40 ? 0 : noise() * Math.exp(-6.9078 * i / RT / t60)))
    const et = tail.reduce((s, v) => s + v * v, 0)
    const h = tail.map((v) => v * (dist / dc) / Math.sqrt(et))           // reverberant / direct energy = (r / Dc)²
    h[0] = 1
    const edc = new Array<number>(len)
    let acc = 0
    for (let i = len - 1; i >= 0; i--) { acc += h[i] * h[i]; edc[i] = acc }
    const db = edc.map((v) => 10 * Math.log10(v / edc[0] + 1e-12))
    const t = h.map((_, i) => i / RT)
    const fit = (lo: number, hi: number) => {                            // slope of the curve between lo and hi dB -> 60 dB time
      const idx = db.map((v, i) => i).filter((i) => i >= 40 && db[i] <= lo && db[i] >= hi)
      const mx = idx.reduce((s, i) => s + t[i], 0) / idx.length, my = idx.reduce((s, i) => s + db[i], 0) / idx.length
      const b = idx.reduce((s, i) => s + (t[i] - mx) * (db[i] - my), 0) / idx.reduce((s, i) => s + (t[i] - mx) ** 2, 0)
      return { rt: -60 / b, x: [t[idx[0]], t[idx[idx.length - 1]]], y: [my + b * (t[idx[0]] - mx), my + b * (t[idx[idx.length - 1]] - mx)] }
    }
    const e50 = h.reduce((s, v, i) => s + (i < 0.05 * RT ? v * v : 0), 0)
    return { t, h, db, dc, t20: fit(-5, -25), c50: 10 * Math.log10(e50 / (edc[0] - e50)) }
  }, [t60, dist])
  return (
    <div className="flex flex-col gap-3">
      <Range label={l('Tempo de reverberação', 'Reverberation time')} value={t60} min={0.1} max={1.2} step={0.05} show={`${n(t60, 2)} s`} onChange={setT60} />
      <Range label={l('Distância da fonte', 'Source distance')} value={dist} min={0.2} max={5} step={0.1} show={`${n(dist, 1)} m`} onChange={setDist} />
      <Chart height={180} data={[line(d.t, d.h, 'h(t)', TEAL, { line: { color: TEAL, width: 1 } })]}
        layout={{ xaxis: ax(l('Tempo (s)', 'Time (s)')), yaxis: ax('h(t)', { range: [-0.6, 1.05] }), showlegend: false }} />
      <Chart height={260} data={[
        line(d.t, d.db, l('Curva de Schroeder', 'Schroeder curve'), ORANGE),
        line(d.t20.x, d.t20.y, l('Reta do T20 (−5 a −25 dB)', 'T20 line (−5 to −25 dB)'), AMBER, { line: { color: AMBER, width: 3, dash: 'dash' } }),
      ]} layout={{ xaxis: ax(l('Tempo (s)', 'Time (s)')), yaxis: ax('EDC (dB)', { range: [-60, 3] }), hovermode: 'closest' }} />
      <Stats items={[
        { title: 'T20', value: `${n(d.t20.rt, 2)} s` },
        { title: 'C50', value: `${n(d.c50, 1)} dB`, hint: l('energia até 50 ms contra o resto', 'energy up to 50 ms against the rest') },
        { title: l('Distância crítica', 'Critical distance'), value: `${n(d.dc, 2)} m`, hint: `V = ${VOLUME} m³` },
        { title: l('Domina', 'Dominates'), value: dist < d.dc ? l('Som direto', 'Direct sound') : l('Reverberação', 'Reverberation') },
      ]} />
    </div>
  )
}

// ── Headphone compensation with a limited boost ───────────────────────────────

export function HeadphoneDemo() {
  const { l, n } = useL()
  const [gmax, setGmax] = useState(12)
  const f = useMemo(() => Array.from({ length: 300 }, (_, i) => 100 * 100 ** (i / 299)), [])
  const bell = (x: number, f0: number, oct: number, g: number) => g * Math.exp(-((Math.log2(x / f0) / oct) ** 2))
  const m = f.map((x) => bell(x, 150, 1.2, 5) + bell(x, 3200, 0.5, 8) + bell(x, 7800, 0.18, -20) + bell(x, 5200, 0.3, -5))
  const c = m.map((v) => Math.min(-v, gmax))
  return (
    <div className="flex flex-col gap-3">
      <Range label={l('Reforço máximo', 'Maximum boost')} value={gmax} min={0} max={24} show={`${n(gmax)} dB`} onChange={setGmax} />
      <Chart height={300} data={[
        line(f, m, l('Resposta medida M(f)', 'Measured response M(f)'), BLUE),
        line(f, c, l('Correção C(f)', 'Correction C(f)'), ORANGE, { line: { color: ORANGE, width: 2, dash: 'dash' } }),
        line(f, m.map((v, i) => v + c[i]), l('Resultado M + C', 'Result M + C'), TEAL, { line: { color: TEAL, width: 3 } }),
      ]} layout={{ xaxis: ax(l('Frequência (Hz)', 'Frequency (Hz)'), { type: 'log' }), yaxis: ax(l('Nível (dB)', 'Level (dB)'), { range: [-24, 24] }), hovermode: 'x unified' }} />
    </div>
  )
}
