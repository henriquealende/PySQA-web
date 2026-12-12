import type { MetricKey, BatchStat, BatchRow } from '../../types'

/** The metrics a batch can calculate, with the long and the short (chart axis, model editor) names. Names are plain English, like in the metric selector. */
export const BATCH_METRICS: { key: MetricKey; label: string; short: string; unit: string }[] = [
  { key: 'loudness_zwk',         label: 'Loudness ZWK',    short: 'N (ZWK)',      unit: 'sone' },
  { key: 'loudness_ecma',        label: 'Loudness ECMA',   short: 'N (ECMA)',     unit: 'sone' },
  { key: 'sharpness_din',        label: 'Sharpness DIN',   short: 'S',            unit: 'acum' },
  { key: 'sharpness_aures',      label: 'Sharpness Aures', short: 'S (Aures)',    unit: 'acum' },
  { key: 'sharpness_bismarck',   label: 'Sharpness Bismarck', short: 'S (Bismarck)', unit: 'acum' },
  { key: 'sharpness_fastl',      label: 'Sharpness Fastl', short: 'S (Fastl)',    unit: 'acum' },
  { key: 'roughness_dw',         label: 'Roughness D&W',   short: 'R (D&W)',      unit: 'asper' },
  { key: 'roughness_ecma',       label: 'Roughness ECMA',  short: 'R (ECMA)',     unit: 'asper' },
  { key: 'fluctuation_ecma',     label: 'Fluct. Strength ECMA', short: 'FS (ECMA)', unit: 'vacil' },
  { key: 'tonality_ecma',        label: 'Tonality ECMA',   short: 'T',            unit: 'tu' },
  { key: 'tnr_ecma',             label: 'TNR ECMA-74',     short: 'TNR',          unit: 'dB' },
  { key: 'pr_ecma',              label: 'PR ECMA-74',      short: 'PR',           unit: 'dB' },
  { key: 'sii_ansi',             label: 'SII ANSI S3.5',   short: 'SII',          unit: '' },
  { key: 'ipm',                  label: 'IPM',             short: 'IPM',          unit: 'dB' },
  { key: 'level_laf',            label: 'LAeq (LAF)',      short: 'LAeq (F)',     unit: 'dB' },
  { key: 'level_las',            label: 'LAeq (LAS)',      short: 'LAeq (S)',     unit: 'dB' },
  { key: 'modulation_spectrum',  label: 'Modulation depth', short: 'm',           unit: '' },
]

export const ANNOYANCE_MODELS = [
  { key: 'sil', label: 'SIL', short: 'SIL', fullKey: 'pp.batch.annSil', tipKey: 'pp.batch.annSilTip' },
  { key: 'zwk', label: 'ZWK', short: 'PA ZWK', fullKey: 'pp.batch.annZwk', tipKey: 'pp.batch.annZwkTip' },
]

export const ANNOYANCE_UNIT = 'AU'

/** Metrics each annoyance model needs. */
export const SIL_NEEDS: MetricKey[] = ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'ipm']
export const ZWK_NEEDS: MetricKey[] = ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'fluctuation_ecma']

export const isMetricColumn = (k: string) => BATCH_METRICS.some(m => m.key === k)
export const isAnnoyanceColumn = (k: string) => k.startsWith('annoyance')

/** What a column shows: the global value, or the value exceeded in 5 % / 10 % of the time, or the maximum of the time series. */
export type Raw = Partial<Record<BatchStat, number | null>>
export function pickStat(raw: Raw | undefined, stat: BatchStat): number | null {
  if (!raw) return null
  const v = stat === 'global' ? raw.global : raw[stat]
  return v ?? raw.global ?? null          // a metric without a time series has only the global value
}

export function computeSIL(row: BatchRow) {
  // The thesis regression was fitted on the stationary loudness N (ISO 532-1 global), DIN 45692 sharpness, Daniel & Weber roughness (global =
  // 90th percentile) and the global IPM (confirmed by the author). SIL uses those whatever statistic a column shows, so the result does not
  // change when a column is switched to N5.
  const g = (m: string) => row.raw?.[m] ? (row.raw[m]!.global ?? null) : row[m]
  const N = g('loudness_zwk'), S = g('sharpness_din')
  const R = g('roughness_dw'), I = g('ipm')
  if ([N,S,R,I].some(v => v == null)) return null
  return -25.95 + 10.24*Number(N) + 13.29*Number(S) + 7.75*Number(R) + 0.13*Number(I)
}

export function computeZWK(row: BatchRow) {
  // The Zwicker-Fastl annoyance is defined with N5, the loudness exceeded in 5 % of the time: use it whatever statistic the N column shows
  const N = row.raw?.loudness_zwk?.n5 ?? row['loudness_zwk'], S = row['sharpness_din']
  // F is the fluctuation strength of ECMA-418-2: its global value (the 90th percentile of the curve), whatever statistic its column shows.
  // It needs at least 1 s of audio: for a shorter file or section it is missing, and so is the annoyance (the panel says why).
  const R = row['roughness_dw'], F = row.raw?.fluctuation_ecma?.global ?? row['fluctuation_ecma']
  if ([N,S,R,F].some(v => v == null)) return null
  const n = Number(N), s = Number(S), r = Number(R), f = Number(F)
  if (n <= 0) return 0
  // Zwicker-Fastl Psychoacoustic Annoyance (Fastl & Zwicker, 2007): PA = N5 (1 + sqrt(wS² + wFR²)).
  const ws = s > 1.75 ? (s - 1.75) * 0.25 * Math.log10(n + 10) : 0
  const wfr = (2.18 / Math.pow(n, 0.4)) * (0.4 * f + 0.6 * r)
  return n * (1 + Math.sqrt(ws*ws + wfr*wfr))
}
