import type { MetricKey } from '../../types'
import { ANNOYANCE_NEEDS, BATCH_METRICS } from './config'

/** Groups of the column picker (`ColumnPicker.tsx`), in the order of the Post-Processing metric selector. Every metric of BATCH_METRICS is in
 *  exactly one group (checked by dev-tests/test_batch_picker.js). The group titles are i18n keys; `hint` keys are `bp.hint.<metric>`. */
export const BATCH_GROUPS: { id: string; titleKey: string; keys: MetricKey[] }[] = [
  { id: 'loudness', titleKey: 'bp.g.loudness', keys: ['loudness_zwk', 'loudness_ecma'] },
  { id: 'sharpness', titleKey: 'bp.g.sharpness', keys: ['sharpness_din', 'sharpness_aures', 'sharpness_bismarck', 'sharpness_fastl'] },
  { id: 'modulation', titleKey: 'bp.g.modulation', keys: ['roughness_dw', 'roughness_ecma', 'fluctuation_ecma', 'modulation_spectrum'] },
  { id: 'level', titleKey: 'bp.g.level', keys: ['level_laf', 'level_las'] },
  { id: 'tonality', titleKey: 'bp.g.tonality', keys: ['tonality_ecma', 'tonality_aures', 'tonal_audibility', 'tnr_ecma', 'pr_ecma'] },
  { id: 'other', titleKey: 'bp.g.other', keys: ['ipm', 'sii_ansi'] },
]

/** Ready-made sets: a click adds their metrics and annoyance models to what is already chosen. */
export const BATCH_PRESETS: { id: string; titleKey: string; metrics: MetricKey[]; annoyance: string[] }[] = [
  { id: 'classic', titleKey: 'bp.p.classic', metrics: ['loudness_zwk', 'sharpness_din', 'roughness_dw', 'fluctuation_ecma'], annoyance: [] },
  { id: 'zwk', titleKey: 'bp.p.zwk', metrics: [], annoyance: ['zwk'] },
  { id: 'tonality', titleKey: 'bp.p.tonality', metrics: ['tonality_ecma', 'tonality_aures', 'tonal_audibility', 'tnr_ecma', 'pr_ecma'], annoyance: [] },
  { id: 'level', titleKey: 'bp.p.level', metrics: ['level_laf', 'level_las'], annoyance: [] },
  { id: 'ecma', titleKey: 'bp.p.ecma', metrics: ['loudness_ecma', 'roughness_ecma', 'fluctuation_ecma', 'tonality_ecma'], annoyance: [] },
]

/** Add a preset to the current choice, keeping the order of what was there and then the preset's order. */
export function applyPreset(metrics: MetricKey[], annoyance: string[], presetId: string): { metrics: MetricKey[]; annoyance: string[] } {
  const p = BATCH_PRESETS.find((x) => x.id === presetId)
  if (!p) return { metrics, annoyance }
  return { metrics: [...new Set([...metrics, ...p.metrics])], annoyance: [...new Set([...annoyance, ...p.annoyance])] }
}

/** True when the preset is already wholly in the choice. */
export const presetActive = (metrics: MetricKey[], annoyance: string[], presetId: string): boolean => {
  const p = BATCH_PRESETS.find((x) => x.id === presetId)
  return !!p && p.metrics.every((k) => metrics.includes(k)) && p.annoyance.every((k) => annoyance.includes(k))
}

/** Lower case without accents, for the search. */
export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Does an item match the search? Every word of the query must appear in one of the texts (name, unit, hint, group...). */
export function matches(query: string, texts: (string | undefined)[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = fold(texts.filter(Boolean).join(' '))
  return words.every((w) => hay.includes(w))
}

/** Metrics an annoyance model needs that the user has not chosen: they are calculated as well (as in BatchPage's metricsToCompute). */
export const extraFor = (model: string, metrics: MetricKey[]): MetricKey[] => (ANNOYANCE_NEEDS[model] ?? []).filter((k) => !metrics.includes(k))
