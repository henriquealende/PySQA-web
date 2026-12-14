/**
 * Tips on a touch screen (#114): rest a finger on a button for a moment and its tip (the `title` a mouse shows on
 * hover, or the name of an icon-only button) appears above it. The tap that follows the rest is not taken as a
 * click. Rendered once in Layout; pure placement in `utils/touchTip.ts`.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { HOLD_MS, MOVE_PX, SHOW_MS, placeTip, tipText } from '../utils/touchTip'

interface Tip { text: string; target: DOMRect }

export default function TouchTips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const bubble = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer = 0, hide = 0, start: { x: number; y: number } | null = null, shownAt = 0, swallowUntil = 0
    const clear = () => { window.clearTimeout(timer); timer = 0 }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return clear()
      const el = (e.target as Element | null)?.closest?.('[title], button[aria-label], a[aria-label], [role="button"][aria-label]') as HTMLElement | null
      if (!el || el.closest('input, textarea, select, [contenteditable="true"]')) return
      const text = tipText(el.getAttribute('title'), el.getAttribute('aria-label'), el.innerText || '')
      if (!text) return
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      clear()
      timer = window.setTimeout(() => {
        window.clearTimeout(hide)
        shownAt = Date.now()
        setPos(null)
        setTip({ text, target: el.getBoundingClientRect() })
      }, HOLD_MS)
    }
    const onMove = (e: TouchEvent) => {
      if (!start || !timer) return
      const t = e.touches[0]
      if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > MOVE_PX) clear()
    }
    const onEnd = () => {
      clear()
      if (shownAt) {
        swallowUntil = Date.now() + 600            // only the click this very finger ends with
        window.clearTimeout(hide); hide = window.setTimeout(() => { setTip(null); shownAt = 0 }, SHOW_MS)
      }
    }
    // the finger rested to read the tip: the click it ends with must not press the button
    const onClick = (e: MouseEvent) => {
      if (Date.now() < swallowUntil) { e.preventDefault(); e.stopPropagation(); swallowUntil = 0 }
    }
    const onScroll = () => { clear(); setTip(null); shownAt = 0 }
    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: true })
    document.addEventListener('touchend', onEnd, { passive: true })
    document.addEventListener('touchcancel', onEnd, { passive: true })
    document.addEventListener('click', onClick, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      clear(); window.clearTimeout(hide)
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onEnd)
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [])

  useLayoutEffect(() => {
    if (!tip || !bubble.current) return
    const b = bubble.current.getBoundingClientRect()
    const r = tip.target
    setPos(placeTip({ left: r.left, top: r.top, width: r.width, height: r.height }, { width: b.width, height: b.height }, { width: window.innerWidth, height: window.innerHeight }))
  }, [tip])

  if (!tip) return null
  return (
    <div ref={bubble} role="tooltip" data-testid="touch-tip"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      className="fixed z-[80] max-w-[min(18rem,calc(100vw-12px))] rounded-lg border border-border bg-panel px-2.5 py-1.5 text-xs text-white shadow-2xl pointer-events-none tour-fade">
      {tip.text}
    </div>
  )
}
