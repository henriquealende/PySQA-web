import { X } from 'lucide-react'
import { useDialog } from '../hooks/useDialog'
import { useT } from '../i18n'
import ExampleSounds from './ExampleSounds'
import ExampleFrf from './ExampleFrf'

/** The bank of example sounds (#116), or the example measurements of System Analysis (#137, `kind="frf"`), in a dialog from an
 *  empty page; it closes when an example is opened. */
export default function ExamplesDialog({ onClose, kind = 'sounds' }: { onClose: () => void; kind?: 'sounds' | 'frf' }) {
  const t = useT()
  const ref = useDialog(onClose)
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-3" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t(kind === 'frf' ? 'ex.frfTitle' : 'ex.title')} data-testid="examples-dialog"
        className="bg-surface border border-border rounded-xl w-[880px] max-w-full max-h-[90vh] overflow-y-auto shadow-2xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border sticky top-0 bg-surface z-10">
          <span className="text-sm font-semibold text-white">{t(kind === 'frf' ? 'ex.frfTitle' : 'ex.title')}</span>
          <button title={t('ex.close')} onClick={onClose} className="text-muted hover:text-white" aria-label={t('ex.close')}><X size={15} /></button>
        </div>
        <div className="p-4">{kind === 'frf' ? <ExampleFrf compact onOpened={onClose} /> : <ExampleSounds compact onOpened={onClose} />}</div>
      </div>
    </div>
  )
}
