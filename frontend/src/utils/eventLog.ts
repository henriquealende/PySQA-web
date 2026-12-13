/**
 * The event log (issue #82), pure part: what an event is, how the list grows, how it is filtered, written as text and cut for a bug report.
 * The store that keeps it in this browser is store/useEventLog.ts. Tested by dev-tests/test_event_log.js.
 */

export type LogLevel = 'error' | 'warn' | 'info' | 'calc'
export const LOG_LEVELS: LogLevel[] = ['error', 'warn', 'calc', 'info']

export interface LogEvent {
  id: number
  t: number              // ms since 1970
  level: LogLevel
  text: string
  n?: number             // the same event repeated n times in a row
}

export const LOG_CAP = 500
/** The same text again within this time is counted on the previous line instead of a new one. */
export const REPEAT_MS = 5000
const MAX_TEXT = 600

const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT)

/** Add an event at the end; the oldest go when there are more than `cap`. A repeat (same level and text, or an error toast that only repeats the
 *  server error just logged) within REPEAT_MS bumps the last line's count. */
export function addEvent(list: LogEvent[], ev: { level: LogLevel; text: string; t: number }, cap = LOG_CAP): LogEvent[] {
  const text = clean(ev.text)
  if (!text) return list
  const last = list[list.length - 1]
  if (last && ev.t - last.t <= REPEAT_MS && last.level === ev.level && (last.text === text || (ev.level === 'error' && last.text.endsWith(text)))) {
    if (last.text !== text) return list                 // the toast only repeats the server error already on the line
    return [...list.slice(0, -1), { ...last, n: (last.n ?? 1) + 1 }]
  }
  const id = (last?.id ?? 0) + 1
  const out = [...list, { id, t: ev.t, level: ev.level, text }]
  return out.length > cap ? out.slice(out.length - cap) : out
}

export type LogFilter = 'all' | LogLevel
export const filterEvents = (list: LogEvent[], f: LogFilter): LogEvent[] => (f === 'all' ? list : list.filter((e) => e.level === f))

/** Errors and warnings newer than the last time the log was opened. */
export const unseen = (list: LogEvent[], seenAt: number): number => list.filter((e) => e.t > seenAt && (e.level === 'error' || e.level === 'warn')).length

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
/** Local date and time, YYYY-MM-DD HH:MM:SS (the log is read by the person who made it, in their time zone). */
export function stamp(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** The log as plain text, oldest first, one event per line. `labels` names the levels in the user's language. */
export function formatLog(list: LogEvent[], labels: Record<LogLevel, string>): string {
  return list.map((e) => `${stamp(e.t)}  ${labels[e.level].padEnd(8)}${e.text}${e.n && e.n > 1 ? ` (×${e.n})` : ''}`).join('\n')
}

/** The newest lines that fit in `max` characters (a bug report has a size limit); the cut is said on the first line. */
export function tailForReport(text: string, max: number, cutNote: string): string {
  if (text.length <= max) return text
  const lines = text.split('\n')
  const out: string[] = []
  let size = cutNote.length + 1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (size + lines[i].length + 1 > max) break
    out.unshift(lines[i]); size += lines[i].length + 1
  }
  return [cutNote, ...out].join('\n')
}

/** Read a stored list, keeping only well-formed events (localStorage can hold anything). */
export function parseStored(raw: string | null): LogEvent[] {
  try {
    const v = JSON.parse(raw ?? '[]')
    if (!Array.isArray(v)) return []
    return v.filter((e) => e && typeof e.id === 'number' && typeof e.t === 'number' && LOG_LEVELS.includes(e.level) && typeof e.text === 'string')
      .slice(-LOG_CAP).map((e) => ({ id: e.id, t: e.t, level: e.level, text: clean(e.text), ...(e.n > 1 ? { n: Math.floor(e.n) } : {}) }))
  } catch { return [] }
}

/** A notice is dismissed by its id plus a signature of what it says: the same notice with new content (another file, another run) shows again. */
export function noticeKey(id: string, signature?: string): string {
  if (!signature) return id
  let h = 5381
  for (let i = 0; i < signature.length; i++) h = ((h << 5) + h + signature.charCodeAt(i)) >>> 0
  return `${id}#${h.toString(36)}`
}
