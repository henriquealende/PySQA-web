import { X } from 'lucide-react'
import { useDialog } from '../hooks/useDialog'
import { useT } from '../i18n'
import { SHORTCUT_GROUPS } from '../utils/shortcuts'

/** The list of keyboard shortcuts of Post-Processing (opened with ? or the keyboard button); Esc closes it. */
export default function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const t = useT()
  const ref = useDialog(onClose)
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-3" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('sc.title')} data-testid="shortcuts-help"
        className="bg-surface border border-border rounded-xl w-[460px] max-w-full max-h-[90vh] overflow-y-auto shadow-2xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border sticky top-0 bg-surface">
          <span className="text-sm font-semibold text-white">{t('sc.title')}</span>
          <button title={t('sc.close')} onClick={onClose} className="text-muted hover:text-white" aria-label={t('sc.close')}><X size={15} /></button>
        </div>
        <div className="p-4 space-y-4">
          {SHORTCUT_GROUPS.map((g) => (
            <section key={g.title}>
              <h3 className="mb-1.5 text-[11px] uppercase tracking-wider text-muted">{t(g.title)}</h3>
              <dl className="space-y-1">
                {g.items.map((it) => (
                  <div key={it.label} className="flex items-baseline gap-3 text-xs">
                    <dt className="w-24 shrink-0 flex flex-wrap items-center gap-1">
                      {it.keys.map((k, i) => k === '…'
                        ? <span key={i} className="text-muted" aria-hidden="true">…</span>
                        : <kbd key={i} className="min-w-[1.4rem] rounded border border-border bg-panel px-1.5 py-0.5 text-center text-[11px] font-medium text-slate-200">{k}</kbd>)}
                    </dt>
                    <dd className="text-slate-300 leading-snug">{t(it.label)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <p className="text-[11px] leading-snug text-muted">{t('sc.note')}</p>
        </div>
      </div>
    </div>
  )
}
