// What fits on the server, decided in the browser from the table of GET /api/limits/table (the same cost model the server's refusals use,
// see backend/utils/limits.py). Pure functions: dev-tests/test_fits.js runs them under Node.

export interface LimitsMetric {
  label: string
  fits_s_48k: number | null                 // longest 48 kHz audio that fits now (null: no limit applies)
  bound: 'time' | 'memory' | null           // the limit that sets it
  time: [number, number] | null             // expected time: fixed s, s per second of 48 kHz audio (null: quick, not modelled)
  memory: [number, number] | null           // base MB, MB per second of 48 kHz audio
  recorded_s_per_audio_s: number | null     // average of the real runs on this server
}
export interface LimitsTable {
  enabled: boolean
  memory_limit_mb: number | null
  free_mb: number | null
  max_compute_s: number | null
  max_audio_seconds: number | null
  safety: number
  metrics: Record<string, LimitsMetric>
}

/** The table has a separate entry for the quick, approximate Tonality ECMA-418-2. */
export const tableKey = (metric: string, precision: string): string => (metric === 'tonality_ecma' && precision === 'fast' ? 'tonality_ecma_fast' : metric)

/** A higher sample rate costs proportionally more, as on the server (the model is written for 48 kHz). */
const rateFactor = (fs: number) => Math.max(fs, 48_000) / 48_000

export interface FitCheck {
  limited: boolean                          // some limit applies to this metric on this server
  fits: boolean
  fitsS: number | null                      // longest audio of this sample rate that fits (null: no limit)
  bound: 'time' | 'memory' | null
}

/** Would `durationS` seconds of audio sampled at `fs` be accepted for `metric`? Nothing is shown when the limits are off or the metric is not in the table. */
export function checkFit(table: LimitsTable | null, metric: string, durationS: number, fs: number, precision = 'exact'): FitCheck {
  const m = table?.metrics[tableKey(metric, precision)]
  if (!table || !m || m.fits_s_48k == null) return { limited: false, fits: true, fitsS: null, bound: null }
  const fitsS = m.fits_s_48k / rateFactor(fs)
  return { limited: true, fits: durationS <= fitsS + 1e-9, fitsS, bound: m.bound }
}

/** A length to offer as a section: a little under the longest that fits (the memory in use moves), rounded down to 0.1 s; null when it is too short to analyse. */
export function sectionLength(fitsS: number, minS = 0.5): number | null {
  const x = Math.floor(fitsS * 0.95 * 10) / 10
  return x >= minS ? x : null
}

/** Expected seconds of calculation: the average of real runs on this server when there is one, else the model (hosted servers only). */
export function estimateSeconds(table: LimitsTable | null, metric: string, durationS: number, fs: number, precision = 'exact'): { s: number; recorded: boolean } | null {
  const m = table?.metrics[tableKey(metric, precision)]
  if (!table || !m) return null
  if (m.recorded_s_per_audio_s != null) return { s: m.recorded_s_per_audio_s * durationS, recorded: true }
  if (table.enabled && m.time) return { s: m.time[0] + m.time[1] * durationS * rateFactor(fs), recorded: false }
  return null
}
