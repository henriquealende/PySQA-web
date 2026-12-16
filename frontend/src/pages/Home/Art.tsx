/**
 * Drawings that stand in for screenshots on the home page (issue #65: placeholders first, real captures later).
 * Each is a small SVG in the app's colours, 16:9, that suggests what the page shows. Decorative: aria-hidden.
 * The moving parts use the `home-*` classes of index.css, which stop when animations are reduced.
 */
import type { ReactElement } from 'react'
import type { ArtKind } from './content'

const TEAL = 'rgb(var(--c-teal))', ORANGE = 'rgb(var(--c-orange))', AMBER = 'rgb(var(--c-amber))', GRID = 'rgb(var(--c-border))', MUTED = 'rgb(var(--c-muted))'

/** A decaying, slightly irregular waveform as an SVG path. */
function wave(x0: number, x1: number, y: number, amp: number, cycles: number, seed = 1): string {
  const pts: string[] = []
  const n = 160
  for (let i = 0; i <= n; i++) {
    const u = i / n
    const env = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * u * 1.6 + seed))
    const v = Math.sin(2 * Math.PI * cycles * u) * env + 0.25 * Math.sin(2 * Math.PI * cycles * 3.1 * u + seed)
    pts.push(`${(x0 + (x1 - x0) * u).toFixed(1)},${(y - amp * v * 0.8).toFixed(1)}`)
  }
  return 'M' + pts.join(' L')
}

/** A waveform that repeats every 1200 units, so the hero background can slide by 1200 without a jump. */
function loopWave(y: number, amp: number, k: number, seed: number): string {
  const pts: string[] = []
  for (let x = 0; x <= 2400; x += 6) {
    const u = (2 * Math.PI * x) / 1200
    const v = Math.sin(k * u) * (0.6 + 0.4 * Math.sin(2 * u + seed)) + 0.2 * Math.sin(3 * k * u + seed)
    pts.push(`${x},${(y - amp * v).toFixed(1)}`)
  }
  return 'M' + pts.join(' L')
}

function Grid() {
  const lines = []
  for (let x = 20; x < 320; x += 40) lines.push(<line key={'x' + x} x1={x} y1={14} x2={x} y2={166} stroke={GRID} strokeWidth={0.6} />)
  for (let y = 30; y < 170; y += 34) lines.push(<line key={'y' + y} x1={12} y1={y} x2={308} y2={y} stroke={GRID} strokeWidth={0.6} />)
  return <g>{lines}</g>
}

function Record() {
  return (
    <g>
      <Grid />
      <path d={wave(20, 300, 90, 52, 14, 0.4)} fill="none" stroke={TEAL} strokeWidth={1.6} className="home-draw" />
      <circle cx={286} cy={30} r={7} fill={ORANGE} className="home-pulse" />
      <g transform="translate(24 128)">
        {Array.from({ length: 18 }, (_, i) => (
          <rect key={i} x={i * 9} y={0} width={6} height={22} rx={1.5} fill={i < 12 ? TEAL : i < 15 ? AMBER : ORANGE}
            opacity={0.85} className="home-eq" style={{ animationDelay: `${(i % 6) * 0.12}s` }} />
        ))}
      </g>
    </g>
  )
}

function Analyse() {
  // a spectrogram: columns of cells whose brightness follows a tone, its harmonic and some noise
  const cells = []
  for (let c = 0; c < 28; c++) {
    for (let r = 0; r < 12; r++) {
      const tone = Math.exp(-((r - 3 - Math.sin(c / 5)) ** 2) / 1.2) + 0.6 * Math.exp(-((r - 7 - 2 * Math.sin(c / 5)) ** 2) / 1.5)
      const v = Math.min(1, 0.12 + tone + 0.12 * Math.abs(Math.sin(c * 7.3 + r * 3.1)))
      cells.push(<rect key={`${c}-${r}`} x={16 + c * 10.4} y={150 - (r + 1) * 11} width={10} height={10.5}
        fill={v > 0.7 ? AMBER : v > 0.45 ? ORANGE : TEAL} opacity={0.15 + 0.85 * v} />)
    }
  }
  return (
    <g>
      {cells}
      <line x1={16} x2={16} y1={18} y2={150} stroke="#fff" strokeWidth={1.4} opacity={0.8} className="home-sweep" />
    </g>
  )
}

function Batch() {
  const rows = [0.82, 0.55, 0.68, 0.34, 0.9]
  return (
    <g>
      {rows.map((v, i) => (
        <g key={i} transform={`translate(18 ${22 + i * 28})`}>
          <rect width={62} height={18} rx={3} fill="rgb(var(--c-panel))" stroke={GRID} />
          <rect x={6} y={7} width={36 - i * 4} height={4} rx={2} fill={MUTED} opacity={0.6} />
          <rect x={72} width={210} height={18} rx={3} fill="rgb(var(--c-panel))" />
          <rect x={72} width={210 * v} height={18} rx={3} fill={v > 0.8 ? ORANGE : v > 0.5 ? AMBER : TEAL} opacity={0.85}
            className="home-grow" style={{ animationDelay: `${i * 0.12}s` }} />
        </g>
      ))}
    </g>
  )
}

function Frf() {
  // magnitude of a 2-mode system on log-like axes
  const pts: string[] = [], ph: string[] = []
  for (let i = 0; i <= 200; i++) {
    const f = 0.2 + i * 0.02
    const mode = (fn: number, z: number) => 1 / Math.hypot(1 - (f / fn) ** 2, 2 * z * f / fn)
    const h = mode(1.2, 0.04) + 0.6 * mode(3.0, 0.03)
    const x = 16 + i * 1.44
    pts.push(`${x.toFixed(1)},${(118 - 20 * Math.log10(h) * 1.6).toFixed(1)}`)
    ph.push(`${x.toFixed(1)},${(150 - 12 * Math.atan2(2 * 0.04 * f / 1.2, 1 - (f / 1.2) ** 2)).toFixed(1)}`)
  }
  return (
    <g>
      <Grid />
      <path d={'M' + pts.join(' L')} fill="none" stroke={ORANGE} strokeWidth={1.8} className="home-draw" />
      <path d={'M' + ph.join(' L')} fill="none" stroke={MUTED} strokeWidth={1.2} opacity={0.7} />
    </g>
  )
}

