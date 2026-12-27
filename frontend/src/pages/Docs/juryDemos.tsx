/** Animated figures of the listening test documentation. */
import { useState } from 'react'
import { AMBER, Chart, ORANGE, TEAL, ax, line } from './demos'
import { Choice, PlayButton, Range, Stats, useL, useTicker } from './anim'

const STEPS = [
  { pt: 'Consentimento', en: 'Consent', dpt: 'O texto escrito pelo pesquisador. Só continua quem concorda.', den: 'The text written by the researcher. Only those who agree go on.' },
  { pt: 'Perguntas', en: 'Questions', dpt: 'Opcionais: faixa de idade e problema auditivo conhecido. Nada de nome ou contato.', den: 'Optional: age range and known hearing problem. No name or contact.' },
  { pt: 'Som de referência', en: 'Reference sound', dpt: 'Tom de 1 kHz tão forte quanto o som mais forte: a hora de avisar se incomoda.', den: 'A 1 kHz tone as loud as the loudest sound: the moment to say if it is too much.' },
  { pt: 'Checagem do fone', en: 'Headphone check', dpt: 'Seis rodadas de três tons; cinco acertos passam.', den: 'Six rounds of three tones; five right answers pass.' },
  { pt: 'Ouvir todos', en: 'Hear all', dpt: 'Cada som uma vez, sem responder, para conhecer a faixa inteira.', den: 'Each sound once, without answering, to learn the whole range.' },
  { pt: 'Treino', en: 'Practice', dpt: 'De 0 a 5 ensaios que não contam.', den: '0 to 5 trials that do not count.' },
  { pt: 'Ensaios', en: 'Trials', dpt: 'A ordem é sorteada com uma semente; a resposta é salva a cada ensaio.', den: 'The order is drawn with a seed; every answer is saved.' },
  { pt: 'Fim', en: 'End', dpt: 'Agradecimento e, para o pesquisador, a confirmação de que as respostas foram salvas.', den: 'Thanks and, for the researcher, the confirmation that the answers were saved.' },
]

