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
  { key: 'tonality_aures',       label: 'Tonality Aures',  short: 'K (Aures)',    unit: 'tu' },
  { key: 'tonal_audibility',     label: 'Tonal audibility ISO/TS 20065', short: 'ΔL',   unit: 'dB' },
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
  { key: 'more', label: 'More', short: 'PA More', fullKey: 'pp.batch.annMore', tipKey: 'pp.batch.annMoreTip' },
  { key: 'di', label: 'Di', short: 'PA Di', fullKey: 'pp.batch.annDi', tipKey: 'pp.batch.annDiTip' },
]

export const ANNOYANCE_UNIT = 'AU'

/** The kind of sound each annoyance model was fitted on (its domain of validity: outside it, compare sounds with each other, not as an absolute
 *  annoyance). Zwicker-Fastl is the general model and has none. Text keys `pp.batch.domain.<model>`. */
export const ANNOYANCE_DOMAIN: readonly string[] = ['sil', 'more', 'di']

/** Annoyance models of the list that have a domain of validity, in the table order. */
export const modelsWithDomain = (annoyance: string[]) => ANNOYANCE_DOMAIN.filter(k => annoyance.includes(k))

/** Metrics each annoyance model needs. */
export const SIL_NEEDS: MetricKey[] = ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'ipm']
export const ZWK_NEEDS: MetricKey[] = ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'fluctuation_ecma']
export const MORE_NEEDS: MetricKey[] = ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'fluctuation_ecma', 'tonality_aures']
export const DI_NEEDS: MetricKey[] = MORE_NEEDS
/** The metrics each annoyance model needs, by model key. */
export const ANNOYANCE_NEEDS: Record<string, MetricKey[]> = { sil: SIL_NEEDS, zwk: ZWK_NEEDS, more: MORE_NEEDS, di: DI_NEEDS }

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

/** The value exceeded in 5 % of the time (X5) of a metric, or its global value when it has no time series (sharpness DIN). */
const x5 = (row: BatchRow, m: string): number | null => {
  const r = row.raw?.[m]
  const v = r ? (r.n5 ?? r.global ?? null) : row[m]
  return v == null ? null : Number(v)
}

/** The terms the Zwicker-Fastl model and its two extensions share, from the 5 % exceeded values N5, S5, R5, F5. */
function zwickerTerms(row: BatchRow) {
  const N = x5(row, 'loudness_zwk'), S = x5(row, 'sharpness_din'), R = x5(row, 'roughness_dw'), F = x5(row, 'fluctuation_ecma')
  if ([N, S, R, F].some(v => v == null)) return null
  const n = N!, s = S!, r = R!, f = F!
  const ws = s > 1.75 ? (s - 1.75) * 0.25 * Math.log10(n + 10) : 0
  const wfr = n > 0 ? (2.18 / Math.pow(n, 0.4)) * (0.4 * f + 0.6 * r) : 0
  return { n, ws, wfr }
}

/**
 * Psychoacoustic annoyance of More (2010, PhD thesis, Purdue University), fitted on aircraft noise:
 * PA = N5 (1 + sqrt(g0 + g1 wS² + g2 wFR² + g3 wT²)), wT = (1 − e^(−g4 N5)) (1 − e^(−g5 K5)), K5 = Aures tonality exceeded in 5 % of the time.
 * Every input is the 5 % exceeded value (S5 is the global value: the DIN sharpness has no time series here). When the sum under the root is negative
 * (a sound with almost no sharpness, roughness or tonality), the model is not defined there and it falls back to Zwicker-Fastl, as More did.
 */
export const MORE_GAMMA = [-0.16, 11.48, 0.84, 1.25, 0.29, 5.49] as const
export function computeMore(row: BatchRow) {
  const z = zwickerTerms(row), K = x5(row, 'tonality_aures')
  if (!z || K == null) return null
  if (z.n <= 0) return 0
  const [g0, g1, g2, g3, g4, g5] = MORE_GAMMA
  const wt = (1 - Math.exp(-g4 * z.n)) * (1 - Math.exp(-g5 * K))
  const arg = g0 + g1 * z.ws * z.ws + g2 * z.wfr * z.wfr + g3 * wt * wt
  return arg >= 0 ? z.n * (1 + Math.sqrt(arg)) : z.n * (1 + Math.sqrt(z.ws * z.ws + z.wfr * z.wfr))
}

/**
 * Psychoacoustic annoyance of Di et al. (2016, Applied Acoustics 105, 164-170), fitted on transformer noise (tonal):
 * PA = N5 (1 + sqrt(wS² + wFR² + wT²)), wT = 6.41 K5 / N5^0.52, with the same N5, S5, R5, F5 and K5 as the More model.
 */
export function computeDi(row: BatchRow) {
  const z = zwickerTerms(row), K = x5(row, 'tonality_aures')
  if (!z || K == null) return null
  if (z.n <= 0) return 0
  const wt = 6.41 * K / Math.pow(z.n, 0.52)
  return z.n * (1 + Math.sqrt(z.ws * z.ws + z.wfr * z.wfr + wt * wt))
}