function Aural() {
  return (
    <g>
      <rect x={30} y={22} width={150} height={120} rx={4} fill="none" stroke={GRID} strokeWidth={1.4} />
      {[0, 1, 2].map((i) => (
        <circle key={i} cx={70} cy={82} r={16 + i * 22} fill="none" stroke={ORANGE} strokeWidth={1.2} className="home-ripple" style={{ animationDelay: `${i * 0.6}s` }} />
      ))}
      <circle cx={70} cy={82} r={5} fill={ORANGE} />
      <g transform="translate(232 82)" stroke={TEAL} strokeWidth={3} fill="none" strokeLinecap="round">
        <path d="M-26 6 A26 26 0 0 1 26 6" />
        <rect x={-32} y={2} width={11} height={22} rx={4} fill={TEAL} />
        <rect x={21} y={2} width={11} height={22} rx={4} fill={TEAL} />
      </g>
      <path d="M100 82 C150 60 180 100 200 84" fill="none" stroke={MUTED} strokeDasharray="4 4" />
    </g>
  )
}

function Jury() {
  return (
    <g>
      {(['A', 'B'] as const).map((l, i) => (
        <g key={l} transform={`translate(${46 + i * 124} 34)`}>
          <rect width={104} height={70} rx={10} fill="rgb(var(--c-panel))" stroke={i === 0 ? AMBER : GRID} strokeWidth={i === 0 ? 2 : 1} className={i === 0 ? 'home-pick' : undefined} />
          <text x={52} y={46} textAnchor="middle" fontSize={30} fontWeight={700} fill={i === 0 ? AMBER : MUTED}>{l}</text>
        </g>
      ))}
      <g transform="translate(46 124)">
        {Array.from({ length: 11 }, (_, i) => (
          <rect key={i} x={i * 21} y={0} width={18} height={18} rx={3} fill={i === 7 ? AMBER : 'rgb(var(--c-panel))'} stroke={GRID} />
        ))}
      </g>
    </g>
  )
}

function Docs() {
  return (
    <g>
      <rect x={34} y={18} width={110} height={142} rx={4} fill="rgb(var(--c-panel))" stroke={GRID} />
      {Array.from({ length: 9 }, (_, i) => <rect key={i} x={46} y={34 + i * 13} width={i % 3 === 0 ? 60 : 86} height={4} rx={2} fill={i % 3 === 0 ? TEAL : MUTED} opacity={i % 3 === 0 ? 0.9 : 0.45} />)}
      <g transform="translate(166 30)">
        <rect width={124} height={84} rx={4} fill="rgb(var(--c-panel))" stroke={GRID} />
        <path d={wave(8, 116, 42, 26, 5, 1.2)} fill="none" stroke={TEAL} strokeWidth={1.4} className="home-draw" />
      </g>
      <text x={228} y={146} textAnchor="middle" fontSize={15} fill={MUTED} fontStyle="italic">N = Σ N′(z)·Δz</text>
    </g>
  )
}

function Roadmap() {
  const phases = [1, 1, 1, 0.5, 0]
  return (
    <g>
      <line x1={36} x2={290} y1={90} y2={90} stroke={GRID} strokeWidth={3} strokeLinecap="round" />
      <line x1={36} x2={36 + 63.5 * 3.5} y1={90} y2={90} stroke={TEAL} strokeWidth={3} strokeLinecap="round" className="home-grow-x" />
      {phases.map((d, i) => (
        <g key={i} transform={`translate(${36 + i * 63.5} 90)`}>
          <circle r={11} fill={d === 1 ? TEAL : d > 0 ? AMBER : 'rgb(var(--c-panel))'} stroke={d > 0 ? 'none' : GRID} strokeWidth={2}
            className={d > 0 && d < 1 ? 'home-pulse' : undefined} />
          <rect x={-22} y={i % 2 ? 22 : -44} width={44} height={20} rx={4} fill="rgb(var(--c-panel))" stroke={GRID} />
        </g>
      ))}
    </g>
  )
}

const ART: Record<ArtKind, () => ReactElement> = {
  record: Record, analyse: Analyse, batch: Batch, frf: Frf, aural: Aural, jury: Jury, docs: Docs, roadmap: Roadmap,
}

export default function Art({ kind, className }: { kind: ArtKind; className?: string }) {
  const Draw = ART[kind]
  return (
    <svg viewBox="0 0 320 180" className={className} aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">
      <Draw />
    </svg>
  )
}

/** The moving background of the top of the home page: three layered waveforms. */
export function HeroWaves({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1200 300" preserveAspectRatio="none" className={className} aria-hidden="true" focusable="false">
      <g className="home-drift">
        <path d={loopWave(150, 70, 11, 0.2)} fill="none" stroke={TEAL} strokeWidth={2} opacity={0.5} />
      </g>
      <g className="home-drift home-drift-slow">
        <path d={loopWave(170, 50, 7, 1.4)} fill="none" stroke={ORANGE} strokeWidth={1.5} opacity={0.35} />
      </g>
      <g className="home-drift home-drift-slower">
        <path d={loopWave(130, 40, 4, 2.6)} fill="none" stroke={AMBER} strokeWidth={1.2} opacity={0.3} />
      </g>
    </svg>
  )
}
