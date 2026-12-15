/**
 * The panel of a running learning path (#118): fixed at a corner of every page while a trail is on, so the student works
 * on the real Post-Processing and Batch pages with the steps beside them. Each step says what to do, ticks itself when
 * the site sees it done (`checkDone` on the store), offers "Do it for me" (`api/trailActions.ts`) and may end with
 * questions whose answer is explained. Rendered once in Layout. Not a modal dialog: shortcuts and tours keep working.
 */
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, GraduationCap, RotateCcw, Wand2, X } from 'lucide-react'
import clsx from 'clsx'
import { useLang, useT } from '../i18n'
import { useStore } from '../store/useStore'
import { useFrfStore } from '../store/useFrfStore'
import { useShallow } from 'zustand/react/shallow'
import { useTrails } from '../store/useTrails'
import { useBusyWhile } from '../store/useBusy'
import { toast } from '../store/useToast'
import { messageOf } from '../api/errors'
import { runAction, snapshot } from '../api/trailActions'
import { checkDone, emptyProgress, quizAnswered, score, stepComplete, trailById, txt, type Trail, type TrailProgress, type TrailStep } from '../utils/trails'

export default function TrailPanel() {
  const active = useTrails((s) => s.active)
  const trail = trailById(active)
  if (!trail) return null
  return <Panel key={trail.id} trail={trail} />
}

