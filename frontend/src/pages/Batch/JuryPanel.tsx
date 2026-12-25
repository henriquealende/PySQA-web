/**
 * Batch > Listening test and regression (issue #27): bring the scores of a listening test in as a column, check which
 * sound is which file, fit a multiple linear regression of the scores on metric columns and save it as a user model.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { FileUp, ListChecks, Save, X } from 'lucide-react'
import clsx from 'clsx'
import Notice from '../../components/Notice'
import { useStore } from '../../store/useStore'
import { toast } from '../../store/useToast'
import { useT, useLocale } from '../../i18n'
import { analysisFiles } from '../../utils/fileRoles'
import { newModelId } from '../../utils/batchModels'
import { formatP } from '../../utils/stats'
import { isRegression, MIN_PER_PREDICTOR } from '../../utils/regression'
import type { BatchModel, BatchStat, MetricKey } from '../../types'
import { listSessions, listTests, loadTest } from '../Jury/storage'
import type { JurySession, JuryTest } from '../Jury/model'
import { autoMatch, parseScoresCsv, scoresFromTest, type JuryScores } from './jury'
import { juryUnit } from './useBatchTable'
import type { JuryRegression } from './useJuryRegression'
import InfoTip from '../../components/ui/InfoTip'

type TestRow = Awaited<ReturnType<typeof listTests>>[number]

function Source({ onUse }: { onUse: (s: JuryScores) => void }) {
  const t = useT()
  const [tests, setTests] = useState<TestRow[] | null>(null)
  const [id, setId] = useState('')
  const [loaded, setLoaded] = useState<{ test: JuryTest; sessions: JurySession[] } | null>(null)
  const [kind, setKind] = useState<'logbt' | 'bt'>('logbt')
  const [adjective, setAdjective] = useState(0)
  const [excludeFlagged, setExcludeFlagged] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { listTests().then(setTests).catch(() => setTests([])) }, [])
  useEffect(() => {
    setLoaded(null)
    if (!id) return
    let alive = true
    Promise.all([loadTest(id), listSessions(id)]).then(([test, sessions]) => { if (alive && test) setLoaded({ test, sessions }) })
    return () => { alive = false }
  }, [id])

  const finished = loaded?.sessions.filter(s => s.finished).length ?? 0
  const readCsv = async (f: File) => {
    const s = parseScoresCsv(await f.text(), f.name)
    if (!s) { toast.error(t('bj.csvEmpty')); return }
    if (s.skipped?.length) {
      const lines = (r: string) => s.skipped!.filter(x => x.reason === r).map(x => x.line).join(', ')
      if (lines('ambiguous')) toast.error(t('bj.csvAmbiguous', { lines: lines('ambiguous') }))
      if (lines('number')) toast.error(t('bj.csvSkipped', { lines: lines('number') }))
    }
    onUse(s)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-[11px] text-muted">
          {t('bj.fromTest')}
          <select value={id} onChange={e => setId(e.target.value)} className="bg-dark border border-field rounded px-2 py-1 text-xs text-fg min-w-[220px]" data-testid="bj-test">
            <option value="">{tests == null ? t('bj.loading') : tests.length ? t('bj.chooseTest') : t('bj.noTests')}</option>
            {tests?.map(x => <option key={x.id} value={x.id}>{x.title} · {t('jury.method.' + x.method)} · {x.stimuli}</option>)}
          </select>
        </label>
        {loaded?.test.method === 'paired' && (
          <>
            <div role="group" aria-label={t('bj.btScale')} className="seg">
              <button type="button" aria-pressed={kind === 'logbt'} onClick={() => setKind('logbt')} title={t('bj.logbtTip')}>ln π</button>
              <button type="button" aria-pressed={kind === 'bt'} onClick={() => setKind('bt')} title={t('bj.btTip')}>π</button>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-muted h-8">
              <input type="checkbox" checked={excludeFlagged} onChange={e => setExcludeFlagged(e.target.checked)} />{t('bj.excludeFlagged')}
            </label>
          </>
        )}
        {loaded?.test.method === 'semantic' && (
          <select value={adjective} onChange={e => setAdjective(Number(e.target.value))} aria-label={t('bj.adjective')}
            className="bg-dark border border-field rounded px-2 py-1 text-xs text-fg">
            {loaded.test.adjectives.map((a, i) => <option key={i} value={i}>{a[0]} – {a[1]}</option>)}
          </select>
        )}
        <button type="button" className="btn btn-sm btn-primary" disabled={!loaded || !finished} data-testid="bj-use"
          onClick={() => loaded && onUse(scoresFromTest(loaded.test, loaded.sessions, { kind, adjective, excludeFlagged }))}>
          {t('bj.use')}
        </button>
        <span className="text-[11px] text-muted self-center px-1">{t('bj.or')}</span>
        <button type="button" className="btn btn-sm btn-secondary" onClick={() => fileRef.current?.click()} title={t('bj.csvTip')}>
          <FileUp size={13} aria-hidden="true" />{t('bj.csv')}
        </button>
        <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" data-testid="bj-csv"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readCsv(f) }} />
      </div>
      {loaded && (
        <p className="text-[11px] text-muted">
          {finished ? t('bj.finished', { n: finished }) : t('bj.noFinished')}
          {loaded.test.method === 'paired' && finished > 0 && finished < 3 && <span className="text-amber-400"> {t('bj.fewListeners')}</span>}
        </p>
      )}
      {tests && !tests.length && (
        <p className="text-[11px] text-muted">{t('bj.noTestsHint')} <Link to="/listening-test" className="text-teal underline">{t('nav.jury')}</Link></p>
      )}
    </div>
  )
}

function Matching() {
  const t = useT()
  const { files: all, batchJury: jury, setBatchJury } = useStore()
  const files = analysisFiles(all)
  if (!jury) return null
  return (
    <div className="grid gap-x-4 gap-y-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
      {files.map(f => (
        <label key={f.audio_id} className="flex items-center gap-2 text-xs text-muted min-w-0">
          <span className="flex-1 min-w-0 [overflow-wrap:anywhere] text-fg-soft" title={f.name}>{f.name}</span>
          <select value={jury.map[f.audio_id] ?? ''} aria-label={t('bj.soundOf', { name: f.name })}
            onChange={e => setBatchJury({ ...jury, map: { ...jury.map, [f.audio_id]: e.target.value === '' ? null : Number(e.target.value) } })}
            className={clsx('bg-dark border rounded px-1.5 py-0.5 text-xs w-36', jury.map[f.audio_id] == null ? 'border-amber/60 text-amber' : 'border-field text-fg')}>
            <option value="">{t('bj.none')}</option>
            {jury.items.map((it, i) => <option key={i} value={i}>{it.name}</option>)}
          </select>
        </label>
      ))}
    </div>
  )
}

/** Observed against predicted (fit and leave-one-out), with the 1:1 line: a small SVG, no Plotly. */
function FitPlot({ observed, fitted, loo }: { observed: number[]; fitted: number[]; loo: number[] }) {
  const t = useT()
  const all = [...observed, ...fitted, ...loo]
  let lo = Math.min(...all), hi = Math.max(...all)
  const pad = (hi - lo) * 0.08 || 1
  lo -= pad; hi += pad
  const S = 220, m = 30
  const p = (v: number) => m + ((v - lo) / (hi - lo)) * (S - m - 8)
  const q = (v: number) => S - m - ((v - lo) / (hi - lo)) * (S - m - 8)
  const fmt = (v: number) => Number(v.toPrecision(3)).toString()
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox={`0 0 ${S} ${S}`} className="w-64 h-64" role="img" aria-label={t('bj.plotTitle')}>
        <rect x={m} y={8} width={S - m - 8} height={S - m - 8} fill="none" stroke="rgb(var(--c-border))" />
        <line x1={p(lo)} y1={q(lo)} x2={p(hi)} y2={q(hi)} stroke="rgb(var(--c-muted))" strokeDasharray="4 3" strokeWidth={1} />
        {observed.map((o, i) => <circle key={'l' + i} cx={p(loo[i])} cy={q(o)} r={3} fill="none" stroke="rgb(var(--c-amber))" strokeWidth={1.2} />)}
        {observed.map((o, i) => <circle key={'f' + i} cx={p(fitted[i])} cy={q(o)} r={3.2} fill="rgb(var(--c-orange))" />)}
        <text x={m} y={S - 8} fontSize={9} fill="rgb(var(--c-muted))">{fmt(lo)}</text>
        <text x={S - 8} y={S - 8} fontSize={9} fill="rgb(var(--c-muted))" textAnchor="end">{fmt(hi)}</text>
        <text x={(S + m) / 2} y={S - 1} fontSize={10} fill="rgb(var(--c-muted))" textAnchor="middle">{t('bj.predicted')}</text>
        <text x={9} y={(S - m) / 2} fontSize={10} fill="rgb(var(--c-muted))" textAnchor="middle" transform={`rotate(-90 9 ${(S - m) / 2})`}>{t('bj.observed')}</text>
      </svg>
      <figcaption className="text-[11px] text-muted flex gap-3">
        <span><span className="inline-block w-2 h-2 rounded-full bg-orange mr-1" />{t('bj.fit')}</span>
        <span><span className="inline-block w-2 h-2 rounded-full border border-amber mr-1" />{t('bj.loo')}</span>
      </figcaption>
    </figure>
  )
}

