import { useState } from 'react'
import { ChevronRight, Plus, X } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../../i18n'
import { useBatchFlow } from '../../../store/useBatchFlow'
import InfoTip from '../../../components/ui/InfoTip'
import Chip from '../../../components/ui/Chip'
import {
  addBranch, findBlock, insertBlock, isAnalysis, isBatchBlock, MAX_FLOW_BRANCHES, moveBlock, newBlock, removeBlock, removeBranch, renameBranch, updateBlock,
  type FlowBlock, type FlowPlace,
} from '../../../utils/batchFlow'
import type { AudioFile } from '../../../types'
import { BlockDialog, PaletteDialog } from './BlockDialog'
import { blockName, blockSummary, GROUP_COLOR, groupOf, isHeavy } from './labels'

/** One block of the chain: a card that opens its settings. */
function BlockCard({ block, onOpen, status }: { block: FlowBlock; onOpen: () => void; status?: string }) {
  const t = useT()
  return (
    <button type="button" onClick={onOpen} data-testid={`flow-block-${block.type}`} title={t('flow.edit')} aria-label={`${t('flow.edit')}: ${blockName(t, block)}`}
      className="w-full flex items-start gap-2.5 text-left rounded-xl border border-border bg-surface px-3 py-2.5 hover:border-teal focus-visible:border-teal">
      <span className={clsx('mt-0.5 w-6 h-6 rounded-md grid place-items-center text-[11px] font-bold text-dark shrink-0', GROUP_COLOR[groupOf(block)])} aria-hidden="true">
        {isAnalysis(block) ? '◆' : isBatchBlock(block) ? 'μ' : '■'}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-fg truncate">{blockName(t, block)}</span>
        <span className="block text-[11px] text-muted truncate">{blockSummary(t, block)}</span>
        {(isHeavy(block) || status) && (
          <span className="flex gap-1 mt-1">{isHeavy(block) && <Chip tone="warn">{t('flow.heavy')}</Chip>}{status && <Chip>{status}</Chip>}</span>
        )}
      </span>
      <ChevronRight size={15} className="text-muted self-center shrink-0" aria-hidden="true" />
    </button>
  )
}

/** The + between two blocks. */
function Link({ onAdd }: { onAdd: () => void }) {
  const t = useT()
  return (
    <div className="relative flex justify-center h-11 sm:h-7">
      <span className="absolute left-1/2 top-0 bottom-0 w-px bg-border" aria-hidden="true" />
      <button type="button" onClick={onAdd} title={t('flow.insert')} aria-label={t('flow.insert')} data-testid="flow-insert"
        className="relative self-center w-9 h-9 sm:w-6 sm:h-6 rounded-full border border-dashed border-field bg-dark text-muted hover:text-teal hover:border-teal grid place-items-center">
        <Plus size={13} />
      </button>
    </div>
  )
}

