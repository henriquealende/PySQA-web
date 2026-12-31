import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Download, FileBarChart, Loader2, Scissors } from 'lucide-react'
import { useStore } from '../../store/useStore'
import { toast } from '../../store/useToast'
import { useT, currentLocale } from '../../i18n'
import { analysisFiles } from '../../utils/fileRoles'
import { calibrationMix } from '../../utils/calibrationMix'
import { modelNeeds } from '../../utils/batchModels'
import { hasLimit } from '../../utils/batchLimits'
import { rankColumn } from '../../utils/stats'
import { loadLimits, useLimits } from '../../api/limitsApi'
import ChannelNotice from '../../components/ChannelNotice'
import Notice from '../../components/Notice'
import Chip from '../../components/ui/Chip'
import InfoTip from '../../components/ui/InfoTip'
import { useEventLog } from '../../store/useEventLog'
import type { MetricKey, Section } from '../../types'
import { ANNOYANCE_NEEDS, modelsWithDomain } from './config'
import BatchProgress from './BatchProgress'
import EmptyState from '../../components/ui/EmptyState'
const ExamplesDialog = lazy(() => import('../../components/ExamplesDialog'))
import FileColumn from './FileColumn'
import Controls from './Controls'
import ResultsTable, { type SortState } from './ResultsTable'
import { useBatchRun } from './useBatchRun'
import { useBatchTable } from './useBatchTable'
import { exportBatchXlsx } from './exportBatch'
import FitPlan from './FitPlanPanel'
import TargetsBar from './targets/TargetsBar'
import { removeSet } from './targets/applySet'
import JuryPanel from './JuryPanel'
import { useJuryRegression } from './useJuryRegression'
import { batchEstimate, buildPlan, shortenedSection } from './fitPlan'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'
import ReportModal from '../../components/ReportModal'
import { buildBatchReport } from '../../api/report'
import { useBatchFlow } from '../../store/useBatchFlow'
import { useGate } from '../../store/useGate'
import clsx from 'clsx'

const FlowPanel = lazy(() => import('./flow/FlowPanel'))

const BatchCharts = lazy(() => import('./charts/BatchCharts'))   // Plotly is only loaded when there are results to draw

/**
 * The Batch page: several files, several metrics, one table with limits and annoyance models, charts (bars, metric × metric, correlation) and the
 * Excel export. Files, calibrations and sections are the ones of Post-Processing (the same store).
 */
