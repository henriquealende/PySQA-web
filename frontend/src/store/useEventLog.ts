/**
 * The event log of this browser (issue #82): notifications (also the ones that fade), server and browser errors, calculations with their time,
 * Batch calculations that were not done and notices the user closed. Kept in localStorage (`pysqa.log`, the newest LOG_CAP events), never sent
 * anywhere unless the user attaches it to a bug report. Pure helpers: utils/eventLog.ts. Panel: components/EventLog.tsx.
 */
import { create } from 'zustand'
import { addEvent, parseStored, type LogEvent, type LogLevel } from '../utils/eventLog'

const KEY = 'pysqa.log'
const SEEN = 'pysqa.log.seen'

interface LogState {
  events: LogEvent[]
  seenAt: number
  add: (level: LogLevel, text: string) => void
  clear: () => void
  markSeen: () => void
  /** The log panel (menu of the header and of the phone); a notice can open it. */
  open: boolean
  setOpen: (open: boolean) => void
}

const read = (k: string): string | null => { try { return localStorage.getItem(k) } catch { return null } }
let timer: ReturnType<typeof setTimeout> | null = null
function save(events: LogEvent[]) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(events)) } catch { /* full or blocked: kept in memory only */ } }, 400)
}

export const useEventLog = create<LogState>((set, get) => ({
  events: parseStored(read(KEY)),
  seenAt: Number(read(SEEN)) || 0,
  add: (level, text) => {
    const events = addEvent(get().events, { level, text, t: Date.now() })
    if (events !== get().events) { set({ events }); save(events) }
  },
  clear: () => { set({ events: [] }); save([]) },
  open: false,
  setOpen: (open) => set({ open }),
  markSeen: () => { const seenAt = Date.now(); set({ seenAt }); try { localStorage.setItem(SEEN, String(seenAt)) } catch { /* not remembered */ } },
}))

/** Write an event from anywhere (outside React too). */
export const logEvent = (level: LogLevel, text: string) => useEventLog.getState().add(level, text)

// Errors the page did not catch: a bug, so they are worth keeping (the browser's own noise is left out)
if (typeof window !== 'undefined') {
  const noise = /ResizeObserver loop|Script error\.?$|AbortError|aborted/i
  window.addEventListener('error', (e) => { const m = e.message || String(e.error ?? ''); if (m && !noise.test(m)) logEvent('error', `JS: ${m}`) })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason
    const m = r instanceof Error ? `${r.name}: ${r.message}` : String(r ?? '')
    if (m && !noise.test(m)) logEvent('error', `JS: ${m}`)
  })
}
