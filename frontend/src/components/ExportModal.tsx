import { useEffect, useState } from 'react'
import { useDialog } from '../hooks/useDialog'
import { X, FileAudio, Sheet as SheetIcon, FileText, Loader2, FileBarChart } from 'lucide-react'
import { useStore } from '../store/useStore'
import { toast } from '../store/useToast'
import { getWavUrl, exportXlsx, downloadCsv, slug } from '../api/exportApi'
import { buildExport, rowCount, ExportData, type ExportFile } from '../api/exportData'
import { letterOf } from '../utils/compare'
import { fetchMetadata } from '../api/provenance'
import { useT, currentLocale } from '../i18n'
import { AUDIO_EXT_RE } from '../utils/audioFormats'
import ReportModal from './ReportModal'
import { buildPostReport } from '../api/report'
import { useBusyWhile } from '../store/useBusy'
import { messageOf } from '../api/errors'

interface Props {
  sessionId: string
  audioId: string
  audioName: string
  onClose: () => void
}

const optionCls =
  'flex items-center gap-3 w-full px-4 py-3 rounded-lg bg-panel border border-field hover:border-teal/40 hover:bg-teal/5 disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-panel transition-colors text-left'

export default function ExportModal({ sessionId, audioId, audioName, onClose }: Props) {
  const t = useT()
  const dialogRef = useDialog(onClose)
  // What is on screen when the dialog opens decides what is exported
  const [view] = useState(() => {
    const s = useStore.getState()
    // A and the files compared with it: all of them go into the tables and into the metadata (one calibration each)
    const files: ExportFile[] = [audioId, ...s.compareIds.filter((c) => c !== audioId)].flatMap((id, i) => {
      const f = s.files.find((x) => x.audio_id === id)
      return f ? [{ audioId: id, name: f.name, letter: letterOf(i), section: s.sections[id] ?? null }] : []
    })
    return {
      files,
      viewMode: s.viewMode, metricKey: s.metricKey, fieldType: s.fieldType, loudnessMethod: s.loudnessMethod, precision: s.precision, octaveWeighting: s.octaveWeighting,
      spectrogramParams: s.spectrogramParams, spectrumParams: s.spectrumParams, envelopeParams: s.envelopeParams, orderParams: s.orderParams, orderMetric: s.orderMetric,
      section: s.sections[audioId] ?? null,
    }
  })

  const [data, setData]           = useState<ExportData | null>(null)
  const [error, setError]         = useState('')
  const [csvSheet, setCsvSheet]   = useState('')
  const [busy, setBusy]           = useState<'xlsx' | 'csv' | null>(null)
  useBusyWhile(busy !== null, t('busy.export'))
  const [report, setReport]       = useState(false)
  const base = audioName.replace(AUDIO_EXT_RE, '')
  const ids = view.files.map((f) => f.audioId)                                  // A first, then the compared files
  const oneFile = view.viewMode === 'spectrogram' || view.viewMode === 'orders'      // views that show A only
  const suffix = ids.length > 1 && !oneFile ? `_vs-${ids.length - 1}` : ''

  // Collect the tables behind the plot that is on screen
  useEffect(() => {
    let alive = true
    buildExport({ sessionId, audioId, ...view })
      .then((d) => { if (alive) { setData(d); setCsvSheet(d.sheets[0]?.name ?? '') } })
      .catch((e) => { if (alive) setError(messageOf(e)) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleWav = () => {
    const a = document.createElement('a')
    a.href = getWavUrl(sessionId, audioId); a.download = audioName.replace(/\.(aiff?|aifc)$/i, '.wav'); a.click()      // an AIFF is kept as a WAV
    onClose()
  }

  const handleXlsx = async () => {
    if (!data) return
    setBusy('xlsx')
    try {
      await exportXlsx(
        sessionId, ids,
        data.sheets.map((s) => ({ sheet_name: s.name, columns: s.columns })),
        `${base}${suffix}_${slug(data.label)}.xlsx`,
        data.meta,
      )
      toast.success(t('pp.export.xlsxReady'))
      onClose()
    } catch (e) {
      toast.error(messageOf(e))
    } finally { setBusy(null) }
  }

  const handleCsv = async () => {
    const sheet = data?.sheets.find((s) => s.name === csvSheet)
    if (!data || !sheet) return
    setBusy('csv')
    try {
      // The analysis tables of a section say so in the file name; the waveform is always the whole file
      const part = view.section && sheet.id !== 'waveform' ? `_section-${slug(`${view.section[0]}-${view.section[1]}`)}` : ''
      const md = await fetchMetadata(sessionId, ids, data.meta)       // `# label: value` lines: version, calibration, standard, parameters
      downloadCsv(sheet.columns, `${base}${suffix}_${slug(sheet.name)}${part}.csv`, md.lines)
      toast.success(t('pp.export.csvReady'))
      onClose()
    } catch (e) {
      toast.error(messageOf(e))
    } finally { setBusy(null) }
  }

  const loading = !data && !error
  const ready = !!data && data.sheets.length > 0

  if (report) {
    return (
      <ReportModal
        defaultTitle={t('rep.postTitle', { name: base })}
        onClose={onClose}
        build={(opts) => buildPostReport({ sessionId, audioId, ...view, root: document.querySelector('[data-report-root="post"]') }, opts)}
      />
    )
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('pp.export.title')}
        className="bg-surface border border-border rounded-xl w-[380px] max-w-[94vw] shadow-2xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <span className="text-sm font-semibold text-white">{t('pp.export.title')}</span>
          <button title={t('pp.export.close')} onClick={onClose} className="text-muted hover:text-white" aria-label={t('pp.export.close')}><X size={15} /></button>
        </div>

        <div className="p-4 space-y-2">
          <p className="text-xs text-muted mb-3">{t('pp.export.from')} <em className="text-white">{audioName}</em>
            {view.files.length > 1 && <span> {oneFile ? t(view.viewMode === 'orders' ? 'pp.export.ordersOnlyA' : 'pp.export.spectrogramOnlyA') : t('pp.export.withCompared', { n: view.files.length - 1 })}</span>}</p>

          <button onClick={handleWav} className={optionCls}>
            <FileAudio size={18} className="text-teal shrink-0" />
            <div>
              <p className="text-xs font-semibold text-white">{t('pp.export.audio')}</p>
              <p className="text-[11px] text-muted">{t('pp.export.audioHint')}</p>
            </div>
          </button>

          <button onClick={() => setReport(true)} disabled={!!error} className={optionCls} data-testid="export-report">
            <FileBarChart size={18} className="text-teal shrink-0" />
            <div>
              <p className="text-xs font-semibold text-white">{t('rep.option')}</p>
              <p className="text-[11px] text-muted">{t('rep.optionHint')}</p>
            </div>
          </button>

          <div className="pt-2">
            <p className="text-[11px] uppercase tracking-wider text-muted mb-1.5">
              {t('pp.export.dataOnScreen')}{data ? ` — ${data.label}` : ''}
            </p>
            {loading && (
              <p className="flex items-center gap-2 text-[11px] text-muted"><Loader2 size={12} className="animate-spin text-teal" /> {t('pp.export.collecting')}</p>
            )}
            {error && <p className="text-[11px] text-red-400">{error}</p>}
            {data && (
              <ul className="text-[11px] text-muted space-y-0.5 mb-2">
                {data.sheets.map((s) => (
                  <li key={s.name}>{t('pp.export.sheetInfo', { name: s.name, rows: rowCount(s).toLocaleString(currentLocale()), cols: Object.keys(s.columns).length })}</li>
                ))}
              </ul>
            )}
          </div>

          <button onClick={handleXlsx} disabled={!ready || busy !== null} className={optionCls}>
            {busy === 'xlsx' ? <Loader2 size={18} className="animate-spin text-teal shrink-0" /> : <SheetIcon size={18} className="text-teal shrink-0" />}
            <div>
              <p className="text-xs font-semibold text-white">Excel (.xlsx)</p>
              <p className="text-[11px] text-muted">{data && data.sheets.length > 1 ? t('pp.export.allTables', { n: data.sheets.length }) : t('pp.export.theTable')}</p>
            </div>
          </button>

          <div className="flex items-stretch gap-2">
            <button onClick={handleCsv} disabled={!ready || busy !== null} className={optionCls}>
              <FileText size={18} className="text-teal shrink-0" />
              <div>
                <p className="text-xs font-semibold text-white">CSV (.csv)</p>
                <p className="text-[11px] text-muted">{t('pp.export.csvHint')}</p>
              </div>
            </button>
            {data && data.sheets.length > 1 && (
              <select
                value={csvSheet}
                onChange={(e) => setCsvSheet(e.target.value)}
                aria-label={t('pp.export.csvPick')}
                className="w-28 shrink-0 bg-panel border border-field rounded-lg px-2 text-xs text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal"
              >
                {data.sheets.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            )}
          </div>
        </div>

        <div className="px-4 pb-4">
          <button onClick={onClose} className="w-full py-1.5 text-xs text-muted hover:text-white rounded hover:bg-panel transition-colors">
            {t('pp.export.cancel')}
          </button>
        </div>
      </div>
    </div>
  )
}
