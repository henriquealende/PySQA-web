import { useCallback, useState } from 'react'
import { Upload } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { AUDIO_ACCEPT, AUDIO_EXTENSIONS, partitionByExtension } from '../utils/audioFormats'
import { reportRejectedFiles } from '../api/errors'

interface Props {
  onFiles: (files: File[]) => void
  disabled?: boolean
  /** Pulsing call-to-action while the session has no files yet */
  highlight?: boolean
}

export default function FileDropzone({ onFiles, disabled, highlight }: Props) {
  const t = useT()
  const [dragging, setDragging] = useState(false)

  const handleFiles = useCallback(
    (list: FileList | null) => {
      if (!list) return
      const { ok: wavs, rejected } = partitionByExtension(Array.from(list), AUDIO_EXTENSIONS)
      reportRejectedFiles(rejected)
      if (wavs.length) onFiles(wavs)
    },
    [onFiles]
  )

  return (
    <label
      className={clsx(
        'flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed cursor-pointer transition-colors py-6 px-4',
        dragging ? 'border-teal bg-teal/10' : highlight ? 'border-teal/70 bg-teal/5' : 'border-border hover:border-teal/50',
        highlight && !dragging && 'animate-glow-ring motion-reduce:animate-none',
        disabled && 'opacity-40 pointer-events-none'
      )}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }}
    >
      <Upload size={22} className={clsx('text-teal', highlight && 'animate-bob-up motion-reduce:animate-none')} />
      {highlight && <span className="text-teal text-xs font-semibold">{t('pp.drop.startHere')}</span>}
      <span className="text-muted text-xs text-center">
        {t('pp.drop.dropHere')}<br />{t('pp.drop.or')} <span className="text-teal">{t('pp.drop.browse')}</span>
      </span>
      <input
        type="file"
        accept={AUDIO_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
        disabled={disabled}
      />
    </label>
  )
}
