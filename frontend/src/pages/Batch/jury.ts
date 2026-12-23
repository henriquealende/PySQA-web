/**
 * Answers of a listening test as a column of the Batch (issue #27), pure: tested by dev-tests/test_jury.js.
 *
 * The score of each sound comes from a test of the Listening test page (this browser's IndexedDB) or from a CSV
 * (name; score) of a test run elsewhere. Paired comparison gives the Bradley–Terry scale: ln π by default, the
 * interval scale of the model (P(i over j) = π_i / (π_i + π_j), so ln π_i − ln π_j is a logit), or π itself;
 * the 0–10 scale gives the mean rating; the semantic differential, the mean of one adjective pair (1–7).
 * Only finished sessions count. Sounds are matched to the Batch files by name (without extension, case and separators).
 */
import type { JurySession, JuryTest } from '../Jury/model'
import { adjectivePick, analyzePaired, analyzeRatings, scalePick } from '../Jury/juryStats'

export type JuryScaleKind = 'logbt' | 'bt' | 'scale' | 'semantic' | 'csv'

export interface JuryItem { name: string; value: number | null; ci?: [number, number] | null }

export interface JuryScores {
  source: 'test' | 'csv'
  label: string              // test title or CSV file name
  kind: JuryScaleKind
  adjective?: [string, string]
  question?: string
  listeners: number | null
  excludedFlagged?: number   // paired: listeners left out for ζ < 0.5
  /** Paired: the plain Bradley–Terry scale does not exist (a sound won or lost every comparison); estimated with pseudo-counts. */
  regularized?: boolean
  /** Paired: the compared pairs do not link every sound; no score is given (the groups are not comparable). */
  disconnected?: boolean
  items: JuryItem[]
  /** CSV: line numbers left out (no number, or "name,3,5": a decimal comma that cannot be told from a third column). */
  skipped?: { line: number; reason: 'ambiguous' | 'number' }[]
}

/** The scores and, per Batch file (audio_id), the index of the sound that file is (null: none). */
export interface BatchJury extends JuryScores { map: Record<string, number | null> }

export const JURY_KEY = 'jury'
export const isJuryKey = (k: string) => k === JURY_KEY

/** "Sound_01.WAV", "sound 01.flac" and "sound-01" are the same name. */
export function baseName(name: string): string {
  return name.split(/[\\/]/).pop()!.replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase().replace(/[\s_\-.]+/g, ' ').trim()
}

/** Each file gets the sound with the same name, if there is one. */
export function autoMatch(items: { name: string }[], files: { audio_id: string; name: string }[]): Record<string, number | null> {
  const byName = new Map<string, number>()
  items.forEach((it, i) => { const b = baseName(it.name); if (!byName.has(b)) byName.set(b, i) })
  return Object.fromEntries(files.map((f) => [f.audio_id, byName.get(baseName(f.name)) ?? null]))
}

export interface FromTestOptions { kind?: 'logbt' | 'bt'; adjective?: number; excludeFlagged?: boolean }

/** The score of each sound of a test, from its finished sessions. */
export function scoresFromTest(test: JuryTest, sessions: JurySession[], opt: FromTestOptions = {}): JuryScores {
  // the researcher's exclusions on the Results tab count here too
  const done = sessions.filter((s) => s.testId === test.id && !!s.finished && !s.excluded)
  const n = test.stimuli.length
  const base = { source: 'test' as const, label: test.title, question: test.question }
  if (test.method === 'paired') {
    const all = analyzePaired(n, done, () => true, 0)
    const flagged = new Set(all.perListener.filter((l) => l.flagged).map((l) => l.id))
    const r = opt.excludeFlagged && flagged.size ? analyzePaired(n, done, (s) => !flagged.has(s.id), 0) : all
    const kind = opt.kind ?? 'logbt'
    const items = test.stimuli.map((st, i) => {
      const pi = r.listeners && !r.disconnected ? r.scale[i] : NaN
      // with the pseudo-counts every sound has π > 0 (also one never chosen), so the extremes stay in the regression
      const value = !Number.isFinite(pi) ? null : kind === 'bt' ? pi : pi > 1e-12 ? Math.log(pi) : null
      return { name: st.name, value }
    })
    const listeners = r.listeners > 0
    return {
      ...base, kind, listeners: r.listeners, excludedFlagged: opt.excludeFlagged ? flagged.size : 0,
      regularized: listeners && r.regularized, disconnected: listeners && r.disconnected, items,
    }
  }
  if (test.method === 'scale') {
    const r = analyzeRatings(n, done, scalePick)
    return { ...base, kind: 'scale', listeners: r.listeners, items: test.stimuli.map((st, i) => ({ name: st.name, value: r.perStimulus[i].mean, ci: r.perStimulus[i].ci })) }
  }
  const k = Math.min(Math.max(opt.adjective ?? 0, 0), Math.max(test.adjectives.length - 1, 0))
  const r = analyzeRatings(n, done, adjectivePick(k))
  return {
    ...base, kind: 'semantic', adjective: test.adjectives[k], listeners: r.listeners,
    items: test.stimuli.map((st, i) => ({ name: st.name, value: r.perStimulus[i].mean, ci: r.perStimulus[i].ci })),
  }
}

/** Splits one CSV line on `sep`, keeping separators inside double quotes ("" is a quote). */
export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = '', quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') quoted = true
    else if (c === sep) { out.push(cur.trim()); cur = '' }
    else cur += c
  }
  out.push(cur.trim())
  return out
}

/** A number written with a decimal point or a decimal comma (not both, no thousands separator). */
function readNumber(txt: string): number {
  const s = txt.trim()
  if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)([eE][-+]?\d+)?$/.test(s)) return NaN
  return Number(s.replace(',', '.'))
}

/**
 * A CSV with the name of each sound and its score: "name;score", "name,score" or tab separated, an optional header,
 * lines starting with # ignored. A decimal comma is read with ";" or tab, or inside quotes with "," ("name,\"3,5\"");
 * "name,3,5" is ambiguous (3.5, or 3 and a third column?) and is left out and reported, never read as 3.
 * Null when no line has a name and a number.
 */
export function parseScoresCsv(text: string, label: string): JuryScores | null {
  const items: JuryItem[] = []
  const skipped: NonNullable<JuryScores['skipped']> = []
  let sawHeader = false
  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, k) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ','
    const parts = splitCsvLine(line, sep)
    if (parts.length < 2 || !parts[0]) return
    if (sep === ',' && parts.length === 3 && /^\d+$/.test(parts[1]) && /^\d+$/.test(parts[2])) {
      skipped.push({ line: k + 1, reason: 'ambiguous' }); return
    }
    const v = parts[1] === '' ? NaN : readNumber(parts[1])
    if (!Number.isFinite(v)) {
      // the first line without a number is the header; any later one is reported
      if (items.length || sawHeader) skipped.push({ line: k + 1, reason: 'number' })
      sawHeader = true
      return
    }
    items.push({ name: parts[0], value: v })
  })
  return items.length ? { source: 'csv', label, kind: 'csv', listeners: null, items, ...(skipped.length ? { skipped } : {}) } : null
}

/** The jury score of a Batch file, or null. */
export function juryValue(j: BatchJury | null, audioId: string): number | null {
  if (!j) return null
  const i = j.map[audioId]
  return i == null ? null : j.items[i]?.value ?? null
}
