/**
 * The tutorial cards of a tool (#112): a small deck, one card per step, in the style of a game's tutorial. Arrows,
 * a swipe on a phone or the buttons move between cards; Esc, the cross or "Skip" close it, and it is then remembered as
 * seen (store/useTours.ts). The help button of the header opens it again. The steps are data in `utils/tours.ts`.
 */
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import {
  Activity, BarChart3, BookOpen, CheckCircle2, ChevronLeft, ChevronRight, Columns3, Download, FileAudio, Gauge,
  GitCompareArrows, Headphones, LineChart, ListChecks, Mic, Play, Plug, Save, SlidersHorizontal, Table2, Trees, Upload,
  Users, AudioWaveform, X, type LucideIcon,
} from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { useDialog } from '../hooks/useDialog'
import { useTours } from '../store/useTours'
import { useAccount } from '../store/useAccount'
import { bodyKey, stepAfter, titleKey, tourById, type TourIcon, type TourId, type TourTone } from '../utils/tours'

const ICONS: Record<TourIcon, LucideIcon> = {
  activity: Activity, upload: Upload, gauge: Gauge, chart: LineChart, compare: GitCompareArrows, download: Download,
  table: Table2, files: FileAudio, columns: Columns3, play: Play, bars: BarChart3, plug: Plug, sliders: SlidersHorizontal,
  wave: AudioWaveform, mic: Mic, check: CheckCircle2, headphones: Headphones, scene: Trees, list: ListChecks, users: Users,
  save: Save,
}

const TONE: Record<TourTone, { text: string; bg: string; ring: string; glow: string }> = {
  teal:   { text: 'text-teal',   bg: 'bg-teal',   ring: 'border-teal/50',   glow: 'from-teal/25' },
  orange: { text: 'text-orange', bg: 'bg-orange', ring: 'border-orange/50', glow: 'from-orange/25' },
  amber:  { text: 'text-amber',  bg: 'bg-amber',  ring: 'border-amber/50',  glow: 'from-amber/25' },
}

export default function TourCards() {
  const t = useT()
  const id = useTours((s) => s.open)
  const finish = useTours((s) => s.finish)
  const tour = id ? tourById(id) : undefined
  if (!tour) return null
  return <Deck key={tour.id} tourId={tour.id} onClose={finish} t={t} />
}

function Deck({ tourId, onClose, t }: { tourId: TourId; onClose: () => void; t: ReturnType<typeof useT> }) {
  const tour = tourById(tourId)!
  const n = tour.steps.length
  const [at, setAt] = useState(0)
  const [dir, setDir] = useState<'next' | 'back'>('next')
  const ref = useDialog(onClose)
  const accounts = useAccount((s) => s.status === 'on')
  const touch = useRef<number | null>(null)

  const go = (to: number | null | undefined) => {
    if (to === undefined) return
    if (to === null) { onClose(); return }
    if (to === at) return
    setDir(to > at ? 'next' : 'back')
    setAt(to)
  }

  const step = tour.steps[at]
  const Icon = ICONS[step.icon]
  const tone = TONE[step.tone]
  const last = at === n - 1

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 bg-black/60 backdrop-blur-[2px] tour-fade" onClick={onClose}>
      <div className="relative w-[440px] max-w-full tour-deal" onClick={(e) => e.stopPropagation()}>
        {/* the cards still to come, behind */}
        {n - at > 2 && <div aria-hidden="true" className="absolute inset-0 rounded-2xl border border-border bg-panel translate-y-3 rotate-[2.5deg] scale-[0.96]" />}
        {n - at > 1 && <div aria-hidden="true" className="absolute inset-0 rounded-2xl border border-border bg-panel translate-y-1.5 -rotate-[1.5deg] scale-[0.98]" />}

        <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body"
          data-testid="tour-cards" data-tour={tour.id} data-step={at}
          onKeyDown={(e) => { if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) { e.preventDefault(); go(stepAfter(e.key, at, n)) } }}
          onTouchStart={(e) => { touch.current = e.touches[0].clientX }}
          onTouchEnd={(e) => {
            const x0 = touch.current; touch.current = null
            if (x0 == null) return
            const dx = e.changedTouches[0].clientX - x0
            if (Math.abs(dx) > 50) go(dx < 0 ? (last ? at : at + 1) : Math.max(0, at - 1))
          }}
          className="relative rounded-2xl border border-border bg-surface shadow-2xl outline-none overflow-hidden">
          {/* picture */}
          <div className={clsx('relative h-36 flex items-center justify-center bg-gradient-to-b to-transparent', tone.glow)}>
            <span className="absolute left-4 top-3 eyebrow">{t('tour.step', { i: at + 1, n })}</span>
            <div className="absolute right-2 top-2 flex items-center gap-1">
              {!last && <button type="button" onClick={onClose} className="btn btn-ghost btn-sm text-muted" data-testid="tour-skip">{t('tour.skip')}</button>}
              <button type="button" onClick={onClose} aria-label={t('tour.close')} title={t('tour.close')} className="icon-btn icon-btn-ghost w-8 h-8">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div key={`icon-${at}`} className="relative tour-pop">
              <span aria-hidden="true" className={clsx('absolute -inset-3 rounded-full border-2 tour-ring', tone.ring)} />
              <span aria-hidden="true" className={clsx('absolute -inset-6 rounded-full border tour-ring tour-ring-late', tone.ring)} />
              <span className={clsx('relative flex items-center justify-center w-16 h-16 rounded-2xl bg-dark/70 border', tone.ring)}>
                <Icon size={30} className={tone.text} aria-hidden="true" />
              </span>
            </div>
          </div>

          {/* text */}
          <div key={`text-${at}`} className={clsx('px-5 pb-2 min-h-[104px]', dir === 'next' ? 'tour-in-next' : 'tour-in-back')} aria-live="polite">
            <h2 id="tour-title" className="text-base font-semibold text-fg mb-1.5">{t(titleKey(tour.id, step))}</h2>
            <p id="tour-body" className="text-sm text-fg-soft leading-relaxed">{t(bodyKey(tour.id, step, accounts))}</p>
          </div>

          {/* moving on */}
          <div className="flex items-center gap-3 px-5 py-4">
            <div className="flex items-center gap-1.5" role="group" aria-label={t('tour.progress')}>
              {tour.steps.map((st, i) => (
                <button key={st.key} type="button" onClick={() => go(i)} aria-label={t('tour.step', { i: i + 1, n })} aria-current={i === at ? 'step' : undefined}
                  className={clsx('h-2 rounded-full transition-all duration-300', i === at ? clsx('w-6', tone.bg) : 'w-2 bg-border hover:bg-muted')} />
              ))}
            </div>
            <div className="flex-1" />
            {at > 0 && (
              <button type="button" onClick={() => go(at - 1)} className="btn btn-ghost btn-sm" data-testid="tour-back">
                <ChevronLeft size={14} aria-hidden="true" />{t('tour.back')}
              </button>
            )}
            <button type="button" onClick={() => go(last ? null : at + 1)} className="btn btn-primary btn-sm" data-testid="tour-next">
              {last ? t('tour.done') : <>{t('tour.next')}<ChevronRight size={14} aria-hidden="true" /></>}
            </button>
          </div>
          {last && (
            <div className="px-5 pb-4 -mt-1 flex items-center justify-between gap-3 text-xs text-muted">
              <Link to={tour.doc} onClick={onClose} className="inline-flex items-center gap-1.5 hover:text-teal underline-offset-2 hover:underline">
                <BookOpen size={13} aria-hidden="true" />{t('tour.docs')}
              </Link>
              <span>{t('tour.again')}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
