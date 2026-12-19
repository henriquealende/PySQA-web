/**
 * Home page (`/`, issue #65): what PySQA does, one card per page, the steps of a study and the quantities of sound
 * quality with their reference sounds. No Plotly and no server call until a reference sound is played.
 */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, BookOpen, Github, Pause, Play, Volume2 } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../i18n'
import { METRIC_COUNT } from '../../utils/analysisConfig'
import { referenceSoundUrl } from '../../api/referenceSounds'
import Logo from '../../components/Logo'
import Art, { HeroWaves } from './Art'
import Reveal from './Reveal'
import ValidationShowcase from './ValidationShowcase'
import { ACCENT_HEX, MODULES, QUANTITIES, STEPS, type ModuleCard, type Quantity } from './content'
import { useThemeColor } from '../../hooks/useThemeColor'

const REPO = 'https://github.com/henriquealende/PySQA-web'
const STANDARDS = 4   // ISO 532-1, ECMA-418-2, DIN 45692, IEC 61672-1 at least (the documentation names the others)

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-2xl font-semibold text-fg tabular-nums">{value}</span>
      <span className="text-xs text-muted leading-snug">{label}</span>
    </div>
  )
}

function ModuleTile({ m, i }: { m: ModuleCard; i: number }) {
  const t = useT()
  const color = useThemeColor()(ACCENT_HEX[m.accent])
  return (
    <Reveal as="li" delay={(i % 4) * 70} className="list-none">
      <div className="home-card group relative h-full flex flex-col rounded-xl border border-border bg-surface overflow-hidden"
        style={{ ['--accent' as string]: color }}>
        <div className="relative aspect-video bg-dark/60 border-b border-border overflow-hidden">
          {m.image
            ? <img src={m.image} alt="" loading="lazy" className="w-full h-full object-cover" />
            : <Art kind={m.art} className="w-full h-full p-2 transition-transform duration-500 group-hover:scale-[1.04]" />}
          <span className="absolute inset-x-0 bottom-0 h-0.5 origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-500" style={{ background: color }} />
        </div>
        <div className="flex flex-col gap-2 p-4 flex-1">
          <h3 className="text-base font-semibold text-fg">
            <Link to={m.to} className="after:absolute after:inset-0 focus-visible:outline-none after:rounded-xl focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-teal">
              {t(m.title)}
            </Link>
          </h3>
          <p className="text-[13px] text-fg-soft leading-relaxed">{t(`home.m.${m.id}.what`)}</p>
          <p className="text-[12px] leading-snug" style={{ color }}>{t(`home.m.${m.id}.for`)}</p>
          <div className="mt-auto pt-2 flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-medium text-fg">
              {t('home.open')}<ArrowRight size={14} className="transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </span>
            {m.doc && (
              <Link to={`/docs/${m.doc}`} className="relative z-10 inline-flex items-center gap-1 text-muted hover:text-teal">
                <BookOpen size={13} aria-hidden="true" />{t('home.learn')}
              </Link>
            )}
          </div>
        </div>
      </div>
    </Reveal>
  )
}

/** One sound at a time; stops when another starts or the page closes. */
function useReferencePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const stop = () => { audio.current?.pause(); audio.current = null; setPlaying(null) }
  const play = (id: string) => {
    if (playing === id) { stop(); return }
    stop()
    const a = new Audio(referenceSoundUrl(id))
    a.volume = 0.6
    a.onended = () => { if (audio.current === a) stop() }
    a.onerror = () => { if (audio.current === a) stop() }
    audio.current = a
    setPlaying(id)
    a.play().catch(() => { if (audio.current === a) stop() })
  }
  useEffect(() => () => { audio.current?.pause() }, [])
  return { playing, play }
}

