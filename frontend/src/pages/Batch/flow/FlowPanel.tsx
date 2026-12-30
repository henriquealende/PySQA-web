import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, Loader2, Play, RotateCcw, Save, Square } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../../i18n'
import { useStore } from '../../../store/useStore'
import { useBatchFlow } from '../../../store/useBatchFlow'
import { toast } from '../../../store/useToast'
import { useLimits } from '../../../api/limitsApi'
import { messageOf } from '../../../api/errors'
import { estimateSeconds } from '../../../utils/fits'
import { defaultFlow, flowJobs, flowWarnings, jobSeconds, parseFlow, runSignature, serializeFlow, validateFlow } from '../../../utils/batchFlow'
import InfoTip from '../../../components/ui/InfoTip'
import type { AudioFile, Section } from '../../../types'
import FlowEditor from './FlowEditor'
import FlowCanvas from './FlowCanvas'
import FlowProgress from './FlowProgress'
import { useFlowRun } from './useFlowRun'
import { blockName, metricName } from './labels'
import Notice from '../../../components/Notice'
import AccountItemsButton, { useSignedIn } from '../../../components/account/AccountItemsButton'
import ItemsDialog from '../../../components/account/ItemsDialog'
import { fittedSection, flowMisfits } from './flowFit'
import { useGate } from '../../../store/useGate'

const FlowResults = lazy(() => import('./FlowResults'))     // Plotly only when there is something to draw

