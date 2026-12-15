import React, { useState, useCallback, useMemo, lazy, Suspense } from 'react'
import { Link } from 'react-router'
import { Download, GraduationCap, Keyboard, Music, PanelLeftOpen, PanelLeftClose, BarChart3, Waves, LayoutGrid, BarChart2, TrendingUp, Gauge } from 'lucide-react'
import clsx from 'clsx'
import { useStore } from '../../store/useStore'
import { toast } from '../../store/useToast'
import { uploadFiles, deleteAudio } from '../../api/audioApi'
import { applyCalibration } from '../../utils/applyCalibration'
import { analysisFiles } from '../../utils/fileRoles'
import { restoreSession } from '../../api/http'
import { AudioFile, ViewMode, MetricKey, FieldType } from '../../types'
import FileDropzone from '../../components/FileDropzone'
import ImportCallout from '../../components/ImportCallout'
import ChannelNotice from '../../components/ChannelNotice'
import ChannelSection from '../../components/ChannelSection'
import FitHint from '../../components/FitHint'
import TonalityPrecisionSelect from '../../components/TonalityPrecision'
import BinauralToggle from '../../components/BinauralToggle'
import { BINAURAL_METRICS } from '../../utils/channelState'
import BugReportButton from '../../components/BugReportButton'
import ConfigMenu from '../../components/ConfigMenu'
import ProjectMenu from '../../components/ProjectMenu'
const ExamplesDialog = lazy(() => import('../../components/ExamplesDialog'))
import SideSection from '../../components/SideSection'
import InfoTip from '../../components/ui/InfoTip'
import AudioList from '../../components/AudioList'
import CompareSelect from '../../components/CompareSelect'
import { useCompare } from '../../hooks/useCompare'
import CalibrationSection from '../../components/CalibrationSection'
import MetricSelector, { fieldTypeMetricList } from '../../components/MetricSelector'
import AudioPlayer from '../../components/AudioPlayer'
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
const ProcessingModal = lazy(() => import('../../components/ProcessingModal'))

const ChartFallback = () => {
  const t = useT()
  return <div className="flex h-full items-center justify-center text-xs text-teal animate-pulse">{t('pp.page.loadingCharts')}</div>
}

// shortKey: the name between sm and lg (tablet), where the full one would wrap
const VIEW_MODES: { key: ViewMode; labelKey: string; shortKey?: string; Icon: React.ElementType }[] = [
  { key: 'normal',      labelKey: 'pp.page.viewNormal',      shortKey: 'pp.page.viewNormalShort', Icon: Waves },
  { key: 'spectrogram', labelKey: 'pp.page.viewSpectrogram', Icon: LayoutGrid },
  { key: 'octave',      labelKey: 'pp.page.viewOctave',      shortKey: 'pp.page.viewOctaveShort', Icon: BarChart2 },
  { key: 'envelope',    labelKey: 'pp.page.viewEnvelope',    Icon: TrendingUp },
  { key: 'orders',      labelKey: 'pp.page.viewOrders',      Icon: Gauge },
]

