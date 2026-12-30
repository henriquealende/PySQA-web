import { X } from 'lucide-react'
import clsx from 'clsx'
import { useDialog } from '../../hooks/useDialog'
import { useT } from '../../i18n'

/**
 * The frame of the account dialogs. With `side` (the sign-in dialog) it is two panels, the second one with a large title;
 * on a phone the first becomes a banner on top.
 */
export default function Modal({ title, onClose, children, testId, side }: { title: string; onClose: () => void; children: React.ReactNode; testId: string; side?: React.ReactNode }) {
  const t = useT()
  const ref = useDialog(onClose)
  const close = (
    <button type="button" title={t('acc.dialog.close')} aria-label={t('acc.dialog.close')} onClick={onClose}
      className={clsx('icon-btn icon-btn-ghost w-8 h-8', side && 'absolute top-2 right-2 z-10')}><X size={16} /></button>
  )
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60] p-3" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-testid={testId} onClick={(e) => e.stopPropagation()}
        className={clsx('relative text-left bg-surface border border-border max-w-full max-h-full overflow-y-auto shadow-2xl outline-none',
          side ? 'acc-pop w-[860px] rounded-2xl grid sm:grid-cols-[5fr_6fr]' : 'w-[420px] rounded-xl')}>
        {side ? (
          <>
            {side}
            {close}
            <div className="flex flex-col justify-center gap-3 p-4 sm:gap-4 sm:p-8">
              <h2 className="home-rise text-xl sm:text-3xl font-semibold leading-tight text-fg">{title}</h2>
              {children}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
              <h2 className="text-sm font-semibold text-fg">{title}</h2>
              {close}
            </div>
            <div className="p-4 flex flex-col gap-3">{children}</div>
          </>
        )}
      </div>
    </div>
  )
}
