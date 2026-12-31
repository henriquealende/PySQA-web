import React, { useState, useCallback, useEffect, useMemo, useRef, lazy, Suspense } from 'react'
import { Link } from 'react-router'
import { Download, GraduationCap, Keyboard, Music, BarChart3, Waves, LayoutGrid, BarChart2, TrendingUp, Gauge, Eye, Calculator, SlidersHorizontal, X } from 'lucide-react'
import clsx from 'clsx'
import { useStore } from '../../store/useStore'
import { toast } from '../../store/useToast'
import { uploadFiles, deleteAudio } from '../../api/audioApi'
import { applyCalibration } from '../../utils/applyCalibration'
import { analysisFiles } from '../../utils/fileRoles'
import { restoreSession } from '../../api/http'
import { AudioFile, ViewMode } from '../../types'
import FileDropzone from '../../components/FileDropzone'
import ImportCallout from '../../components/ImportCallout'
import ChannelSection from '../../components/ChannelSection'
import { ChipRow, MetricCatalog, MetricPicker } from '../../components/MetricPicker'
import { currentTab } from '../../utils/ppTabs'
import { PROC_TOOLS, type ProcTool } from '../../utils/processPreview'
import { groupOf, metricsOf, parseRecent, pushRecent, type CatalogFilter } from '../../utils/metricCatalog'
import BugReportButton from '../../components/BugReportButton'
import ConfigMenu from '../../components/ConfigMenu'
import ProjectMenu from '../../components/ProjectMenu'
const ExamplesDialog = lazy(() => import('../../components/ExamplesDialog'))
import SideSection, { openSection } from '../../components/SideSection'
import FileSwitcher from '../../components/FileSwitcher'
import AudioList from '../../components/AudioList'
import CompareSelect from '../../components/CompareSelect'
import { useCompare } from '../../hooks/useCompare'
import CalibrationSection from '../../components/CalibrationSection'
import AudioPlayer from '../../components/AudioPlayer'
import SiteFooter from '../../components/SiteFooter'
import ExportModal from '../../components/ExportModal'
import { useT } from '../../i18n'
import { channelName, normalizeSel } from '../../utils/channels'
import { getStreamUrl } from '../../api/audioApi'
import ShortcutsHelp from '../../components/ShortcutsHelp'
import UndoBar from '../../components/UndoBar'
import { useShortcuts } from '../../hooks/useShortcuts'
import { filesDetail, useBusyWhile } from '../../store/useBusy'
import { useLang } from '../../i18n'
import { messageOf } from '../../api/errors'

// Plotly is the heaviest part of the app: load it only when a chart is first needed
const PlotPanel = lazy(() => import('../../components/PlotPanel'))
const ProcessPanel = lazy(() => import('../../components/ProcessPanel'))

const ChartFallback = () => {
  const t = useT()
  return <div className="flex h-full items-center justify-center text-xs text-teal animate-pulse">{t('pp.page.loadingCharts')}</div>
}

const RECENT_KEY = 'pysqa.recentMetrics'
const readRecent = () => { try { return parseRecent(localStorage.getItem(RECENT_KEY)) } catch { return [] } }

const VIEW_MODES: { key: ViewMode; labelKey: string; Icon: React.ElementType }[] = [
  { key: 'normal',      labelKey: 'pp.page.viewNormal',      Icon: Waves },
  { key: 'spectrogram', labelKey: 'pp.page.viewSpectrogram', Icon: LayoutGrid },
  { key: 'octave',      labelKey: 'pp.page.viewOctave',      Icon: BarChart2 },
  { key: 'envelope',    labelKey: 'pp.page.viewEnvelope',    Icon: TrendingUp },
  { key: 'orders',      labelKey: 'pp.page.viewOrders',      Icon: Gauge },
]

