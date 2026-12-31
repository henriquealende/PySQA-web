// Puts a target set on the Batch page, or takes it off (#402): the same fields and blocks as typing (utils/targetSets.ts).
import { useStore } from '../../../store/useStore'
import { useBatchFlow } from '../../../store/useBatchFlow'
import { defaultBatchStat } from '../../../types'
import { applyToFlow, planApply, withoutSetBlocks, type ApplyPlan, type TargetSet } from '../../../utils/targetSets'

export const statNow = (k: string) => useStore.getState().batchStats[k] ?? defaultBatchStat(k)

/** What applying would do now. `columns`: the columns of the table and the ones ticked to be calculated. */
export function previewSet(set: TargetSet, columns: Iterable<string>): ApplyPlan {
  const s = useStore.getState()
  return planApply(set, s.batchLimits, s.batchStats, statNow, columns, useBatchFlow.getState().flow)
}

export function applySet(set: TargetSet, columns: Iterable<string>): ApplyPlan {
  const plan = previewSet(set, columns)
  const s = useStore.getState()
  s.setBatchLimits(plan.limits)
  s.setBatchStats(plan.stats)
  s.setBatchTargets(set)
  if (plan.flow.removed || plan.flow.steps.some(x => x.kind !== 'left')) useBatchFlow.getState().setFlow(plan.flow.flow)
  return plan
}

/** Takes the set off: its limits and its flow blocks go; limits typed for other columns stay. */
export function removeSet(): void {
  const s = useStore.getState()
  const set = s.batchTargets
  if (!set) return
  s.setBatchLimits(Object.fromEntries(Object.entries(s.batchLimits).filter(([k]) => !set.limits.some(t => t.metric === k))))
  s.setBatchTargets(null)
  const flow = useBatchFlow.getState().flow
  const next = withoutSetBlocks(flow)
  if (next.branches.some((b, i) => b.blocks.length !== flow.branches[i].blocks.length)) useBatchFlow.getState().setFlow(next)
}

/** Ticks the columns a set limits and the table does not have; they need a new Compute. */
export function addSetColumns(keys: string[]): void {
  const s = useStore.getState()
  const annoyance = keys.filter(k => k.startsWith('annoyance_')).map(k => k.slice('annoyance_'.length))
  const metrics = keys.filter(k => !k.startsWith('annoyance_'))
  s.setBatchMetrics([...new Set([...s.batchMetrics, ...metrics])] as typeof s.batchMetrics)
  s.setBatchAnnoyance([...new Set([...s.batchAnnoyance, ...annoyance])])
}

/** Adds to the flow the analyses its set limits need. */
export function addSetAnalyses(set: TargetSet): boolean {
  const bf = useBatchFlow.getState()
  const plan = applyToFlow(set, bf.flow, true)
  bf.setFlow(plan.flow)
  return plan.steps.every(x => x.kind !== 'left')
}
