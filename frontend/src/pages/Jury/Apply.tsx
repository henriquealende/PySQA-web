import { useState } from 'react'
import { AlertTriangle, Play, RotateCcw } from 'lucide-react'
import { useT } from '../../i18n'
import { countedTrials, headphoneText, levelRisk, nextParticipant, newId, type JurySession, type JuryTest } from './model'
import { requestPersistence, saveSession } from './storage'
import Runner, { type AfterRun } from './Runner'
import { downloadAnswersFile } from './exportJury'
import { toast } from '../../store/useToast'

/** Step "Apply": the listeners of this test so far and the button that starts the next one (full screen). */
export default function Apply({ test, sessions, refresh, onShowResults }: { test: JuryTest; sessions: JurySession[]; refresh: () => Promise<void>; onShowResults?: () => void }) {
  const t = useT()
  const [code, setCode] = useState('')
  const [running, setRunning] = useState<JurySession | null>(null)
  const ready = test.method === 'paired' ? test.stimuli.length >= 2 : test.stimuli.length >= 1
  const nextCode = nextParticipant(sessions.map((s) => s.participant))
  const total = countedTrials(test) + test.training
  const risk = levelRisk(test)

  const start = async () => {
    const participant = (code.trim() || nextCode).slice(0, 20)
    if (sessions.some((s) => s.participant === participant) && !window.confirm(t('jury.codeUsed', { code: participant }))) return
    if (risk?.confirm && !window.confirm(t('jury.levelConfirm', { db: risk.maxDb.toFixed(0), unit: risk.unit }))) return
    void requestPersistence()   // answers are about to be written: ask the browser not to evict them
    const s: JurySession = {
      id: newId('ses'), testId: test.id, participant, ageBand: null, hearingIssue: null, headphoneScore: null,
      seed: Math.floor(Math.random() * 2 ** 31), started: new Date().toISOString(), finished: null, answers: [],
    }
    setRunning(s)
    setCode('')
  }

  const close = async (s: JurySession, then?: AfterRun) => {
    let saved = false
    if (s.answers.length || s.finished || s.headphoneScore) {
      try { await saveSession(s); saved = true } catch {
        // the browser refused the write: hand the answers over as a file before the runner goes away
        downloadAnswersFile(test, [s])
        toast.error(t('jury.err.storageDownloaded'))
      }
    }
    setRunning(null)
    await refresh()
    if (saved) {
      const n = s.answers.filter((a) => !a.training).length
      toast.success(t(s.finished ? 'jury.apply.savedDone' : 'jury.apply.savedPart', { code: s.participant, n }))
    }
    if (then === 'results') onShowResults?.()
    else if (then === 'next') requestAnimationFrame(() => document.getElementById('jury-code')?.focus())
  }

  return (
    <div className="flex flex-col gap-4" data-testid="jury-apply">
      {!ready ? (
        <p className="text-sm text-amber-300 flex items-center gap-2"><AlertTriangle size={14} aria-hidden="true" />{t(test.method === 'paired' ? 'jury.needTwo' : 'jury.needOne')}</p>
      ) : (
        <section className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t('jury.apply.title')}</h2>
          <ol className="text-xs text-muted list-decimal ml-5 space-y-1">
            <li>{t('jury.apply.s1')}</li>
            <li>{t('jury.apply.s2')}</li>
            <li>{t('jury.apply.s3')}</li>
          </ol>
          {risk?.warn && <p className="text-[11px] text-amber-300 flex items-start gap-1.5" data-testid="jury-level-warn"><AlertTriangle size={13} className="shrink-0 mt-0.5" aria-hidden="true" />{t('jury.warn.highLevel', { db: risk.maxDb.toFixed(0), unit: risk.unit })}</p>}
          {test.fsDbSpl == null && <p className="text-[11px] text-amber-300 flex items-start gap-1.5"><AlertTriangle size={13} className="shrink-0 mt-0.5" aria-hidden="true" />{t('jury.warn.noCal')}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted" htmlFor="jury-code">{t('jury.code')}</label>
            <input id="jury-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder={nextCode} data-testid="jury-code"
              className="bg-dark border border-field rounded px-2 py-1 text-sm w-24" />
            <button onClick={() => void start()} className="btn btn-primary" data-testid="jury-start"><Play size={14} aria-hidden="true" />{t('jury.start')}</button>
            <span className="text-xs text-muted">{t('jury.apply.trials', { n: total })}</span>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('jury.apply.listeners', { n: sessions.length })}</h2>
        {!sessions.length ? <p className="text-xs text-muted">{t('jury.apply.none')}</p> : (
          <table className="w-full text-xs">
            <thead><tr className="text-muted text-left"><th className="py-1">{t('jury.x.participant')}</th><th>{t('jury.x.started')}</th><th className="text-right">{t('jury.apply.answers')}</th><th className="text-right">{t('jury.x.headphoneScore')}</th><th /></tr></thead>
            <tbody>
              {sessions.map((s) => {
                const counted = s.answers.filter((a) => !a.training).length
                return (
                  <tr key={s.id} className="border-t border-border" data-testid="jury-session-row">
                    <td className="py-1">{s.participant}</td>
                    <td>{new Date(s.started).toLocaleString()}</td>
                    <td className="text-right tabular-nums">{counted}/{countedTrials(test)}{!s.finished && <span className="text-amber-300"> · {t('jury.x.unfinished')}</span>}</td>
                    <td className="text-right tabular-nums">{headphoneText(s) || '—'}</td>
                    <td className="text-right">{!s.finished && <button onClick={() => setRunning(s)} className="btn btn-sm btn-ghost"><RotateCcw size={12} aria-hidden="true" />{t('jury.resume')}</button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      {running && <Runner test={test} session={running} onClose={(s, then) => void close(s, then)} />}
    </div>
  )
}
