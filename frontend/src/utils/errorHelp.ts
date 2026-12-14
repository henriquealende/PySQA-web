/**
 * Every error says what to do next (#117, epic #109). Pure: which kind of failure an error is, and the i18n key of the
 * sentence that tells the user the next step. `api/errors.ts` applies it to every server answer (`errorText`) and to any
 * error shown on screen (`messageOf`); `dev-tests/test_error_help.js` tests it.
 *
 * The server's own messages for a 400, 404, 410, 413 or a 503 "busy" already carry their advice (written in the backend,
 * `msg(pt, en)`), so nothing is added to them. What gets a next step is what the server could not explain: a crash (500),
 * a proxy page instead of an answer (502/504, an HTML page), invalid values (422), no answer at all (network), no space
 * in the browser.
 */

export type ErrorKind = 'offline' | 'network' | 'server' | 'gateway' | 'invalid' | 'quota' | 'other'

/** What we know about a failure. */
export interface ErrorFacts {
  status?: number          // HTTP status, when the server answered
  name?: string            // JS error name: TypeError (fetch got no answer), QuotaExceededError ...
  online?: boolean         // navigator.onLine
  hasDetail?: boolean      // the server sent its own sentence ({"detail": "..."})
}

export function kindOf(f: ErrorFacts): ErrorKind {
  if (f.status == null) {
    if (f.name === 'QuotaExceededError') return 'quota'
    if (f.name === 'TypeError') return f.online === false ? 'offline' : 'network'
    return 'other'
  }
  if (f.status === 500) return 'server'
  if (f.status === 502 || f.status === 504 || (f.status === 503 && !f.hasDetail)) return 'gateway'
  if (f.status === 422) return 'invalid'
  if (f.status >= 500 && !f.hasDetail) return 'server'
  return 'other'
}

/** The headline of a failure that has no sentence of its own (`err.<kind>`), or null when the error text is kept. */
export function headlineKey(kind: ErrorKind): string | null {
  return kind === 'offline' || kind === 'network' || kind === 'gateway' || kind === 'quota' ? `err.${kind}` : null
}

/** The next step (`err.next.<kind>`), or null when the message already says it. */
export function nextStepKey(kind: ErrorKind): string | null {
  return kind === 'other' ? null : `err.next.${kind}`
}

/** A proxy or platform error page (Render's 502, a captive portal) instead of the server's JSON: never shown as text. */
export function looksLikeHtml(text: string): boolean {
  return /^\s*(<!doctype html|<html|<head|<body|<\?xml)/i.test(text)
}

/** The message and its next step as one text, without repeating a step that is already there. */
export function withNextStep(message: string, next: string | null): string {
  const m = message.trim()
  if (!next) return m
  if (m.includes(next.trim())) return m
  const end = /[.!?…:)]$/.test(m) ? '' : '.'
  return `${m}${end} ${next}`
}
