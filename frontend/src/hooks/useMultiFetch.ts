import { useEffect, useRef, useState } from 'react'
import { SessionExpiredError, isAbort } from '../api/audioApi'
import { messageOf } from '../api/errors'

export type Slot<T> =
  | { status: 'loading'; stamp: string }
  | { status: 'done'; data: T; stamp: string }
  | { status: 'error'; error: string; expired: boolean; stamp: string }

/**
 * Loads one result per file, in parallel (or `limit` at a time, in the order of `ids`), and keeps what each file already has: adding a file to the
 * comparison only asks for the new one. `stamp` says which request the results belong to (the options of the view, the calibrations, the
 * sections ...): when it changes, everything is asked again (the answers are cached in api/viewCache.ts, so the ones that did not change are instant).
 * Leaving the view or changing `ids`/`stamp` aborts what is still on its way.
 */
export function useMultiFetch<T>(
  ids: string[],
  stamp: (id: string) => string,
  load: (id: string, signal: AbortSignal) => Promise<T>,
  opts: { limit?: number } = {},
): Record<string, Slot<T>> {
  const [slots, setSlots] = useState<Record<string, Slot<T>>>({})
  const ref = useRef(slots)
  ref.current = slots
  const loadRef = useRef(load)
  loadRef.current = load
  const key = ids.map((id) => `${id}#${stamp(id)}`).join('|')
  const limit = opts.limit ?? Infinity

  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    const todo = ids.filter((id) => ref.current[id]?.stamp !== stamp(id) || ref.current[id]?.status === 'error')
    // Forget the files that left, and mark the ones to load
    setSlots((prev) => {
      const next: Record<string, Slot<T>> = {}
      for (const id of ids) next[id] = todo.includes(id) ? { status: 'loading', stamp: stamp(id) } : prev[id]
      return next
    })
    let cursor = 0
    const worker = async () => {
      while (alive && cursor < todo.length) {
        const id = todo[cursor++]
        const st = stamp(id)
        try {
          const data = await loadRef.current(id, ctrl.signal)
          if (alive) setSlots((p) => ({ ...p, [id]: { status: 'done', data, stamp: st } }))
        } catch (e) {
          if (alive && !isAbort(e)) setSlots((p) => ({ ...p, [id]: { status: 'error', error: messageOf(e), expired: e instanceof SessionExpiredError, stamp: st } }))
        }
      }
    }
    for (let i = 0; i < Math.min(limit, todo.length); i++) void worker()
    return () => { alive = false; ctrl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // A slot that belongs to an older request (the options changed since) counts as loading until the effect has replaced it
  const out: Record<string, Slot<T>> = {}
  for (const id of ids) { const sl = slots[id]; const st = stamp(id); out[id] = sl && sl.stamp === st ? sl : { status: 'loading', stamp: st } }
  return out
}

export const slotData = <T,>(s: Slot<T> | undefined): T | null => (s?.status === 'done' ? s.data : null)
