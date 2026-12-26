import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, FileSpreadsheet, FileText, Flag, FolderOpen, Save, Trash2 } from 'lucide-react'
import { useT } from '../../i18n'
import { toast } from '../../store/useToast'
import { messageOf } from '../../api/errors'
import Notice from '../../components/Notice'
import { ANSWERS_EXT, duplicateCodes, headphoneText, mergeSessions, parseAnswersFile, soundNumber, type JurySession, type JuryTest } from './model'
import { formatP } from '../../utils/stats'
import { BOOT_MIN_LISTENERS, CONSISTENCY_MIN_SOUNDS, RANDOM_P_FLAG, SCALE_RANGE, SEMANTIC_RANGE, ZETA_FLAG, adjectivePick, randomTriadsP, analyzePaired, analyzeRatings, scalePick } from './juryStats'
import { deleteSession, isPersistent, saveSession } from './storage'
import { downloadAnswersFile, exportCsv, exportXlsx } from './exportJury'

/** "p < 0.001", "p = 0.012". */
const pText = (p: number) => (p < 0.001 ? 'p < 0.001' : `p = ${formatP(p)}`)
const fmt = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d))

/** A horizontal bar with its 95 % interval, on a 0..max axis (no chart library: a handful of values). */
function Bar({ value, ci, max, color = 'bg-teal' }: { value: number | null; ci: [number, number] | null; max: number; color?: string }) {
  if (value == null) return <span className="text-muted">—</span>
  const pc = (v: number) => `${Math.max(0, Math.min(100, (100 * v) / max))}%`
  return (
    <div className="relative h-4 bg-panel rounded w-full min-w-[8rem]" aria-hidden="true">
      <div className={clsx('absolute inset-y-0 left-0 rounded', color)} style={{ width: pc(value) }} />
      {ci && <div className="absolute top-1/2 h-0.5 bg-fg/80" style={{ left: pc(ci[0]), width: `calc(${pc(ci[1])} - ${pc(ci[0])})` }} />}
    </div>
  )
}

