import { useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { ChevronDown, FolderPlus, SlidersHorizontal, X } from 'lucide-react'
import type { AudioFile } from '../types'
import { useStore } from '../store/useStore'
import { useCompare } from '../hooks/useCompare'
import { useDialog } from '../hooks/useDialog'
import { useT } from '../i18n'
import { AUDIO_ACCEPT, AUDIO_EXT_RE, AUDIO_EXTENSIONS, partitionByExtension } from '../utils/audioFormats'
import { MAX_COMPARED_FILES } from '../utils/compare'
import { reportRejectedFiles } from '../api/errors'

interface Props { files: AudioFile[]; onFiles: (f: File[]) => void; onPanel: () => void }

/** Phones (#338): the file on screen, always in sight, and one tap to another one, to a comparison or to more files. */
export default function FileSwitcher(props: Props) {
  const t = useT()
  const cmp = useCompare()
  const calibrations = useStore((s) => s.calibrations)
  const [open, setOpen] = useState(false)
  const others = cmp.list.length - 1
  return (
    <>
      <button type="button" data-testid="file-switcher" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        className="sm:hidden flex min-h-[44px] w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-left text-xs text-fg">
        {cmp.ref ? <>
          <span className="font-semibold" style={{ color: cmp.ref.color }}>A</span>
          {/* the name has the whole width; the calibration and the comparison go under it (#347: beside it they cut it to two letters) */}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold leading-tight">{cmp.ref.short}</span>
            {(calibrations[cmp.ref.id] == null || others > 0) && <span className="flex min-w-0 gap-1.5 text-[11px] leading-tight">
              {calibrations[cmp.ref.id] == null && <span className="shrink-0 font-medium text-amber-300">{t('pp.list.uncal')}</span>}
              {others > 0 && <span className="min-w-0 truncate text-muted">{t('fs.compared', { n: others })}</span>}
            </span>}
          </span>
        </> : <span className="flex-1">{t('fs.title')}</span>}
        <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden="true" />
      </button>
      {open && createPortal(<Sheet {...props} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function Sheet({ files, onFiles, onPanel, onClose }: Props & { onClose: () => void }) {
  const t = useT()
  const box = useDialog<HTMLDivElement>(onClose)
  const cmp = useCompare()
  const { selectedId, compareIds, selectFile, toggleCompare } = useStore()
  const full = compareIds.length >= MAX_COMPARED_FILES - 1
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/60 sm:hidden" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('fs.title')} data-testid="file-sheet" onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80dvh] w-full flex-col rounded-t-2xl border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] outline-none">
        <header className="flex items-center gap-2 px-4 pt-3 pb-1">
          <h2 className="flex-1 text-sm font-semibold text-fg">{t('fs.title')}</h2>
          <button type="button" className="icon-btn" aria-label={t('fs.close')} title={t('fs.close')} onClick={onClose}><X size={18} aria-hidden="true" /></button>
        </header>
        {files.length > 1 && <p className="px-4 pb-2 text-[11px] text-muted">{t('fs.hint')}</p>}
        <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4">
          {files.map((f) => {
            const active = f.audio_id === selectedId, on = active || compareIds.includes(f.audio_id), c = cmp.byId[f.audio_id]
            const name = f.name.replace(AUDIO_EXT_RE, '')
            return (
              <li key={f.audio_id} className={clsx('flex items-stretch rounded-lg border', active ? 'border-teal/50 bg-teal/15' : 'border-border bg-panel')}>
                <button type="button" data-testid="sheet-file" aria-current={active || undefined} onClick={() => { selectFile(f.audio_id); onClose() }}
                  className="flex min-h-[48px] min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left">
                  <span className="w-3 shrink-0 text-xs font-semibold" style={c && { color: c.color }}>{c?.letter}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-xs font-semibold text-fg">{name}</span>
                    {f.history?.map((h, i) => <span key={i} className="block break-words text-[11px] leading-snug text-fg-soft">→ {h}</span>)}
                  </span>
                </button>
                {!active && (
                  <button type="button" data-testid="sheet-compare" aria-pressed={on} disabled={!on && full} onClick={() => toggleCompare(f.audio_id)}
                    aria-label={t(on ? 'fs.uncompareFile' : 'fs.compareFile', { name })}
                    className={clsx('shrink-0 border-l border-border px-3 text-[11px] font-medium disabled:opacity-40', on ? 'text-teal' : 'text-muted')}>
                    {t(on ? 'fs.comparing' : 'fs.compare')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        <div className="grid grid-cols-2 gap-2 p-4">
          <label className="btn btn-secondary cursor-pointer">
            <FolderPlus size={15} aria-hidden="true" />{t('fs.add')}
            <input type="file" multiple accept={AUDIO_ACCEPT} className="sr-only" onChange={(e) => {
              const { ok, rejected } = partitionByExtension(Array.from(e.target.files ?? []), AUDIO_EXTENSIONS)
              reportRejectedFiles(rejected)
              if (ok.length) { onFiles(ok); onClose() }
            }} />
          </label>
          <button type="button" className="btn btn-secondary" data-testid="sheet-panel" onClick={() => { onClose(); onPanel() }}>
            <SlidersHorizontal size={15} aria-hidden="true" />{t('fs.panel')}
          </button>
        </div>
      </div>
    </div>
  )
}
