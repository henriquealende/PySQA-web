/**
 * Illustrations of the Glossary (issue #120): small SVG drawings computed here (no image files), one per term where a picture
 * helps. Colours follow the app: teal = time domain, orange = frequency domain, amber = envelope. Each drawing has a caption in
 * PT and EN, which is also its accessible name.
 */
import type { ReactNode } from 'react'
import { lineArt } from './glossaryArtMath'

type Lang = 'pt' | 'en'
const W = 320, H = 130
const TEAL = 'rgb(var(--c-teal))', ORANGE = 'rgb(var(--c-orange))', AMBER = 'rgb(var(--c-amber))', AXIS = 'rgb(var(--c-field))', TXT = 'rgb(var(--c-fg-soft))', DIM = 'rgb(var(--c-muted))'   // theme tokens (#56)

export type ArtKind =
  | 'loudness' | 'sharpness' | 'roughness' | 'fluctuation' | 'tonality' | 'tnr' | 'audibility' | 'ipm'
  | 'spl' | 'dbfs' | 'weighting' | 'percentile' | 'field' | 'spectrum' | 'octave' | 'spectrogram' | 'bark'
  | 'sampling' | 'envelope' | 'orders' | 'modulation'

export const ART_KINDS: ArtKind[] = ['loudness', 'sharpness', 'roughness', 'fluctuation', 'tonality', 'tnr', 'audibility', 'ipm',
  'spl', 'dbfs', 'weighting', 'percentile', 'field', 'spectrum', 'octave', 'spectrogram', 'bark', 'sampling', 'envelope', 'orders', 'modulation']

const T = ({ x, y, children, anchor = 'start', fill = TXT, size = 10 }: { x: number; y: number; children: ReactNode; anchor?: 'start' | 'middle' | 'end'; fill?: string; size?: number }) =>
  <text x={x} y={y} fontSize={size} fill={fill} textAnchor={anchor} fontFamily="Inter, system-ui, sans-serif"
    stroke="rgb(var(--c-surface))" strokeWidth={3} strokeLinejoin="round" paintOrder="stroke">{children}</text>

/** Plot box with an x axis and an optional y axis. */
const Axes = ({ x, y, yAxis = true, xInside = false }: { x?: string; y?: string; yAxis?: boolean; xInside?: boolean }) => (
  <g>
    <line x1={30} y1={108} x2={312} y2={108} stroke={AXIS} />
    {yAxis && <line x1={30} y1={10} x2={30} y2={108} stroke={AXIS} />}
    {x && <T x={312} y={xInside ? 102 : 122} anchor="end" fill={DIM}>{x}</T>}
    {y && <T x={4} y={14} fill={DIM}>{y}</T>}
  </g>
)

