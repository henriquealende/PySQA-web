import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react'
import { useDialog } from '../../../hooks/useDialog'
import { useT } from '../../../i18n'
import { batchTarget, blockDef, branchOnly, chainTo, FLOW_BLOCKS, FLOW_METRICS, isAnalysis, MAX_MASK_CHARS, parseMaskPoints, type BatchFlow, type FlowBlock, type FlowBlockType, type FlowParams } from '../../../utils/batchFlow'
import { curveOptions, groupTokens, valueOptions } from '../../../utils/flowBatch'
import { blockName, curveName, GROUP_COLOR, metricName, scalarText } from './labels'

/** The points of a limit mask: a text box, a CSV file to read into it, and how many points were understood. */
function MaskField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const t = useT()
  const n = parseMaskPoints(value).length
  const read = async (f: File | undefined) => { if (f) onChange((await f.text()).slice(0, MAX_MASK_CHARS)) }
  return (
    <span className="flex flex-col gap-1">
      <textarea id={id} value={value} onChange={e => onChange(e.target.value.slice(0, MAX_MASK_CHARS))} rows={5} spellCheck={false} data-testid="flow-mask"
        placeholder={t('flow.mask.placeholder')} className="bg-panel border border-border rounded-lg px-2 py-1.5 text-xs text-fg font-mono" />
      <span className="flex items-center gap-2">
        <label className="btn btn-secondary cursor-pointer">
          {t('flow.mask.import')}
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" data-testid="flow-mask-file" onChange={e => { read(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        <span className={n ? 'text-muted' : 'text-amber-400'}>{t(n === 1 ? 'flow.mask.pointsOne' : 'flow.mask.points', { n })}</span>
      </span>
    </span>
  )
}

/** The name of a single value before any run: the metric's statistics carry their symbol (N5, LAF5...). */
function valueLabel(target: FlowBlock | null, key: string): string {
  if (target?.type !== 'metric') return ''
  const k = String(target.params.key)
  const sym: Record<string, string> = { loudness_zwk: 'N', loudness_ecma: 'N', level_laf: 'LAF', level_las: 'LAS', sharpness_din: 'S', roughness_dw: 'R', roughness_ecma: 'R', fluctuation_ecma: 'F', tonality_aures: 'K', tonality_ecma: 'T' }
  if (key === 'global') return k === 'loudness_zwk' ? 'Stationary N' : k === 'level_laf' || k === 'level_las' ? 'LAeq' : ''
  if (key === 'n5') return sym[k] ? `${sym[k]}5` : ''
  if (key === 'max') return sym[k] ? `${sym[k]}max` : ''
  return ''
}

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
    if (block.type === 'limit') {
      const mode = block.params.limit_mode
      if (f.key === 'mask' || f.key === 'outside_fail') return mode === 'mask'
      const vref = block.params.v_ref
      const sigma = mode === 'mean' && block.params.tol_kind === 'sigma'
      if (f.key === 'golden') return mode === 'golden' || (mode === 'value' && vref === 'golden')
      if (f.key === 'ref_group' || f.key === 'ref_stat' || f.key === 'ref_reject' || f.key === 'tol_kind') return mode === 'mean'
      if (f.key === 'min_ref') return mode === 'mean' || (mode === 'value' && vref === 'median')
      if (f.key === 'k_sigma' || f.key === 'tol_min') return sigma
      if (f.key === 'two_sided') return mode === 'mean' || mode === 'golden'
      if (f.key === 'tol_up') return (mode === 'mean' || mode === 'golden') && !sigma
      if (f.key === 'tol_down') return (mode === 'mean' || mode === 'golden') && !sigma && !!block.params.two_sided
      if (f.key === 'on_value' || f.key === 'v_up' || f.key === 'v_lo' || f.key === 'v_ref') return mode === 'value'
      if (f.key === 'on_curve' || f.key === 'x_min' || f.key === 'x_max' || f.key === 'min_cover') return mode !== 'value'
      if (f.key === 'need_cal') return mode === 'mask' || mode === 'value'
    }
    if (block.type === 'metric' && f.key !== 'key' && f.key !== 'x_rpm') {
      if (!block.params.x_rpm) return false
      if (['ref_order', 'rpm_min', 'rpm_max'].includes(f.key)) return block.params.rpm_source === 'sound' || f.key !== 'ref_order'
      if (f.key === 'ppr') return block.params.rpm_source !== 'sound'
    }
    return true
  })
  const target = def.batch ? batchTarget(flow, block.id) : null
  return (
    <>
      <p className="text-xs text-muted mb-3">{t('flow.desc.' + block.type)}</p>
      {def.batch && (
        <p className={`text-xs mb-3 ${target ? 'text-fg-soft' : 'text-amber-400'}`} data-testid="flow-batch-target">
          {target ? t('flow.batchOn', { name: blockName(t, target) }) : t('flow.err.batchNoAnalysis')}
        </p>
      )}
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
              ) : f.kind === 'mask' ? (
                <MaskField id={id} value={String(v ?? '')} onChange={s => onChange({ [f.key]: s })} />
              ) : f.kind === 'curve' ? (
                <select id={id} value={String(v ?? '')} onChange={e => onChange({ [f.key]: e.target.value })} data-testid="flow-curve-select"
                  className="bg-panel border border-border rounded-lg px-2 py-2 text-sm text-fg">
                  {['', ...curveOptions(target)].map(o => <option key={o} value={o}>{curveName(t, o)}</option>)}
                </select>
              ) : f.kind === 'value' ? (
                <select id={id} value={String(v ?? '')} onChange={e => onChange({ [f.key]: e.target.value })} data-testid="flow-value-select"
                  className="bg-panel border border-border rounded-lg px-2 py-2 text-sm text-fg">
                  {['', ...valueOptions(target)].map(o => <option key={o} value={o}>{o ? scalarText(t, o, valueLabel(target, o)) : t('flow.cv.choose')}</option>)}
                </select>
              ) : f.kind === 'metric' ? (
                <select id={id} value={String(v)} onChange={e => onChange({ [f.key]: e.target.value })}
                  className="bg-panel border border-border rounded-lg px-2 py-2 text-sm text-fg" data-testid="flow-metric-select">
                  {FLOW_METRICS.map(m => <option key={m} value={m}>{metricName(m)}</option>)}
                </select>
              ) : (
                <input id={id} type={f.kind === 'number' ? 'number' : 'text'} inputMode={f.kind === 'number' ? 'decimal' : undefined}
                  value={String(v ?? '')} min={f.min} max={f.max} step={f.step}
                  list={f.key === 'ref_group' ? `${id}-groups` : undefined} data-testid={f.key === 'ref_group' ? 'flow-ref-group' : undefined}
                  onChange={e => onChange({ [f.key]: f.kind === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value })}
                  className="bg-panel border border-border rounded-lg px-2 py-2 text-sm text-fg" />
              )}
              {/* the groups of the batch (#212): the reference is one of them, explicit */}
              {f.key === 'ref_group' && <datalist id={`${id}-groups`}>{groupTokens(flow.groups).map(g => <option key={g} value={g} />)}</datalist>}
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
  const groups = ['condition', 'dsp', 'orders', 'analysis', 'metric', 'batch'] as const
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
                const off = inTrunk && branchOnly(b.type)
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