export function SessionDemo() {
  const { l } = useL()
  const { ref, t, setT, playing, setPlaying, toggle } = useTicker(4)
  const PER = 2.5
  const step = Math.floor(t / PER) % STEPS.length
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <ol className="grid grid-cols-2 md:grid-cols-4 gap-2 list-none">
        {STEPS.map((s, i) => (
          <li key={s.pt}>
            <button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => { setPlaying(false); setT(i * PER + 0.01) }}
              className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition-colors ${i === step ? 'border-teal bg-teal/15 text-fg' : i < step ? 'border-teal/40 text-fg-soft' : 'border-border text-muted'}`}>
              <span className="block text-[11px] text-muted">{i + 1}</span>{l(s.pt, s.en)}
            </button>
          </li>
        ))}
      </ol>
      <p className="text-[13px] text-fg min-h-[40px]" aria-live={playing ? 'off' : 'polite'}>{l(STEPS[step].dpt, STEPS[step].den)}</p>
      <div><PlayButton playing={playing} onClick={toggle} /></div>
    </div>
  )
}

export function HeadphoneCheckDemo() {
  const { l } = useL()
  const [out, setOut] = useState<'phones' | 'speakers'>('phones')
  const tones = [
    { pt: 'Tom normal', en: 'Normal tone', phones: 0, speakers: 0 },
    { pt: '6 dB mais fraco', en: '6 dB weaker', phones: -6, speakers: -6 },
    { pt: 'Fase invertida', en: 'Inverted phase', phones: 0, speakers: -18 },
  ]
  const weakest = out === 'phones' ? 1 : 2
  return (
    <div className="flex flex-col gap-3">
      <Choice label={l('Saída', 'Output')} value={out} onChange={setOut}
        options={[{ value: 'phones', label: l('Fones', 'Headphones') }, { value: 'speakers', label: l('Caixas de som', 'Loudspeakers') }]} />
      <div className="grid grid-cols-3 gap-3 items-end h-40">
        {tones.map((s, i) => (
          <div key={s.pt} className="flex flex-col items-center justify-end h-full gap-1">
            <span className={`text-[11px] font-semibold ${i === weakest ? 'text-orange' : 'text-transparent'}`}>{l('o mais fraco', 'the weakest')}</span>
            <div className={`w-14 rounded-t transition-all duration-500 ${i === weakest ? 'bg-orange' : 'bg-teal'}`} style={{ height: `${100 * 10 ** (s[out] / 30)}px` }} />
            <span className="text-[11px] text-muted text-center">{l(s.pt, s.en)}</span>
          </div>
        ))}
      </div>
      <p className="text-[13px] text-fg">
        {out === 'phones'
          ? l('No fone, cada orelha recebe só o seu canal: o tom mais fraco é o de −6 dB. Resposta certa.', 'With headphones each ear gets only its channel: the weakest tone is the −6 dB one. Right answer.')
          : l('Em caixas, os canais em oposição se cancelam no ar e o tom de fase invertida parece o mais fraco. O ouvinte erra.', 'Over loudspeakers the opposed channels cancel in the air and the inverted tone sounds weakest. The listener gets it wrong.')}
      </p>
    </div>
  )
}

export function BradleyTerryDemo() {
  const { l, n } = useL()
  const [a, setA] = useState(6)
  const [b, setB] = useState(3)
  const p = a / (a + b)
  const ratios = Array.from({ length: 101 }, (_, i) => 10 ** (-1 + i / 50))
  return (
    <div className="flex flex-col gap-3">
      <Range label={l('Força do som A', 'Strength of sound A')} value={a} min={1} max={10} step={0.5} show={n(a, 1)} onChange={setA} />
      <Range label={l('Força do som B', 'Strength of sound B')} value={b} min={1} max={10} step={0.5} show={n(b, 1)} onChange={setB} />
      <div className="flex h-9 rounded-lg overflow-hidden text-xs font-semibold text-dark" role="img"
        aria-label={l(`A é escolhido em ${n(p * 100)} % das vezes`, `A is chosen ${n(p * 100)} % of the time`)}>
        <div className="bg-teal flex items-center justify-center transition-all" style={{ width: `${p * 100}%` }}>A {n(p * 100)} %</div>
        <div className="bg-orange flex items-center justify-center transition-all" style={{ width: `${(1 - p) * 100}%` }}>B {n((1 - p) * 100)} %</div>
      </div>
      <Chart height={240} data={[
        line(ratios, ratios.map((r) => r / (1 + r)), 'P(A > B)', TEAL),
        { x: [a / b], y: [p], name: l('Seu par', 'Your pair'), type: 'scatter', mode: 'markers', marker: { size: 12, color: AMBER } },
      ]} layout={{ xaxis: ax(l('Razão entre as forças pA / pB', 'Strength ratio pA / pB'), { type: 'log' }), yaxis: ax('P(A > B)', { range: [0, 1] }), showlegend: false }} />
    </div>
  )
}

export function TriadDemo() {
  const { l, n } = useL()
  const [wins, setWins] = useState([true, true, false])      // A>B, B>C, A>C
  const pairs = [['A', 'B'], ['B', 'C'], ['A', 'C']]
  const pos: Record<string, [number, number]> = { A: [150, 34], B: [250, 164], C: [50, 164] }
  const winners = pairs.map(([x, y], i) => (wins[i] ? [x, y] : [y, x]))
  const count = (s: string) => winners.filter(([w]) => w === s).length
  const circular = ['A', 'B', 'C'].every((s) => count(s) === 1)
  return (
    <div className="grid md:grid-cols-2 gap-3 items-center">
      <svg viewBox="0 0 300 200" className="w-full max-w-[340px]" role="img"
        aria-label={circular ? l('Tríade circular', 'Circular triad') : l('Escolhas transitivas', 'Transitive choices')}>
        <defs><marker id="triad-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 0L10 5L0 10z" fill={circular ? 'rgb(var(--c-orange))' : 'rgb(var(--c-teal))'} /></marker></defs>
        {winners.map(([w, v]) => {
          const [x0, y0] = pos[w], [x1, y1] = pos[v], d = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / d, uy = (y1 - y0) / d
          return <line key={w + v} x1={x0 + 26 * ux} y1={y0 + 26 * uy} x2={x1 - 26 * ux} y2={y1 - 26 * uy}
            stroke={circular ? 'rgb(var(--c-orange))' : 'rgb(var(--c-teal))'} strokeWidth={2.5} markerEnd="url(#triad-head)" />
        })}
        {Object.entries(pos).map(([s, [x, y]]) => (
          <g key={s}><circle cx={x} cy={y} r={22} fill="rgb(var(--c-surface))" stroke="rgb(var(--c-field))" strokeWidth={2} />
            <text x={x} y={y + 5} textAnchor="middle" fontSize={15} fontWeight={600} fill="rgb(var(--c-fg))">{s}</text></g>
        ))}
      </svg>
      <div className="flex flex-col gap-2">
        {pairs.map(([x, y], i) => (
          <button key={x + y} type="button" onClick={() => setWins((w) => w.map((v, j) => (j === i ? !v : v)))}
            className="self-start px-3 py-1.5 rounded text-xs border border-field bg-panel text-fg hover:border-teal">
            {l(`Par ${x}–${y}: escolhido`, `Pair ${x}–${y}: chosen`)} <strong>{wins[i] ? x : y}</strong> ({l('trocar', 'swap')})
          </button>
        ))}
        <Stats items={[
          { title: l('Tríade', 'Triad'), value: circular ? l('Circular', 'Circular') : l('Transitiva', 'Transitive') },
          { title: 'ζ', value: n(circular ? 0 : 1, 1), hint: l('com 3 sons só há 0 ou 1', 'with 3 sounds only 0 or 1') },
        ]} />
        <p className="text-[12px] text-muted">{l('A seta sai do som escolhido. Das 8 combinações possíveis, só 2 são circulares: por isso quem escolhe ao acaso parece consistente em 75 % das vezes.',
          'The arrow leaves the chosen sound. Of the 8 possible combinations only 2 are circular: this is why a random chooser looks consistent 75 % of the time.')}</p>
      </div>
    </div>
  )
}