/** The drawings; `pt` picks the language of the labels. */
function drawing(kind: ArtKind, pt: boolean): ReactNode {
  const a = lineArt
  switch (kind) {
    case 'loudness': {
      // N = 2^((L - 40)/10) sone from 40 to 80 phon (1 kHz tone): doubles every 10 dB
      const pts = a.loudnessCurve()
      return (<g><Axes x={pt ? 'nível de um tom de 1 kHz (dB)' : 'level of a 1 kHz tone (dB)'} y="sone" xInside />
        <path d={a.path(pts)} fill="none" stroke={TEAL} strokeWidth={2} />
        {pts.filter((_, i) => i % 10 === 0).map(([x, y], i) => (
          <g key={i}><circle cx={x} cy={y} r={3} fill={TEAL} /><T x={x} y={y - 6} anchor="middle">{[1, 2, 4, 8, 16][i]}</T><T x={x} y={120} anchor="middle" fill={DIM}>{40 + 10 * i}</T></g>))}
      </g>)
    }
    case 'sharpness': {
      // two spectra on a log frequency axis: a dull one (falls with frequency) and a sharp one (strong highs); highs shaded
      const { dull, sharp, xHigh } = a.sharpnessSpectra()
      return (<g><Axes x={pt ? 'frequência →' : 'frequency →'} />
        <rect x={xHigh} y={10} width={312 - xHigh} height={98} fill={ORANGE} opacity={0.08} />
        <T x={(xHigh + 312) / 2} y={22} anchor="middle" fill={ORANGE}>{pt ? 'agudos pesam mais' : 'highs weigh more'}</T>
        <path d={a.path(dull)} fill="none" stroke={DIM} strokeWidth={1.5} />
        <path d={a.path(sharp)} fill="none" stroke={ORANGE} strokeWidth={2} />
        <T x={40} y={60} fill={DIM}>{pt ? 'abafado' : 'dull'}</T><T x={250} y={48} fill={ORANGE} anchor="end">{pt ? 'agudo' : 'sharp'}</T>
      </g>)
    }
    case 'roughness':
    case 'fluctuation': {
      // the same 0.5 s window: 70 Hz modulation (roughness) against 4 Hz (fluctuation strength)
      const fm = kind === 'roughness' ? 70 : 4
      const { fill, env } = a.amWave(fm, 1)
      return (<g><Axes x="0,5 s" yAxis={false} />
        <path d={fill} fill={TEAL} opacity={0.35} />
        <path d={env} fill="none" stroke={AMBER} strokeWidth={1.5} />
        <T x={312} y={14} anchor="end" fill={AMBER}>{pt ? `o volume oscila ${fm} vezes por segundo` : `the volume swings ${fm} times a second`}</T>
      </g>)
    }
    case 'modulation': {
      const rows = [0, 0.5, 1].map((m, i) => ({ m, ...a.amWave(6, m, 12 + i * 33, 28) }))
      return (<g>
        {rows.map((r, i) => (<g key={i}><path d={r.fill} fill={TEAL} opacity={0.35} /><path d={r.env} fill="none" stroke={AMBER} strokeWidth={1.2} />
          <T x={4} y={30 + i * 33} fill={TXT}>m = {String(r.m).replace('.', pt ? ',' : '.')}</T></g>))}
      </g>)
    }
    case 'tonality':
    case 'tnr':
    case 'audibility': {
      const { noise, peakX, peakY, floorY } = a.toneInNoise()
      return (<g><Axes x={pt ? 'frequência →' : 'frequency →'} y="dB" />
        <path d={a.path(noise)} fill="none" stroke={ORANGE} strokeWidth={1.5} />
        {kind === 'tonality' && <T x={peakX + 8} y={peakY + 4} fill={ORANGE}>{pt ? 'tom' : 'tone'}</T>}
        {kind === 'tnr' && (<g>
          <line x1={peakX - 22} y1={floorY} x2={peakX + 22} y2={floorY} stroke={TXT} strokeDasharray="3 3" />
          <line x1={peakX + 14} y1={peakY} x2={peakX + 14} y2={floorY} stroke={TXT} markerEnd="url(#gl-arrow)" markerStart="url(#gl-arrow)" />
          <T x={peakX + 20} y={(peakY + floorY) / 2 + 4}>{pt ? 'TNR: tom − ruído (dB)' : 'TNR: tone − noise (dB)'}</T></g>)}
        {kind === 'audibility' && (<g>
          <line x1={peakX - 40} y1={floorY - 14} x2={peakX + 40} y2={floorY - 14} stroke={AMBER} strokeDasharray="4 3" />
          <T x={peakX - 44} y={floorY - 18} anchor="end" fill={AMBER}>{pt ? 'limiar' : 'threshold'}</T>
          <line x1={peakX + 14} y1={peakY} x2={peakX + 14} y2={floorY - 14} stroke={TXT} markerEnd="url(#gl-arrow)" markerStart="url(#gl-arrow)" />
          <T x={peakX + 20} y={(peakY + floorY - 14) / 2 + 4}>ΔL</T></g>)}
      </g>)
    }
    case 'ipm': {
      const { fill } = a.impulses()
      return (<g><Axes x={pt ? 'tempo →' : 'time →'} yAxis={false} />
        <path d={fill} fill={TEAL} opacity={0.6} />
        <T x={312} y={14} anchor="end" fill={TEAL}>{pt ? 'batidas acima do fundo' : 'knocks above the background'}</T>
      </g>)
    }
    case 'spl':
    case 'dbfs': {
      const marks = kind === 'spl'
        ? [[0, pt ? 'limiar da audição' : 'threshold of hearing'], [30, pt ? 'quarto silencioso' : 'quiet bedroom'], [60, pt ? 'conversa' : 'conversation'],
            [85, pt ? '8 h de trabalho' : '8 h at work'], [94, pt ? 'calibrador (1 Pa)' : 'calibrator (1 Pa)'], [120, pt ? 'dor' : 'pain']] as [number, string][]
        : [[0, pt ? 'máximo do arquivo' : 'largest value in the file'], [-6, pt ? 'metade da amplitude' : 'half the amplitude'], [-20, pt ? 'um décimo' : 'a tenth'], [-60, pt ? 'um milésimo' : 'a thousandth']] as [number, string][]
      const lo = kind === 'spl' ? 0 : -60, hi = kind === 'spl' ? 120 : 0
      const x = (v: number) => 20 + ((v - lo) / (hi - lo)) * 280
      return (<g>
        <line x1={20} y1={64} x2={300} y2={64} stroke={kind === 'spl' ? TEAL : ORANGE} strokeWidth={3} strokeLinecap="round" />
        {kind === 'dbfs' && <rect x={300} y={54} width={16} height={20} fill={ORANGE} opacity={0.2} />}
        {marks.map(([v, label], i) => (<g key={v}>
          <line x1={x(v)} y1={58} x2={x(v)} y2={70} stroke={TXT} />
          <T x={x(v)} y={50 - (i % 2) * 22} anchor={i === 0 ? 'start' : i === marks.length - 1 ? 'end' : 'middle'} fill={TXT}>{label}</T>
          <T x={x(v)} y={86} anchor="middle" fill={DIM}>{`${v}`}</T></g>))}
        <T x={160} y={112} anchor="middle" fill={DIM}>{kind === 'spl' ? 'dB SPL' : 'dBFS'}</T>
      </g>)
    }
    case 'weighting': {
      const { A, C, ticks } = a.weightingCurves()
      return (<g><Axes x="Hz" y="dB" xInside />
        <line x1={30} y1={a.wy(0)} x2={312} y2={a.wy(0)} stroke={AXIS} strokeDasharray="2 3" />
        <path d={a.path(C)} fill="none" stroke={DIM} strokeWidth={1.5} />
        <path d={a.path(A)} fill="none" stroke={ORANGE} strokeWidth={2} />
        <T x={300} y={a.wy(0) - 4} anchor="end" fill={DIM}>C</T><T x={60} y={64} fill={ORANGE}>A</T>
        {ticks.map(([x, l]) => <T key={l} x={x} y={120} anchor="middle" fill={DIM}>{l}</T>)}
        <T x={26} y={a.wy(0) + 4} anchor="end" fill={DIM}>0</T><T x={26} y={a.wy(-40) + 4} anchor="end" fill={DIM}>−40</T>
      </g>)
    }
    case 'percentile': {
      const { curve, y5, y90 } = a.levelSeries()
      return (<g><Axes x={pt ? 'tempo →' : 'time →'} />
        <path d={a.path(curve)} fill="none" stroke={TEAL} strokeWidth={1.3} />
        <line x1={30} y1={y5} x2={230} y2={y5} stroke={AMBER} strokeDasharray="4 3" /><T x={234} y={y5 + 4} fill={AMBER}>{pt ? 'L5: picos' : 'L5: peaks'}</T>
        <line x1={30} y1={y90} x2={230} y2={y90} stroke={TXT} strokeDasharray="4 3" /><T x={234} y={y90 + 4} fill={TXT}>{pt ? 'L90: fundo' : 'L90: background'}</T>
      </g>)
    }
    case 'field': {
      const head = (cx: number) => (<g><circle cx={cx} cy={62} r={14} fill="none" stroke={TXT} strokeWidth={1.5} /><path d={`M${cx - 5} ${48} L${cx} ${41} L${cx + 5} ${48}`} fill="none" stroke={TXT} /></g>)
      const arrows = Array.from({ length: 8 }, (_, i) => i * Math.PI / 4)
      return (<g>
        {head(80)}<line x1={80} y1={8} x2={80} y2={38} stroke={TEAL} strokeWidth={2} markerEnd="url(#gl-arrow)" />
        <T x={80} y={124} anchor="middle">{pt ? 'campo livre: de uma direção' : 'free field: one direction'}</T>
        {head(240)}{arrows.map((t) => { const c = Math.cos(t), s = Math.sin(t); return <line key={t} x1={240 + 44 * c} y1={62 + 44 * s} x2={240 + 22 * c} y2={62 + 22 * s} stroke={TEAL} strokeWidth={1.5} markerEnd="url(#gl-arrow)" /> })}
        <T x={240} y={124} anchor="middle">{pt ? 'campo difuso: de todas' : 'diffuse field: from all'}</T>
      </g>)
    }
    case 'spectrum': {
      const { noise } = a.toneInNoise(3)
      return (<g><Axes x={pt ? 'graves → agudos' : 'bass → treble'} y="dB" /><path d={a.path(noise)} fill="none" stroke={ORANGE} strokeWidth={1.5} /></g>)
    }
    case 'octave': {
      const bars = a.octaveBars()
      return (<g><Axes x={pt ? 'bandas de 1/3 de oitava' : 'one-third octave bands'} y="dB" />
        {bars.map(([x, y, w], i) => <rect key={i} x={x} y={y} width={w} height={108 - y} fill={ORANGE} opacity={0.7} />)}</g>)
    }
    case 'spectrogram': {
      const cells = a.spectrogramCells()
      return (<g><Axes x={pt ? 'tempo →' : 'time →'} y={pt ? 'freq.' : 'freq.'} />
        {cells.map(([x, y, w, h, v], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={ORANGE} opacity={v} />)}</g>)
    }
    case 'bark': {
      const { curve, ticks } = a.barkCurve()
      return (<g><Axes x="Hz" y="Bark" xInside /><path d={a.path(curve)} fill="none" stroke={ORANGE} strokeWidth={2} />
        {ticks.map(([x, l]) => <T key={l} x={x} y={120} anchor="middle" fill={DIM}>{l}</T>)}
        <T x={26} y={a.by(24) + 4} anchor="end" fill={DIM}>24</T><T x={26} y={a.by(12) + 4} anchor="end" fill={DIM}>12</T>
      </g>)
    }
    case 'sampling': {
      const { wave, dots } = a.sampled()
      return (<g><Axes x={pt ? 'tempo →' : 'time →'} yAxis={false} />
        <path d={a.path(wave)} fill="none" stroke={DIM} strokeWidth={1.2} />
        {dots.map(([x, y], i) => <g key={i}><line x1={x} y1={60} x2={x} y2={y} stroke={TEAL} opacity={0.5} /><circle cx={x} cy={y} r={2.5} fill={TEAL} /></g>)}
        <T x={312} y={14} anchor="end" fill={TEAL}>{pt ? 'cada ponto é uma amostra' : 'each dot is a sample'}</T>
      </g>)
    }
    case 'envelope': {
      const { fill, env } = a.burstWave()
      return (<g><Axes x={pt ? 'tempo →' : 'time →'} yAxis={false} /><path d={fill} fill={TEAL} opacity={0.35} /><path d={env} fill="none" stroke={AMBER} strokeWidth={2} />
        <T x={312} y={14} anchor="end" fill={AMBER}>{pt ? 'envelope' : 'envelope'}</T></g>)
    }
    case 'orders': {
      // f = k · RPM / 60 from 1000 to 4000 RPM: every order is a straight line through the origin
      const lines = [1, 2, 3, 4].map((k) => [k, a.path([[30, 108 - 5.9 * k], [312, 108 - 23.5 * k]])] as const)
      return (<g><Axes x="RPM →" y="Hz" />
        {lines.map(([k, d]) => (<g key={k}><path d={d} stroke={ORANGE} strokeWidth={k === 2 ? 2.4 : 1.4} fill="none" opacity={k === 2 ? 1 : 0.6} />
          <T x={314} y={108 - 24 * k + 4} fill={ORANGE}>{k}</T></g>))}
        <T x={40} y={20} fill={TXT}>{pt ? 'ordem k: k vezes por volta' : 'order k: k times per revolution'}</T>
      </g>)
    }
  }
}

const CAPTIONS: Record<ArtKind, { pt: string; en: string }> = {
  loudness: { pt: 'A loudness dobra a cada 10 dB a mais (tom de 1 kHz).', en: 'Loudness doubles for every 10 dB more (1 kHz tone).' },
  sharpness: { pt: 'Dois espectros: o agudo tem mais energia nas frequências altas, que pesam mais na agudeza.', en: 'Two spectra: the sharp one has more energy at high frequencies, which weigh more in sharpness.' },
  roughness: { pt: 'Meio segundo de um tom modulado a 70 Hz: oscilações rápidas demais para contar.', en: 'Half a second of a tone modulated at 70 Hz: swings too fast to count.' },
  fluctuation: { pt: 'O mesmo meio segundo com modulação a 4 Hz: dá para contar as batidas.', en: 'The same half second modulated at 4 Hz: the beats can be counted.' },
  modulation: { pt: 'Profundidade de modulação 0, 0,5 e 1: o volume não oscila, oscila pela metade, vai a zero.', en: 'Modulation depth 0, 0.5 and 1: the volume does not swing, swings halfway, goes to zero.' },
  tonality: { pt: 'Um tom aparece como um pico estreito acima do ruído.', en: 'A tone shows as a narrow peak above the noise.' },
  tnr: { pt: 'TNR: a diferença entre o tom e o ruído em volta dele.', en: 'TNR: the difference between the tone and the noise around it.' },
  audibility: { pt: 'ΔL: quanto o tom passa do limiar em que começa a ser ouvido.', en: 'ΔL: how far the tone goes above the threshold where it starts to be heard.' },
  ipm: { pt: 'Impulsos que se destacam de um fundo contínuo.', en: 'Impulses standing out from a steady background.' },
  spl: { pt: 'A escala de dB SPL com sons conhecidos.', en: 'The dB SPL scale with familiar sounds.' },
  dbfs: { pt: 'dBFS: tudo fica abaixo de 0, o maior valor que o arquivo guarda.', en: 'dBFS: everything is below 0, the largest value the file holds.' },
  weighting: { pt: 'Curvas de ponderação A e C (IEC 61672-1): A corta os graves.', en: 'A and C weighting curves (IEC 61672-1): A cuts the bass.' },
  percentile: { pt: 'Um nível ao longo do tempo: os picos (L5, N5) e o fundo (L90).', en: 'A level over time: the peaks (L5, N5) and the background (L90).' },
  field: { pt: 'Campo livre e campo difuso.', en: 'Free field and diffuse field.' },
  spectrum: { pt: 'Um espectro: picos são tons, o resto é ruído.', en: 'A spectrum: peaks are tones, the rest is noise.' },
  octave: { pt: 'O mesmo som em bandas de 1/3 de oitava.', en: 'The same sound in one-third octave bands.' },
  spectrogram: { pt: 'Espectrograma de um tom que sobe: tempo na horizontal, frequência na vertical.', en: 'Spectrogram of a rising tone: time across, frequency up.' },
  bark: { pt: 'Escala Bark: as bandas são estreitas nos graves e largas nos agudos.', en: 'Bark scale: the bands are narrow in the bass and wide in the treble.' },
  sampling: { pt: 'Amostragem: o arquivo guarda o valor do som em instantes regulares.', en: 'Sampling: the file keeps the value of the sound at regular instants.' },
  envelope: { pt: 'O envelope (âmbar) contorna a onda (verde).', en: 'The envelope (amber) outlines the wave (green).' },
  orders: { pt: 'Ordens: a frequência de cada uma sobe junto com a rotação.', en: 'Orders: the frequency of each one rises with the speed.' },
}

/** One illustration with its caption. */
export default function GlossaryArt({ kind, lang }: { kind: ArtKind; lang: Lang }) {
  const caption = CAPTIONS[kind][lang]
  return (
    <figure className="flex flex-col gap-1 w-full max-w-[340px] shrink-0" data-testid={`glossary-art-${kind}`}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={caption} className="w-full h-auto rounded-lg bg-dark/60 border border-border">
        <defs>
          <marker id="gl-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill={TXT} />
          </marker>
        </defs>
        {drawing(kind, lang === 'pt')}
      </svg>
      <figcaption className="text-xs text-muted leading-snug">{caption}</figcaption>
    </figure>
  )
}

export { CAPTIONS as ART_CAPTIONS }
