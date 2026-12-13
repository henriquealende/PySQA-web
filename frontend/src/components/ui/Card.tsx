import type { ReactNode } from 'react'
import clsx from 'clsx'

/**
 * The card of the work pages (issue #84): the same frame as the cards of the home page (rounded-xl, border, surface), a title row with optional
 * controls on the right, and a body. `fill` makes the body share the height left in a flex column (charts).
 */
export default function Card({ title, right, children, className, bodyClassName, fill = false, testId }: {
  title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; fill?: boolean; testId?: string
}) {
  return (
    <section data-testid={testId} className={clsx('rounded-xl border border-border bg-surface flex flex-col min-w-0', fill && 'sm:flex-1 sm:min-h-0', className)}>
      {(title || right) && (
        <header className="flex items-center gap-x-3 gap-y-1.5 flex-wrap px-3 pt-2 pb-1 text-[11px]">
          {title && <h3 className="text-xs font-semibold text-white whitespace-nowrap">{title}</h3>}
          {right && <div className="flex items-center gap-x-2 gap-y-1.5 flex-wrap flex-1 min-w-0 justify-end">{right}</div>}
        </header>
      )}
      <div className={clsx('min-w-0', fill && 'sm:flex-1 sm:min-h-0 flex flex-col', bodyClassName)}>{children}</div>
    </section>
  )
}
