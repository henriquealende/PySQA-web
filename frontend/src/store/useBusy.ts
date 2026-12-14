import { useEffect, useRef } from 'react'
import { create } from 'zustand'

/**
 * Work the user has to wait for (issue #103). Two kinds:
 * - `blocking`: the page waits (an upload, processing a file, opening a project, making a report). The whole window is
 *   dimmed and blurred and the animated cube says what is happening (`components/BusyOverlay.tsx`, once in `Layout`).
 * - panel work (a metric, a chart): only its own panel shows the cube (`components/BusyPanel.tsx`), the page stays usable
 *   (another file, another view, Cancel). It is counted here too, so the header cube works while anything runs.
 */
export interface BusyTask { id: number; label: string; detail?: string; since: number; blocking: boolean }

interface BusyState {
  tasks: BusyTask[]
  begin: (label: string, opts?: { detail?: string; blocking?: boolean }) => number
  update: (id: number, detail?: string) => void
  end: (id: number) => void
}

let next = 1

export const useBusy = create<BusyState>((set) => ({
  tasks: [],
  begin: (label, opts = {}) => {
    const id = next++
    set((s) => ({ tasks: [...s.tasks, { id, label, detail: opts.detail, since: Date.now(), blocking: opts.blocking ?? true }] }))
    return id
  },
  update: (id, detail) => set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, detail } : t)) })),
  end: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),
}))

/** Registers a wait while `active` is true (blocking by default); the detail follows its latest value. */
export function useBusyWhile(active: boolean, label: string, opts: { detail?: string; blocking?: boolean } = {}) {
  const blocking = opts.blocking ?? true
  const id = useRef(0)
  useEffect(() => {
    if (!active) return
    id.current = useBusy.getState().begin(label, { blocking, detail: opts.detail })
    return () => { useBusy.getState().end(id.current); id.current = 0 }
    // the label is fixed for one wait; the detail is updated below without restarting the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, blocking])
  useEffect(() => { if (active && id.current) useBusy.getState().update(id.current, opts.detail) }, [active, opts.detail])
}

/** What is being uploaded, for the wait: the names (up to three) and the total size. */
export function filesDetail(files: { name: string; size: number }[], locale: string, more: (n: number) => string): string {
  if (!files.length) return ''
  const mb = files.reduce((a, f) => a + f.size, 0) / 1e6
  const size = `${mb.toLocaleString(locale, { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`
  const names = files.slice(0, 3).map((f) => f.name).join(', ') + (files.length > 3 ? ` ${more(files.length - 3)}` : '')
  return `${names} · ${size}`
}

/** Runs `work` as a blocking wait with this label: for one-off actions (a button) rather than a state. */
export async function whileBusy<T>(label: string, work: () => Promise<T>, detail?: string): Promise<T> {
  const id = useBusy.getState().begin(label, { detail })
  try { return await work() } finally { useBusy.getState().end(id) }
}
