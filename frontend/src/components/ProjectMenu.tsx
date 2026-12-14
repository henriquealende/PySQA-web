import { useRef, useState } from 'react'
import { X, Archive, FolderOpen, Loader2, FileAudio } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useDialog } from '../hooks/useDialog'
import { useLang, useT } from '../i18n'
import { toast } from '../store/useToast'
import { useStore } from '../store/useStore'
import { isAnalysis } from '../utils/fileRoles'
import { ProjectError, PROJECT_EXT, type ProjectFile } from '../utils/project'
import { openProject, readProject, saveProject, unmatchedOriginals } from '../api/project'
import { useBusyWhile } from '../store/useBusy'
import { messageOf } from '../api/errors'

const field = 'w-full bg-panel border border-field rounded px-2 py-1.5 text-xs text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal focus:border-teal'
const btn = 'flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded bg-panel text-muted hover:text-white transition-colors disabled:opacity-40'

type Read = Awaited<ReturnType<typeof readProject>>

function Dialog({ title, onClose, children, testId }: { title: string; onClose: () => void; children: React.ReactNode; testId: string }) {
  const t = useT()
  const ref = useDialog(onClose)
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-testid={testId}
        className="text-left bg-surface border border-border rounded-xl w-[440px] max-w-[94vw] max-h-[92vh] overflow-y-auto shadow-2xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <span className="text-sm font-semibold text-white">{title}</span>
          <button title={t('pp.export.close')} onClick={onClose} className="text-muted hover:text-white" aria-label={t('pp.export.close')}><X size={15} /></button>
        </div>
        <div className="p-4 space-y-3">{children}</div>
      </div>
    </div>
  )
}

/**
 * Project (issue #53): saves the files, the set-up and the results in one .pysqa file, and opens one back, putting the screen as it was.
 * Shown under the set-up buttons of Post-Processing.
 */