/** The Flow part of the Batch page (#174): the chain editor, Run, the progress and the overlaid results. */
export default function FlowPanel({ files, sectionOf }: { files: AudioFile[]; sectionOf: (f: AudioFile) => Section | null }) {
  const t = useT()
  const { flow, setFlow, result, toTable, setToTable } = useBatchFlow()
  const calibrations = useStore(s => s.calibrations)
  const precision = useStore(s => s.precision)
  const runner = useFlowRun()
  const signedIn = useSignedIn()
  const [inAccount, setInAccount] = useState(false)     // the flows saved in the account (#384)
  const limits = useLimits()
  const [tab, setTab] = useState<'editor' | 'results' | 'progress'>('editor')
  const [layout, setLayoutState] = useState<'canvas' | 'list'>(() => (localStorage.getItem('pysqa.batchFlowLayout') === 'list' ? 'list' : 'canvas'))
  // The canvas needs a wide screen (Tailwind lg): below it only the list is in the page, so no control appears twice
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const canvas = wide && layout === 'canvas'
  const setLayout = (l: 'canvas' | 'list') => { setLayoutState(l); try { localStorage.setItem('pysqa.batchFlowLayout', l) } catch { /* private mode */ } }
  const fileInput = useRef<HTMLInputElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  const jobs = useMemo(() => flowJobs(flow), [flow])
  const errors = validateFlow(flow)
  const warnings = flowWarnings(flow)
  const calibrated = files.filter(f => calibrations[f.audio_id]).length
  const channels = Math.max(1, ...files.map(f => f.channels))
  const estimate = useMemo(() => {
    let s = 0
    for (const f of files) {
      const sec = sectionOf(f)
      const d = sec ? sec[1] - sec[0] : f.duration_s
      for (const j of jobs) s += jobSeconds(j, d, f.sample_rate, (m, dd, fs) => estimateSeconds(limits ?? null, m, dd, fs, precision)?.s ?? null).s
    }
    return s
  }, [files, jobs, limits, precision, sectionOf])
  const stale = !!result && runSignature(result.flow) !== runSignature(flow)     // batch blocks and groups need no new run
  // long files (#183): metric cells this server would refuse, and the option to compute them on the first stretch that fits
  const [shorten, setShorten] = useState(true)
  const misfits = useMemo(() => flowMisfits(limits, files, jobs, id => { const f = files.find(x => x.audio_id === id); return f ? sectionOf(f) : null }, precision),
    [limits, files, jobs, sectionOf, precision])

  const run = async () => {
    setTab(window.matchMedia?.('(max-width: 1023px)').matches ? 'progress' : tab)
    try {
      const sectionFor = shorten && misfits.length ? (f: AudioFile, jobId: string) => {
        const cell = misfits.find(m => m.audio_id === f.audio_id && m.jobId === jobId)
        return cell ? fittedSection(cell, f, sectionOf(f)) : 'file' as const
      } : undefined
      if (await runner.run(files, sectionOf, sectionFor, t('flow.fit.none')) === false) return
      if (window.matchMedia?.('(max-width: 1023px)').matches) setTab('results')
      else setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: document.documentElement.dataset.motion === 'reduce' ? 'auto' : 'smooth', block: 'start' }), 150)
    } catch (e) { toast.error(messageOf(e)) }
  }
  // back from signing in: the run goes on (#383), once the limits that shorten long files are known
  const resume = useGate((s) => s.pending?.tool === 'flow')
  useEffect(() => {
    if (!resume || !limits || !files.length) return
    useGate.setState({ pending: null })
    void run()
  }, [resume, limits, files.length])   // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    const blob = new Blob([serializeFlow(flow)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'fluxo.pysqa-fluxo'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const open = async (file: File) => {
    try {
      setFlow(parseFlow(await file.text()))
      toast.success(t('flow.opened'))
    } catch (e) {
      const k = messageOf(e)
      toast.error(k.startsWith('flow.err.') ? t(k) : k)
    }
  }

  const runJobs = (result?.jobs ?? jobs.map(j => ({ id: j.id, label: blockName(t, j.analysis) })))
  const runFiles = runner.busy || !result ? files.map(f => ({ audio_id: f.audio_id, name: f.name.replace(/\.[^.]+$/, '') })) : result.files
  const progress = <FlowProgress progress={runner.progress} result={runner.busy ? null : result} busy={runner.busy} jobs={runJobs} files={runFiles} />
  const results = result ? (
    <Suspense fallback={<p className="text-xs text-teal animate-pulse text-center py-6">{t('pp.page.loadingCharts')}</p>}>
      <FlowResults result={result} stale={stale} />
    </Suspense>
  ) : <p className="text-xs text-muted text-center py-10 px-4">{t('flow.noResults')}</p>

  return (
    <div className="flex flex-col gap-3" data-testid="flow-panel">
      <div className="flex flex-wrap items-center gap-2">
        <InfoTip label={t('flow.tab.flow')} testId="flow-help">{t('flow.help')}</InfoTip>
        <button type="button" className="btn btn-secondary" onClick={save} title={t('flow.saveTip')} data-testid="flow-save"><Save size={13} /> <span className="hidden sm:inline">{t('flow.save')}</span></button>
        <button type="button" className="btn btn-secondary" onClick={() => fileInput.current?.click()} title={t('flow.openTip')} aria-label={t('flow.open')} data-testid="flow-open"><FolderOpen size={13} /> <span className="hidden sm:inline">{t('flow.open')}</span></button>
        <input ref={fileInput} type="file" accept=".pysqa-fluxo,.json,application/json" className="hidden" data-testid="flow-open-input"
          onChange={e => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = '' }} />
        <AccountItemsButton label={t('acc.items.button')} title={t('acc.items.flowsTip')} onClick={() => setInAccount(true)} testId="flow-account" />
        {signedIn && inAccount && <ItemsDialog kind="batch_flow" onClose={() => setInAccount(false)} />}
        <button type="button" className="btn btn-secondary" title={t('flow.resetTip')} aria-label={t('flow.reset')}
          onClick={() => { if (window.confirm(t('flow.resetConfirm'))) setFlow(defaultFlow()) }}><RotateCcw size={13} /></button>
        <label className="flex items-center gap-1.5 text-[11px] text-muted" title={t('flow.toTableTip')}>
          <input type="checkbox" checked={toTable} onChange={e => setToTable(e.target.checked)} className="accent-teal" data-testid="flow-to-table" />
          {t('flow.toTable')}
        </label>
        <span className="flex-1" />
        {!runner.busy && estimate >= 1 && files.length > 0 && (
          <span className="text-[11px] text-muted" title={t('flow.estimateTip', { files: files.length, jobs: jobs.length })} data-testid="flow-estimate">
            {t('flow.estimate', { s: Math.round(estimate) })}
          </span>
        )}
        {runner.busy ? (
          <button type="button" className="btn btn-secondary" onClick={runner.cancel} data-testid="flow-cancel"><Square size={12} /> {t('flow.cancel')}</button>
        ) : null}
        <button type="button" className="btn btn-primary" onClick={run} disabled={runner.busy || errors.length > 0 || files.length === 0} data-testid="flow-run">
          {runner.busy ? <><Loader2 size={12} className="animate-spin" /> {t('flow.running')}</> : <><Play size={12} /> {t('flow.run')}</>}
        </button>
      </div>
      {files.length === 0 && <p className="text-[11px] text-amber-400">{t('flow.noFiles')}</p>}
      {misfits.length > 0 && (
        <Notice id="flow-fit" signature={misfits.map(m => `${m.audio_id}:${m.jobId}`).join()} tone="warn" testId="flow-fit">
          <p>{t(misfits.length === 1 ? 'flow.fit.oneCell' : 'flow.fit.cells', { n: misfits.length, example: `${metricName(misfits[0].metric)} · ${files.find(f => f.audio_id === misfits[0].audio_id)?.name ?? ''}`, s: Math.round(misfits[0].workS), fits: Math.floor((misfits[0].fitsS ?? 0) * 0.95) })}</p>
          <label className="mt-1 flex items-center gap-1.5">
            <input type="checkbox" checked={shorten} onChange={e => setShorten(e.target.checked)} className="accent-teal" data-testid="flow-fit-shorten" />
            {t('flow.fit.shorten')}
          </label>
        </Notice>
      )}
      {errors.map(e => <p key={e.key} className="text-[11px] text-amber-400" data-testid="flow-error">{t(e.key, e.vars)}</p>)}
      {warnings.length > 0 && (
        <Notice id="flow-weighting" signature={warnings.map(w => `${w.key}:${w.jobId}:${w.vars.curve ?? w.vars.window}`).join()} tone="warn" testId="flow-warning">
          <ul className="flex flex-col gap-1">
            {warnings.map(w => <li key={`${w.key}:${w.jobId}`}>{t(w.key, { ...w.vars, metric: w.vars.metric ? metricName(String(w.vars.metric)) : '', window: w.vars.window ? t('flow.o.' + w.vars.window) : '' })}</li>)}
          </ul>
        </Notice>
      )}

      <div className="flex lg:hidden rounded-lg border border-border bg-dark p-0.5" role="tablist" aria-label={t('flow.tab.flow')}>
        {(['editor', 'results', 'progress'] as const).map(k => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`flow-view-${k}`}
            className={clsx('flex-1 rounded-md py-1.5 text-xs font-semibold', tab === k ? 'bg-panel text-fg' : 'text-muted')}>{t('flow.view.' + k)}</button>
        ))}
      </div>

      <div className="hidden lg:flex items-center gap-2 text-[11px] text-muted">
        <span>{t('flow.layoutTip')}:</span>
        <div className="flex rounded-lg border border-border bg-dark p-0.5" role="tablist" aria-label={t('flow.layoutTip')}>
          {(['canvas', 'list'] as const).map(k => (
            <button key={k} type="button" role="tab" aria-selected={layout === k} onClick={() => setLayout(k)} data-testid={`flow-layout-${k}`}
              className={clsx('rounded-md px-3 py-1 text-xs font-semibold', layout === k ? 'bg-panel text-fg' : 'text-muted')}>
              {t(k === 'canvas' ? 'flow.layoutCanvas' : 'flow.layoutList')}
            </button>
          ))}
        </div>
      </div>

      {canvas && <FlowCanvas files={files} calibrated={calibrated} channels={channels} />}
      <div className={clsx('grid gap-4 items-start', !canvas && 'lg:grid-cols-[minmax(300px,360px)_1fr]')}>
        {!canvas && (
          <div className={clsx(tab !== 'editor' && 'hidden lg:block')}>
            <FlowEditor files={files} calibrated={calibrated} channels={channels} />
          </div>
        )}
        <div className="flex flex-col gap-4 min-w-0">
          <div ref={resultsRef} className={clsx('scroll-mt-4', tab !== 'results' && 'hidden lg:block')}>{results}</div>
          <div className={clsx(tab !== 'progress' && 'hidden lg:block', !runner.busy && !result && 'lg:hidden')}>{progress}</div>
        </div>
      </div>
    </div>
  )
}
