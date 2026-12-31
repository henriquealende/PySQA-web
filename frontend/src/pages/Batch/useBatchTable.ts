import { useMemo } from 'react'
import { useStore } from '../../store/useStore'
import { useT } from '../../i18n'
import { defaultBatchStat, type BatchRow, type BatchStat } from '../../types'
import { aboveFullScale, judgeRow, hasLimit, type Verdict } from '../../utils/batchLimits'
import { computeModel, isModelKey, modelKey } from '../../utils/batchModels'
import { useBatchFlow } from '../../store/useBatchFlow'
import { isFlowColumn } from '../../utils/batchFlow'
import { flowBatch } from '../../utils/flowBatch'
import { runSignature } from '../../utils/batchFlow'
import { bothParts, dbfsColumn, flowPart, guardRow, missingColumns, missingFlow, setModified, type Blocked, type SetVerdict } from '../../utils/targetSets'
import { tableColumns } from './flow/labels'
import { JURY_KEY, isJuryKey, juryValue, type BatchJury } from './jury'
import { ANNOYANCE_MODELS, ANNOYANCE_UNIT, BATCH_METRICS, computeDi, computeMore, computeSIL, computeZWK, isAnnoyanceColumn, isMetricColumn, pickStat } from './config'

export type ColumnKind = 'metric' | 'annoyance' | 'model' | 'jury' | 'flow'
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
  const { batchResult, batchStats, batchAnnoyance: annoyance, batchModels: models, batchLimits: limits, batchTargets: targets, files, batchJury: jury, calibrations } = useStore()
  // The single values of the processing flow (#175) as columns, when the flow ran and "Values in the table" is on
  const flowResult = useBatchFlow(s => s.result)
  const flowToTable = useBatchFlow(s => s.toTable)
  const edFlow = useBatchFlow(s => s.flow)
  const groupEdits = useBatchFlow(s => s.groupEdits)
  // with the limits of the flow's batch blocks (#189): pass (1 / 0), margin and worst point per file
  const flow = useMemo(() => (flowResult && flowToTable ? tableColumns(t, flowResult, flowBatch(flowResult, edFlow, groupEdits)) : null), [flowResult, flowToTable, edFlow, groupEdits, t])

  const statOf = (k: string): BatchStat => batchStats[k] ?? defaultBatchStat(k)

  // A file removed after the run leaves the table
  const present = useMemo(() => new Set(files.map(f => f.audio_id)), [files])
  const keys = batchResult?.keys ?? []
  const baseRows = useMemo(() => {
    if (batchResult) return batchResult.rows.filter(r => present.has(r.audio_id))
    if (!flow || !flowResult) return null
    // only the flow ran: one row per file of the flow
    return flowResult.files.filter(f => present.has(f.audio_id)).map((f): BatchRow => {
      const file = files.find(x => x.audio_id === f.audio_id)
      return { audio_id: f.audio_id, name: file?.name ?? f.name, section: null, calSens: calibrations[f.audio_id] ?? null, uncalibrated: !calibrations[f.audio_id] }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchResult, present, flow, flowResult])

  const rows: BatchRow[] | null = useMemo(() => baseRows ? baseRows.map(row => {
    const r: BatchRow = { ...row }
    keys.forEach(k => { if (row.raw?.[k]) r[k] = pickStat(row.raw[k], statOf(k)) })
    if (annoyance.includes('sil')) r['annoyance_sil'] = computeSIL(row)
    if (annoyance.includes('zwk')) r['annoyance_zwk'] = computeZWK(row)
    if (annoyance.includes('more')) r['annoyance_more'] = computeMore(row)
    if (annoyance.includes('di')) r['annoyance_di'] = computeDi(row)
    models.filter(m => m.on).forEach(m => { r[modelKey(m.id)] = computeModel(m, row) })
    if (jury) r[JURY_KEY] = juryValue(jury, row.audio_id)
    if (flow) flow.columns.forEach(c => { r[c.key] = flow.values[row.audio_id]?.[c.key] ?? null })
    return r
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }) : null, [baseRows, keys, batchStats, annoyance, models, jury, flow])

  const displayKeys = useMemo(() => [
    ...keys,
    ...(annoyance.includes('sil') ? ['annoyance_sil'] : []),
    ...(annoyance.includes('zwk') ? ['annoyance_zwk'] : []),
    ...(annoyance.includes('more') ? ['annoyance_more'] : []),
    ...(annoyance.includes('di') ? ['annoyance_di'] : []),
    ...models.filter(m => m.on).map(m => modelKey(m.id)),
    ...(jury ? [JURY_KEY] : []),
    ...(flow ? flow.columns.map(c => c.key) : []),
  ], [keys, annoyance, models, jury, flow])

  const flowCol = (k: string) => (isFlowColumn(k) ? flow?.columns.find(c => c.key === k) : undefined)
  const keyLabel = (k: string) => {
    if (isFlowColumn(k)) return flowCol(k)?.label ?? k
    if (isJuryKey(k)) return t('bj.column')
    if (isModelKey(k)) return models.find(m => modelKey(m.id) === k)?.name || t('pp.batch.modelUnnamed')
    const ann = ANNOYANCE_MODELS.find(m => `annoyance_${m.key}` === k)
    if (ann) return t(ann.fullKey)
    return BATCH_METRICS.find(m => m.key === k)?.label ?? k
  }
  // The level of an uncalibrated file is in dBFS (#345)
  const levelUnit = (k: string) => {
    const list = (rows ?? []).filter(r => r[k] != null), n = list.filter(r => r.dbfs).length
    return !n ? 'dB' : n === list.length ? 'dBFS' : 'dB, * dBFS'
  }
  const unitOf = (k: string) => k === 'level_laf' || k === 'level_las' ? levelUnit(k) : isFlowColumn(k) ? (flowCol(k)?.unit ?? '') : isJuryKey(k) ? juryUnit(jury) : isModelKey(k) ? (models.find(m => modelKey(m.id) === k)?.unit ?? '') : isAnnoyanceColumn(k) ? ANNOYANCE_UNIT : (BATCH_METRICS.find(m => m.key === k)?.unit ?? '')
  // The statistic is part of the name of the column when it is not the global value ("Loudness ZWK · N5")
  const statTag = (k: string) => (isMetricColumn(k) && statOf(k) !== 'global' && rows?.some(r => r.raw?.[k]?.[statOf(k)] != null) ? ` · ${t('pp.batch.stat.' + statOf(k))}` : '')
  const colHeader = (k: string) => {
    const label = keyLabel(k) + statTag(k)
    const unit = unitOf(k)
    return unit ? `${label}\n(${unit})` : label
  }
  const shortOf = (k: string) => {
    if (isFlowColumn(k)) return keyLabel(k)
    if (isJuryKey(k)) return t('bj.short')
    if (isModelKey(k)) return keyLabel(k)
    const ann = ANNOYANCE_MODELS.find(m => `annoyance_${m.key}` === k)
    if (ann) return ann.short
    return (BATCH_METRICS.find(m => m.key === k)?.short ?? k) + (isMetricColumn(k) && statOf(k) !== 'global' && statTag(k) ? ` ${t('pp.batch.stat.' + statOf(k))}` : '')
  }
  const columns: Column[] = displayKeys.map(k => ({
    key: k, label: keyLabel(k) + statTag(k), short: shortOf(k), unit: unitOf(k),
    kind: isFlowColumn(k) ? 'flow' : isJuryKey(k) ? 'jury' : isModelKey(k) ? 'model' : isAnnoyanceColumn(k) ? 'annoyance' : 'metric',
  }))

  const limited = displayKeys.filter(k => hasLimit(limits[k]))

  // #409 / #402: what may not be compared with its limit is taken out before the verdict, the same for typed limits and for a
  // target set; with a set, every limit of it counts, also the ones with no column or only in the flow.
  const have = useMemo(() => new Set(displayKeys), [displayKeys])
  const guard = { set: targets, limits, columns: have, rows: rows ?? [], statOf, unitOf, models, flow: flowResult }
  const judged = (r: BatchRow): { row: BatchRow; blocked: Record<string, Blocked> } => guardRow(r, guard)
  const inDbfs = (k: string) => dbfsColumn(k, guard) === 'dBFS' && !aboveFullScale(limits[k])
  const setFlowLimits = useMemo(() => (targets?.flow.length && flowResult && runSignature(flowResult.flow) === runSignature(edFlow)
    ? flowBatch(flowResult, edFlow, groupEdits).limits : []), [targets, flowResult, edFlow, groupEdits])
  const flowVerdict = (r: BatchRow): SetVerdict => (targets ? flowPart(targets, setFlowLimits, r.audio_id) : 'none')
  const verdictsOf = (list: BatchRow[]): Verdict[] => list.map(r => {
    const g = judged(r)
    if (!targets) return judgeRow(g.row, displayKeys, limits, g.blocked)
    const table = judgeRow(g.row, [...new Set([...displayKeys, ...targets.limits.map(l => l.metric)])], limits, g.blocked)
    return bothParts(table, flowVerdict(r))
  })
  const targetsState = targets ? {
    missing: missingColumns(targets, displayKeys).map(l => l.metric),
    missingFlow: missingFlow(targets, edFlow),
    modified: setModified(targets, limits, statOf, edFlow),
  } : null

  return { rows, keys, displayKeys, columns, jury, keyLabel, colHeader, statOf, statTag, unitOf, limited, verdictsOf, limits, models, annoyance, targets, targetsState, judged, flowVerdict, inDbfs }
}