/** The flow as a vertical chain (phone and desktop): source, common trunk, branches as tabs, each branch's blocks. */
export default function FlowEditor({ files, calibrated, channels }: { files: AudioFile[]; calibrated: number; channels: number }) {
  const t = useT()
  const { flow, setFlow } = useBatchFlow()
  const [branch, setBranch] = useState(0)
  const [editing, setEditing] = useState<string | null>(null)
  const [inserting, setInserting] = useState<{ place: FlowPlace; index: number } | null>(null)
  const bi = Math.min(branch, flow.branches.length - 1)
  const br = flow.branches[bi]
  const branchName = (i: number) => flow.branches[i].name || t('flow.branch', { n: i + 1 })
  const found = editing ? findBlock(flow, editing) : null

  return (
    <div className="flex flex-col" data-testid="flow-editor">
      <div className="rounded-xl border border-border bg-surface px-3 py-2.5 flex flex-col gap-2" data-testid="flow-source">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 w-6 h-6 rounded-md grid place-items-center text-[11px] font-bold text-dark shrink-0 bg-teal" aria-hidden="true">▤</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-fg">{t('flow.source')}</span>
              <InfoTip label={t('flow.source')}>{t('flow.sourceTip')}</InfoTip>
            </div>
            <span className="block text-[11px] text-muted">
              {t(files.length === 1 ? 'flow.nFilesOne' : 'flow.nFiles', { n: files.length })} · {calibrated ? t('flow.cal', { n: calibrated }) : t('flow.uncalAll')}
            </span>
          </div>
        </div>
        {/* one column on a phone, so the tachometer select is never cut (#207) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px] text-muted">
          <span>{t('flow.channel')}: <span className="text-fg-soft">{t('flow.channelFromPP')}</span></span>
          <label className="flex items-center gap-1.5">
            <span className="whitespace-nowrap">{t('flow.tacho')}</span>
            <select value={flow.tacho ?? ''} onChange={e => setFlow({ ...flow, tacho: e.target.value === '' ? null : Number(e.target.value) })}
              className="bg-panel border border-border rounded px-1.5 py-0.5 text-fg text-[11px] shrink-0" data-testid="flow-tacho" title={t('flow.tachoTip')}>
              <option value="">{t('flow.tachoNone')}</option>
              {Array.from({ length: Math.max(channels, 2) }, (_, i) => <option key={i} value={i}>{channels === 2 ? `${i + 1} (${['L', 'R'][i]})` : i + 1}</option>)}
            </select>
          </label>
        </div>
      </div>

      <Link onAdd={() => setInserting({ place: { where: 'trunk' }, index: 0 })} />
      <div className="flex items-center gap-1.5 mb-1.5">
        <p className="eyebrow">{t('flow.trunk')}</p>
        <InfoTip label={t('flow.trunk')}>{t('flow.trunkTip')}</InfoTip>
      </div>
      {flow.trunk.length === 0 && <p className="text-[11px] text-muted mb-1">{t('flow.trunkEmpty')}</p>}
      {flow.trunk.map((b, i) => (
        <div key={b.id}>
          <BlockCard block={b} onOpen={() => setEditing(b.id)} />
          <Link onAdd={() => setInserting({ place: { where: 'trunk' }, index: i + 1 })} />
        </div>
      ))}

      <div className="flex items-center gap-2 text-[11px] text-muted my-1">
        <span className="flex-1 h-px bg-border" /><span>{t('flow.branches')}</span><span className="flex-1 h-px bg-border" />
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1 mb-2" role="tablist" aria-label={t('flow.branches')}>
        {flow.branches.map((b, i) => (
          <button key={b.id} type="button" role="tab" aria-selected={i === bi} onClick={() => setBranch(i)} data-testid={`flow-branch-${i}`}
            className={clsx('shrink-0 rounded-full border px-3 py-1 text-xs', i === bi ? 'border-teal bg-teal/10 text-fg' : 'border-border bg-panel text-muted hover:text-fg')}>
            {i + 1} · {branchName(i)}
          </button>
        ))}
        {flow.branches.length < MAX_FLOW_BRANCHES && (
          <button type="button" onClick={() => { setFlow(addBranch(flow)); setBranch(flow.branches.length) }} data-testid="flow-add-branch"
            className="shrink-0 rounded-full border border-dashed border-field px-3 py-1 text-xs text-muted hover:text-teal hover:border-teal">
            + {t('flow.addBranch')}
          </button>
        )}
      </div>
      <div className="flex items-center gap-1.5 mb-1">
        <input value={br.name} placeholder={t('flow.branch', { n: bi + 1 })} onChange={e => setFlow(renameBranch(flow, bi, e.target.value))}
          aria-label={t('flow.renameBranch')} className="flex-1 min-w-0 bg-transparent border-b border-border focus:border-teal text-xs text-fg px-1 py-0.5 outline-none" />
        {flow.branches.length > 1 && (
          <button type="button" title={t('flow.removeBranch')} aria-label={t('flow.removeBranch')} className="text-muted hover:text-orange p-1"
            onClick={() => { if (window.confirm(t('flow.removeBranchConfirm', { name: branchName(bi) }))) { setFlow(removeBranch(flow, bi)); setBranch(Math.max(0, bi - 1)) } }}>
            <X size={14} />
          </button>
        )}
      </div>
      {br.blocks.length === 0 && <p className="text-[11px] text-muted">{t('flow.branchEmpty')}</p>}
      <Link onAdd={() => setInserting({ place: { where: 'branch', branch: bi }, index: 0 })} />
      {br.blocks.map((b, i) => (
        <div key={b.id}>
          <BlockCard block={b} onOpen={() => setEditing(b.id)} />
          <Link onAdd={() => setInserting({ place: { where: 'branch', branch: bi }, index: i + 1 })} />
        </div>
      ))}

      {found && (
        <BlockDialog flow={flow} block={found.block} onClose={() => setEditing(null)}
          onChange={p => setFlow(updateBlock(flow, found.block.id, p))}
          onMove={d => setFlow(moveBlock(flow, found.block.id, d))}
          onRemove={() => { setFlow(removeBlock(flow, found.block.id)); setEditing(null) }} />
      )}
      {inserting && (
        <PaletteDialog inTrunk={inserting.place.where === 'trunk'}
          where={inserting.place.where === 'trunk' ? t('flow.insertTrunk') : t('flow.insertBranch', { name: branchName(bi) })}
          onClose={() => setInserting(null)}
          onPick={type => { const b = newBlock(type); setFlow(insertBlock(flow, inserting.place, inserting.index, b)); setInserting(null); setEditing(b.id) }} />
      )}
    </div>
  )
}