export default function PostProcessingPage() {
  const t = useT()
  const {
    sessionId, files: allFiles, selectedId,
    viewMode, metricKey, fieldType, calibrations, fsVoltages, compareIds, channelSel,
    addFiles, removeFile, selectFile,
    setViewMode, setMetricKey, setFieldType, setCalibration,
  } = useStore()

  const files = useMemo(() => analysisFiles(allFiles), [allFiles])        // recordings of a calibrator are not analysis files
  const [uploading,    setUploading]    = useState(false)
  const [examplesOpen, setExamplesOpen] = useState(false)
  const [upDetail,     setUpDetail]     = useState('')
  const lang = useLang((s) => s.lang)
  const [editId,       setEditId]       = useState<string | null>(null)
  const [showExport,   setShowExport]   = useState(false)
  const [uploadError,  setUploadError]  = useState('')
  const [sidebarOpen,  setSidebarOpen]  = useState(false)
  const [showHelp,     setShowHelp]     = useState(false)
  useShortcuts(() => setShowHelp((v) => !v), () => setSidebarOpen(true))
  useBusyWhile(uploading, t('busy.upload'), { detail: upDetail })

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
      if (later && !opts?.role) await applyCalibration(sessionId, uploaded.map(u => u.audio_id), later.sensitivityMvPa, later.fsVoltage)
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
    await deleteAudio(sessionId, id)
    removeFile(id)
  }, [sessionId, removeFile])

  const handleProcessed = useCallback((newFile: AudioFile) => {
    addFiles([newFile])
    selectFile(newFile.audio_id)
    // The server copies the calibration of the file it was made from into the new one
    const inherited = editId ? calibrations[editId] : null
    if (inherited != null) setCalibration(newFile.audio_id, inherited, editId ? fsVoltages[editId] ?? 1 : 1)
  }, [addFiles, selectFile, editId, calibrations, fsVoltages, setCalibration])

  const editFile   = editId ? files.find((f) => f.audio_id === editId) : null
  const otherFiles = editFile ? files.filter((f) => f.audio_id !== editId) : []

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

        <SideSection id="files" title={t('pp.page.sectFiles')}>
          <FileDropzone onFiles={handleFiles} disabled={uploading} highlight={false} />
          {uploading    && <p className="text-[11px] text-teal text-center animate-pulse">{t('pp.page.uploading')}</p>}
          {uploadError  && <p className="text-[11px] text-red-400 text-center">{uploadError}</p>}
          <AudioList
            files={files}
            selectedId={selectedId}
            onSelect={(id) => { selectFile(id); setSidebarOpen(false) }}
            onRemove={handleRemove}
            onEdit={(id) => setEditId(id)}
          />
        </SideSection>

        <SideSection id="analysis" title={t('pp.page.sectAnalysis')}>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted">{t('pp.page.metric')}</p>
            <MetricSelector
              value={metricKey}
              onChange={(k) => { setMetricKey(k); if (k !== 'none') setViewMode('normal') }}
              disabled={!selectedId}
            />
            {(selectedFile?.channels ?? 1) > 1 && metricKey !== 'none' && <ChannelNotice audioId={selectedFile!.audio_id} />}
            <FitHint />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted">{t('pp.page.fieldType')}</p>
            <div className="seg seg-fill">
              {(['free', 'diffuse'] as FieldType[]).map((ft) => (
                <button
                  key={ft}
                  onClick={() => setFieldType(ft)}
                  aria-pressed={fieldType === ft}
                >
                  {ft === 'free' ? t('pp.page.freeField') : t('pp.page.diffuse')}
                </button>
              ))}
            </div>
            <p className="flex items-center gap-1.5 text-[11px] leading-snug text-muted">
              {t(fieldType === 'free' ? 'pp.page.fieldShortFree' : 'pp.page.fieldShortDiffuse')}
              <InfoTip label={t('pp.page.fieldType')} testId="field-help">{t('pp.page.fieldHelp', { list: fieldTypeMetricList() })}</InfoTip>
            </p>
          </div>

          {metricKey === 'tonality_ecma' && <TonalityPrecisionSelect />}
          {BINAURAL_METRICS.includes(metricKey) && cmpSet.list.some(c => (files.find(f => f.audio_id === c.id)?.channels ?? 1) > 1) && <BinauralToggle />}

          <CompareSelect />
        </SideSection>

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
      <div className="flex flex-col flex-1 overflow-y-auto sm:overflow-hidden">
        {files.length > 0 && (
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border shrink-0 flex-wrap">
          <button
            className="sm:hidden flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded border border-border text-muted hover:text-white hover:bg-panel transition-colors"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-expanded={sidebarOpen}
            aria-label={t('pp.page.toggleSidebar')}
          >
            {sidebarOpen ? <PanelLeftClose size={15} aria-hidden="true" /> : <PanelLeftOpen size={15} aria-hidden="true" />}
            {t('pp.page.sectFiles')}
          </button>

          <div className="seg seg-grid order-last basis-full sm:order-none sm:basis-auto">
            {VIEW_MODES.map(({ key, labelKey, shortKey, Icon }) => (
              <button
                key={key}
                title={shortKey ? t(labelKey) : undefined}
                onClick={() => { setViewMode(key); if (key !== 'normal') setMetricKey('none') }}
                disabled={!selectedId}
                aria-pressed={viewMode === key && metricKey === 'none'}
              >
                <Icon size={13} />
                {shortKey ? (
                  <>
                    <span className="sm:hidden lg:inline">{t(labelKey)}</span>
                    <span className="hidden sm:inline lg:hidden">{t(shortKey)}</span>
                  </>
                ) : t(labelKey)}
              </button>
            ))}
          </div>

          {files.length > 0 && <span className="hidden sm:block w-px h-5 bg-border mx-1" aria-hidden="true" />}

          {files.length > 0 && (
            <Link to="/batch" className="btn btn-secondary btn-sm" title={t('pp.page.batchTip')}>
              <BarChart3 size={13} />
              {t('pp.page.batch')}
            </Link>
          )}

          <div className="flex-1" />

          <UndoBar sessionId={sessionId} />

          <button onClick={() => setShowHelp(true)} className="btn btn-secondary btn-sm" aria-label={t('sc.button')} title={t('sc.button')} data-testid="shortcuts-button">
            <Keyboard size={13} aria-hidden="true" />
          </button>

          {selectedId && (
            <button
              onClick={() => setShowExport(true)}
              className="btn btn-secondary btn-sm"
            >
              <Download size={13} aria-hidden="true" />
              {t('pp.page.export')}
            </button>
          )}
        </div>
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
      </div>

      {examplesOpen && <Suspense fallback={null}><ExamplesDialog onClose={() => setExamplesOpen(false)} /></Suspense>}

      {editId && editFile && (
        <Suspense fallback={null}><ProcessingModal
          sessionId={sessionId}
          audioId={editId}
          audioName={editFile.name}
          sampleRate={editFile.sample_rate}
          otherFiles={otherFiles}
          onClose={() => setEditId(null)}
          onResult={handleProcessed}
        /></Suspense>
      )}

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
