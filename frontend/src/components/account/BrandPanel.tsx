/**
 * The left side of the sign-in dialog (a banner on top of it on a phone): the home page's gradient and waves, the cube and a
 * small chart that draws itself (teal = time, orange = frequency, amber = envelope). Its motion is the home page's `home-*`
 * classes, so it stands still, fully drawn, when animations are reduced.
 */
import Logo from '../Logo'
import { HeroGlow, HeroWaves } from '../HeroArt'
import { useT } from '../../i18n'

const TEAL = 'rgb(var(--c-teal))', ORANGE = 'rgb(var(--c-orange))', AMBER = 'rgb(var(--c-amber))', GRID = 'rgb(var(--c-border))'

// third-octave-like bars under a curve: a peak low, a second one higher up
const BARS = Array.from({ length: 26 }, (_, i) => 0.14 + 0.72 * Math.exp(-((i - 6) ** 2) / 9) + 0.45 * Math.exp(-((i - 17) ** 2) / 14) + 0.06 * Math.abs(Math.sin(i * 2.3)))
const line = (f: (u: number) => number) => 'M' + Array.from({ length: 121 }, (_, i) => `${(8 + i * 2.2).toFixed(1)},${f(i / 120).toFixed(1)}`).join(' L')
const WAVE = line((u) => 24 - 17 * Math.sin(2 * Math.PI * 13 * u) * (0.3 + 0.7 * Math.abs(Math.sin(Math.PI * 1.7 * u + 0.4))))
const ENVELOPE = line((u) => 24 - 18 * (0.3 + 0.7 * Math.abs(Math.sin(Math.PI * 1.7 * u + 0.4))))

function MiniChart() {
  return (
    // .home-draw only draws inside .home-reveal.is-in
    <div className="home-reveal is-in w-full max-w-[280px]">
      <svg viewBox="0 0 280 150" className="w-full h-auto" aria-hidden="true" focusable="false">
        {[48, 100, 146].map((y) => <line key={y} x1={4} x2={276} y1={y} y2={y} stroke={GRID} strokeWidth={0.8} />)}
        <path d={WAVE} fill="none" stroke={TEAL} strokeWidth={1.4} className="home-draw" />
        <path d={ENVELOPE} fill="none" stroke={AMBER} strokeWidth={1.4} className="home-draw" />
        {BARS.map((v, i) => (
          <rect key={i} x={8 + i * 10.2} y={146 - v * 82} width={7} height={v * 82} rx={1.5} fill={ORANGE} opacity={0.75}
            className="home-eq" style={{ animationDuration: '2.8s', animationDelay: `${((i * 7) % 11) * 0.21}s` }} />
        ))}
      </svg>
    </div>
  )
}

export default function BrandPanel({ leaving }: { leaving: boolean }) {
  const t = useT()
  return (
    <div className="relative overflow-hidden shrink-0 border-b sm:border-b-0 sm:border-r border-border bg-dark/50" data-testid="sign-in-brand">
      <HeroGlow />
      <HeroWaves className="absolute inset-x-0 bottom-0 w-full h-7 sm:h-20 opacity-70" />
      <div className="relative h-full flex sm:flex-col items-center sm:justify-center gap-3 sm:gap-5 pl-5 pr-11 pt-3 pb-5 sm:px-7 sm:pt-8 sm:pb-20">
        <div className="relative flex shrink-0 items-center justify-center w-20 h-20 sm:w-48 sm:h-48">
          <span className="absolute inset-2 sm:inset-6 rounded-full border border-teal/30 home-ripple" aria-hidden="true" />
          <span className="absolute inset-0 rounded-full border border-teal/15 home-ripple" style={{ animationDelay: '1.2s' }} aria-hidden="true" />
          <Logo state={leaving ? 'working' : 'idle'} className="w-12 h-12 sm:w-28 sm:h-28" />
        </div>
        <div className="flex flex-col gap-1.5 sm:gap-2 sm:items-center sm:text-center min-w-0">
          <span className="home-rise hidden sm:block text-[11px] font-semibold uppercase tracking-[0.16em] text-teal">{t('home.kicker')}</span>
          <p className="home-rise text-base sm:text-xl font-semibold leading-snug text-fg" style={{ animationDelay: '80ms' }}>{t('acc.brand.line')}</p>
        </div>
        <div className="hidden sm:flex w-full justify-center"><MiniChart /></div>
      </div>
    </div>
  )
}
