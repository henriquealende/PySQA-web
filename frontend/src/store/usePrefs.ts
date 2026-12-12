/**
 * Preferences of this browser, chosen in the header's Settings menu and kept in localStorage.
 *
 * - motion: 'auto' follows the system (prefers-reduced-motion); 'reduce' turns the decorative animations off everywhere
 *   (`html[data-motion=reduce]` in index.css).
 * - startPage: what the address `/` opens: the home page or straight into Post-Processing.
 */
import { create } from 'zustand'

export type MotionPref = 'auto' | 'reduce'
export type StartPage = 'home' | 'post-processing'

const KEY = 'pysqa.prefs'

interface Prefs { motion: MotionPref; startPage: StartPage }
interface PrefsState extends Prefs {
  setMotion: (m: MotionPref) => void
  setStartPage: (p: StartPage) => void
}

function read(): Prefs {
  const prefs: Prefs = { motion: 'auto', startPage: 'home' }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (saved.motion === 'reduce') prefs.motion = 'reduce'
    if (saved.startPage === 'post-processing') prefs.startPage = 'post-processing'
  } catch { /* storage blocked or damaged: defaults */ }
  return prefs
}

function apply(p: Prefs) {
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = p.motion
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* not remembered */ }
}

export const usePrefs = create<PrefsState>((set, get) => ({
  ...read(),
  setMotion: (motion) => { set({ motion }); apply({ motion, startPage: get().startPage }) },
  setStartPage: (startPage) => { set({ startPage }); apply({ motion: get().motion, startPage }) },
}))

if (typeof document !== 'undefined') document.documentElement.dataset.motion = usePrefs.getState().motion

/** True when animations should be skipped: the user's choice here or the system setting. */
export function reduceMotion(): boolean {
  if (usePrefs.getState().motion === 'reduce') return true
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
