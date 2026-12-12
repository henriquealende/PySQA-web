import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'

/**
 * Fades and lifts its content in the first time it scrolls into view. With animations reduced (system setting or
 * Settings), index.css shows it at once. Without IntersectionObserver it is shown at once too.
 */
export default function Reveal({ children, className, delay = 0, as: Tag = 'div' }: {
  children: ReactNode; className?: string; delay?: number; as?: 'div' | 'li' | 'section'
}) {
  const ref = useRef<HTMLElement | null>(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect() }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return (
    <Tag ref={ref as never} className={clsx('home-reveal', seen && 'is-in', className)} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </Tag>
  )
}
