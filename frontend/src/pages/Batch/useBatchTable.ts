import { useMemo } from 'react'
import { useStore } from '../../store/useStore'
import { useT } from '../../i18n'
import { defaultBatchStat, type BatchRow, type BatchStat } from '../../types'
import { judgeRow, hasLimit, type Verdict } from '../../utils/batchLimits'
import { computeModel, isModelKey, modelKey } from '../../utils/batchModels'
import { JURY_KEY, isJuryKey, juryValue, type BatchJury } from './jury'
import { ANNOYANCE_MODELS, ANNOYANCE_UNIT, BATCH_METRICS, computeDi, computeMore, computeSIL, computeZWK, isAnnoyanceColumn, isMetricColumn, pickStat } from './config'

export type ColumnKind = 'metric' | 'annoyance' | 'model' | 'jury'
export interface Column { key: string; label: string; short: string; unit: string; kind: ColumnKind }

/** Unit of the jury column: what the number is. */
export const juryUnit = (j: BatchJury | null): string =>
  !j ? '' : j.kind === 'logbt' ? 'ln π' : j.kind === 'bt' ? 'π' : j.kind === 'scale' ? '0–10' : j.kind === 'semantic' ? '1–7' : ''

/**
 * The table the Batch page shows, derived from the stored run and the options: one value per file and column (a metric with the statistic the column
 * shows, an annoyance model, a user model), the columns with their names and units, and the pass/fail verdicts of the limits.
 * The charts, the correlation and the Excel export read these same values, so they always agree with the table.
 */
export function useBatchTable() {
  const t = useT()
  const { batchResult, batchStats, batchAnnoyance: annoyance, batchModels: models, batchLimits: limits, files, batchJury: jury } = useStore()

  const statOf = (k: string): BatchStat => batchStats[k] ?? defaultBatchStat(k)

  // A file removed after the run leaves the table
  const present = useMemo(() => new Set(files.map(f => f.audio_id)), [files])
  const keys = batchResult?.keys ?? []
  const baseRows = useMemo(() => (batchResult ? batchResult.rows.filter(r => present.has(r.audio_id)) : null), [batchResult, present])

  const rows: BatchRow[] | null = useMemo(() => baseRows ? baseRows.map(row => {
    const r: BatchRow = { ...row }
    keys.forEach(k => { if (row.raw?.[k]) r[k] = pickStat(row.raw[k], statOf(k)) })
    if (annoyance.includes('sil')) r['annoyance_sil'] = computeSIL(row)
    if (annoyance.includes('zwk')) r['annoyance_zwk'] = computeZWK(row)
    if (annoyance.includes('more')) r['annoyance_more'] = computeMore(row)
    if (annoyance.includes('di')) r['annoyance_di'] = computeDi(row)
    models.filter(m => m.on).forEach(m => { r[modelKey(m.id)] = computeModel(m, row) })
    if (jury) r[JURY_KEY] = juryValue(jury, row.audio_id)
    return r
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }) : null, [baseRows, keys, batchStats, annoyance, models, jury])

  const displayKeys = useMemo(() => [
    ...keys,
    ...(annoyance.includes('sil') ? ['annoyance_sil'] : []),
    ...(annoyance.includes('zwk') ? ['annoyance_zwk'] : []),
    ...(annoyance.includes('more') ? ['annoyance_more'] : []),
    ...(annoyance.includes('di') ? ['annoyance_di'] : []),
    ...models.filter(m => m.on).map(m => modelKey(m.id)),
    ...(jury ? [JURY_KEY] : []),
  ], [keys, annoyance, models, jury])

  const keyLabel = (k: string) => {
    if (isJuryKey(k)) return t('bj.column')
    if (isModelKey(k)) return models.find(m => modelKey(m.id) === k)?.name || t('pp.batch.modelUnnamed')
    const ann = ANNOYANCE_MODELS.find(m => `annoyance_${m.key}` === k)
    if (ann) return t(ann.fullKey)
    return BATCH_METRICS.find(m => m.key === k)?.label ?? k
  }
  const unitOf = (k: string) => isJuryKey(k) ? juryUnit(jury) : isModelKey(k) ? (models.find(m => modelKey(m.id) === k)?.unit ?? '') : isAnnoyanceColumn(k) ? ANNOYANCE_UNIT : (BATCH_METRICS.find(m => m.key === k)?.unit ?? '')
  // The statistic is part of the name of the column when it is not the global value ("Loudness ZWK · N5")
  const statTag = (k: string) => (isMetricColumn(k) && statOf(k) !== 'global' && rows?.some(r => r.raw?.[k]?.[statOf(k)] != null) ? ` · ${t('pp.batch.stat.' + statOf(k))}` : '')
  const colHeader = (k: string) => {
    const label = keyLabel(k) + statTag(k)
    const unit = unitOf(k)
    return unit ? `${label}\n(${unit})` : label
  }
  const shortOf = (k: string) => {
    if (isJuryKey(k)) return t('bj.short')
    if (isModelKey(k)) return keyLabel(k)
    const ann = ANNOYANCE_MODELS.find(m => `annoyance_${m.key}` === k)
    if (ann) return ann.short
    return (BATCH_METRICS.find(m => m.key === k)?.short ?? k) + (isMetricColumn(k) && statOf(k) !== 'global' && statTag(k) ? ` ${t('pp.batch.stat.' + statOf(k))}` : '')
  }
  const columns: Column[] = displayKeys.map(k => ({
    key: k, label: keyLabel(k) + statTag(k), short: shortOf(k), unit: unitOf(k),
    kind: isJuryKey(k) ? 'jury' : isModelKey(k) ? 'model' : isAnnoyanceColumn(k) ? 'annoyance' : 'metric',
  }))

  const limited = displayKeys.filter(k => hasLimit(limits[k]))
  const verdictsOf = (list: BatchRow[]): Verdict[] => list.map(r => judgeRow(r, displayKeys, limits))

  return { rows, keys, displayKeys, columns, jury, keyLabel, colHeader, statOf, statTag, unitOf, limited, verdictsOf, limits, models, annoyance }
}
