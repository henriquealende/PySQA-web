import { useEffect, useRef, useState } from 'react'
import { History, Redo2, Undo2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useT } from '../i18n'
import { useStore } from '../store/useStore'
import { useUndo } from '../store/useUndo'
import { useBusyWhile } from '../store/useBusy'
import { redo, stepText, undo } from '../api/undoActions'

/** Undo / redo of processing steps and their history (#57), in the Post-Processing toolbar. Ctrl+Z and Ctrl+Shift+Z do the same. */
export default function UndoBar({ sessionId }: { sessionId: string }) {
  const t = useT()
  const { done, undone, busy } = useUndo(useShallow((s) => ({ done: s.done, undone: s.undone, busy: s.busy })))
  const fileIds = useStore(useShallow((s) => s.files.map((f) => f.audio_id)))
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useBusyWhile(busy, t('busy.undo'))

  // files removed by hand take their steps out of the history
  useEffect(() => { useUndo.getState().prune(new Set(fileIds)) }, [fileIds])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])

  if (!done.length && !undone.length) return null
  const last = done[done.length - 1], next = undone[undone.length - 1]
  const undoTip = last ? t('undo.undoTip', { step: stepText(last) }) : t('undo.nothing')
  const redoTip = next ? t('undo.redoTip', { step: stepText(next) }) : t('undo.nothingRedo')
  return (
    <div ref={box} className="relative flex items-center gap-1" data-testid="undo-bar">
      <button onClick={() => undo(sessionId)} disabled={!last || busy} className="btn btn-secondary btn-sm" title={undoTip} aria-label={undoTip} data-testid="undo">
        <Undo2 size={13} aria-hidden="true" />
      </button>
      <button onClick={() => redo(sessionId)} disabled={!next || busy} className={`btn btn-secondary btn-sm ${next ? '' : 'hidden sm:inline-flex'}`} title={redoTip} aria-label={redoTip} data-testid="redo">
        <Redo2 size={13} aria-hidden="true" />
      </button>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="btn btn-secondary btn-sm hidden sm:inline-flex" title={t('undo.history')} aria-label={t('undo.history')} data-testid="undo-history">
        <History size={13} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-1 w-80 max-w-[90vw] rounded-lg border border-border bg-panel p-2 shadow-xl text-[12px]" data-testid="undo-list">
          <p className="eyebrow mb-1">{t('undo.history')}</p>
          <ol className="space-y-0.5">
            {[...undone].map((e) => (
              <li key={e.seq} className="text-muted line-through decoration-muted" title={t('undo.undoneTip')}>{stepText(e)}</li>
            ))}
            {[...done].reverse().map((e, i) => (
              <li key={e.seq} className={i === 0 ? 'text-fg' : 'text-fg-soft'}>{stepText(e)}</li>
            ))}
          </ol>
          <p className="mt-2 text-[11px] text-muted">{t('undo.note')}</p>
        </div>
      )}
    </div>
  )
}
