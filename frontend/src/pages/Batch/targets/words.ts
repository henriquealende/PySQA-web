// How a target set reads (#402): names, limits and dates, for the screen, the Excel file and the report.
import { ANNOYANCE_MODELS, BATCH_METRICS } from '../config'
import { describeLimit } from '../../../utils/batchLimits'
import { parseMaskPoints } from '../../../utils/batchFlow'
import { blockName, curveName, valueRule } from '../flow/labels'
import type { TargetFlowLimit, TargetLimit, TargetSet } from '../../../utils/targetSets'

type T = (key: string, vars?: Record<string, string | number>) => string

export function columnName(t: T, key: string): string {
  const ann = ANNOYANCE_MODELS.find(m => `annoyance_${m.key}` === key)
  return ann ? t(ann.fullKey) : BATCH_METRICS.find(m => m.key === key)?.label ?? key
}
export const unitText = (metric: string, unit: string): string => (unit === 'dB' && metric.startsWith('level_') ? 'dB SPL' : unit)

/** "Loudness ZWK (N5): ≤ 4,5 sone". */
export function limitText(t: T, l: TargetLimit, locale: string): string {
  const stat = l.stat === 'global' ? '' : ` (${t('pp.batch.stat.' + l.stat)})`
  const unit = unitText(l.metric, l.unit)
  return `${columnName(t, l.metric)}${stat}: ${describeLimit({ min: l.min, max: l.max }, locale)}${unit ? ' ' + unit : ''}`
}

/** "1/3 octave · Máscara em 1/3 de oitava, 5 pontos (dB(A))". */
export function flowLimitText(t: T, l: TargetFlowLimit): string {
  const name = blockName(t, { id: '', type: l.analysis.type as never, params: l.analysis.params })
  const p = l.limit
  const rule = p.limit_mode === 'mask'
    ? t('tg.maskOn', { curve: curveName(t, String(p.on_curve ?? '')), n: parseMaskPoints(String(p.mask ?? '')).length })
    : valueRule(t, p)
  return `${name} · ${rule} (${String(p.unit ?? '')})`
}

export const savedText = (set: Pick<TargetSet, 'savedAt'>, locale: string): string =>
  (set.savedAt ? new Date(set.savedAt).toLocaleDateString(locale) : '')

/** "Name (saved 31/12/2026)", with "changed by hand" when a limit was edited after the set was applied. */
export function setTitle(t: T, set: TargetSet, modified: boolean, locale: string): string {
  const date = savedText(set, locale)
  return `${set.name}${date ? ` (${t('tg.savedOn', { date })})` : ''}${modified ? ` — ${t('tg.modified')}` : ''}`
}
