import type { ReactNode } from 'react'
import Logo from './Logo'

/**
 * The wait inside one panel (a chart, a metric) (issue #103): the animated cube, a label and whatever the caller adds
 * (progress, Cancel). The rest of the page stays usable; the panel's wait is registered with `useBusyWhile(..., { blocking: false })`
 * by its caller so the header cube works too.
 */
export default function BusyPanel({ label, children, small = false }: { label: ReactNode; children?: ReactNode; small?: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center h-full" role="status" aria-live="polite" data-testid="busy-panel">
      <Logo state="working" intro={false} className={small ? 'h-9 w-9' : 'h-14 w-14'} />
      <div className="text-xs text-muted">{label}</div>
      {children}
    </div>
  )
}
