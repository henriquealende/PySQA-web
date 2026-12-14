import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Logo from './Logo'
import { useBusy } from '../store/useBusy'
import { useT } from '../i18n'

const SHOW_AFTER_MS = 250       // a wait shorter than this never flashes the overlay
const CLOCK_AFTER_S = 3         // the seconds count appears once the wait is long enough to wonder about

/**
 * The page-wide wait (issue #103): the window dimmed and blurred, the PySQA cube lighting its faces in turn, what is being
 * done and for how long. Rendered once in `Layout`; it shows the latest blocking task of `store/useBusy.ts`. It is a modal
 * dialog for assistive technology and for the keyboard shortcuts, which stay off while it is up.
 */
export default function BusyOverlay() {
  const t = useT()
  const task = useBusy((s) => [...s.tasks].reverse().find((x) => x.blocking))
  const [shown, setShown] = useState(false)
  const [, tick] = useState(0)

  useEffect(() => {
    if (!task) { setShown(false); return }
    const left = SHOW_AFTER_MS - (Date.now() - task.since)
    if (left <= 0) { setShown(true); return }
    const id = window.setTimeout(() => setShown(true), left)
    return () => window.clearTimeout(id)
  }, [task])

  useEffect(() => {
    if (!task || !shown) return
    const id = window.setInterval(() => tick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [task, shown])

  if (!task || !shown) return null
  const secs = Math.floor((Date.now() - task.since) / 1000)
  return createPortal(
    <div role="dialog" aria-modal="true" aria-busy="true" aria-label={task.label} data-testid="busy-overlay"
      className="busy-overlay fixed inset-0 z-[65] flex items-center justify-center bg-dark/60 backdrop-blur-sm">
      <div className="flex max-w-xs flex-col items-center gap-4 px-6 text-center" role="status" aria-live="polite">
        <Logo state="working" intro={false} className="h-20 w-20" />
        <p className="text-sm font-semibold text-white">{task.label}</p>
        {task.detail && <p className="text-xs text-muted break-words">{task.detail}</p>}
        <p className="h-4 text-xs text-muted tabular-nums">{secs >= CLOCK_AFTER_S ? t('busy.elapsed', { s: secs }) : ''}</p>
      </div>
    </div>,
    document.body,
  )
}
