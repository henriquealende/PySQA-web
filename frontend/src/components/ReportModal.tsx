import { useRef, useState } from 'react'
import { X, FileDown, Printer, FileText, Loader2, ImagePlus, Trash2 } from 'lucide-react'
import { useDialog } from '../hooks/useDialog'
import { useT } from '../i18n'
import { toast } from '../store/useToast'
import { isSafeImage, type ReportDoc } from '../utils/report'
import { MAX_LOGO_BYTES, printReport, readReportPrefs, saveReportHtml, saveReportPdf, saveReportPrefs, type ReportOptions } from '../api/report'
import { useBusyWhile } from '../store/useBusy'
import { messageOf } from '../api/errors'

interface Props {
  defaultTitle: string
  build: (opts: ReportOptions) => Promise<ReportDoc>
  onClose: () => void
}

const field = 'w-full bg-panel border border-field rounded px-2 py-1.5 text-xs text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'

/**
 * The report dialog (issue #52): title, author, organisation, notes and logo (the last three are remembered in this
 * browser), what to include, and the three outputs: a PDF file (made in the browser, #101), one HTML file, or the print dialog.
 */
export default function ReportModal({ defaultTitle, build, onClose }: Props) {
  const t = useT()
  const dialogRef = useDialog(onClose)
  const saved = useRef(readReportPrefs()).current
  const [title, setTitle] = useState(defaultTitle)
  const [author, setAuthor] = useState(saved.author)
  const [organisation, setOrganisation] = useState(saved.organisation)
  const [notes, setNotes] = useState('')
  const [logo, setLogo] = useState<string | null>(saved.logo)
  const [charts, setCharts] = useState(true)
  const [provenance, setProvenance] = useState(true)
  const [busy, setBusy] = useState<'html' | 'pdf' | 'print' | null>(null)
  useBusyWhile(busy !== null, t('busy.report'))
  const fileRef = useRef<HTMLInputElement>(null)

  const pickLogo = (file: File | undefined) => {
    if (!file) return
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { toast.error(t('rep.logoType')); return }
    if (file.size > MAX_LOGO_BYTES) { toast.error(t('rep.logoSize', { kb: Math.round(MAX_LOGO_BYTES / 1000) })); return }
    const reader = new FileReader()
    reader.onload = () => { if (isSafeImage(reader.result)) setLogo(reader.result); else toast.error(t('rep.logoType')) }
    reader.readAsDataURL(file)
  }

  const run = async (kind: 'html' | 'pdf' | 'print') => {
    setBusy(kind)
    saveReportPrefs({ author, organisation, logo })
    try {
      const doc = await build({ title, author, organisation, notes, logo, charts, provenance })
      if (kind === 'html') { saveReportHtml(doc); toast.success(t('rep.saved')) }
      else if (kind === 'pdf') { await saveReportPdf(doc); toast.success(t('rep.saved')) }
      else await printReport(doc)
      onClose()
    } catch (e) {
      toast.error(t('rep.failed', { msg: messageOf(e) }))
    } finally { setBusy(null) }
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('rep.title')} data-testid="report-dialog"
        className="bg-surface border border-border rounded-xl w-[440px] max-w-[94vw] max-h-[92vh] overflow-y-auto shadow-2xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <span className="text-sm font-semibold text-white">{t('rep.title')}</span>
          <button title={t('pp.export.close')} onClick={onClose} className="text-muted hover:text-white" aria-label={t('pp.export.close')}><X size={15} /></button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-[11px] text-muted">{t('rep.intro')}</p>
          <label className="block text-[11px] text-muted">{t('rep.fieldTitle')}
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} className={field + ' mt-1'} data-testid="report-title" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[11px] text-muted">{t('rep.author')}
              <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={200} className={field + ' mt-1'} />
            </label>
            <label className="block text-[11px] text-muted">{t('rep.organisation')}
              <input value={organisation} onChange={(e) => setOrganisation(e.target.value)} maxLength={200} className={field + ' mt-1'} />
            </label>
          </div>
          <label className="block text-[11px] text-muted">{t('rep.notes')}
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={4000} placeholder={t('rep.notesHint')} className={field + ' mt-1 resize-y'} />
          </label>

          <div className="flex items-center gap-3">
            <span className="text-[11px] text-muted">{t('rep.logo')}</span>
            {logo ? (
              <>
                <img src={logo} alt="" className="h-8 max-w-[120px] object-contain bg-white rounded px-1" />
                <button onClick={() => setLogo(null)} className="btn btn-secondary !px-2" aria-label={t('rep.logoRemove')} title={t('rep.logoRemove')}><Trash2 size={12} /></button>
              </>
            ) : (
              <button onClick={() => fileRef.current?.click()} className="btn btn-secondary"><ImagePlus size={12} /> {t('rep.logoPick')}</button>
            )}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden"
              onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = '' }} />
          </div>
          <p className="text-[11px] text-muted -mt-2">{t('rep.remembered')}</p>

          <fieldset className="space-y-1">
            <legend className="text-[11px] text-muted mb-1">{t('rep.include')}</legend>
            <label className="flex items-center gap-2 text-xs text-white"><input type="checkbox" checked={charts} onChange={(e) => setCharts(e.target.checked)} /> {t('rep.includeCharts')}</label>
            <label className="flex items-center gap-2 text-xs text-white"><input type="checkbox" checked={provenance} onChange={(e) => setProvenance(e.target.checked)} /> {t('rep.includeProvenance')}</label>
          </fieldset>
        </div>

        <div className="px-4 pb-4 flex flex-wrap gap-2 justify-end">
          <button onClick={onClose} className="btn btn-secondary">{t('pp.export.cancel')}</button>
          <button onClick={() => run('html')} disabled={busy !== null} className="btn btn-secondary" data-testid="report-html">
            {busy === 'html' ? <Loader2 size={12} className="animate-spin" /> : <FileDown size={12} />} {t('rep.saveHtml')}
          </button>
          <button onClick={() => run('print')} disabled={busy !== null} className="btn btn-secondary" data-testid="report-print" title={t('rep.printTip')}>
            {busy === 'print' ? <Loader2 size={12} className="animate-spin" /> : <Printer size={12} />} {t('rep.print')}
          </button>
          <button onClick={() => run('pdf')} disabled={busy !== null} className="btn btn-primary" data-testid="report-pdf">
            {busy === 'pdf' ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />} {t('rep.savePdf')}
          </button>
        </div>
      </div>
    </div>
  )
}
