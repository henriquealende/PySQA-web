/**
 * The tutorial cards (#112): which tour is open, which ones this browser has already seen, and whether the user turned
 * the automatic opening off (localStorage `pysqa.tours`; Settings bring them back). Pure rules in `utils/tours.ts`.
 */
import { create } from 'zustand'
import { parseMemory, shouldAutoOpen, type TourId, type TourMemory } from '../utils/tours'

const KEY = 'pysqa.tours'

function read(): TourMemory {
  try { return parseMemory(localStorage.getItem(KEY)) } catch { return { seen: [], off: false } }
}

function write(m: TourMemory) {
  try { localStorage.setItem(KEY, JSON.stringify(m)) } catch { /* not remembered: shown again next visit */ }
}

interface ToursState extends TourMemory {
  open: TourId | null
  /** Opens a tour (the help button, or the first visit). */
  start: (id: TourId) => void
  /** Closes the open tour and remembers it as seen. */
  finish: () => void
  /** True when the tour should open by itself now. */
  wants: (id: TourId) => boolean
  setOff: (off: boolean) => void
  /** Forget the tours seen, so each opens again on its page. */
  resetSeen: () => void
}

export const useTours = create<ToursState>((set, get) => ({
  ...read(),
  open: null,
  start: (id) => set({ open: id }),
  finish: () => {
    const { open, seen, off } = get()
    if (!open) return
    const m = { seen: seen.includes(open) ? seen : [...seen, open], off }
    write(m)
    set({ ...m, open: null })
  },
  wants: (id) => get().open == null && shouldAutoOpen(get(), id),
  setOff: (off) => { const m = { seen: get().seen, off }; write(m); set(m) },
  resetSeen: () => { const m = { seen: [], off: false }; write(m); set(m) },
}))
