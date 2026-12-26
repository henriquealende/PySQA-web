import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, BarChart3, Check, Download, Loader2, Lock, Play, UserPlus, Volume2, X } from 'lucide-react'
import { useT } from '../../i18n'
import { toast } from '../../store/useToast'
import { AGE_BANDS, FAMILIAR_GAP_S, buildTrials, familiarOrder, pinMatches, referenceDbfs, rng, type JuryAnswer, type JurySession, type JuryTest, type Trial } from './model'
import { HEADPHONE_PASS, Player, decodeStimuli, headphoneSequence, headphoneTrials, tone } from './audio'
import { saveSession } from './storage'
import { downloadAnswersFile } from './exportJury'

type Step = 'loading' | 'consent' | 'info' | 'headphone' | 'headphoneResult' | 'volume' | 'familiar' | 'practice' | 'counted' | 'trial' | 'pause' | 'end'

/** The listener's screens, full screen and without the app's menus: consent, code and questions, volume, headphone check, every sound once, practice, trials, end. */
/** Where the researcher goes after the end screen: the Apply tab for the next listener, or the Results tab. */
export type AfterRun = 'next' | 'results'

export default function Runner({ test, session: initial, onClose }: { test: JuryTest; session: JurySession; onClose: (s: JurySession, then?: AfterRun) => void }) {
  const t = useT()
  const [session, setSession] = useState(initial)
  const [buffers, setBuffers] = useState<AudioBuffer[] | null>(null)
  const resuming = initial.answers.length > 0
  const [step, setStep] = useState<Step>('loading')
  const trials = useMemo(() => buildTrials(test, initial.seed), [test, initial.seed])
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef(session)
  latest.current = session

  useEffect(() => {
    decodeStimuli(test.stimuli).then(
      (b) => { setBuffers(b); setStep(resuming ? 'volume' : 'consent') },
      () => { toast.error(t('jury.err.decode')); onClose(latest.current) },
    )
    box.current?.requestFullscreen?.().catch(() => { /* the overlay still covers the app */ })
    return () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A failed write is shown inside the full-screen runner (a toast outside it is not seen) until a later write works;
  // the answers can be downloaded from there, so they never live only in memory without the operator knowing.
  const [saveFailed, setSaveFailed] = useState(false)
  const persist = async (s: JurySession) => {
    setSession(s)
    try { await saveSession(s); setSaveFailed(false) } catch { setSaveFailed(true) }
  }

  const index = session.answers.length
  const trial: Trial | undefined = trials[index]
  const countedDone = session.answers.filter((a) => !a.training).length
  const countedTotal = trials.filter((x) => !x.training).length

  const answer = async (value: number | number[], stimuli: number[], rtMs: number) => {
    const a: JuryAnswer = { trial: index, stimuli, training: !!trial?.training, value, rtMs: Math.round(rtMs), at: new Date().toISOString() }
    const next = { ...session, answers: [...session.answers, a] }
    const following = trials[index + 1]
    if (!following) {
      await persist({ ...next, finished: new Date().toISOString() })
      setStep('end')
      return
    }
    await persist(next)
    const doneCounted = next.answers.filter((x) => !x.training).length
    if (a.training && !following.training) setStep('counted')
    else if (!a.training && test.pauseEvery > 0 && doneCounted % test.pauseEvery === 0) setStep('pause')
    else setStep('trial')
  }

  // With a researcher code, every way out of the listener's page asks for it (the code is also the confirmation to stop).
  const [pinFor, setPinFor] = useState<null | (() => void)>(null)
  const guarded = (go: () => void) => { if (test.researcherPin?.trim()) setPinFor(() => go); else go() }
  const interrupt = () => guarded(() => { if (step === 'end' || test.researcherPin?.trim() || window.confirm(t('jury.run.confirmStop'))) onClose(latest.current) })

  // the volume comes first: the tones of the headphone check play at the same level (#330)
  const refDbfs = useMemo(() => referenceDbfs(test), [test])
  const afterVolume = (): Step => (test.headphoneCheck && !session.headphoneScore && !session.answers.length ? 'headphone' : afterChecks())
  const afterChecks = (): Step => (test.familiarize && !session.answers.length ? 'familiar' : firstTrial())
  const firstTrial = (): Step => (index < trials.length ? (trials[index].training ? 'practice' : index === 0 ? 'counted' : 'trial') : 'end')

  return (
    <div ref={box} className="fixed inset-0 z-[60] bg-dark text-fg flex flex-col" role="dialog" aria-modal="true" aria-label={t('jury.run.label')} data-testid="jury-runner">
      <div className="flex items-center gap-3 px-4 py-2 text-xs text-muted border-b border-border">
        <span>{session.participant}</span>
        {(step === 'trial' || step === 'pause') && trial && (
          <>
            <span>{trial.training ? t('jury.run.practiceN', { n: index + 1, of: trials.filter((x) => x.training).length }) : t('jury.run.trialN', { n: countedDone + 1, of: countedTotal })}</span>
            <div className="w-40 h-1.5 rounded-full bg-panel overflow-hidden"><div className="h-full bg-teal" style={{ width: `${(100 * countedDone) / Math.max(1, countedTotal)}%` }} /></div>
          </>
        )}
        <button onClick={interrupt} className="ml-auto btn btn-sm btn-ghost" data-testid="jury-stop"><X size={13} aria-hidden="true" />{t(step === 'end' ? 'jury.run.close' : 'jury.run.stop')}</button>
      </div>
      {pinFor && <PinDialog test={test} stopping={step !== 'end'} onCancel={() => setPinFor(null)} onOk={() => { const go = pinFor; setPinFor(null); go() }} />}
      {saveFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm bg-orange/15 border-b border-orange/40" data-testid="jury-save-failed">
          <AlertTriangle size={16} className="text-orange shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-[14rem]">{t('jury.run.saveFailed')}</span>
          <button onClick={() => downloadAnswersFile(test, [latest.current])} className="btn btn-sm btn-secondary" data-testid="jury-save-failed-download">
            <Download size={13} aria-hidden="true" />{t('jury.run.saveFailedDownload')}
          </button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto flex items-start sm:items-center justify-center p-6">
        <div className="w-full max-w-2xl flex flex-col gap-5">
          {step === 'loading' && <p className="flex items-center gap-2 justify-center text-muted"><Loader2 className="animate-spin" size={18} />{t('jury.loading')}</p>}

          {step === 'consent' && (
            <>
              <h1 className="text-2xl font-semibold">{t('jury.run.welcome')}</h1>
              <div className="rounded-xl border border-border bg-surface p-4 text-sm whitespace-pre-wrap max-h-[50vh] overflow-y-auto" data-testid="jury-consent">{test.consent}</div>
              <div className="flex gap-3">
                <button onClick={() => setStep('info')} className="btn btn-primary" data-testid="jury-agree"><Check size={14} aria-hidden="true" />{t('jury.run.agree')}</button>
                <button onClick={() => onClose(latest.current)} className="btn btn-secondary">{t('jury.run.disagree')}</button>
              </div>
            </>
          )}

          {step === 'info' && <InfoStep test={test} session={session} onDone={(p) => { setSession({ ...session, ...p }); setStep('volume') }} />}

          {step === 'headphone' && (
            <HeadphoneStep seed={session.seed} dbfs={refDbfs} onDone={async (correct, of) => {
              // every attempt is kept: a retry after a failed check does not erase it
              const cur = latest.current
              const before = cur.headphoneAttempts ?? (cur.headphoneScore ? [cur.headphoneScore] : [])
              await persist({ ...cur, headphoneScore: { correct, of }, headphoneAttempts: [...before, { correct, of }] })
              setStep('headphoneResult')
            }} />
          )}
          {step === 'headphoneResult' && session.headphoneScore && (
            <>
              {session.headphoneScore.correct >= HEADPHONE_PASS
                ? <p className="text-lg">{t('jury.run.hpOk')}</p>
                : <p className="text-lg text-amber-300" data-testid="jury-hp-fail">{t('jury.run.hpFail')}</p>}
              <div className="flex gap-3">
                <button onClick={() => setStep(afterChecks())} className="btn btn-primary" data-testid="jury-continue">{t('jury.run.continue')}</button>
                {session.headphoneScore.correct < HEADPHONE_PASS && <button onClick={() => setStep('headphone')} className="btn btn-secondary">{t('jury.run.hpRetry')}</button>}
              </div>
            </>
          )}

          {step === 'volume' && <VolumeStep test={test} dbfs={refDbfs} onDone={() => setStep(afterVolume())} />}
          {step === 'familiar' && buffers && <FamiliarStep test={test} order={familiarOrder(test.stimuli.length, session.seed)} buffers={buffers} onDone={() => setStep(firstTrial())} />}

          {step === 'practice' && (
            <>
              <h2 className="text-xl font-semibold">{t('jury.run.practiceTitle')}</h2>
              <p className="text-muted">{t(`jury.run.how.${test.method}`)}</p>
              <p className="text-muted">{t('jury.run.practiceText', { n: trials.filter((x) => x.training).length })}</p>
              <button onClick={() => setStep('trial')} className="btn btn-primary self-start" data-testid="jury-continue">{t('jury.run.begin')}</button>
            </>
          )}
          {step === 'counted' && (
            <>
              <h2 className="text-xl font-semibold">{t('jury.run.countedTitle')}</h2>
              {index === 0 && <p className="text-muted">{t(`jury.run.how.${test.method}`)}</p>}
              <p className="text-muted">{t('jury.run.countedText', { n: countedTotal })}</p>
              <button onClick={() => setStep('trial')} className="btn btn-primary self-start" data-testid="jury-continue">{t('jury.run.begin')}</button>
            </>
          )}
          {step === 'pause' && (
            <>
              <h2 className="text-xl font-semibold">{t('jury.run.pauseTitle')}</h2>
              <p className="text-muted">{t('jury.run.pauseText', { n: countedDone, of: countedTotal })}</p>
              <button onClick={() => setStep('trial')} className="btn btn-primary self-start" data-testid="jury-continue">{t('jury.run.continue')}</button>
            </>
          )}

          {step === 'trial' && trial && buffers && (
            trial.kind === 'pair'
              ? <PairTrial key={index} test={test} trial={trial} buffers={buffers} onAnswer={answer} />
              : <SingleTrial key={index} test={test} trial={trial} buffers={buffers} onAnswer={answer} />
          )}

          {step === 'end' && (
            <div className="jury-end-card relative overflow-hidden self-center w-full max-w-md rounded-2xl border border-teal/40 bg-gradient-to-br from-teal/25 via-surface to-amber/20 px-8 py-10 text-center flex flex-col gap-3 items-center shadow-xl" data-testid="jury-end">
              {/* soft glow behind the check; decorative only, still without motion when motion is reduced */}
              <div aria-hidden="true" className="jury-end-glow pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-teal/20 blur-3xl" />
              <svg viewBox="0 0 80 80" width="88" height="88" aria-hidden="true" className="relative">
                <circle cx="40" cy="40" r="36" className="jury-end-ripple" fill="none" stroke="rgb(var(--c-teal))" strokeWidth="2" />
                <circle cx="40" cy="40" r="32" className="jury-end-ring" fill="rgb(var(--c-teal) / 0.15)" stroke="rgb(var(--c-teal))" strokeWidth="3" />
                <path d="M26 41 l9 9 l19 -20" className="jury-end-tick" fill="none" stroke="rgb(var(--c-teal))" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <h2 className="jury-end-rise relative text-3xl font-semibold" style={{ animationDelay: '0.45s' }}>{t('jury.run.thanks')}</h2>
              <p className="jury-end-rise relative text-fg-soft" style={{ animationDelay: '0.6s' }}>{t('jury.run.thanksDone', { n: countedDone })}</p>
              <p className="jury-end-rise relative text-muted text-sm" style={{ animationDelay: '0.75s' }}>{t('jury.run.thanksText')}</p>
              {/* For the researcher, below a rule and small, so the listener does not take it for a question */}
              <div className="jury-end-rise relative w-full mt-4 pt-4 border-t border-border/70 flex flex-col items-center gap-2" style={{ animationDelay: '0.9s' }} data-testid="jury-end-researcher">
                <p className="text-xs text-muted flex items-center gap-1.5">
                  {saveFailed
                    ? <><AlertTriangle size={12} className="text-orange" aria-hidden="true" />{t('jury.run.endNotSaved')}</>
                    : <><Check size={12} className="text-teal" aria-hidden="true" />{t('jury.run.endSaved')}</>}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button onClick={() => guarded(() => onClose(latest.current, 'next'))} className="btn btn-sm btn-secondary" data-testid="jury-end-next"><UserPlus size={13} aria-hidden="true" />{t('jury.run.endNext')}</button>
                  <button onClick={() => guarded(() => onClose(latest.current, 'results'))} className="btn btn-sm btn-ghost" data-testid="jury-end-results"><BarChart3 size={13} aria-hidden="true" />{t('jury.run.endResults')}</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Asks for the researcher code before leaving the listener's page; a wrong code says so and keeps the page. */
function PinDialog({ test, stopping, onOk, onCancel }: { test: JuryTest; stopping: boolean; onOk: () => void; onCancel: () => void }) {
  const t = useT()
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = () => { if (pinMatches(test, typed)) onOk(); else { setWrong(true); setTyped('') } }
  return (
    <div className="fixed inset-0 z-[70] bg-dark/80 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={t('jury.pinTitle')} data-testid="jury-pin-dialog"
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel() }}>
      <form onSubmit={(e) => { e.preventDefault(); submit() }} className="w-full max-w-xs rounded-xl border border-border bg-surface p-5 flex flex-col gap-3 shadow-xl">
        <h2 className="text-sm font-semibold flex items-center gap-2"><Lock size={14} aria-hidden="true" />{t('jury.pinTitle')}</h2>
        <p className="text-xs text-muted">{t(stopping ? 'jury.pinAskStop' : 'jury.pinAsk')}</p>
        <input type="password" autoFocus value={typed} onChange={(e) => { setTyped(e.target.value); setWrong(false) }} autoComplete="off"
          aria-label={t('jury.pinTitle')} aria-invalid={wrong} className="bg-dark border border-field rounded px-2 py-1.5 text-sm" data-testid="jury-pin-input" />
        {wrong && <p className="text-xs text-orange" role="alert" data-testid="jury-pin-wrong">{t('jury.pinWrong')}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn btn-sm btn-ghost" data-testid="jury-pin-cancel">{t('jury.pinCancel')}</button>
          <button type="submit" className="btn btn-sm btn-primary" data-testid="jury-pin-ok">{t('jury.pinOk')}</button>
        </div>
      </form>
    </div>
  )
}

function InfoStep({ test, session, onDone }: { test: JuryTest; session: JurySession; onDone: (p: Partial<JurySession>) => void }) {
  const t = useT()
  const [age, setAge] = useState<string | null>(session.ageBand)
  const [hearing, setHearing] = useState<'yes' | 'no' | null>(session.hearingIssue)
  return (
    <>
      <h2 className="text-xl font-semibold">{t('jury.run.infoTitle', { code: session.participant })}</h2>
      <p className="text-muted text-sm">{t('jury.run.infoText')}</p>
      {test.askAge && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm mb-1">{t('jury.run.age')}</legend>
          <div className="flex flex-wrap gap-2">
            {[...AGE_BANDS, null].map((b) => (
              <button key={b ?? 'none'} onClick={() => setAge(b)} aria-pressed={age === b} className="btn btn-sm btn-secondary">{b ?? t('jury.run.noAnswer')}</button>
            ))}
          </div>
        </fieldset>
      )}
      {test.askHearing && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm mb-1">{t('jury.run.hearing')}</legend>
          <div className="flex flex-wrap gap-2">
            {(['no', 'yes', null] as const).map((h) => (
              <button key={h ?? 'none'} onClick={() => setHearing(h)} aria-pressed={hearing === h} className="btn btn-sm btn-secondary">{h ? t(`jury.${h}`) : t('jury.run.noAnswer')}</button>
            ))}
          </div>
        </fieldset>
      )}
      <button onClick={() => onDone({ ageBand: age, hearingIssue: hearing })} className="btn btn-primary self-start" data-testid="jury-continue">{t('jury.run.continue')}</button>
    </>
  )
}

function HeadphoneStep({ seed, dbfs, onDone }: { seed: number; dbfs: number; onDone: (correct: number, of: number) => void }) {
  const t = useT()
  const list = useMemo(() => headphoneTrials(rng(seed ^ 0x5bd1e995)), [seed])
  const [k, setK] = useState(0)
  const [correct, setCorrect] = useState(0)
  const [heard, setHeard] = useState(false)
  const [playing, setPlaying] = useState(false)
  const player = useRef(new Player())
  useEffect(() => () => player.current.stop(), [])
  const play = () => { setPlaying(true); player.current.play(headphoneSequence(list[k], dbfs), () => { setPlaying(false); setHeard(true) }) }
  const pick = (i: number) => {
    const c = correct + (i === list[k].answer ? 1 : 0)
    if (k + 1 >= list.length) { onDone(c, list.length); return }
    setCorrect(c); setK(k + 1); setHeard(false)
  }
  return (
    <>
      <h2 className="text-xl font-semibold">{t('jury.run.hpTitle')}</h2>
      <p className="text-muted text-sm">{t('jury.run.hpText')}</p>
      <p className="text-xs text-muted">{t('jury.run.hpN', { n: k + 1, of: list.length })}</p>
      <button onClick={play} disabled={playing} className="btn btn-secondary self-start" data-testid="jury-hp-play"><Play size={14} aria-hidden="true" />{t(playing ? 'jury.run.playing' : 'jury.run.hpPlay')}</button>
      <div className="flex gap-3">
        {[0, 1, 2].map((i) => (
          <button key={i} onClick={() => pick(i)} disabled={!heard} className="btn btn-primary w-24" data-testid={`jury-hp-${i}`}>{i + 1}</button>
        ))}
      </div>
    </>
  )
}

function VolumeStep({ test, dbfs, onDone }: { test: JuryTest; dbfs: number; onDone: () => void }) {
  const t = useT()
  const player = useRef(new Player())
  const [playing, setPlaying] = useState(false)
  useEffect(() => () => player.current.stop(), [])
  return (
    <>
      <h2 className="text-xl font-semibold">{t('jury.run.volTitle')}</h2>
      <p className="text-muted text-sm">{t('jury.run.volText')}</p>
      <button onClick={() => { setPlaying(true); player.current.play(tone(1000, 2, dbfs), () => setPlaying(false)) }} disabled={playing} className="btn btn-secondary self-start" data-testid="jury-vol-play">
        <Volume2 size={14} aria-hidden="true" />{t(playing ? 'jury.run.playing' : 'jury.run.volPlay')}
      </button>
      <p className="text-[11px] text-muted border-t border-border pt-2">
        {test.fsDbSpl != null ? t('jury.run.volResearcher', { db: (test.fsDbSpl + dbfs).toFixed(1) }) : t('jury.run.volNoCal')}
      </p>
      <button onClick={onDone} className="btn btn-primary self-start" data-testid="jury-continue">{t('jury.run.continue')}</button>
    </>
  )
}

/** Every sound of the test once, in a random order and without a question, so the listener knows the range before the first answer (#329). */
function FamiliarStep({ test, order, buffers, onDone }: { test: JuryTest; order: number[]; buffers: AudioBuffer[]; onDone: () => void }) {
  const t = useT()
  const player = useRef(new Player())
  const timer = useRef<number | undefined>(undefined)
  const [heard, setHeard] = useState(() => order.map(() => false))
  const [playing, setPlaying] = useState<number | null>(null)
  useEffect(() => () => { window.clearTimeout(timer.current); player.current.stop() }, [])
  /** Plays position `k`; in sequence it goes on to the next one not heard yet. */
  const play = (k: number, sequence: boolean, done: boolean[]) => {
    window.clearTimeout(timer.current)
    setPlaying(k)
    player.current.play(buffers[order[k]], () => {
      const now = done.map((h, i) => h || i === k)
      setPlaying(null); setHeard(now)
      const next = now.indexOf(false)
      if (sequence && next >= 0) timer.current = window.setTimeout(() => play(next, true, now), 1000 * FAMILIAR_GAP_S)
    })
  }
  const all = heard.every(Boolean)
  return (
    <div className="flex flex-col gap-5" data-testid="jury-familiar">
      <h2 className="text-xl font-semibold">{t('jury.run.famTitle')}</h2>
      <p className="text-muted">{t('jury.run.famText', { n: order.length })}</p>
      <p className="text-sm">{t('jury.run.famQuestion')} <strong>{test.question}</strong></p>
      <button onClick={() => play(all ? 0 : heard.indexOf(false), true, all ? order.map(() => false) : heard)} disabled={playing != null} className="btn btn-primary self-start" data-testid="jury-fam-play">
        <Play size={14} aria-hidden="true" />{playing != null ? t('jury.run.famPlaying', { n: playing + 1, of: order.length }) : t(all ? 'jury.run.famAgain' : 'jury.run.famPlay')}
      </button>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('jury.run.famTitle')}>
        {order.map((_, k) => (
          <button key={k} disabled={!heard[k]} onClick={() => play(k, false, heard)} aria-label={t('jury.run.famOne', { n: k + 1 })} title={t('jury.run.famOne', { n: k + 1 })}
            className={clsx('h-11 w-11 rounded-full border text-sm font-semibold transition-colors', playing === k ? 'border-teal bg-teal text-dark' : heard[k] ? 'border-teal bg-teal/15 hover:bg-teal/30' : 'border-field text-muted opacity-60')}>{k + 1}</button>
        ))}
      </div>
      <button onClick={() => { window.clearTimeout(timer.current); player.current.stop(); onDone() }} disabled={!all} className="btn btn-primary self-start" data-testid="jury-continue">{t('jury.run.continue')}</button>
      {!all && <p className="text-xs text-muted">{t('jury.run.famWait')}</p>}
    </div>
  )
}

/** One paired trial: two sounds, the answer opens once both played to the end; A and B on the keyboard play them. */
function PairTrial({ test, trial, buffers, onAnswer }: {
  test: JuryTest; trial: Extract<Trial, { kind: 'pair' }>; buffers: AudioBuffer[]; onAnswer: (v: number, stimuli: number[], rt: number) => void
}) {
  const t = useT()
  const slots = [trial.a, trial.b]
  const [heard, setHeard] = useState([false, false])
  const [playing, setPlaying] = useState<number | null>(null)
  const [openAt, setOpenAt] = useState<number | null>(null)
  const player = useRef(new Player())
  useEffect(() => () => player.current.stop(), [])
  const play = (k: number) => {
    setPlaying(k)
    player.current.play(buffers[slots[k]], () => {
      setPlaying(null)
      setHeard((h) => { const n = h.slice(); n[k] = true; return n })
    })
  }
  useEffect(() => { if (heard[0] && heard[1] && openAt == null) setOpenAt(performance.now()) }, [heard, openAt])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'a' || e.key === 'A') play(0)
      if (e.key === 'b' || e.key === 'B') play(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const ready = heard[0] && heard[1]
  return (
    <div className="flex flex-col gap-6 items-center" data-testid="jury-trial-pair">
      {trial.training && <span className="text-xs text-amber-300">{t('jury.run.practiceBadge')}</span>}
      <h2 className="text-2xl font-semibold text-center">{test.question}</h2>
      <div className="grid grid-cols-2 gap-4 w-full">
        {['A', 'B'].map((L, k) => (
          <button key={L} onClick={() => play(k)} data-testid={`jury-play-${L}`}
            className={clsx('rounded-xl border-2 p-6 flex flex-col items-center gap-2 transition-colors', playing === k ? 'border-teal bg-teal/10' : 'border-field bg-panel hover:border-teal/60')}>
            <span className="text-3xl font-bold">{L}</span>
            <span className="text-xs text-muted flex items-center gap-1"><Play size={12} aria-hidden="true" />{playing === k ? t('jury.run.playing') : heard[k] ? t('jury.run.heard') : t('jury.run.listen')}</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4 w-full">
        {['A', 'B'].map((L, k) => (
          <button key={L} disabled={!ready || playing != null} onClick={() => { player.current.stop(); onAnswer(slots[k], slots, performance.now() - (openAt ?? performance.now())) }} data-testid={`jury-choose-${L}`}
            className="btn btn-primary h-12 text-sm">{t('jury.run.chooseX', { x: L })}</button>
        ))}
      </div>
      <p className="text-xs text-muted">{ready ? t('jury.run.chooseHint') : t('jury.run.listenBoth')}</p>
    </div>
  )
}

/** One rating trial: the sound once (or again), then a 0–10 rating or the adjective scales. */
function SingleTrial({ test, trial, buffers, onAnswer }: {
  test: JuryTest; trial: Extract<Trial, { kind: 'single' }>; buffers: AudioBuffer[]; onAnswer: (v: number | number[], stimuli: number[], rt: number) => void
}) {
  const t = useT()
  const [heard, setHeard] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [openAt, setOpenAt] = useState<number | null>(null)
  const [rating, setRating] = useState<number | null>(null)
  const [sem, setSem] = useState<(number | null)[]>(() => test.adjectives.map(() => null))
  const player = useRef(new Player())
  useEffect(() => () => player.current.stop(), [])
  const play = () => { setPlaying(true); player.current.play(buffers[trial.s], () => { setPlaying(false); setHeard(true); setOpenAt((o) => o ?? performance.now()) }) }
  useEffect(() => { play() /* the sound starts by itself */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const complete = test.method === 'scale' ? rating != null : sem.every((v) => v != null)
  const confirm = () => { player.current.stop(); onAnswer(test.method === 'scale' ? rating! : (sem as number[]), [trial.s], performance.now() - (openAt ?? performance.now())) }
  return (
    <div className="flex flex-col gap-5" data-testid="jury-trial-single">
      {trial.training && <span className="text-xs text-amber-300 text-center">{t('jury.run.practiceBadge')}</span>}
      <h2 className="text-2xl font-semibold text-center">{test.question}</h2>
      <button onClick={play} disabled={playing} className="btn btn-secondary self-center" data-testid="jury-play-single">
        <Play size={14} aria-hidden="true" />{playing ? t('jury.run.playing') : heard ? t('jury.run.again') : t('jury.run.listen')}
      </button>
      {test.method === 'scale' ? (
        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-11 gap-1">
            {Array.from({ length: 11 }, (_, v) => (
              <button key={v} disabled={!heard} onClick={() => setRating(v)} aria-pressed={rating === v} data-testid={`jury-rate-${v}`}
                className={clsx('h-11 rounded border text-sm font-semibold disabled:opacity-40', rating === v ? 'bg-teal text-dark border-teal' : 'bg-panel border-field hover:border-teal')}>{v}</button>
            ))}
          </div>
          <div className="flex justify-between text-xs text-muted"><span>{test.scaleEnds[0]}</span><span>{test.scaleEnds[1]}</span></div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {test.adjectives.map(([a, b], k) => (
            // On a phone the two adjectives go above the seven points, which then take the whole width (each about a finger wide).
            <div key={k} className="grid grid-cols-2 sm:grid-cols-[8rem_1fr_8rem] items-center gap-x-2 gap-y-1" role="radiogroup" aria-label={`${a} – ${b}`}>
              <span className="text-sm sm:text-right">{a}</span>
              <div className="grid grid-cols-7 gap-1 col-span-2 order-last sm:order-none sm:col-span-1">
                {Array.from({ length: 7 }, (_, j) => (
                  <button key={j} role="radio" aria-checked={sem[k] === j + 1} aria-label={`${j + 1}`} disabled={!heard} data-testid={`jury-sem-${k}-${j + 1}`}
                    onClick={() => setSem((s) => s.map((x, i) => (i === k ? j + 1 : x)))}
                    className={clsx('h-10 sm:h-8 rounded-full border disabled:opacity-40', sem[k] === j + 1 ? 'bg-teal border-teal' : 'bg-panel border-field hover:border-teal')} />
                ))}
              </div>
              <span className="text-sm text-right sm:text-left">{b}</span>
            </div>
          ))}
        </div>
      )}
      <button disabled={!heard || !complete} onClick={confirm} className="btn btn-primary self-center w-40" data-testid="jury-confirm">{t('jury.run.confirm')}</button>
      {!heard && <p className="text-xs text-muted text-center">{t('jury.run.listenFirst')}</p>}
    </div>
  )
}
