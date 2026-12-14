import { useCallback, type ReactNode } from 'react'
import { Upload } from 'lucide-react'
import { useT } from '../i18n'
import { AUDIO_EXTENSIONS, partitionByExtension } from '../utils/audioFormats'
import { reportRejectedFiles } from '../api/errors'
import EmptyState from './ui/EmptyState'

interface Props {
  onFiles: (files: File[]) => void
  disabled?: boolean
  /** Headline of the card */
  title: string
  /** The three steps of the page, shown numbered */
  steps: string[]
  /** File extensions accepted, lower case with the dot */
  extensions?: string[]
  /** A second action beside "Choose files" */
  secondary?: ReactNode
  /** Shown under the card (System Analysis: sample rate of a CSV) */
  footer?: ReactNode
}

/** The "start here" card of a page that takes files (Post-Processing, System Analysis): the shared EmptyState with a file picker and drop. */
export default function ImportCallout({ onFiles, disabled, title, steps, extensions = [...AUDIO_EXTENSIONS], secondary, footer }: Props) {
  const t = useT()
  const handleFiles = useCallback(
    (list: FileList | null) => {
      if (!list || disabled) return
      const { ok, rejected } = partitionByExtension(Array.from(list), extensions)
      reportRejectedFiles(rejected, extensions)
      if (ok.length) onFiles(ok)
    },
    [onFiles, extensions, disabled]
  )
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-4">
      <EmptyState testId="import-callout" title={title} steps={steps} onDrop={handleFiles}
        className={disabled ? 'opacity-60' : undefined}
        actions={<>
          <label className={`btn btn-primary cursor-pointer ${disabled ? 'pointer-events-none opacity-50' : ''}`}>
            <Upload size={14} aria-hidden="true" /> {t('ui.chooseFiles')}
            <input type="file" accept={extensions.join(',')} multiple className="hidden" disabled={disabled}
              onChange={(e) => { handleFiles(e.target.files); e.target.value = '' }} />
          </label>
          {secondary}
        </>}
        note={t('ui.dropAnywhere')} />
      {footer}
    </div>
  )
}
