/** Shared pieces of the animated figures of the Documentation: language helper, ticker, controls, small signal tools. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Pause, Play } from 'lucide-react'
import clsx from 'clsx'
import { useLang } from '../../i18n'

/** `l(pt, en)` picks the text of the active language; `n` formats a number with its decimal mark. */
export function useL() {
  const en = useLang((s) => s.lang) === 'en'
  const l = <T,>(pt: T, enText: T): T => (en ? enText : pt)
  const n = (v: number, d = 0) => v.toLocaleString(en ? 'en-US' : 'pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
  return { l, n, en }
}

const reducedMotion = () =>
  document.documentElement.dataset.motion === 'reduce' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * A clock for an animation: `t` in seconds, advancing `fps` times a second while the figure is on screen and playing.
 * With reduced motion (system or Settings) it starts paused.
 */
export function useTicker(fps = 20) {
  const [playing, setPlaying] = useState(() => !reducedMotion())
  const [t, setT] = useState(0)
  const [visible, setVisible] = useState(false)
  const observer = useRef<IntersectionObserver | null>(null)
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect()
    if (!el) return
    observer.current = new IntersectionObserver(([e]) => setVisible(e.isIntersecting))
    observer.current.observe(el)
  }, [])
  useEffect(() => {
    if (!playing || !visible) return
    const timer = window.setInterval(() => setT((v) => v + 1 / fps), 1000 / fps)
    return () => window.clearInterval(timer)
  }, [playing, visible, fps])
  return { ref, t, setT, playing, setPlaying, toggle: () => setPlaying((p) => !p) }
}

export function PlayButton({ playing, onClick }: { playing: boolean; onClick: () => void }) {
  const { l } = useL()
  const Icon = playing ? Pause : Play
  return (
    <button type="button" onClick={onClick} aria-pressed={playing}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-field bg-panel text-fg hover:border-teal">
      <Icon size={13} aria-hidden="true" />{playing ? l('Pausar', 'Pause') : l('Animar', 'Play')}
    </button>
  )
}

export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={clsx('px-3 py-1.5 rounded text-xs font-medium border transition-colors',
            value === o.value ? 'bg-teal text-dark border-teal' : 'bg-panel border-field text-fg hover:border-teal')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Range({ label, value, min, max, step = 1, show, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; show: string; onChange: (v: number) => void
}) {
  return (
    <label className="flex items-center gap-3 text-xs text-muted">
      <span className="w-40 shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="accent-teal flex-1 min-w-24 max-w-64" aria-label={label} />
      <span className="text-fg font-semibold tabular-nums w-20">{show}</span>
    </label>
  )
}

export function Stats({ items }: { items: { title: string; value: ReactNode; hint?: string }[] }) {
  return (
    <dl className="grid grid-cols-2 md:grid-cols-4 gap-2">
      {items.map((s) => (
        <div key={s.title} className="rounded-lg bg-panel/60 border border-border px-3 py-2">
          <dt className="text-muted text-[12px]">{s.title}</dt>
          <dd className="text-fg text-sm font-semibold tabular-nums">{s.value}</dd>
          {s.hint && <dd className="text-muted text-[11px] leading-snug">{s.hint}</dd>}
        </div>
      ))}
    </dl>
  )
}

/** In-place radix-2 FFT (the length must be a power of two). */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len >> 1; k++) {
        const c = Math.cos(ang * k), s = Math.sin(ang * k), a = i + k, b = a + (len >> 1)
        const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
      }
    }
  }
}

/** Repeatable noise for the figures (mulberry32 + Box-Muller). */
export function gaussian(seed: number) {
  let a = seed >>> 0
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u())
}