/** Step "Results": the scale of each stimulus, each listener's consistency, the group's agreement, and the exports. */
export default function Results({ test, sessions, refresh }: { test: JuryTest; sessions: JurySession[]; refresh: () => Promise<void> }) {
  const t = useT()
  const n = test.stimuli.length
  const [onlyFinished, setOnlyFinished] = useState(true)
  const [persistent, setPersistent] = useState<boolean | null>(null)
  const answersInput = useRef<HTMLInputElement>(null)
  useEffect(() => { void isPersistent().then(setPersistent) }, [])
  // the researcher's exclusions are saved with each session, so Batch, the exports and a reload see the same choice
  const excluded = useMemo(() => new Set(sessions.filter((s) => s.excluded).map((s) => s.id)), [sessions])
  const usable = useMemo(() => sessions.filter((s) => !onlyFinished || s.finished), [sessions, onlyFinished])
  const included = useMemo(() => new Set(usable.filter((s) => !excluded.has(s.id)).map((s) => s.id)), [usable, excluded])
  const inc = (s: JurySession) => included.has(s.id)

  const paired = useMemo(() => (test.method === 'paired' ? analyzePaired(n, usable, inc) : null), [test, usable, included])   // eslint-disable-line react-hooks/exhaustive-deps
  const ratings = useMemo(() => {
    if (test.method === 'scale') return [{ name: t('jury.x.rating'), max: 10, r: analyzeRatings(n, usable, scalePick, inc, SCALE_RANGE) }]
    if (test.method === 'semantic') return test.adjectives.map(([a, b], k) => ({ name: `${a} – ${b}`, max: 7, r: analyzeRatings(n, usable, adjectivePick(k), inc, SEMANTIC_RANGE) }))
    return []
  }, [test, usable, included, t])   // eslint-disable-line react-hooks/exhaustive-deps

  const setExcludedIds = async (ids: string[], value: boolean) => {
    try {
      for (const s of sessions) if (ids.includes(s.id) && !!s.excluded !== value) await saveSession({ ...s, excluded: value })
    } catch { toast.error(t('jury.err.storage')) }
    await refresh()
  }
  const toggle = (id: string) => void setExcludedIds([id], !excluded.has(id))
  const flaggedIds = paired?.perListener.filter((l) => l.flagged).map((l) => l.id) ?? []

  const openAnswers = async (f: File) => {
    try {
      const parsed = parseAnswersFile(JSON.parse(await f.text()), test)
      if ('errors' in parsed) { toast.error(t(parsed.errors[0] === 'test' ? 'jury.err.answersOther' : 'jury.err.answersFile', { list: parsed.errors.join(', ') })); return }
      const { sessions: merged, added, updated, duplicateCodes: dup } = mergeSessions(sessions, parsed.sessions)
      const changed = new Set(parsed.sessions.map((s) => s.id))
      for (const s of merged) if (changed.has(s.id)) await saveSession(s)
      await refresh()
      toast.success(t('jury.res.answersOpened', { added, updated }))
      if (dup.length) toast.error(t('jury.res.duplicateCodes', { codes: dup.join(', ') }))
    } catch (e) { toast.error(t('jury.err.answersFile', { list: messageOf(e) })) }
  }

  const remove = async (s: JurySession) => {
    if (!window.confirm(t('jury.confirmDeleteSession', { code: s.participant }))) return
    await deleteSession(s.id); await refresh()
  }
  const doExport = (kind: 'xlsx' | 'csv') => {
    const run = kind === 'xlsx' ? exportXlsx : exportCsv
    // every session goes into the file (unfinished ones too, with their status): it is also the researcher's copy
    run(test, sessions, included).catch(() => toast.error(t('jury.err.export')))
  }

  const answersInputEl = (
    <input ref={answersInput} type="file" accept={`${ANSWERS_EXT},.json,application/json`} className="hidden" aria-label={t('jury.res.openAnswers')}
      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openAnswers(f) }} />
  )
  // with no answers yet the answers file can still be opened: it is how a test's answers come back on another computer
  if (!sessions.length) return (
    <div className="flex flex-wrap items-center gap-3" data-testid="jury-results">
      <p className="text-sm text-muted">{t('jury.res.none')}</p>
      <button onClick={() => answersInput.current?.click()} className="btn btn-sm btn-secondary" title={t('jury.res.openAnswersTip')} data-testid="jury-open-answers"><FolderOpen size={13} aria-hidden="true" />{t('jury.res.openAnswers')}</button>
      {answersInputEl}
    </div>
  )
  const order = (vals: (number | null)[]) => vals.map((v, i) => [v ?? -Infinity, i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i)

  return (
    <div className="flex flex-col gap-4" data-testid="jury-results">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <span>{t('jury.res.counted', { n: included.size, of: sessions.length })}</span>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={onlyFinished} onChange={(e) => setOnlyFinished(e.target.checked)} />{t('jury.res.onlyFinished')}</label>
        {flaggedIds.length > 0 && (
          <button onClick={() => void setExcludedIds(flaggedIds, !flaggedIds.every((id) => excluded.has(id)))} className="btn btn-sm btn-ghost">
            <Flag size={12} aria-hidden="true" />{t(flaggedIds.every((id) => excluded.has(id)) ? 'jury.res.withFlagged' : 'jury.res.withoutFlagged')}
          </button>
        )}
        <span className="w-full sm:w-auto sm:ml-auto flex flex-wrap gap-2" data-testid="jury-export-row">
          <button onClick={() => doExport('xlsx')} className="btn btn-sm btn-secondary" data-testid="jury-export-xlsx"><FileSpreadsheet size={13} aria-hidden="true" />XLSX</button>
          <button onClick={() => doExport('csv')} className="btn btn-sm btn-secondary" data-testid="jury-export-csv"><FileText size={13} aria-hidden="true" />CSV</button>
          <button onClick={() => downloadAnswersFile(test, sessions)} className="btn btn-sm btn-secondary" title={t('jury.res.saveAnswersTip')} data-testid="jury-save-answers"><Save size={13} aria-hidden="true" />{t('jury.res.saveAnswers')}</button>
          <button onClick={() => answersInput.current?.click()} className="btn btn-sm btn-secondary" title={t('jury.res.openAnswersTip')} data-testid="jury-open-answers"><FolderOpen size={13} aria-hidden="true" />{t('jury.res.openAnswers')}</button>
          {answersInputEl}
        </span>
      </div>
      {duplicateCodes(sessions).length > 0 && (
        <Notice id="jury-dup-codes" signature={duplicateCodes(sessions).join(',')} tone="warn">{t('jury.res.duplicateCodes', { codes: duplicateCodes(sessions).join(', ') })}</Notice>
      )}
      {sessions.length > 0 && persistent !== false && (   // when storage is not persistent the warning below already says it
        <Notice id="jury-backup" signature="backup" tone="info" hideable>{t('jury.res.backupHint')}</Notice>
      )}
      {persistent === false && (
        <Notice id="jury-storage" signature="not-persistent" tone="warn" hideable>{t('jury.res.notPersistent')}</Notice>
      )}

      {paired && (
        <section className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t('jury.res.btTitle')}</h2>
          <p className="text-xs text-muted">{t('jury.res.btHelp')}</p>
          {paired.listeners > 0 && paired.disconnected && <Notice id="jury-bt-disconnected" signature={test.id} tone="warn">{t('jury.res.btDisconnected')}</Notice>}
          {paired.listeners > 0 && paired.regularized && !paired.disconnected && <Notice id="jury-bt-regularized" signature={test.id} tone="warn">{t('jury.res.btRegularized')}</Notice>}
          {paired.ciDegenerate && <Notice id="jury-ci-degenerate" signature={`${test.id}:${paired.listeners}`} tone="warn">{t('jury.res.ciDegenerate')}</Notice>}
          {paired.ciFew && <Notice id="jury-ci-few" signature={`${test.id}:${paired.listeners}`} tone="warn">{t('jury.res.ciFew', { n: paired.listeners, min: BOOT_MIN_LISTENERS })}</Notice>}
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="jury-bt">
              <thead><tr className="text-muted text-left"><th className="py-1 pr-2">{t('jury.sound')}</th><th className="pr-2">{t('jury.x.file')}</th><th className="pr-2 text-right">{t('jury.x.bt')}</th><th className="pr-2 text-right">{t(paired.ciFew ? 'jury.x.ciFew' : 'jury.x.ci')}</th><th className="w-1/3 hidden sm:table-cell" /></tr></thead>
              <tbody>
                {order(paired.scale).map((i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="py-1 pr-2">{soundNumber(i)}</td>
                    <td className="pr-2 [overflow-wrap:anywhere] max-w-[9rem] sm:max-w-[14rem]" title={test.stimuli[i].name}>{test.stimuli[i].name}</td>
                    <td className="pr-2 text-right tabular-nums">{fmt(paired.scale[i], 3)}</td>
                    <td className="pr-2 text-right tabular-nums">{paired.ci[i] ? `${fmt(paired.ci[i]![0], 3)} – ${fmt(paired.ci[i]![1], 3)}` : '—'}</td>
                    <td className="hidden sm:table-cell"><Bar value={paired.scale[i]} ci={paired.ci[i]} max={Math.max(...paired.scale, 1e-9)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted" data-testid="jury-u">{t('jury.res.u', { u: fmt(paired.u) })}{paired.uTest && ` ${t(paired.uTest.p < 0.05 ? 'jury.res.uSig' : 'jury.res.uNotSig', { p: pText(paired.uTest.p) })}`}{paired.listeners < 3 && ` ${t('jury.res.ciNeeds3')}`}</p>
          {paired.side && <p className={clsx('text-xs', paired.side.p < 0.05 ? 'text-amber-300' : 'text-muted')} data-testid="jury-side">{t(paired.side.p < 0.05 ? 'jury.res.sideSig' : 'jury.res.sideOk', { pc: Math.round((100 * paired.side.first) / paired.side.n), n: paired.side.n, p: pText(paired.side.p) })}</p>}
        </section>
      )}

      {ratings.map(({ name, max, r }) => (
        <section key={name} className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{test.method === 'scale' ? t('jury.res.scaleTitle') : name}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="jury-ratings">
              <thead><tr className="text-muted text-left"><th className="py-1 pr-2">{t('jury.sound')}</th><th className="pr-2">{t('jury.x.file')}</th><th className="pr-2 text-right">{t('jury.x.mean')}</th><th className="pr-2 text-right">{t('jury.x.sd')}</th><th className="pr-2 text-right">{t('jury.x.ci')}</th><th className="w-1/3 hidden sm:table-cell" /></tr></thead>
              <tbody>
                {order(r.perStimulus.map((p) => p.mean)).map((i) => {
                  const p = r.perStimulus[i]
                  return (
                    <tr key={i} className="border-t border-border">
                      <td className="py-1 pr-2">{soundNumber(i)}</td>
                      <td className="pr-2 [overflow-wrap:anywhere] max-w-[9rem] sm:max-w-[14rem]" title={test.stimuli[i].name}>{test.stimuli[i].name}</td>
                      <td className="pr-2 text-right tabular-nums">{fmt(p.mean)}</td>
                      <td className="pr-2 text-right tabular-nums">{fmt(p.sd)}</td>
                      <td className="pr-2 text-right tabular-nums">{p.ci ? `${fmt(p.ci[0])} – ${fmt(p.ci[1])}${p.ciCut ? ' *' : ''}` : '—'}</td>
                      <td className="hidden sm:table-cell"><Bar value={p.mean} ci={p.ci} max={max} color={test.method === 'scale' ? 'bg-amber' : 'bg-teal'} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted" data-testid="jury-w">{t('jury.res.w', { w: fmt(r.w) })}{r.wTest && ` ${t(r.wTest.p < 0.05 ? 'jury.res.wSig' : 'jury.res.wNotSig', { chi2: fmt(r.wTest.chi2), df: r.wTest.df, p: pText(r.wTest.p) })}`}</p>
          {r.perStimulus.some((p) => p.ciCut) && <p className="text-xs text-muted">{t('jury.res.ciCut')}</p>}
        </section>
      ))}

      <section className="rounded-xl border border-border bg-surface p-4 flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t('jury.res.listenersTitle')}</h2>
        {test.method === 'paired' && <p className="text-xs text-muted">{t('jury.res.zetaHelp', { z: ZETA_FLAG, p: RANDOM_P_FLAG, n: CONSISTENCY_MIN_SOUNDS })}</p>}
        {paired?.consistencyWeak && test.stimuli.length >= 3 && (
          <Notice id="jury-consistency-weak" signature={test.id} tone="warn">
            {t('jury.res.consistencyWeak', { n: test.stimuli.length, min: CONSISTENCY_MIN_SOUNDS, p: Math.round(100 * (randomTriadsP(test.stimuli.length, 0) ?? 0)) })}
          </Notice>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-testid="jury-listeners">
            <thead><tr className="text-muted text-left">
              <th className="py-1 pr-2">{t('jury.x.included')}</th><th className="pr-2">{t('jury.x.participant')}</th>
              {test.method === 'paired' ? <><th className="pr-2 text-right">ζ</th><th className="pr-2 text-right" title={t('jury.x.pRandomTip')}>{t('jury.x.pRandom')}</th><th className="pr-2 text-right">{t('jury.x.repeatAgree')}</th><th className="pr-2 text-right">{t('jury.x.firstSide')}</th></> : <th className="pr-2 text-right">{t('jury.x.repeatDiff')}</th>}
              <th className="pr-2 text-right">{t('jury.x.headphoneScore')}</th><th className="pr-2">{t('jury.x.status')}</th><th />
            </tr></thead>
            <tbody>
              {usable.map((s, k) => {
                const l = paired?.perListener[k]
                return (
                  <tr key={s.id} className="border-t border-border" data-testid="jury-listener-row">
                    <td className="py-1 pr-2"><input type="checkbox" checked={included.has(s.id)} onChange={() => toggle(s.id)} aria-label={t('jury.res.include', { code: s.participant })} /></td>
                    <td className="pr-2">{s.participant}{l?.flagged && <span className="ml-1 text-amber-300" title={t('jury.res.flaggedTip')}><Flag size={11} className="inline" aria-label={t('jury.x.flagged')} /></span>}</td>
                    {test.method === 'paired'
                      ? <><td className="pr-2 text-right tabular-nums">{fmt(l?.zeta)}</td><td className="pr-2 text-right tabular-nums">{fmt(l?.pRandom, 3)}</td><td className="pr-2 text-right tabular-nums">{fmt(l?.repeatAgreement)}</td><td className="pr-2 text-right tabular-nums">{fmt(l?.firstSide)}{l?.firstSideP != null && l.firstSideP < 0.05 && <span className="text-amber-300"> ({pText(l.firstSideP)})</span>}</td></>
                      : <td className="pr-2 text-right tabular-nums">{ratings.map((x) => fmt(x.r.repeatDiff[k], 1)).join(' · ')}</td>}
                    <td className="pr-2 text-right tabular-nums">{headphoneText(s) || '—'}</td>
                    <td className="pr-2">{s.finished ? t('jury.res.finished') : <span className="text-amber-300">{t('jury.x.unfinished')}</span>}</td>
                    <td className="text-right"><button title={t('jury.res.deleteSession', { code: s.participant })} onClick={() => void remove(s)} className="icon-btn icon-btn-ghost !w-7 !h-7 hover:!text-orange" aria-label={t('jury.res.deleteSession', { code: s.participant })}><Trash2 size={12} /></button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-[11px] text-muted flex items-start gap-1.5"><AlertTriangle size={12} className="shrink-0 mt-0.5" aria-hidden="true" />{t('jury.res.toBatch')}</p>
    </div>
  )
}
