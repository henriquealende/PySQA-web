import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { useT } from '../../i18n'

/**
 * Help on demand (issue #84): an "i" that opens its text on click or tap (and closes with Esc, a click outside, scrolling or a second click).
 * Explanations longer than two lines go here instead of staying on screen. The text is drawn over the page (a portal with fixed position), so a
 * scrolling side panel does not cut it. `label` names what it explains, for screen readers.
 */
export default function InfoTip({ children, label, className, align = 'left', testId }: {
  children: ReactNode; label?: string; className?: string; align?: 'left' | 'right'; testId?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const id = useId()
  const name = label ? t('ui.infoAbout', { what: label }) : t('ui.info')

  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const w = Math.min(288, window.innerWidth * 0.8)
    const h = pop.current?.offsetHeight ?? 0
    let left = align === 'right' ? r.right - w : r.left
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
    let top = r.bottom + 6
    if (h && top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6)      // no room below: open upwards
    setPos({ left, top })
  }, [open, align])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { const n = e.target as Node; if (!btn.current?.contains(n) && !pop.current?.contains(n)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus() } }
    const away = (e: Event) => { if (!pop.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key, true)
    window.addEventListener('scroll', away, true)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', away, true); window.removeEventListener('resize', away)
    }
  }, [open])

  return (
    <span className={clsx('inline-flex align-middle', className)}>
      <button ref={btn} type="button" onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); setPos(null) }} aria-expanded={open} aria-controls={open ? id : undefined}
        data-testid={testId} aria-label={name} title={name}
        className={clsx('info-tip grid place-items-center shrink-0 w-4 h-4 rounded-full border text-[10px] font-semibold leading-none transition-colors',
          open ? 'border-teal text-teal' : 'border-border text-muted hover:text-white hover:border-slate-400')}>i</button>
      {open && createPortal(
        <span ref={pop} id={id} role="note" data-testid={testId ? `${testId}-text` : undefined}
          style={{ left: pos?.left ?? -9999, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
          className="fixed z-[80] w-72 max-w-[80vw] rounded-lg border border-border bg-panel shadow-xl p-3 text-[12px] leading-snug text-slate-200 text-left whitespace-normal">
          {children}
        </span>, document.body)}
    </span>
  )
}
