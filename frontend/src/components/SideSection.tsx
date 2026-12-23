import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import clsx from 'clsx'

const OPEN_SECTION = 'pysqa:open-section'
export const openSection = (id: string) => window.dispatchEvent(new CustomEvent(OPEN_SECTION, { detail: id }))

const key = (id: string) => `pysqa.sect.${id}`

/** A block of the side panel that can be folded. Remembers open/closed per id; `summary` is shown while it is closed. */
export default function SideSection({ id, title, defaultOpen = true, summary, children }: {
  id: string; title: string; defaultOpen?: boolean; summary?: ReactNode; children: ReactNode
}) {
  const [open, setOpen] = useState(() => {
    try { const v = localStorage.getItem(key(id)); if (v === '1' || v === '0') return v === '1' } catch { /* storage blocked */ }
    return defaultOpen
  })
  const toggle = () => setOpen(o => {
    try { localStorage.setItem(key(id), o ? '0' : '1') } catch { /* storage blocked */ }
    return !o
  })
  const panel = `sect-${id}`
  const box = useRef<HTMLElement>(null)
  // openSection(id): a link to a folded section opens it and brings it into view
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent).detail !== id) return
      setOpen(true)
      window.setTimeout(() => box.current?.scrollIntoView({ block: 'start' }), 60)
    }
    window.addEventListener(OPEN_SECTION, on)
    return () => window.removeEventListener(OPEN_SECTION, on)
  }, [id])

  return (
    <section ref={box} className="border-t border-border first:border-t-0 pt-3">
      <button
        type="button" onClick={toggle} aria-expanded={open} aria-controls={panel}
        className="eyebrow w-full flex items-center gap-2 py-1 hover:text-fg transition-colors rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal"
      >
        <span>{title}</span>
        {!open && summary && <span className="ml-auto font-normal normal-case tracking-normal text-[11px] text-teal truncate">{summary}</span>}
        <ChevronDown size={14} aria-hidden="true" className={clsx('shrink-0 transition-transform', !open && '-rotate-90', !(!open && summary) && 'ml-auto')} />
      </button>
      {open && <div id={panel} className="pt-3 space-y-4">{children}</div>}
    </section>
  )
}
