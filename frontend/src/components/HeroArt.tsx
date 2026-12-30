/** The background of the top of the home page (gradient and moving waves), shared with the sign-in dialog and the account page. */
const TEAL = 'rgb(var(--c-teal))', ORANGE = 'rgb(var(--c-orange))', AMBER = 'rgb(var(--c-amber))'

export function HeroGlow() {
  return <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(80,184,158,0.16),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(237,105,59,0.12),transparent_55%)]" aria-hidden="true" />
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
