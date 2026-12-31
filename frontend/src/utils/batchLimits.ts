import type { BatchLimit } from '../types'

/** pass / fail against a limit; none: no limit set; missing: there is a limit but no value (nothing was computed); unjudged: there
 *  is a value, or a limit of a target set, that may not be compared (`guardRow` says why). */
export type Verdict = 'pass' | 'fail' | 'none' | 'missing' | 'unjudged'

/**
 * The metrics whose Batch values do not change with the gain of the signal, so they are judged also on an uncalibrated file (#409).
 * Measured, not assumed: `dev-tests/test_level_independent.py` runs each on the same signals from +20 to -80 dB and reads this list.
 * Not here: loudness, sharpness, roughness, fluctuation strength and both tonalities change with the level, and TNR / PR only find
 * a tone above the threshold of hearing. A metric goes in only with that test passing.
 */
export const LEVEL_INDEPENDENT_METRICS: readonly string[] = ['tonal_audibility', 'modulation_spectrum', 'ipm']

export function hasLimit(lim?: BatchLimit | null): boolean {
  return !!lim && (lim.min != null || lim.max != null)
}

export function judge(value: number | null | undefined, lim?: BatchLimit | null): Verdict {
  if (!lim || !hasLimit(lim)) return 'none'
  if (value == null || !Number.isFinite(value)) return 'missing'
  if (lim.min != null && value < lim.min) return 'fail'
  if (lim.max != null && value > lim.max) return 'fail'
  return 'pass'
}

/** A bound no dBFS level can reach (0 dBFS = full-scale sine; a square wave with A weighting stays under +5): the number was meant
 *  in dB SPL, so on a column in dBFS it judges nothing (#409). */
const MAX_DBFS = 6
export const aboveFullScale = (lim?: BatchLimit | null): boolean => (lim?.min ?? -Infinity) > MAX_DBFS || (lim?.max ?? -Infinity) > MAX_DBFS

/** The verdict of one cell, from the guarded row and the reason its value may not be compared, if any. */
export const cellVerdict = (value: number | null | undefined, lim?: BatchLimit | null, blocked?: string): Verdict =>
  (blocked && hasLimit(lim) ? 'unjudged' : judge(value, lim))

/** The verdict of a whole row: one failed limit fails it; a value not judged or missing stops it from passing. */
export function judgeRow(row: Record<string, any>, keys: string[], limits: Record<string, BatchLimit>,
  blocked: Record<string, string> = {}): Verdict {
  let any = false
  let missing = false
  let unjudged = false
  for (const k of keys) {
    const v = cellVerdict(row[k], limits[k], blocked[k])
    if (v === 'fail') return 'fail'
    if (v === 'pass') any = true
    if (v === 'missing') missing = true
    if (v === 'unjudged') unjudged = true
  }
  if (unjudged) return 'unjudged'
  if (missing) return 'missing'
  return any ? 'pass' : 'none'
}

/** "≥ 2 and ≤ 5", "≤ 5" or "≥ 2": how a limit reads in a note. */
export function describeLimit(lim: BatchLimit, locale: string): string {
  const f = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 6 })
  const parts: string[] = []
  if (lim.min != null) parts.push(`≥ ${f(lim.min)}`)
  if (lim.max != null) parts.push(`≤ ${f(lim.max)}`)
  return parts.join(' / ')
}
