/**
 * The target set of the Batch page (#402): the button where the limits are, the set in use (with its saved date and whether it
 * was changed by hand) and, as long as a limit of the set is not being checked, what is left out and how to add it.
 */
import { useState } from 'react'
import { Target, X } from 'lucide-react'
import Chip from '../../../components/ui/Chip'
import InfoTip from '../../../components/ui/InfoTip'
import { useStore } from '../../../store/useStore'
import { useBatchFlow } from '../../../store/useBatchFlow'
import { toast } from '../../../store/useToast'
import { useLocale, useT } from '../../../i18n'
import { flowCharts, runSignature, type BatchFlow, type FlowResult } from '../../../utils/batchFlow'
import { flowBatch, limitChart, xUnit } from '../../../utils/flowBatch'
import { draftFromScreen, unitOfColumn, type SetDraft } from '../../../utils/targetSets'
import { blockName } from '../flow/labels'
import type { useBatchTable } from '../useBatchTable'
import { addSetAnalyses, addSetColumns, removeSet } from './applySet'
import TargetsDialog from './TargetsDialog'
import { columnName, savedText } from './words'

/** The unit (and x unit) of each limit block, from the last results; the calibrated files' unit when there are any. */
export function flowUnits(res: FlowResult | null, flow: BatchFlow, edits: Record<string, string>): Record<string, { unit: string; x_unit: string }> {
  const out: Record<string, { unit: string; x_unit: string }> = {}
  if (!res || runSignature(res.flow) !== runSignature(flow)) return out
  const charts = flowCharts(res)
  for (const l of flowBatch(res, flow, edits).limits) {
    const p = l.block.params
    if (p.limit_mode === 'value') {
      const all = Object.values(res.cells[l.jobId] ?? {}).flatMap(c => (c.ok ? c.answer.scalars.filter(s => s.key === p.on_value).map(s => ({ unit: s.unit, cal: c.answer.calibrated })) : []))
      const got = all.find(x => x.cal) ?? all[0]
      if (got) out[l.block.id] = { unit: got.unit, x_unit: '' }
    } else {
      const chart = limitChart(charts, l.jobId, String(p.on_curve ?? ''))
      const got = chart?.series.find(s => s.calibrated) ?? chart?.series[0]
      if (got) out[l.block.id] = { unit: got.unit, x_unit: xUnit(chart!.x_label) }
    }
  }
  return out
}

export default function TargetsBar({ table }: { table: ReturnType<typeof useBatchTable> }) {
  const t = useT()
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const selected = useStore(s => s.batchMetrics)
  const annoyance = useStore(s => s.batchAnnoyance)
  const flow = useBatchFlow(s => s.flow)
  const { targets: set, targetsState: state } = table
  const columns = [...new Set([...table.displayKeys, ...selected, ...annoyance.map(a => `annoyance_${a}`)])]

  const draft = (): SetDraft => {
    const bf = useBatchFlow.getState()
    // a limit that is still the applied set's keeps the unit it was written in
    const unitOf = (k: string) => {
      const l = table.limits[k], own = set?.limits.find(x => x.metric === k)
      return own && own.min === (l?.min ?? null) && own.max === (l?.max ?? null) ? own.unit : unitOfColumn(k, table.rows)
    }
    return draftFromScreen(table.limits, table.statOf, unitOf, bf.flow, flowUnits(bf.result, bf.flow, bf.groupEdits))
  }
  const labelOfLeft = (key: string) => {
    for (const br of flow.branches) {
      const k = br.blocks.findIndex(b => b.id === key)
      if (k >= 0) {
        const target = br.blocks.slice(0, k).reverse().find(b => !['stats', 'limit'].includes(b.type))
        return `${target ? blockName(t, target) + ' · ' : ''}${t('flow.block.limit')}`
      }
    }
    return table.keyLabel(key)
  }
  const noColumn = state?.missing.filter(k => !columns.includes(k)) ?? []
  const toCompute = state?.missing.filter(k => columns.includes(k)) ?? []
  const names = (keys: string[]) => keys.map(k => columnName(t, k)).join(', ')

  return (
    <div className="flex flex-col gap-2" data-testid="targets-bar">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)} title={t('tg.buttonTip')} data-testid="targets-button">
          <Target size={13} aria-hidden="true" />{t('tg.button')}
        </button>
        {set && state && (
          <>
            <span className="inline-flex items-center gap-1 rounded-full border border-teal/50 bg-teal/10 pl-3 pr-1 py-0.5 text-xs text-fg max-w-full" data-testid="targets-applied">
              <span className="font-semibold truncate">{set.name}</span>
              {set.savedAt && <span className="text-[11px] text-muted whitespace-nowrap">· {t('tg.savedOn', { date: savedText(set, locale) })}</span>}
              <button type="button" onClick={removeSet} title={t('tg.remove')} aria-label={t('tg.remove')} className="icon-btn icon-btn-ghost w-6 h-6 shrink-0" data-testid="targets-remove"><X size={12} /></button>
            </span>
            {state.modified && <Chip tone="warn" testId="targets-modified">{t('tg.modified')}</Chip>}
            <InfoTip label={t('tg.title')} testId="targets-info">{set.description ? `${set.description} — ` : ''}{t('tg.guardTip')}</InfoTip>
          </>
        )}
      </div>
      {set && state && (noColumn.length > 0 || toCompute.length > 0 || state.missingFlow.length > 0) && (
        <div className="rounded-lg border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-xs text-amber-300 flex flex-col gap-1.5" role="status" data-testid="targets-left">
          {noColumn.length > 0 && (
            <p className="flex flex-wrap items-center gap-2">
              <span>{t('tg.missingColumns', { list: names(noColumn) })}</span>
              <button type="button" className="btn btn-secondary btn-sm" data-testid="targets-add-columns" onClick={() => addSetColumns(noColumn)}>{t('tg.addColumns')}</button>
            </p>
          )}
          {toCompute.length > 0 && <p data-testid="targets-to-compute">{t('tg.toCompute', { list: names(toCompute) })}</p>}
          {state.missingFlow.length > 0 && (
            <p className="flex flex-wrap items-center gap-2">
              <span>{t(state.missingFlow.length === 1 ? 'tg.missingFlowOne' : 'tg.missingFlow', { n: state.missingFlow.length })}</span>
              <button type="button" className="btn btn-secondary btn-sm" data-testid="targets-add-analyses"
                onClick={() => { if (!addSetAnalyses(set)) toast.error(t('tg.noRoom')) }}>{t('tg.addAnalyses')}</button>
            </p>
          )}
          <p>{t('tg.notApproved')}</p>
        </div>
      )}
      {open && <TargetsDialog columns={columns} draft={draft} labelOfLeft={labelOfLeft} current={set} onClose={() => setOpen(false)} />}
    </div>
  )
}