export default function BatchPage() {
  const t = useT()
  const locale = currentLocale()
  const { sessionId, files: allFiles, fieldType, precision, sections, calibrations, batchMetrics: selected, batchChecked, setBatchChecked, batchResult, batchAnnoyance: annoyance, batchModels: models, setBatchLimit } = useStore()
  const files = useMemo(() => analysisFiles(allFiles), [allFiles])       // a calibrator recording is not a file to analyse
  const [examplesOpen, setExamplesOpen] = useState(false)
  const run = useBatchRun()
  const view = useBatchFlow(s => s.view)
  const setView = useBatchFlow(s => s.setView)
  const table = useBatchTable()
  const [sort, setSort] = useState<SortState | null>(null)

  // File selection (null in the store: every file)
  const checked = useMemo(() => new Set(batchChecked ?? files.map(f => f.audio_id)), [batchChecked, files])
  const toggleFile = (id: string) => { const n = new Set(checked); n.has(id) ? n.delete(id) : n.add(id); setBatchChecked([...n]) }
  const allChecked = files.length > 0 && files.every(f => checked.has(f.audio_id))
  const toggleAll = () => setBatchChecked(allChecked ? [] : null)
  const selectedFiles = useMemo(() => files.filter(f => checked.has(f.audio_id)), [files, checked])
  // A file with a section selected in the Time & Frequency view is analysed on that part only
  const withSection = selectedFiles.filter(f => sections[f.audio_id])

  // Metrics to calculate: the ticked ones plus what the annoyance models and the own models need
  const metricsToCompute = (): MetricKey[] => {
    const extra: MetricKey[] = []
    annoyance.forEach(a => (ANNOYANCE_NEEDS[a] ?? []).forEach(k => { if (!selected.includes(k)) extra.push(k) }))
    models.filter(m => m.on).forEach(m => modelNeeds(m).forEach(k => { if (!selected.includes(k)) extra.push(k) }))
    return [...new Set([...selected, ...extra])]
  }
  const autoAdded = metricsToCompute().filter(k => !selected.includes(k))
  const sectionOf = (f: { audio_id: string }): Section | null => sections[f.audio_id] ?? null
  const metricList = metricsToCompute()

  // What the server would refuse as the files are (said before Compute), and the option to calculate those files on the first stretch that fits
  const limitsTable = useLimits()
  const [shorten, setShorten] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const plan = useMemo(() => buildPlan(limitsTable, selectedFiles, metricList, sectionOf, precision), [limitsTable, selectedFiles, metricList.join('|'), sections, precision])   // eslint-disable-line react-hooks/exhaustive-deps
  const est = useMemo(() => batchEstimate(limitsTable, plan, metricList, precision, shorten), [limitsTable, plan, metricList.join('|'), precision, shorten])   // eslint-disable-line react-hooks/exhaustive-deps
  const compute = async (shorten: boolean) => {
    const fresh = await loadLimits(true)                  // the memory free on the server moves: decide with its latest answer
    const p = buildPlan(fresh, selectedFiles, metricList, sectionOf, precision)
    const byId = Object.fromEntries(p.map(x => [x.file.audio_id, x]))
    const section = (f: { audio_id: string }): Section | null => {
      const x = byId[f.audio_id]
      if (shorten && x?.bad.length) { const s = shortenedSection(x); if (s !== undefined) return s }
      return sectionOf(f)
    }
    await run.run({ files: selectedFiles, metrics: metricList, sectionOf: section, keyLabel: table.keyLabel, shorten })
  }
  // back from signing in: the run goes on (#403), with the choice about long files it was asked with
  const resume = useGate(s => (s.pending?.tool === 'batch' ? s.pending : null))
  useEffect(() => {
    if (!resume || !selectedFiles.length) return
    useGate.setState({ pending: null })
    setShorten(!!resume.shorten)
    void compute(!!resume.shorten)
  }, [resume, selectedFiles.length])   // eslint-disable-line react-hooks/exhaustive-deps

  // Order of the rows: by a column (click on its name), and the rank of each file in it
  const rows = table.rows
  const order = useMemo(() => {
    if (!rows) return []
    const idx = rows.map((_, i) => i)
    if (!sort) return idx
    const dirMul = sort.dir === 'desc' ? -1 : 1
    if (sort.key === 'name') return idx.sort((a, b) => dirMul * rows[a].name.localeCompare(rows[b].name, undefined, { numeric: true }))
    const val = (i: number) => { const v = rows[i][sort.key]; return typeof v === 'number' && Number.isFinite(v) ? v : null }
    return idx.sort((a, b) => { const va = val(a), vb = val(b); if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1; return dirMul * (va - vb) })   // no value: last
  }, [rows, sort])
  const sortedRows = useMemo(() => (rows ? order.map(i => rows[i]) : []), [rows, order])
  const verdicts = table.verdictsOf(sortedRows)
  const reg = useJuryRegression(sortedRows, table.columns)
  const ranks = useMemo(() => (sort && sort.key !== 'name' ? rankColumn(sortedRows.map(r => r[sort.key]), sort.dir === 'desc') : null), [sortedRows, sort])
  const onSort = (key: string) => setSort(s => (s?.key !== key ? { key, dir: key === 'name' ? 'asc' : 'desc' } : s.dir === 'desc' && key !== 'name' ? { key, dir: 'asc' } : s.dir === 'asc' && key === 'name' ? { key, dir: 'desc' } : null))

  const skipped = batchResult?.skipped ?? []
  const failedKeys = rows ? table.keys.filter(k => rows.every(r => r[k] == null)) : []
  const unexplainedFailures = failedKeys.filter(k => !skipped.some(s => s.metric === k))
  const nPass = verdicts.filter(v => v === 'pass').length, nFail = verdicts.filter(v => v === 'fail').length, nMissing = verdicts.filter(v => v === 'missing').length
  const nUnjudged = verdicts.filter(v => v === 'unjudged').length
  // files with a value that was not compared because they have no calibration (#409): the notice says how to calibrate
  const uncalBlocked = table.limited.length || table.targets
    ? sortedRows.filter(r => Object.entries(table.judged(r).blocked).some(([k, why]) => why === 'uncal' && hasLimit(table.limits[k]))) : []
  const calibrationChanged = !!rows?.some(r => (calibrations[r.audio_id] ?? null) !== (r.calSens ?? null))
  const hasRows = !!rows && rows.length > 0 && !run.busy

  const exportContext = () => ({
    sessionId, rows: sortedRows, columns: table.columns, keys: table.keys, verdicts, limits: table.limits, limited: table.limited,
    fieldType, precision, annoyance, statOf: table.statOf, keyLabel: table.keyLabel, colHeader: table.colHeader, locale, reg,
    sort, skipped,
    judged: sortedRows.map(r => table.judged(r)),
    targets: table.targets && table.targetsState ? {
      set: table.targets, modified: table.targetsState.modified, missing: table.targetsState.missing, missingFlow: table.targetsState.missingFlow.length,
    } : null,
  })
  const doExport = async () => {
    if (!rows || !hasRows) return
    try {
      await exportBatchXlsx(exportContext())
      toast.success(t('pp.batch.xlsxExported'))
    } catch { toast.error(t('pp.batch.exportFailed')) }
  }

  if (files.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-4 overflow-y-auto">
        <h1 className="sr-only">{t('batch.title')}</h1>
        <EmptyState testId="batch-empty" title={t('batch.emptyTitle')}
          steps={[t('batch.emptyS1'), t('batch.emptyS2'), t('batch.emptyS3')]}
          actions={<>
            <Link to="/post-processing" className="btn btn-primary">{t('batch.goPostProcessing')}</Link>
            <button type="button" onClick={() => setExamplesOpen(true)} className="btn btn-secondary" data-testid="batch-open-examples">{t('ex.try')}</button>
          </>}
          note={t('batch.empty')} />
        {examplesOpen && <Suspense fallback={null}><ExamplesDialog onClose={() => setExamplesOpen(false)} /></Suspense>}
      </div>
    )
  }

  const actions = (
    <>
      {est.s >= 5 && !run.busy && (
        <span className="text-[11px] text-muted whitespace-nowrap" title={t(est.known ? 'batch.estimateTip' : 'batch.estimateTipPartial')} data-testid="batch-estimate">
          {t('batch.estimate', { s: Math.round(est.s) })}{est.known ? '' : '+'}
        </span>
      )}
      <button onClick={() => void compute(shorten)} disabled={run.busy || !selected.length || !selectedFiles.length} className="btn btn-primary">
        {run.busy ? <><Loader2 size={12} className="animate-spin" /> {t('pp.batch.computing')}</> : t('pp.batch.compute')}
      </button>
      {hasRows && (
        <button onClick={doExport} className="btn btn-secondary"><Download size={13} /> {t('pp.batch.exportXlsx')}</button>
      )}
      {hasRows && (
        <button onClick={() => setReportOpen(true)} className="btn btn-secondary" data-testid="batch-report"><FileBarChart size={13} /> {t('rep.batchButton')}</button>
      )}
    </>
  )

  return (
    <div className="flex flex-col sm:flex-row flex-1 overflow-y-auto sm:overflow-hidden">
      {reportOpen && hasRows && (
        <ReportModal
          defaultTitle={t('rep.batchTitle')}
          onClose={() => setReportOpen(false)}
          build={(opts) => buildBatchReport(exportContext(), document.querySelector('[data-report-root="batch"]'), opts)}
        />
      )}
      <FileColumn files={files} checked={checked} onToggle={toggleFile} onToggleAll={toggleAll} calibrations={calibrations} sections={sections} />

      <div className="flex flex-col sm:flex-1 sm:overflow-y-auto min-w-0">
        <div className="shrink-0 border-b border-border px-4 py-3 flex flex-col gap-3 bg-surface/40">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h1 className="sr-only">{t('batch.title')}</h1>
            <Link to="/post-processing" className="text-[11px] text-muted hover:text-teal underline">{t('batch.backToPostProcessing')}</Link>
          </div>

          <div className="flex rounded-lg border border-border bg-dark p-0.5 self-start" role="tablist" aria-label={t('flow.tabs')} data-testid="batch-tabs">
            {(['table', 'flow'] as const).map(k => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} data-testid={`batch-tab-${k}`}
                className={clsx('rounded-md px-3 py-1.5 text-xs font-semibold', view === k ? 'bg-panel text-fg' : 'text-muted hover:text-fg')}>{t('flow.tab.' + k)}</button>
            ))}
          </div>

          {selectedFiles.some(f => f.channels > 1) && <ChannelNotice batch />}

          {view === 'table' && <Controls busy={run.busy} actions={actions} />}

          <TargetsBar table={table} />

          {(() => {
            // #146: warn before running when the chosen files mix calibrated and uncalibrated ones
            const mix = calibrationMix(selectedFiles.map(f => f.audio_id), calibrations)
            return mix.mixed && !run.busy && (
              <Notice id="batch.calMix" signature={mix.uncalibrated.join(',')} testId="batch-cal-mix"
                actions={<Link to="/post-processing" className="underline text-muted hover:text-fg whitespace-nowrap">{t('batch.calMixFix')}</Link>}>
                {t('batch.calMix', { u: mix.uncalibrated.length, n: selectedFiles.length })}
              </Notice>
            )
          })()}

          {view === 'flow' && (
            <Suspense fallback={null}>
              <FlowPanel files={selectedFiles} sectionOf={sectionOf} />
            </Suspense>
          )}

          {withSection.length > 0 && (
            <p className="text-[11px] text-muted flex items-center gap-1.5">
              <Scissors size={12} className="text-teal shrink-0" aria-hidden="true" />
              <span>
                {t('pp.batch.usingSectionPre')} <span className="text-teal">{t(withSection.length > 1 ? 'pp.batch.fileMany' : 'pp.batch.fileOne', { n: withSection.length })}</span>
                {' '}{t('pp.batch.usingSectionPost')}
              </span>
            </p>
          )}
          {view === 'table' && autoAdded.length > 0 && (
            <p className="text-[11px] text-muted">{t('pp.batch.autoAdding')} <span className="text-amber-400">{autoAdded.map(table.keyLabel).join(', ')}</span></p>
          )}
        </div>

        <div className={clsx('p-4 flex flex-col gap-3 min-h-[320px] sm:min-h-0', view === 'flow' && 'hidden')}>
          {run.busy && <BatchProgress progress={run.progress} onCancel={run.cancel} />}
          {run.error && <p className="text-xs text-red-400">{run.error}</p>}

          {!run.busy && limitsTable && (
            <FitPlan plan={plan} metricKeys={metricList} labelOf={table.keyLabel} table={limitsTable} shorten={shorten} onShorten={setShorten} disabled={run.busy} />
          )}

          {!run.busy && !rows && !run.error && (
            <div className="flex flex-col items-center justify-center gap-2 text-muted py-16">
              <p className="text-sm">{t('pp.batch.hintPre')} <span className="text-teal font-semibold">{t('pp.batch.compute')}</span></p>
              <p className="text-[11px]">{t(selectedFiles.length !== 1 ? 'pp.batch.nSelectedMany' : 'pp.batch.nSelectedOne', { n: selectedFiles.length })}</p>
            </div>
          )}

          {[false, true].map(failed => {
            const list = skipped.filter(s => !!s.failed === failed)
            if (!list.length) return null
            return (
              <Notice key={String(failed)} id={failed ? 'batch.failed' : 'batch.skipped'} signature={list.map(s => `${s.audio_id}|${s.metric}|${s.reason}`).join('\n')}
                actions={<button type="button" onClick={() => useEventLog.getState().setOpen(true)} className="underline text-muted hover:text-fg whitespace-nowrap">{t('notice.seeLog')}</button>}>
                <p className="font-semibold">
                  {t(failed ? (list.length > 1 ? 'pp.batch.failedMany' : 'pp.batch.failedOne') : (list.length > 1 ? 'pp.batch.skippedMany' : 'pp.batch.skippedOne'), { n: list.length })}
                </p>
                {list.slice(0, 4).map((s, i) => (
                  <p key={i} className="text-amber-300/80">{s.name.replace(AUDIO_EXT_RE, '')} · {table.keyLabel(s.metric)}: {s.reason}</p>
                ))}
                {list.length > 4 && <p className="text-amber-300/60">{t('pp.batch.more', { n: list.length - 4 })}</p>}
              </Notice>
            )
          })}

          {rows && !run.busy && (['zwk', 'more', 'di'] as const).some(a => annoyance.includes(a) && rows.some(r => r[`annoyance_${a}`] == null)) && (
            <Notice id="batch.zwkEmpty">{t('pp.batch.zwkEmpty')}</Notice>
          )}
          {hasRows && modelsWithDomain(annoyance).length > 0 && (
            <Notice id="batch.domain" tone="info" hideable testId="batch-domain">
              <span className="font-semibold text-amber-400">{t('pp.batch.domainTitle')}</span>{' '}
              {modelsWithDomain(annoyance).map(k => t('pp.batch.domain.' + k)).join('; ')}{t('pp.batch.domainNote')}
            </Notice>
          )}
          {unexplainedFailures.length > 0 && !run.busy && (
            <Notice id="batch.noResult" signature={unexplainedFailures.join(',')}>{t('pp.batch.noResult', { list: unexplainedFailures.map(table.keyLabel).join(', ') })}</Notice>
          )}
          {calibrationChanged && !run.busy && (
            <Notice id="batch.calChanged">{t('batch.calChanged')}</Notice>
          )}

          {hasRows && uncalBlocked.length > 0 && (
            <Notice id="batch.notJudged" signature={uncalBlocked.map(r => r.audio_id).join(',')} testId="batch-not-judged">
              {t(uncalBlocked.length === 1 ? 'batch.notJudged.one' : 'batch.notJudged.many', { n: uncalBlocked.length })}
              {' '}<Link to="/post-processing" className="underline text-muted hover:text-fg">{t('batch.calMixFix')}</Link>
            </Notice>
          )}

          {hasRows && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted" data-testid="batch-summary">
              <Chip>{t(rows!.length === 1 ? 'batch.sum.filesOne' : 'batch.sum.filesMany', { n: rows!.length })}</Chip>
              {(table.limited.length > 0 || table.targets) && <>
                <Chip tone="ok" testId="sum-pass">✓ {t(nPass === 1 ? 'batch.sum.passOne' : 'batch.sum.passMany', { n: nPass })}</Chip>
                <Chip tone={nFail ? 'fail' : 'neutral'} testId="sum-fail">✗ {t(nFail === 1 ? 'batch.sum.failOne' : 'batch.sum.failMany', { n: nFail })}</Chip>
                {nUnjudged > 0 && <Chip tone="warn" testId="sum-unjudged">{t(nUnjudged === 1 ? 'tg.notJudgedOne' : 'tg.notJudgedMany', { n: nUnjudged })}</Chip>}
                {nMissing > 0 && <Chip tone="warn" testId="sum-missing">{t('batch.sum.missing', { n: nMissing })}</Chip>}
                <button onClick={() => { removeSet(); table.limited.forEach(k => setBatchLimit(k, { min: null, max: null })) }} className="underline hover:text-fg">{t('pp.batch.limitsClear')}</button>
              </>}
              {(() => { const n = rows!.filter(r => r.uncalibrated).length; return n > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <Chip tone="warn" testId="sum-uncal"><span aria-hidden="true">*</span> {t('batch.sum.uncal', { n })}</Chip>
                  <InfoTip label={t('batch.sum.uncal', { n })} testId="uncal-help">{t('pp.batch.uncalibratedLegend')}</InfoTip>
                  <Link to="/post-processing" className="underline hover:text-fg">{t('notice.calibrate')}</Link>
                </span>) })()}
              <span className="ml-auto inline-flex items-center gap-1.5">
                {t(table.limited.length > 0 ? 'batch.sortShort' : 'batch.limitsShort')}
                <InfoTip label={t('batch.title')} align="right" testId="batch-help">{table.limited.length > 0 ? '' : t('pp.batch.limitsHint') + ' '}{t('batch.sortHint')}</InfoTip>
              </span>
            </div>
          )}

          {hasRows && (
            <ResultsTable rows={sortedRows} columns={table.columns} failedKeys={failedKeys} verdicts={verdicts}
              sort={sort} onSort={onSort} ranks={ranks} statOf={table.statOf}
              judged={table.judged} targets={table.targets} flowVerdict={table.flowVerdict} inDbfs={table.inDbfs} />
          )}

          <div className="contents" data-report-root="batch">
          {hasRows && table.columns.length > 0 && (
            <Suspense fallback={<p className="text-xs text-teal animate-pulse text-center py-6">{t('pp.page.loadingCharts')}</p>}>
              <BatchCharts rows={sortedRows} columns={table.columns} judged={table.judged} />
            </Suspense>
          )}

          {hasRows && <JuryPanel reg={reg} statOf={table.statOf} />}
          </div>
        </div>
      </div>
    </div>
  )
}
