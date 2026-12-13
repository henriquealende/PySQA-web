import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { useT } from '../../i18n'

/**
 * The "start here" card of a page with nothing loaded yet (issue #84): the same on every page.
 * Eyebrow, title, up to three numbered steps, the actions (primary first) and a note. With `onDrop`, files can be dropped anywhere on the card.
 */
export default function EmptyState({ title, steps, actions, note, onDrop, testId, className }: {
  title: string
  steps: string[]
  actions?: ReactNode
  note?: ReactNode
  onDrop?: (files: FileList) => void
  testId?: string
  className?: string
}) {
  const t = useT()
  const [dragging, setDragging] = useState(false)
  const drop = onDrop ? {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDragging(true) },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDragging(false); onDrop(e.dataTransfer.files) },
  } : {}
  return (
    <section data-testid={testId} {...drop}
      className={clsx('w-full max-w-[620px] rounded-xl border p-6 sm:p-8 flex flex-col gap-5 transition-colors',
        dragging ? 'border-teal bg-teal/10' : 'border-border bg-surface bg-gradient-to-br from-teal/10 via-surface via-45% to-orange/[0.08]', className)}>
      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal">{t('ui.startHere')}</span>
        <h2 className="text-[22px] leading-tight font-semibold text-white">{title}</h2>
      </div>
      <ol className="flex flex-col gap-2.5">
        {steps.map((s, i) => (
          <li key={i} className="flex items-start gap-3 text-[14px] text-slate-300">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-teal/60 text-[11px] text-teal" aria-hidden="true">{i + 1}</span>
            <span className="pt-px">{s}</span>
          </li>
        ))}
      </ol>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {note && <div className="text-[11px] text-muted">{note}</div>}
    </section>
  )
}