function QuantityTile({ q, i, playing, onPlay }: { q: Quantity; i: number; playing: boolean; onPlay: () => void }) {
  const t = useT()
  const color = useThemeColor()(ACCENT_HEX[q.accent])
  return (
    <Reveal as="li" delay={(i % 3) * 80} className="list-none">
      <div className="home-card h-full flex flex-col gap-2 rounded-xl border border-border bg-surface p-4" style={{ ['--accent' as string]: color }}>
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold text-fg">{t(`home.q.${q.id}`)}</h3>
          <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ color, background: `${color}1f` }}>{q.unit}</span>
        </div>
        <p className="text-[13px] text-fg-soft leading-relaxed">{t(`home.q.${q.id}.d`)}</p>
        <p className="text-[12px] text-muted leading-snug">{t(`home.q.${q.id}.ref`)}</p>
        <div className="mt-auto pt-2 flex items-center justify-between gap-2">
          {q.sound && (
            <button type="button" onClick={onPlay} aria-pressed={playing}
              className={clsx('btn btn-sm', playing ? 'btn-primary' : 'btn-secondary')}>
              {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              {playing ? t('home.q.stop') : t('home.q.listen')}
              {playing && <span className="flex items-end gap-px h-3 ml-1" aria-hidden="true">
                {[0, 1, 2].map((k) => <span key={k} className="w-0.5 h-full bg-dark origin-bottom animate-eq" style={{ animationDelay: `${k * 0.15}s` }} />)}
              </span>}
            </button>
          )}
          <Link to={q.doc} className="text-xs text-muted hover:text-teal inline-flex items-center gap-1">
            {t('home.q.more')}<ArrowRight size={12} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </Reveal>
  )
}

