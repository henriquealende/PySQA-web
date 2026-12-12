import { useMemo } from 'react'
import { useStore } from '../../store/useStore'
import { MODEL_METRICS } from '../../utils/batchModels'
import { ols, type Regression, type RegressionError } from '../../utils/regression'
import type { BatchRow, MetricKey } from '../../types'
import { JURY_KEY } from './jury'
import type { Column } from './useBatchTable'

/** Metric columns that can explain the jury (and become a user model): the ones a model can weigh. */
export const predictorColumns = (columns: Column[]) => columns.filter(c => c.kind === 'metric' && (MODEL_METRICS as string[]).includes(c.key))

/**
 * The regression of the jury column on the chosen metric columns, with the values the table shows (each column's statistic),
 * shared by the panel and the Excel export.
 */
export function useJuryRegression(rows: BatchRow[], columns: Column[]) {
  const jury = useStore(s => s.batchJury)
  const chosen = useStore(s => s.batchPredictors)
  const candidates = useMemo(() => predictorColumns(columns), [columns])
  const predictors = useMemo(() => candidates.filter(c => chosen.includes(c.key)), [candidates, chosen])
  const result: Regression | { error: RegressionError } | null = useMemo(() => {
    if (!jury || !predictors.length) return null
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    return ols(rows.map(r => num(r[JURY_KEY])), predictors.map(c => rows.map(r => num(r[c.key]))), predictors.map(c => c.short))
  }, [jury, predictors, rows])
  const withScore = rows.filter(r => typeof r[JURY_KEY] === 'number').length
  return { jury, candidates, predictors, result, withScore, predictorKeys: predictors.map(c => c.key as MetricKey) }
}

export type JuryRegression = ReturnType<typeof useJuryRegression>