function Panel({ trail }: { trail: Trail }) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const navigate = useNavigate()
  const { step: at, folded, progress, go, close, achieve, answer, setFolded, start } = useTrails()
  const p: TrailProgress = progress[trail.id] ?? emptyProgress()
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t('busy.trail'))

  // re-render on every store change the checks read
  useStore(useShallow((s) => [s.files, s.selectedId, s.compareIds, s.calibrations, s.viewMode, s.metricKey, s.deltaMode, s.batchResult, s.batchAnnoyance]))
  useFrfStore(useShallow((s) => [s.files, s.excitations, s.responses, s.view, s.result, s.modal.fit]))
  const n = trail.steps.length
  const step: TrailStep | undefined = trail.steps[at]
  const doneNow = step ? checkDone(step.check, snapshot()) : false

  useEffect(() => {
    if (step && doneNow && step.check.kind !== 'none') achieve(trail.id, step.id)
  }, [doneNow, step, trail.id, achieve])

  // a phone starts folded: the panel would cover the chart
  useEffect(() => { if (window.matchMedia?.('(max-width: 639px)').matches) setFolded(true) }, [setFolded])

  const doIt = async () => {
    if (!step?.action) return
    setBusy(true)
    try { await runAction(step.action, navigate) }
    catch (e) { toast.error(t('trail.failed', { msg: messageOf(e) })) }
    finally { setBusy(false) }
  }

  const header = (
    <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
      <GraduationCap size={16} className="text-teal shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] uppercase tracking-wide text-muted">{t('trail.panel')}</p>
        <p className="text-[13px] font-semibold text-white truncate">{txt(trail.title, lang)}</p>
      </div>
      <span className="text-xs text-muted shrink-0" data-testid="trail-count">{t('trail.step', { i: Math.min(at + 1, n), n })}</span>
      <button type="button" onClick={() => setFolded(!folded)} className="p-1 rounded text-muted hover:text-white hover:bg-panel"
        title={t(folded ? 'trail.unfold' : 'trail.fold')} aria-label={t(folded ? 'trail.unfold' : 'trail.fold')} aria-expanded={!folded} data-testid="trail-fold">
        {folded ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
      </button>
      <button type="button" onClick={close} className="p-1 rounded text-muted hover:text-white hover:bg-panel"
        title={t('trail.close')} aria-label={t('trail.close')} data-testid="trail-close">
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  )

  return (
    <aside aria-label={t('trail.panel')} data-testid="trail-panel" data-trail={trail.id} data-step={at}
      className="fixed z-40 right-3 bottom-24 sm:bottom-3 w-[380px] max-w-[calc(100vw-1.5rem)] rounded-xl border border-teal/40 bg-surface shadow-2xl flex flex-col max-h-[min(80vh,620px)]">
      {header}
      {!folded && (
        <div className="flex flex-col gap-3 p-3 overflow-y-auto">
          <ol className="flex items-center gap-1" aria-label={t('trail.steps')}>
            {trail.steps.map((s, i) => (
              <li key={s.id} className="flex-1">
                <button type="button" onClick={() => go(i)} aria-current={i === at ? 'step' : undefined}
                  title={t('trail.goStep', { i: i + 1 }) + ': ' + txt(s.title, lang)} aria-label={t('trail.goStep', { i: i + 1 }) + ': ' + txt(s.title, lang)}
                  className="group flex items-center w-full py-1">
                  <span aria-hidden="true" className={clsx('block w-full h-1.5 rounded-full transition-colors',
                    stepComplete(s, p) ? 'bg-teal' : i === at ? 'bg-teal/50' : 'bg-border group-hover:bg-muted')} />
                </button>
              </li>
            ))}
          </ol>

          {step ? <StepBody trail={trail} step={step} p={p} doneNow={doneNow} busy={busy} onDo={doIt}
              onManual={() => achieve(trail.id, step.id)} onAnswer={(q, o) => answer(trail.id, step.id, q, o)} />
            : <Finish trail={trail} p={p} onRestart={() => start(trail.id, true)} onClose={close} />}

          {step && (
            <div className="flex items-center gap-2 pt-1 border-t border-border">
              <button type="button" onClick={() => go(at - 1)} disabled={at === 0} className="btn btn-ghost btn-sm" data-testid="trail-back">
                <ChevronLeft size={14} aria-hidden="true" />{t('trail.back')}
              </button>
              <div className="flex-1" />
              {!stepComplete(step, p) && (
                <button type="button" onClick={() => go(at + 1)} className="text-xs text-muted hover:text-white underline-offset-2 hover:underline" data-testid="trail-skip">
                  {t('trail.skip')}
                </button>
              )}
              <button type="button" onClick={() => go(at + 1)} disabled={!stepComplete(step, p)} className="btn btn-primary btn-sm" data-testid="trail-next">
                {t(at === n - 1 ? 'trail.end' : 'trail.next')}<ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  )
}

function StepBody({ trail, step, p, doneNow, busy, onDo, onManual, onAnswer }: {
  trail: Trail; step: TrailStep; p: TrailProgress; doneNow: boolean; busy: boolean
  onDo: () => void; onManual: () => void; onAnswer: (question: number, option: number) => void
}) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const achieved = step.check.kind === 'none' || p.achieved.includes(step.id)
  const answers = p.answers[step.id] ?? []
  return (
    <div className="flex flex-col gap-3" data-testid={`trail-step-${trail.id}-${step.id}`}>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-[15px] font-semibold text-white">{txt(step.title, lang)}</h2>
        <p className="text-[13px] leading-relaxed text-slate-300">{txt(step.body, lang)}</p>
        {step.glossary && (
          <Link to={`/docs/glossario#${step.glossary}`} className="self-start text-xs text-teal hover:underline flex items-center gap-1">
            <BookOpen size={12} aria-hidden="true" />{t('trail.glossary')}
          </Link>
        )}
      </div>

      {step.check.kind !== 'none' && (
        achieved ? (
          <p className="flex items-center gap-1.5 text-xs text-teal" data-testid="trail-achieved">
            <Check size={14} aria-hidden="true" />{t(doneNow || step.check.kind === 'manual' ? 'trail.done' : 'trail.doneBefore')}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {step.action && (
              <button type="button" onClick={onDo} disabled={busy} className="btn btn-secondary btn-sm" data-testid="trail-do">
                <Wand2 size={13} aria-hidden="true" />{t('trail.doIt')}
              </button>
            )}
            {step.check.kind === 'manual' && (
              <button type="button" onClick={onManual} className="btn btn-ghost btn-sm border border-border" data-testid="trail-manual">
                <Check size={13} aria-hidden="true" />{t('trail.markDone')}
              </button>
            )}
            <span className="text-xs text-muted">{t(step.check.kind === 'manual' ? 'trail.waitManual' : 'trail.waiting')}</span>
          </div>
        )
      )}

      {step.quiz && (achieved || step.check.kind === 'none') && step.quiz.map((q, qi) => {
        const chosen = answers[qi] ?? -1
        return (
          <fieldset key={qi} className="flex flex-col gap-1.5 rounded-lg border border-border bg-panel/40 p-2.5" data-testid={`trail-quiz-${qi}`}>
            <legend className="px-1 text-[11px] uppercase tracking-wide text-muted">
              {step.quiz!.length > 1 ? t('trail.questionOf', { i: qi + 1, n: step.quiz!.length }) : t('trail.question')}
            </legend>
            <p className="text-[13px] text-white">{txt(q.q, lang)}</p>
            {q.options.map((o, oi) => {
              const isAnswer = oi === q.answer
              return (
                <button key={oi} type="button" aria-disabled={chosen >= 0} onClick={() => { if (chosen < 0) onAnswer(qi, oi) }} aria-pressed={chosen === oi}
                  data-testid={`trail-opt-${qi}-${oi}`}
                  className={clsx('text-left text-xs rounded-md border px-2.5 py-1.5 transition-colors',
                    chosen < 0 && 'border-border text-slate-200 hover:border-teal/60 hover:bg-teal/10',
                    chosen >= 0 && isAnswer && 'border-teal bg-teal/15 text-white',
                    chosen >= 0 && !isAnswer && chosen === oi && 'border-orange bg-orange/10 text-white',
                    chosen >= 0 && !isAnswer && chosen !== oi && 'border-border text-muted',
                    chosen >= 0 && 'cursor-default')}>
                  {chosen >= 0 && isAnswer && <Check size={12} className="inline mr-1 text-teal" aria-hidden="true" />}
                  {txt(o, lang)}
                </button>
              )
            })}
            {chosen >= 0 && (
              <p className={clsx('text-xs leading-relaxed', chosen === q.answer ? 'text-teal' : 'text-orange')} role="status">
                <strong>{t(chosen === q.answer ? 'trail.right' : 'trail.wrong')}</strong> <span className="text-slate-300">{txt(q.why, lang)}</span>
              </p>
            )}
          </fieldset>
        )
      })}
      {step.quiz && achieved && !quizAnswered(step, p) && <p className="text-xs text-muted">{t('trail.answerFirst')}</p>}
    </div>
  )
}

function Finish({ trail, p, onRestart, onClose }: { trail: Trail; p: TrailProgress; onRestart: () => void; onClose: () => void }) {
  const t = useT()
  const lang = useLang((s) => s.lang)
  const sc = score(trail, p)
  const all = trail.steps.every((s) => stepComplete(s, p))
  return (
    <div className="flex flex-col gap-3 items-start" data-testid="trail-finish">
      <h2 className="text-[15px] font-semibold text-white">{t(all ? 'trail.finishTitle' : 'trail.finishPartial')}</h2>
      <p className="text-[13px] text-slate-300">{txt(trail.title, lang)}: {t('trail.finishScore', { r: sc.right, n: sc.total })}</p>
      <div className="flex flex-wrap gap-2">
        <Link to="/docs/trilhas" className="btn btn-secondary btn-sm" onClick={onClose}>{t('trail.others')}</Link>
        <button type="button" onClick={onRestart} className="btn btn-ghost btn-sm border border-border"><RotateCcw size={13} aria-hidden="true" />{t('trail.restart')}</button>
        <button type="button" onClick={onClose} className="btn btn-primary btn-sm">{t('trail.finish')}</button>
      </div>
    </div>
  )
}
