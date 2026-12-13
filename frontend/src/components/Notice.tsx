import { useRef, type ReactNode } from 'react'
import { AlertTriangle, Info, XCircle, X } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../i18n'
import { useNotices } from '../store/useNotices'
import { logEvent } from '../store/useEventLog'
import { noticeKey } from '../utils/eventLog'

export type NoticeTone = 'warn' | 'info' | 'error'

interface Props {
  /** Stable name of the notice (e.g. 'batch.domain'); with `signature`, what it says now. */
  id: string
  signature?: string
  tone?: NoticeTone
  /** Informative notices can be hidden for good ("Don't show again"); warnings and errors only close for this tab. */
  hideable?: boolean
  children: ReactNode
  actions?: ReactNode
  className?: string
  testId?: string
}

const STYLE: Record<NoticeTone, string> = {
  warn: 'text-amber-300 bg-amber-400/10 border-amber-400/30',
  info: 'text-[#cbd5e1] bg-white/[0.03] border-border',
  error: 'text-red-300 bg-red-500/10 border-red-400/40',
}
const ICON = { warn: AlertTriangle, info: Info, error: XCircle }
const ICON_COLOUR: Record<NoticeTone, string> = { warn: 'text-amber-400', info: 'text-teal', error: 'text-red-400' }

/**
 * One notice box for the whole app (issue #82). × closes it in this tab (it comes back in a new tab, or here when what it says changes);
 * "Don't show again" (informative notices only) hides it in this browser until Settings bring the hidden ones back. Closing is written to the
 * event log, so nothing the app said is lost.
 */
export default function Notice({ id, signature, tone = 'warn', hideable = false, children, actions, className, testId }: Props) {
  const t = useT()
  const key = noticeKey(id, signature)
  const closed = useNotices((s) => s.closed.includes(key))
  const hidden = useNotices((s) => s.hidden.includes(id))
  const body = useRef<HTMLDivElement>(null)
  if (closed || hidden) return null

  const text = () => body.current?.innerText.replace(/\s+/g, ' ').trim() ?? id
  const close = () => { logEvent(tone === 'error' ? 'error' : tone === 'warn' ? 'warn' : 'info', t('notice.closedLog', { text: text() })); useNotices.getState().close(key) }
  const hide = () => { logEvent('info', t('notice.hiddenLog', { text: text() })); useNotices.getState().hide(id) }
  const Icon = ICON[tone]

  return (
    <div role={tone === 'info' ? 'note' : 'status'} data-testid={testId} data-notice={id}
      className={clsx('flex items-start gap-2 rounded border px-3 py-2 text-[11px] leading-snug', STYLE[tone], className)}>
      <Icon size={13} className={clsx('mt-px shrink-0', ICON_COLOUR[tone])} aria-hidden="true" />
      <div ref={body} className="flex-1 min-w-0">{children}</div>
      {(actions || hideable) && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 shrink-0 max-w-[45%]">
          {actions}
          {hideable && (
            <button type="button" onClick={hide} className="underline text-muted hover:text-white whitespace-nowrap">{t('notice.hide')}</button>
          )}
        </div>
      )}
      <button type="button" onClick={close} aria-label={t('notice.close')} title={t('notice.close')}
        className="-mr-1 -mt-0.5 p-0.5 shrink-0 text-muted hover:text-white"><X size={13} /></button>
    </div>
  )
}