export default function HomePage() {
  const t = useT()
  const { playing, play } = useReferencePlayer()
  const [burst, setBurst] = useState(0)

  return (
    <div className="flex-1 overflow-y-auto" data-testid="home-page">
      {/* ── Hero ───────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden border-b border-border">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(80,184,158,0.16),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(237,105,59,0.12),transparent_55%)]" aria-hidden="true" />
        <HeroWaves className="absolute inset-x-0 bottom-0 w-full h-28 sm:h-36 opacity-50" />
        <div className="relative max-w-6xl mx-auto px-5 sm:px-8 pt-10 pb-14 sm:pt-16 sm:pb-24 grid gap-10 lg:grid-cols-[1fr_auto] items-center">
          <div className="flex flex-col gap-5 max-w-2xl">
            <span className="home-rise text-xs font-semibold uppercase tracking-[0.18em] text-teal">{t('home.kicker')}</span>
            <h1 className="home-rise text-3xl sm:text-5xl font-semibold text-fg leading-tight" style={{ animationDelay: '80ms' }}>{t('home.title')}</h1>
            <p className="home-rise text-base sm:text-lg text-fg-soft leading-relaxed" style={{ animationDelay: '160ms' }}>{t('home.lead')}</p>
            <div className="home-rise flex flex-wrap gap-3" style={{ animationDelay: '240ms' }}>
              <Link to="/post-processing" className="btn btn-primary h-11 px-5 text-sm">
                {t('home.ctaAnalyse')}<ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link to="/docs/sobre" className="btn btn-secondary h-11 px-5 text-sm">
                <BookOpen size={16} aria-hidden="true" />{t('home.ctaDocs')}
              </Link>
            </div>
            <div className="home-rise grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-border/70" style={{ animationDelay: '320ms' }}>
              <Stat value={String(METRIC_COUNT)} label={t('home.stat.metrics')} />
              <Stat value={`${STANDARDS}+`} label={t('home.stat.standards')} />
              <Stat value={String(MODULES.length - 2)} label={t('home.stat.modules')} />
              <Stat value="AGPL" label={t('home.stat.free')} />
            </div>
          </div>
          <div className="hidden lg:flex items-center justify-center w-72 h-72 relative">
            <span className="absolute inset-6 rounded-full border border-teal/30 home-ripple" aria-hidden="true" />
            <span className="absolute inset-0 rounded-full border border-teal/15 home-ripple" style={{ animationDelay: '1.2s' }} aria-hidden="true" />
            {/* the same cube as the side menu: each click plays its burst (#70) */}
            <button type="button" onClick={() => setBurst((b) => b + 1)} aria-label={t('home.logo')} title={t('home.logo')}
              className="relative rounded-full p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal/60">
              <Logo state="idle" burst={burst} className="w-40 h-40" />
            </button>
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-5 sm:px-8 py-12 sm:py-16 flex flex-col gap-16 sm:gap-20">
        {/* ── Modules ─────────────────────────────────────────────────── */}
        <section aria-labelledby="home-modules">
          <Reveal className="mb-6 max-w-2xl">
            <h2 id="home-modules" className="text-2xl font-semibold text-fg">{t('home.modules.title')}</h2>
            <p className="mt-2 text-sm text-muted">{t('home.modules.lead')}</p>
          </Reveal>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map((m, i) => <ModuleTile key={m.id} m={m} i={i} />)}
          </ul>
        </section>

        {/* ── Steps of a study ────────────────────────────────────────── */}
        <section aria-labelledby="home-flow">
          <Reveal className="mb-8 max-w-2xl">
            <h2 id="home-flow" className="text-2xl font-semibold text-fg">{t('home.flow.title')}</h2>
            <p className="mt-2 text-sm text-muted">{t('home.flow.lead')}</p>
          </Reveal>
          <Reveal>
          <ol className="relative grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <span className="hidden lg:block absolute left-[8%] right-[8%] top-5 h-px bg-gradient-to-r from-teal via-orange to-amber home-grow-x" aria-hidden="true" />
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.id} delay={i * 90} className="list-none relative">
                <div className="flex lg:flex-col gap-3 lg:items-center lg:text-center">
                  <Link to={s.to} className="relative z-10 shrink-0 grid place-items-center w-10 h-10 rounded-full bg-surface border-2 border-teal text-teal font-semibold hover:bg-teal hover:text-dark transition-colors"
                    aria-label={`${i + 1}. ${t(`home.flow.${s.id}`)}`}>
                    {i + 1}
                  </Link>
                  <div className="flex flex-col gap-1">
                    <Link to={s.to} className="text-sm font-semibold text-fg hover:text-teal">{t(`home.flow.${s.id}`)}</Link>
                    <p className="text-[12px] text-fg-soft leading-relaxed">{t(`home.flow.${s.id}.d`)}</p>
                    <Link to={s.doc} className="text-[11px] text-muted hover:text-teal inline-flex items-center gap-1 lg:justify-center">
                      <BookOpen size={11} aria-hidden="true" />{t('home.learn')}
                    </Link>
                  </div>
                </div>
              </Reveal>
            ))}
          </ol>
          </Reveal>
        </section>

        {/* ── Quantities ──────────────────────────────────────────────── */}
        <section aria-labelledby="home-q">
          <Reveal className="mb-6 max-w-3xl">
            <h2 id="home-q" className="text-2xl font-semibold text-fg">{t('home.q.title')}</h2>
            <p className="mt-2 text-sm text-muted">{t('home.q.lead')}</p>
            <p className="mt-2 text-xs text-amber inline-flex items-center gap-1.5"><Volume2 size={13} aria-hidden="true" />{t('home.q.volume')}</p>
          </Reveal>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {QUANTITIES.map((q, i) => (
              <QuantityTile key={q.id} q={q} i={i} playing={playing === q.sound} onPlay={() => q.sound && play(q.sound)} />
            ))}
          </ul>
        </section>

        <ValidationShowcase />

        {/* ── End ─────────────────────────────────────────────────────── */}
        <Reveal as="section" className="rounded-2xl border border-teal/30 bg-gradient-to-br from-teal/10 via-surface to-orange/10 p-6 sm:p-10 flex flex-col sm:flex-row gap-6 sm:items-center justify-between">
          <div className="max-w-xl">
            <h2 className="text-2xl font-semibold text-fg">{t('home.end.title')}</h2>
            <p className="mt-2 text-sm text-fg-soft">{t('home.end.lead')}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/post-processing" className="btn btn-primary h-11 px-5 text-sm">{t('home.ctaAnalyse')}<ArrowRight size={16} aria-hidden="true" /></Link>
            <Link to="/docs/validacao#sons-referencia" className="btn btn-secondary h-11 px-5 text-sm">{t('home.end.sounds')}</Link>
            <a href={REPO} target="_blank" rel="noreferrer" className="btn btn-ghost h-11 px-4 text-sm"><Github size={16} aria-hidden="true" />{t('home.end.source')}</a>
          </div>
        </Reveal>
      </div>
    </div>
  )
}
