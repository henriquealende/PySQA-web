import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react'
import { useDialog } from '../../../hooks/useDialog'
import { useT } from '../../../i18n'
import { blockDef, chainTo, FLOW_BLOCKS, FLOW_METRICS, isAnalysis, type BatchFlow, type FlowBlock, type FlowBlockType, type FlowParams } from '../../../utils/batchFlow'
import { blockName, GROUP_COLOR, metricName } from './labels'

/** A bottom sheet on a phone, a centred window from sm up. */
function Sheet({ title, onClose, children, testId }: { title: string; onClose: () => void; children: React.ReactNode; testId?: string }) {
  const t = useT()
  const ref = useDialog(onClose)
  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center sm:p-3" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-testid={testId}
        className="bg-surface border border-border rounded-t-2xl sm:rounded-xl w-full sm:w-[460px] max-h-[86vh] overflow-y-auto shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border sticky top-0 bg-surface z-10">
          <span className="text-sm font-semibold text-fg">{title}</span>
          <button type="button" title={t('flow.close')} aria-label={t('flow.close')} onClick={onClose} className="text-muted hover:text-fg"><X size={16} /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  )
}

/** The fields of one block (shared by the sheet of the list editor and the inspector of the canvas). */
export function BlockFields({ flow, block, onChange }: { flow: BatchFlow; block: FlowBlock; onChange: (p: FlowParams) => void }) {
  const t = useT()
  const def = blockDef(block.type)!
  const chain = chainTo(flow, block.id)
  const shown = def.fields.filter(f => {
    if (block.type === 'filter' && f.key === 'f2') return block.params.kind === 'bandpass' || block.params.kind === 'bandstop'
    if (block.type === 'window' && f.key === 'fade_ms') return block.params.kind === 'tukey'
    if (block.type === 'orders' && ['ref_order', 'rpm_min', 'rpm_max'].includes(f.key)) return block.params.rpm_source === 'sound'
    if (block.type === 'orders' && f.key === 'ppr') return block.params.rpm_source !== 'sound'
    if (block.type === 'metric' && f.key !== 'key' && f.key !== 'x_rpm') {
      if (!block.params.x_rpm) return false
      if (['ref_order', 'rpm_min', 'rpm_max'].includes(f.key)) return block.params.rpm_source === 'sound' || f.key !== 'ref_order'
      if (f.key === 'ppr') return block.params.rpm_source !== 'sound'
    }
    return true
  })
  return (
    <>
      <p className="text-xs text-muted mb-3">{t('flow.desc.' + block.type)}</p>
      <div className="flex flex-col gap-3">
        {shown.map(f => {
          const id = `flow-f-${block.id}-${f.key}`
          const v = block.params[f.key]
          return (
            <label key={f.key} htmlFor={id} className="flex flex-col gap-1 text-xs text-muted">
              <span>{t('flow.f.' + f.key)}{f.unit ? ` (${f.unit})` : ''}</span>
              {f.kind === 'select' ? (
                <select id={id} value={String(v)} onChange={e => onChange({ [f.key]: typeof def.defaults[f.key] === 'number' ? Number(e.target.value) : e.target.value })}
                  className="bg-panel border border-border rounded-lg px-2 py-2 text-sm text-fg">
                  {f.options!.map(o => <option key={o} value={o}>{/^[0-9.]+$|^[A-Z]$/.test(o) ? o : t('flow.o.' + o)}</option>)}
                </select>
              ) : f.kind === 'bool' ? (
                <input id={id} type="checkbox" checked={!!v} onChange={e => onChange({ [f.key]: e.target.checked })} data-testid={`flow-bool-${f.key}`}
                  className="w-4 h-4 accent-teal" />
              ) : f.kind === 'metric' ? (
                <select id={id} value={String(v)} onChange={e => onChange({ [f.key]: e.target.value })}
                  className="bg-panel border border-border rounded-lg px-2 py-2 text-sm text-fg" data-testid="flow-metric-select">
                  {FLOW_METRICS.map(m => <option key={m} value={m}>{metricName(m)}</option>)}
                </select>
              ) : (
                <input id={id} type={f.kind === 'number' ? 'number' : 'text'} inputMode={f.kind === 'number' ? 'decimal' : undefined}
                  value={String(v ?? '')} min={f.min} max={f.max} step={f.step}
                  onChange={e => onChange({ [f.key]: f.kind === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value })}
                  className="bg-panel border border-border rounded-lg px-2 py-2 text-sm text-fg" />
              )}
            </label>
          )
        })}
      </div>
      {chain.length > 1 && (
        <div className="mt-3 rounded-lg border border-teal/40 bg-teal/5 px-3 py-2 text-xs text-fg-soft">
          <span className="font-semibold">{t('flow.chainSoFar')}:</span> {t('flow.source')} → {chain.map(b => blockName(t, b)).join(' → ')}
        </div>
      )}
    </>
  )
}

/** Settings of one block: its fields, the chain that reaches it, move up/down and remove. */
export function BlockDialog({ flow, block, onChange, onMove, onRemove, onClose }: {
  flow: BatchFlow; block: FlowBlock; onChange: (p: FlowParams) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void; onClose: () => void
}) {
  const t = useT()
  return (
    <Sheet title={blockName(t, block)} onClose={onClose} testId="flow-block-dialog">
      <BlockFields flow={flow} block={block} onChange={onChange} />
      <div className="grid grid-cols-3 gap-2 mt-4">
        <button type="button" className="btn btn-secondary" onClick={() => onMove(-1)}><ArrowUp size={13} /> {t('flow.up')}</button>
        <button type="button" className="btn btn-secondary" onClick={() => onMove(1)}><ArrowDown size={13} /> {t('flow.down')}</button>
        <button type="button" className="btn btn-secondary text-orange" onClick={onRemove} data-testid="flow-block-remove"><Trash2 size={13} /> {t('flow.remove')}</button>
      </div>
      <button type="button" className="btn btn-primary w-full mt-2" onClick={onClose}>{t('flow.done')}</button>
    </Sheet>
  )
}

/** The blocks that can be inserted at a place (analyses only in a branch). */
export function PaletteDialog({ inTrunk, where, onPick, onClose }: { inTrunk: boolean; where: string; onPick: (type: FlowBlockType) => void; onClose: () => void }) {
  const t = useT()
  const groups = ['condition', 'dsp', 'orders', 'analysis', 'metric'] as const
  return (
    <Sheet title={t('flow.palette')} onClose={onClose} testId="flow-palette">
      <p className="text-xs text-muted mb-3">{where}</p>
      {groups.map(g => {
        const items = FLOW_BLOCKS.filter(b => b.group === g)
        return (
          <div key={g} className="mb-3">
            <p className="eyebrow mb-1.5">{t('flow.group.' + g)}</p>
            <div className="flex flex-col gap-1.5">
              {items.map(b => {
                const off = inTrunk && b.analysis
                return (
                  <button key={b.type} type="button" disabled={off} onClick={() => onPick(b.type)} data-testid={`flow-pick-${b.type}`}
                    className="flex items-center gap-2.5 text-left rounded-lg border border-border bg-panel px-3 py-2 text-sm text-fg hover:border-teal disabled:opacity-40 disabled:hover:border-border">
                    <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${GROUP_COLOR[g]}`} aria-hidden="true" />
                    <span className="flex-1">{t('flow.block.' + b.type)}</span>
                    {off && <span className="text-[11px] text-muted">{t('flow.onlyBranch')}</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </Sheet>
  )
}

export const blockIsAnalysis = isAnalysis
