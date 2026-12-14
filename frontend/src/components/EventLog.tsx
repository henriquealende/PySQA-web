/**
 * The event log window and its button (issue #82). The button sits in the header (tablet/desktop) and in the phone top bar, with a badge that
 * counts the errors and warnings since the log was last opened; the window is rendered once in Layout, so a notice can open it too
 * (useEventLog.setOpen). Pure helpers: utils/eventLog.ts.
 */
import { useMemo, useState } from 'react'
import { Copy, Download, ScrollText, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { useDialog } from '../hooks/useDialog'
import { useEventLog } from '../store/useEventLog'
import { toast } from '../store/useToast'
import { filterEvents, formatLog, stamp, unseen, LOG_CAP, type LogFilter, type LogLevel } from '../utils/eventLog'

const LEVEL_STYLE: Record<LogLevel, string> = {
  error: 'text-red-300 border-red-400/40 bg-red-500/10',
  warn: 'text-amber-300 border-amber-400/40 bg-amber-400/10',
  calc: 'text-teal border-teal/40 bg-teal/10',
  info: 'text-slate-300 border-border bg-white/[0.03]',
}
const FILTERS: LogFilter[] = ['all', 'error', 'warn', 'calc', 'info']

/** The level names in the user's language, also used when the log is written as text (copy, download, bug report). */
export function useLevelLabels(): Record<LogLevel, string> {
  const t = useT()
  return { error: t('log.lv.error'), warn: t('log.lv.warn'), calc: t('log.lv.calc'), info: t('log.lv.info') }
}

export function EventLogButton({ size = 'w-8 h-8' }: { size?: string }) {
  const t = useT()
  const n = useEventLog((s) => unseen(s.events, s.seenAt))
  const open = useEventLog((s) => s.open)
  const label = n ? t('log.buttonN', { n }) : t('log.button')
  return (
    <button type="button" onClick={() => useEventLog.getState().setOpen(!open)} title={label} aria-label={label} aria-haspopup="dialog"
      aria-expanded={open} data-testid="log-button" className={clsx('relative icon-btn icon-btn-ghost', size, open && 'text-teal bg-panel')}>
      <ScrollText size={16} aria-hidden="true" />
      {n > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-400 text-[11px] leading-4 font-semibold text-black text-center"
          data-testid="log-badge">{n > 99 ? '99+' : n}</span>
      )}
    </button>
  )
}

function EventLogDialog() {
  const t = useT()
  const labels = useLevelLabels()
  const events = useEventLog((s) => s.events)
  const [seenAt] = useState(() => useEventLog.getState().seenAt)       // what was new when the window opened stays marked while it is open
  const [filter, setFilter] = useState<LogFilter>('all')
  const close = () => { useEventLog.getState().markSeen(); useEventLog.getState().setOpen(false) }
  const ref = useDialog(close)
  const shown = useMemo(() => filterEvents(events, filter).slice().reverse(), [events, filter])   // newest first on screen
  const count = (f: LogFilter) => filterEvents(events, f).length
  const text = () => formatLog(filterEvents(events, filter), labels)

  const copy = async () => {
    try { await navigator.clipboard.writeText(text()); toast.info(t('log.copied')) } catch { toast.error(t('log.copyFailed')) }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([text() + '\n'], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = `pysqa-log-${stamp(Date.now()).replace(/[ :]/g, '-')}.txt`; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const clear = () => { if (window.confirm(t('log.clearConfirm'))) useEventLog.getState().clear() }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-stretch sm:items-center justify-center z-[70]" onClick={close}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('log.title')} data-testid="log-dialog"
        className="bg-surface border border-border sm:rounded-xl w-full sm:w-[760px] sm:max-w-[94vw] sm:max-h-[80vh] flex flex-col shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-border">
          <ScrollText size={15} className="text-teal" aria-hidden="true" />
          <span className="text-sm font-semibold text-white">{t('log.title')}</span>
          <span className="text-[11px] text-muted">{t('log.count', { n: events.length, cap: LOG_CAP })}</span>
          <div className="flex-1" />
          <button title={t('log.close')} onClick={close} className="text-muted hover:text-white" aria-label={t('log.close')}><X size={16} /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-border">
          <div role="group" aria-label={t('log.filter')} className="seg">
            {FILTERS.map((f) => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} data-filter={f}>
                {t('log.f.' + f)} <span className="text-muted">{count(f)}</span>
              </button>
            ))}
          </div>
          <div className="flex-1" />
          <button onClick={copy} disabled={!shown.length} className="btn btn-ghost btn-sm"><Copy size={12} />{t('log.copy')}</button>
          <button onClick={download} disabled={!shown.length} className="btn btn-ghost btn-sm"><Download size={12} />{t('log.download')}</button>
          <button onClick={clear} disabled={!events.length} className="btn btn-ghost btn-sm"><Trash2 size={12} />{t('log.clear')}</button>
        </div>
        <div className="flex-1 min-h-[200px] overflow-y-auto px-4 py-2">
          {shown.length === 0 ? (
            <p className="text-xs text-muted py-6 text-center">{t(events.length ? 'log.noneFiltered' : 'log.empty')}</p>
          ) : (
            <ol className="flex flex-col divide-y divide-border/60" data-testid="log-list">
              {shown.map((e) => (
                <li key={e.id} className={clsx('flex items-start gap-2 py-1.5 text-xs', e.t > seenAt && (e.level === 'error' || e.level === 'warn') && 'bg-amber-400/[0.04]')}>
                  <time className="text-muted tabular-nums whitespace-nowrap shrink-0 pt-px" dateTime={new Date(e.t).toISOString()}>{stamp(e.t).slice(11)}</time>
                  <span className={clsx('shrink-0 rounded border px-1.5 text-[11px] leading-4 mt-px', LEVEL_STYLE[e.level])}>{labels[e.level]}</span>
                  <span className="flex-1 min-w-0 text-slate-200 break-words [overflow-wrap:anywhere]" title={stamp(e.t)}>
                    {e.text}{e.n && e.n > 1 ? <span className="text-muted"> ×{e.n}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <p className="px-4 py-2 border-t border-border text-[11px] text-muted">{t('log.privacy')}</p>
      </div>
    </div>
  )
}

/** Rendered once (Layout): the window, when open. */
export function EventLogHost() {
  const open = useEventLog((s) => s.open)
  return open ? <EventLogDialog /> : null
}
