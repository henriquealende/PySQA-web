import type { MetricKey } from '../types'

/**
 * The Metrics tab of Post-Processing (#336): the metrics by what they describe, in the order they are offered. Pure data; the names and the one-line
 * descriptions are `mc.<key>.n` / `mc.<key>.d` in locales/<lang>/metrics.ts. dev-tests/test_metric_tabs.js checks that no metric is left out.
 */
export type RealMetric = Exclude<MetricKey, 'none'>
export type GroupId = 'loudness' | 'sharpness' | 'fluctuation' | 'tonality' | 'levels' | 'speech'
/** What the first row of the tab selects: every metric, the ones used lately, or a group. */
export type CatalogFilter = 'all' | 'recent' | GroupId

export const METRIC_GROUPS: { id: GroupId; items: RealMetric[] }[] = [
  { id: 'loudness', items: ['loudness_zwk', 'loudness_ecma'] },
  { id: 'sharpness', items: ['sharpness_din', 'sharpness_aures', 'sharpness_bismarck', 'sharpness_fastl'] },
  { id: 'fluctuation', items: ['roughness_dw', 'roughness_ecma', 'fluctuation_ecma', 'modulation_spectrum'] },
  { id: 'tonality', items: ['tonality_ecma', 'tonality_aures', 'tonal_audibility', 'tnr_ecma', 'pr_ecma'] },
  { id: 'levels', items: ['level_laf', 'level_las'] },
  { id: 'speech', items: ['sii_ansi', 'ipm'] },
]

const ALL = METRIC_GROUPS.flatMap((g) => g.items)
export const MAX_RECENT = 5

export const groupOf = (key: MetricKey): GroupId | null => METRIC_GROUPS.find((g) => (g.items as MetricKey[]).includes(key))?.id ?? null

export function metricsOf(filter: CatalogFilter, recent: RealMetric[]): RealMetric[] {
  if (filter === 'all') return ALL
  if (filter === 'recent') return recent
  return METRIC_GROUPS.find((g) => g.id === filter)?.items ?? []
}

/** Adds a metric to the recent ones. One already there keeps its place, so the buttons do not move under the pointer. */
export function pushRecent(recent: RealMetric[], key: MetricKey): RealMetric[] {
  if (key === 'none' || recent.includes(key)) return recent
  return [key, ...recent].slice(0, MAX_RECENT)
}

/** The recent metrics as the browser kept them: unknown keys (a metric removed since) are dropped. */
export function parseRecent(raw: string | null): RealMetric[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(v) ? [...new Set(v.filter((k): k is RealMetric => (ALL as unknown[]).includes(k)))].slice(0, MAX_RECENT) : []
  } catch { return [] }
}