export default function ProjectMenu({ variant = 'sidebar' }: { variant?: 'sidebar' | 'empty' }) {
  const t = useT()
  const navigate = useNavigate()
  const lang = useLang((s) => s.lang)
  const files = useStore((s) => s.files)
  const analysisFiles = files.filter(isAnalysis)
  const inputRef = useRef<HTMLInputElement>(null)
  const pickRef = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [includeAudio, setIncludeAudio] = useState(true)
  const [includeResults, setIncludeResults] = useState(true)
  const [busy, setBusy] = useState(false)
  useBusyWhile(busy, t(saving ? 'busy.projectSave' : 'busy.projectOpen'))
  const [pending, setPending] = useState<Read | null>(null)       // read, waiting for confirmation or for the originals
  const [chosen, setChosen] = useState<File[]>([])

  const openSave = () => {
    const first = analysisFiles[0]?.name.replace(/\.[^.]+$/, '')
    setName(first ? t('prj.defaultName', { name: first }) : t('prj.defaultNameEmpty'))
    setSaving(true)
  }

  const save = async () => {
    setBusy(true)
    try {
      const r = await saveProject({ name, includeAudio, includeResults })
      toast.success(t('prj.saved', { files: r.files, results: r.results, mb: (r.bytes / 1e6).toFixed(1) }))
      if (r.withoutAudio.length) toast.info(t('prj.someAudioMissing', { names: r.withoutAudio.join(', ') }))
      setSaving(false)
    } catch (e) {
      toast.error(t('prj.saveFailed', { msg: messageOf(e) }))
    } finally { setBusy(false) }
  }

  const pickProject = async (file: File) => {
    try {
      const read = await readProject(file)
      setChosen([])
      setPending(read)
    } catch (e) {
      toast.error(e instanceof ProjectError ? t(`prj.err.${e.code}`) : t('prj.err.read'))
    } finally {
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const unmatched = pending ? unmatchedOriginals(pending.missing, chosen) : []

  const open = async () => {
    if (!pending) return
    setBusy(true)
    try {
      const r = await openProject(pending, chosen)
      setPending(null)
      navigate('/post-processing')
      if (r.failed.length) toast.error(t('prj.openFailed', { names: r.failed.map((f) => f.name).join(', '), reason: r.failed[0].reason }))
      else toast.success(t('prj.opened', { files: r.files, results: r.results }))
      if (r.migrated) toast.info(t('pp.cfg.migrated'))
    } catch (e) {
      toast.error(t('prj.openError', { msg: messageOf(e) }))
    } finally { setBusy(false) }
  }

  const needed = (f: ProjectFile) => `${f.name}${f.size ? ` (${(f.size / 1e6).toFixed(1)} MB)` : ''}`

  return (
    <div className={variant === 'empty' ? 'contents' : 'space-y-1'}>
      {variant === 'empty' ? (
        <button onClick={() => inputRef.current?.click()} disabled={busy} className="btn btn-secondary" title={t('prj.openEmpty')} data-testid="project-open">
          <FolderOpen size={14} aria-hidden="true" /> {t('prj.open')} (.pysqa)
        </button>
      ) : (<>
      <p className="text-[11px] text-muted">{t('prj.label')}</p>
      <div className="flex gap-1">
        <button onClick={openSave} disabled={!analysisFiles.length} className={btn} title={t('prj.saveHelp')} data-testid="project-save">
          <Archive size={13} aria-hidden="true" /> {t('prj.save')}
        </button>
        <button onClick={() => inputRef.current?.click()} disabled={busy} className={btn} title={t('prj.openHelp')} data-testid="project-open">
          <FolderOpen size={13} aria-hidden="true" /> {t('prj.open')}
        </button>
      </div>
      </>)}
      <input ref={inputRef} type="file" accept={`${PROJECT_EXT},application/zip`} className="hidden" aria-label={t('prj.open')} data-testid="project-input"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickProject(f) }} />

      {saving && (
        <Dialog title={t('prj.saveTitle')} onClose={() => !busy && setSaving(false)} testId="project-save-dialog">
          <p className="text-[11px] text-muted">{t('prj.saveIntro')}</p>
          <label className="block text-[11px] text-muted">{t('prj.name')}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={field + ' mt-1'} data-testid="project-name" />
          </label>
          <label className="flex items-start gap-2 text-xs text-white cursor-pointer">
            <input type="checkbox" checked={includeAudio} onChange={(e) => setIncludeAudio(e.target.checked)} className="mt-0.5 accent-teal" />
            <span>{t('prj.includeAudio')}<span className="block text-[11px] text-muted">{t('prj.includeAudioHint')}</span></span>
          </label>
          <label className="flex items-start gap-2 text-xs text-white cursor-pointer">
            <input type="checkbox" checked={includeResults} onChange={(e) => setIncludeResults(e.target.checked)} className="mt-0.5 accent-teal" />
            <span>{t('prj.includeResults')}<span className="block text-[11px] text-muted">{t('prj.includeResultsHint')}</span></span>
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setSaving(false)} disabled={busy} className="btn btn-secondary btn-sm">{t('prj.cancel')}</button>
            <button onClick={() => void save()} disabled={busy} className="btn btn-primary btn-sm" data-testid="project-save-go">
              {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Archive size={13} aria-hidden="true" />} {t('prj.saveGo')}
            </button>
          </div>
        </Dialog>
      )}

      {pending && (
        <Dialog title={t('prj.openTitle')} onClose={() => !busy && setPending(null)} testId="project-open-dialog">
          <p className="text-xs text-white">{pending.project.name || t('prj.untitled')}</p>
          <p className="text-[11px] text-muted">
            {t('prj.summary', {
              files: pending.project.files.filter((f) => !f.deleted && f.role !== 'calibrator').length,
              results: pending.project.results.length,
              date: pending.project.saved_at ? new Date(pending.project.saved_at).toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-GB') : '–',
              version: pending.project.app_version || '–',
            })}
          </p>
          {files.length > 0 && <p className="text-[11px] text-amber-300">{t('prj.replaces', { n: analysisFiles.length })}</p>}
          {pending.missing.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] text-muted">{t('prj.needOriginals')}</p>
              <ul className="text-[11px] space-y-0.5" data-testid="project-needed">
                {pending.missing.map((f) => (
                  <li key={f.audioId} className={unmatched.includes(f.name) ? 'text-muted' : 'text-teal'}>
                    <FileAudio size={11} className="inline mr-1" aria-hidden="true" />{needed(f)}{unmatched.includes(f.name) ? '' : ' ✓'}
                  </li>
                ))}
              </ul>
              <button onClick={() => pickRef.current?.click()} className="btn btn-secondary btn-sm" data-testid="project-pick">
                <FileAudio size={13} aria-hidden="true" /> {t('prj.pickOriginals')}
              </button>
              <input ref={pickRef} type="file" multiple accept=".wav,.flac,.aif,.aiff,audio/*" className="hidden" data-testid="project-pick-input"
                onChange={(e) => { setChosen([...chosen, ...Array.from(e.target.files ?? [])]); e.target.value = '' }} />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={() => setPending(null)} disabled={busy} className="btn btn-secondary btn-sm">{t('prj.cancel')}</button>
            <button onClick={() => void open()} disabled={busy || unmatched.length > 0} className="btn btn-primary btn-sm" data-testid="project-open-go"
              title={unmatched.length ? t('prj.stillMissing', { names: unmatched.join(', ') }) : undefined}>
              {busy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <FolderOpen size={13} aria-hidden="true" />} {t('prj.openGo')}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