export default function PostProcessingPage() {
  const t = useT()
  const {
    sessionId, files: allFiles, selectedId,
    viewMode, metricKey, metricsOpen, processOpen, calibrations, fsVoltages, compareIds, channelSel,
    addFiles, removeFile, selectFile,
    setViewMode, setMetricKey, openViews, openMetrics, openProcess,
  } = useStore()

  const files = useMemo(() => analysisFiles(allFiles), [allFiles])        // recordings of a calibrator are not analysis files
  const [uploading,    setUploading]    = useState(false)
  const [examplesOpen, setExamplesOpen] = useState(false)
  const [upDetail,     setUpDetail]     = useState('')
  const lang = useLang((s) => s.lang)
  const [tool,         setTool]         = useState<ProcTool>('filter')
  const [showExport,   setShowExport]   = useState(false)
  const [uploadError,  setUploadError]  = useState('')
  const [sidebarOpen,  setSidebarOpen]  = useState(false)
  const [showHelp,     setShowHelp]     = useState(false)
  useShortcuts(() => setShowHelp((v) => !v))
  useBusyWhile(uploading, t('busy.upload'), { detail: upDetail })

  // The Metrics tab (#336): on screen while a metric is, or while one is being chosen
  const tab = currentTab({ viewMode, metricKey, metricsOpen, processOpen })
  const metricsTab = tab === 'metrics'
  const [recent, setRecent] = useState(readRecent)
  const [metricFilter, setMetricFilter] = useState<CatalogFilter>(() => groupOf(metricKey) ?? 'all')
  useEffect(() => {
    if (metricKey === 'none') return      // choosing: the catalogue of the group on screen, never the result of another group's metric
    setRecent((r) => {
      const next = pushRecent(r, metricKey)
      if (next !== r) try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)) } catch { /* storage blocked */ }
      return next
    })
    // the group on screen stays when it holds the metric (Recent, say); a metric opened from elsewhere brings its own
    setMetricFilter((f) => (f !== 'all' && (metricsOf(f, readRecent()) as string[]).includes(metricKey) ? f : groupOf(metricKey) ?? 'all'))
  }, [metricKey])
  const column = useRef<HTMLDivElement>(null)
  const toTop = () => column.current?.scrollTo({ top: 0 })            // a phone scrolls the column: a tab shows its choices

  const selectedFile = files.find((f) => f.audio_id === selectedId) ?? null
  // The files heard with A/B and the keys 1-8: the selected file first, then the ones compared with it
  const cmpSet       = useCompare()
  const listenFiles  = useMemo(() => (selectedFile ? [selectedFile, ...compareIds.map(id => files.find(f => f.audio_id === id)).filter((f): f is AudioFile => !!f && f.audio_id !== selectedFile.audio_id)] : []), [selectedFile, compareIds, files])
  const streamUrl    = selectedFile ? getStreamUrl(sessionId, selectedFile.audio_id) : null      // a file with more than two channels is played as the channels shown (channelSel)

  const handleFiles = useCallback(async (rawFiles: File[], opts?: { role?: 'calibrator' }): Promise<AudioFile[]> => {
    setUpDetail(filesDetail(rawFiles, lang === 'pt' ? 'pt-BR' : 'en-US', (n) => t('busy.more', { n })))
    setUploading(true); setUploadError('')
    try {
      const uploaded = await uploadFiles(sessionId, rawFiles, opts?.role)
      addFiles(uploaded)
      toast.success(opts?.role === 'calibrator' ? t('pp.cal.uploadedCal') : t(uploaded.length > 1 ? 'pp.page.uploadedMany' : 'pp.page.uploadedOne', { n: uploaded.length }))
      // "Apply to files added later" is on: the new files get the same calibration (a calibrator recording is not one of them)
      const later = useStore.getState().calibrateNew
      if (later && !opts?.role) await applyCalibration(sessionId, uploaded.map(u => u.audio_id), later.sensitivityMvPa, later.fsVoltage, later.sensor ?? null)
      return uploaded
    } catch (e: any) {
      setUploadError(messageOf(e))
      toast.error(t('pp.page.uploadFailed', { msg: messageOf(e) }))
      return []
    } finally {
      setUploading(false)
    }
  }, [sessionId, addFiles, t, lang])

  const handleRemove = useCallback(async (id: string) => {
    const f = files.find((x) => x.audio_id === id)
    if (!window.confirm(t('pp.list.removeConfirm', { name: f?.name ?? '' }))) return
    await deleteAudio(sessionId, id)
    removeFile(id)
  }, [sessionId, removeFile, files, t])

  useEffect(() => {
    if (!sidebarOpen) return
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') setSidebarOpen(false) }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [sidebarOpen])

  return (
    <div className="flex flex-1 overflow-hidden relative">

      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-20 sm:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {files.length > 0 && (
      <aside className={clsx(
        'flex flex-col gap-3 p-4 border-r border-border overflow-y-auto shrink-0 transition-transform',
        'sm:relative sm:translate-x-0 sm:w-64 lg:w-80',
        'fixed top-0 left-0 h-full w-72 z-30 bg-surface sm:bg-transparent',
        sidebarOpen ? 'translate-x-0' : '-translate-x-full sm:translate-x-0'
      )}>
        {/* The page title is in the header (and the phone top bar): the panel starts with the files (issue #84) */}
        <h1 className="sr-only">{t('pp.page.title')}</h1>
        <button type="button" className="icon-btn icon-btn-ghost sticky top-0 z-10 -mb-3 self-end bg-surface sm:hidden" aria-label={t('fs.closePanel')} title={t('fs.closePanel')}
          onClick={() => setSidebarOpen(false)}><X size={18} aria-hidden="true" /></button>

        <SideSection id="files" title={t('pp.page.sectFiles')}>
          <FileDropzone onFiles={handleFiles} disabled={uploading} highlight={false} />
          {uploading    && <p className="text-[11px] text-teal text-center animate-pulse">{t('pp.page.uploading')}</p>}
          {uploadError  && <p className="text-[11px] text-red-400 text-center">{uploadError}</p>}
          <AudioList
            files={files}
            selectedId={selectedId}
            onSelect={(id) => { selectFile(id); setSidebarOpen(false) }}
            onRemove={handleRemove}
            onEdit={(id) => { selectFile(id); openProcess(); setSidebarOpen(false); toTop() }}
          />
        </SideSection>

        {selectedId && files.length > 1 && (
          <SideSection id="compare" title={t('pp.page.sectCompare')}>
            <CompareSelect />
          </SideSection>
        )}

        {cmpSet.list.some(c => (files.find(f => f.audio_id === c.id)?.channels ?? 1) > 1) && (
          <SideSection id="channels" title={t('pp.ch.title')}
            summary={selectedFile && selectedFile.channels > 1 ? t('pp.ch.summary', { ch: channelName(normalizeSel(channelSel[selectedFile.audio_id], selectedFile.channels).metric, selectedFile.channels) }) : undefined}>
            <ChannelSection />
          </SideSection>
        )}

        {selectedId && (
          <SideSection
            id="calibration" title={t('pp.page.micCal')} defaultOpen={false}
            summary={calibrations[selectedId] != null ? `${Number(calibrations[selectedId]!.toPrecision(4))} mV/Pa ✓` : undefined}
          >
            <CalibrationSection onUpload={handleFiles} />
          </SideSection>
        )}

        <SideSection id="setup" title={t('pp.cfg.title')} defaultOpen={false}>
          <ConfigMenu />
        </SideSection>

        <div className="mt-auto pt-2"><BugReportButton /></div>
      </aside>
      )}

      {/* a phone scrolls the whole column (toolbar, chart, result) with the player kept at the bottom; from sm up the chart fills what is left */}
      <div ref={column} className="flex flex-col flex-1 min-w-0 overflow-y-auto sm:overflow-hidden">
        {files.length > 0 && (
        <>
        {/* A phone: the actions scroll away and the tabs stay on top; from sm up both share one row (`contents` drops the box on a phone) */}
        <div className="contents sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:px-3 sm:pt-2 sm:shrink-0">
          <div role="group" aria-label={t('pp.tab.main')} data-testid="main-tabs"
            className="main-tabs sticky top-0 z-10 shrink-0 bg-dark px-2 pt-1 sm:static sm:bg-transparent sm:p-0">
            <button type="button" disabled={!selectedId} aria-pressed={tab === 'views'} data-testid="tab-views" onClick={() => { openViews(); toTop() }}>
              <Eye size={15} aria-hidden="true" />{t('pp.tab.views')}
            </button>
            <button type="button" disabled={!selectedId} aria-pressed={metricsTab} data-testid="tab-metrics" onClick={() => { openMetrics(); toTop() }}>
              <Calculator size={15} aria-hidden="true" />{t('pp.tab.metrics')}
            </button>
            <button type="button" disabled={!selectedId} aria-pressed={tab === 'process'} title={t('pp.tab.processTip')} data-testid="tab-process" onClick={() => { openProcess(); toTop() }}>
              <SlidersHorizontal size={15} aria-hidden="true" />{t('pp.tab.process')}
            </button>
          </div>

          <div className="-order-1 flex shrink-0 items-center gap-2 px-3 py-2 sm:order-none sm:flex-1 sm:flex-wrap sm:p-0">
            {/* the first of the row on a phone, the actions beside it as icons; the side panel (calibration, set-up) opens from its sheet */}
            <div className="min-w-0 flex-1 sm:hidden"><FileSwitcher files={files} onFiles={handleFiles} onPanel={() => { setSidebarOpen(true); openSection('calibration') }} /></div>

            <span className="hidden sm:block w-px h-5 bg-border mx-1" aria-hidden="true" />

            <Link to="/batch" className="btn btn-secondary btn-sm" title={t('pp.page.batchTip')} aria-label={t('pp.page.batch')}>
              <BarChart3 size={13} aria-hidden="true" />
              <span className="hidden sm:inline">{t('pp.page.batch')}</span>
            </Link>

            <div className="hidden flex-1 sm:block" />

            <UndoBar sessionId={sessionId} />

            <button onClick={() => setShowHelp(true)} className="btn btn-secondary btn-sm hidden sm:inline-flex" aria-label={t('sc.button')} title={t('sc.button')} data-testid="shortcuts-button">
              <Keyboard size={13} aria-hidden="true" />
            </button>

            {selectedId && (
              <button
                onClick={() => setShowExport(true)}
                className="btn btn-secondary btn-sm" title={t('pp.page.export')} aria-label={t('pp.page.export')} data-testid="open-export"
              >
                <Download size={13} aria-hidden="true" />
                <span className="hidden sm:inline">{t('pp.page.export')}</span>
              </button>
            )}
          </div>
        </div>

        {selectedId && (
          <div className="shrink-0 border-b border-border px-3 py-2">
            {metricsTab ? <MetricPicker filter={metricFilter} onFilter={setMetricFilter} recent={recent} /> : tab === 'process' ? (
              <ChipRow label={t('pr.tools')} active={tool}>
                {PROC_TOOLS.map((k) => (
                  <button key={k} type="button" className="chip-btn" aria-pressed={tool === k} data-testid={`tool-${k}`} onClick={() => setTool(k)}>{t(`pr.tool.${k}`)}</button>
                ))}
              </ChipRow>
            ) : (
              <ChipRow label={t('pp.tab.viewRow')} active={viewMode}>
                {VIEW_MODES.map(({ key, labelKey, Icon }) => (
                  <button key={key} type="button" className="chip-btn" aria-pressed={viewMode === key} data-testid={`view-${key}`}
                    onClick={() => { setViewMode(key); setMetricKey('none') }}>
                    <Icon size={13} aria-hidden="true" />{t(labelKey)}
                  </button>
                ))}
              </ChipRow>
            )}
          </div>
        )}
        </>
        )}

        <div className="flex flex-col flex-1 sm:overflow-hidden">
          <div className="flex flex-col flex-1 sm:overflow-hidden p-2 gap-1">
            <div className={files.length === 0 ? 'flex-1 overflow-hidden' : 'sm:flex-1 sm:overflow-hidden'}>
              {files.length === 0
                ? <ImportCallout onFiles={handleFiles} disabled={uploading} title={t('pp.empty.title')}
                    steps={[t('pp.empty.s1'), t('pp.empty.s2'), t('pp.empty.s3')]}
                    secondary={<><ProjectMenu variant="empty" />
                      <button type="button" onClick={() => setExamplesOpen(true)} className="btn btn-secondary" data-testid="open-examples">
                        <Music size={14} aria-hidden="true" /> {t('ex.try')}
                      </button>
                      <Link to="/docs/trilhas" className="btn btn-secondary" data-testid="open-trails">
                        <GraduationCap size={14} aria-hidden="true" /> {t('trail.try')}
                      </Link></>} />
                : tab === 'process' && selectedFile ? <Suspense fallback={<ChartFallback />}><ProcessPanel tool={tool} file={selectedFile} others={files.filter((f) => f.audio_id !== selectedId)} /></Suspense>
                : metricsTab && metricKey === 'none' && selectedId ? <MetricCatalog filter={metricFilter} recent={recent} />
                : <Suspense fallback={<ChartFallback />}><PlotPanel /></Suspense>}
            </div>
            {selectedFile && (
              <div className="sticky bottom-0 z-10 -mx-2 px-2 pb-0.5 bg-dark sm:static sm:mx-0 sm:px-0 sm:pb-0 sm:bg-transparent">
              <AudioPlayer src={streamUrl} fileName={selectedFile.name} refColor={cmpSet.ref?.color}
                alts={listenFiles.slice(1).map(f => ({ src: getStreamUrl(sessionId, f.audio_id), name: f.name, letter: cmpSet.byId[f.audio_id]?.letter ?? '?', color: cmpSet.byId[f.audio_id]?.color ?? '' }))}
                onError={() => { void restoreSession(sessionId) }} />
              </div>
            )}
          </div>
        </div>
        <SiteFooter className="flex sm:hidden" />
      </div>

      {examplesOpen && <Suspense fallback={null}><ExamplesDialog onClose={() => setExamplesOpen(false)} /></Suspense>}

      {showHelp && <ShortcutsHelp onClose={() => setShowHelp(false)} />}

      {showExport && selectedFile && (
        <ExportModal
          sessionId={sessionId}
          audioId={selectedFile.audio_id}
          audioName={selectedFile.name}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