export default function JuryPanel({ reg, statOf }: { reg: JuryRegression; statOf: (k: string) => BatchStat }) {
  const t = useT()
  const locale = useLocale()
  const { files: all, setBatchJury, batchPredictors, setBatchPredictors, batchModels, setBatchModels } = useStore()
  const files = analysisFiles(all)
  const { jury, candidates, predictors, result, withScore } = reg
  const [showMap, setShowMap] = useState(false)
  const unmatched = jury ? files.filter(f => jury.map[f.audio_id] == null).length : 0
  const f = (v: number, d = 3) => (Number.isFinite(v) ? Number(v.toPrecision(d + 1)).toLocaleString(locale, { maximumSignificantDigits: d + 1 }) : '∞')

  const use = (s: JuryScores) => {
    const map = autoMatch(s.items, files)
    setBatchJury({ ...s, map })
    const n = Object.values(map).filter(v => v != null).length
    toast.success(t('bj.used', { n, total: files.length }))
    if (n < files.length) setShowMap(true)
    if (!batchPredictors.length && candidates.length) setBatchPredictors([candidates[0].key])
  }
  const toggle = (k: string) => setBatchPredictors(batchPredictors.includes(k) ? batchPredictors.filter(x => x !== k) : [...batchPredictors, k])

  const equation = useMemo(() => {
    if (!isRegression(result)) return ''
    return result.terms.map((tm, i) => {
      const mag = f(Math.abs(tm.coef), 4) + (i ? `·${tm.name}` : '')
      return i === 0 ? `${tm.coef < 0 ? '−' : ''}${mag}` : ` ${tm.coef < 0 ? '−' : '+'} ${mag}`
    }).join('')
  }, [result, locale])   // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    if (!isRegression(result) || !jury) return
    const weights: BatchModel['weights'] = {}, stats: NonNullable<BatchModel['stats']> = {}
    predictors.forEach((c, i) => {
      weights[c.key as MetricKey] = result.terms[i + 1].coef
      const st = statOf(c.key)
      if (st !== 'global') stats[c.key as MetricKey] = st
    })
    const model: BatchModel = {
      id: newModelId(), name: `${t('bj.short')}: ${jury.label}`.slice(0, 40), unit: juryUnit(jury), intercept: result.terms[0].coef,
      weights, ...(Object.keys(stats).length ? { stats } : {}), on: true,
    }
    setBatchModels([...batchModels, model])
    toast.success(t('bj.saved', { name: model.name }))
  }

  const scaleText = !jury ? '' : jury.kind === 'semantic' && jury.adjective ? `${t('bj.kind.semantic')} (${jury.adjective[0]} – ${jury.adjective[1]})` : t('bj.kind.' + jury.kind)

  return (
    <section className="rounded-xl border border-orange/30 bg-surface p-4 flex flex-col gap-4" aria-labelledby="bj-title" data-testid="jury-panel">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="bj-title" className="text-sm font-semibold text-fg flex items-center gap-2"><ListChecks size={15} className="text-orange" aria-hidden="true" />{t('bj.title')}</h2>
        <InfoTip label={t('bj.title')} testId="bj-help">{t('bj.lead')}</InfoTip>
      </div>

      {!jury ? <Source onUse={use} /> : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-orange font-semibold">{jury.label}</span>
            <span className="text-muted">· {scaleText}</span>
            {jury.listeners != null && <span className="text-muted">· {t('bj.listeners', { n: jury.listeners })}</span>}
            {!!jury.excludedFlagged && <span className="text-amber-400">· {t('bj.excluded', { n: jury.excludedFlagged })}</span>}
            <span className={clsx(unmatched ? 'text-amber' : 'text-muted')}>· {t('bj.matched', { n: files.length - unmatched, total: files.length })}</span>
            <button type="button" onClick={() => setShowMap(s => !s)} className="text-[11px] text-muted hover:text-fg underline" aria-expanded={showMap}>{t('bj.checkMatch')}</button>
            <div className="flex-1" />
            <button type="button" onClick={() => setBatchJury(null)} className="btn btn-sm btn-ghost"><X size={13} aria-hidden="true" />{t('bj.remove')}</button>
          </div>
          {showMap && <Matching />}
          {jury.regularized && !jury.disconnected && <Notice id="bj-regularized" signature={jury.label} tone="warn">{t('bj.regularized')}</Notice>}
          {jury.disconnected && <Notice id="bj-disconnected" signature={jury.label} tone="warn">{t('bj.disconnected')}</Notice>}
          {jury.kind === 'logbt' && !jury.disconnected && jury.items.some(it => it.value == null) && (
            <p className="text-[11px] text-amber-400">{t('bj.neverWon', { list: jury.items.filter(it => it.value == null).map(it => it.name).join(', ') })}</p>
          )}
        </div>
      )}

      {jury && (
        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <div className="flex flex-col gap-1.5">
            <span className="eyebrow">{t('bj.predictors')}</span>
            {candidates.length ? (
              <div className="flex flex-wrap gap-1.5">
                {candidates.map(c => (
                  <button key={c.key} type="button" aria-pressed={batchPredictors.includes(c.key)} onClick={() => toggle(c.key)} className="btn btn-sm btn-secondary !h-7 !text-[11px]">
                    {c.label}
                  </button>
                ))}
              </div>
            ) : <p className="text-[11px] text-muted">{t('bj.noPredictors')}</p>}
            <p className="text-[11px] text-muted">{t('bj.predictorsNote')}</p>
          </div>

          {result && 'error' in result && (
            <Notice id="jury.regression" signature={`${result.error}|${predictors.length}|${withScore}`}>
              {t('bj.err.' + result.error, { k: predictors.length, need: predictors.length + 2, n: withScore })}
            </Notice>
          )}

          {isRegression(result) && (
            <div className="flex flex-col lg:flex-row gap-4">
              <div className="flex-1 min-w-0 flex flex-col gap-3">
                <p className="font-mono text-xs text-orange break-words" data-testid="bj-equation">{t('bj.short')} = {equation}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                  {[
                    ['n', String(result.n)], ['R²', f(result.r2)], [t('bj.r2adj'), f(result.r2adj)],
                    ['F', result.F == null ? '—' : `${f(result.F)} (p ${formatP(result.pF!)})`], ['s', f(result.s)],
                    [t('bj.q2'), f(result.q2)], [t('bj.rmsecv'), f(result.rmseCv)],
                  ].map(([k, v]) => <span key={k}><span className="text-muted">{k}</span> <span className="text-fg tabular-nums">{v}</span></span>)}
                </div>
                <div className="overflow-x-auto">
                  <table className="text-xs border-collapse min-w-[560px]">
                    <thead>
                      <tr className="text-muted">
                        {['bj.term', 'bj.coef', 'bj.se', 't', 'p', 'bj.ci', 'β', 'VIF'].map(h => (
                          <th key={h} className="text-left font-semibold px-2 py-1 border-b border-border">{h.startsWith('bj.') ? t(h) : h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.terms.map((tm, i) => (
                        <tr key={i} className={clsx(tm.p >= 0.05 && i > 0 && 'text-muted')}>
                          <td className="px-2 py-1 text-fg">{i === 0 ? t('bj.intercept') : predictors[i - 1].label}</td>
                          <td className="px-2 py-1 tabular-nums">{f(tm.coef, 4)}</td>
                          <td className="px-2 py-1 tabular-nums">{f(tm.se)}</td>
                          <td className="px-2 py-1 tabular-nums">{f(tm.t)}</td>
                          <td className="px-2 py-1 tabular-nums">{formatP(tm.p)}</td>
                          <td className="px-2 py-1 tabular-nums whitespace-nowrap">[{f(tm.ci[0])}; {f(tm.ci[1])}]</td>
                          <td className="px-2 py-1 tabular-nums">{tm.beta == null ? '' : f(tm.beta)}</td>
                          <td className={clsx('px-2 py-1 tabular-nums', tm.vif != null && tm.vif > 5 && 'text-amber-400')}>{tm.vif == null ? '' : f(tm.vif)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {result.n < MIN_PER_PREDICTOR * result.k && <p className="text-[11px] text-amber-400">{t('bj.fewPer', { n: result.n, k: result.k, min: MIN_PER_PREDICTOR })}</p>}
                {result.terms.some(tm => tm.vif != null && tm.vif > 5) && <p className="text-[11px] text-amber-400">{t('bj.vifHigh')}</p>}
                <p className="text-[11px] text-muted">{t('bj.note')}</p>
                <div>
                  <button type="button" onClick={save} className="btn btn-sm btn-primary" data-testid="bj-save"><Save size={13} aria-hidden="true" />{t('bj.save')}</button>
                </div>
              </div>
              <FitPlot observed={result.observed} fitted={result.fitted} loo={result.loo} />
            </div>
          )}
        </div>
      )}
    </section>
  )
}
