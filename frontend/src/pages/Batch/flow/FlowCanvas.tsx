import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { ArrowLeft, ArrowRight, Plus, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import { useT } from '../../../i18n'
import { useBatchFlow } from '../../../store/useBatchFlow'
import InfoTip from '../../../components/ui/InfoTip'
import Chip from '../../../components/ui/Chip'
import {
  addBranch, branchOnly, findBlock, FLOW_BLOCKS, insertBlock, isAnalysis, isBatchBlock, listAt, MAX_FLOW_BRANCHES, moveBlock, newBlock, removeBlock, removeBranch, renameBranch,
  updateBlock, type BatchFlow, type FlowBlock, type FlowBlockType, type FlowPlace,
} from '../../../utils/batchFlow'
import type { AudioFile } from '../../../types'
import { BlockFields } from './BlockDialog'
import { blockName, blockSummary, GROUP_COLOR, groupOf, isHeavy } from './labels'

// Geometry: the source and the trunk on the top row; one row per branch below, fed by a bus from the end of the trunk.
const W = 160, H = 88, GAP = 40, ROW = 112, PAD = 16, TOP = 22
const DRAG = 'application/x-pysqa-flow'
const MIN_ZOOM = 0.8

type Drag = { type: FlowBlockType } | { move: string }

interface Node { block: FlowBlock | null; place: FlowPlace; index: number; x: number; y: number }
interface Slot { place: FlowPlace; index: number; x: number; y: number }

/** Where each box, link and drop place goes. */
function layout(flow: BatchFlow) {
  const colX = (c: number) => PAD + c * (W + GAP)
  const rowY = (r: number) => TOP + r * ROW
  const nodes: Node[] = []
  const slots: Slot[] = []
  const edges: { d: string; color: string }[] = []
  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.max(16, (x2 - x1) / 2)
    return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`
  }
  const source = { x: colX(0), y: rowY(0) }
  const cy = rowY(0) + H / 2
  let lastX = source.x + W
  let tail = source.x + W / 2                      // bottom centre of the last box of the trunk
  const trunk: FlowPlace = { where: 'trunk' }
  flow.trunk.forEach((b, i) => {
    const x = colX(i + 1)
    slots.push({ place: trunk, index: i, x: x - GAP / 2, y: rowY(0) })
    nodes.push({ block: b, place: trunk, index: i, x, y: rowY(0) })
    edges.push({ d: curve(lastX, cy, x, cy), color: 'trunk' })
    lastX = x + W
    tail = x + W / 2
  })
  slots.push({ place: trunk, index: flow.trunk.length, x: lastX + GAP / 2, y: rowY(0) })
  let cols = flow.trunk.length + 2
  const busY = rowY(0) + H + (ROW - H) / 2
  const busX = colX(1) - GAP / 2
  flow.branches.forEach((br, bi) => {
    const y = rowY(bi + 1) + 14
    const place: FlowPlace = { where: 'branch', branch: bi }
    const n = Math.max(br.blocks.length, 1)
    edges.push({ d: `M${tail},${rowY(0) + H} V${busY} H${busX} V${y + H / 2} H${colX(1)}`, color: 'trunk' })
    let prev = colX(1)
    for (let k = 0; k < n; k++) {
      const b = br.blocks[k] ?? null
      const x = colX(k + 1)
      slots.push({ place, index: k, x: x - GAP / 2, y })
      nodes.push({ block: b, place, index: k, x, y })
      if (k > 0) edges.push({ d: curve(prev, y + H / 2, x, y + H / 2), color: b && (isAnalysis(b) || isBatchBlock(b)) ? 'analysis' : 'signal' })
      prev = x + W
    }
    if (br.blocks.length) slots.push({ place, index: br.blocks.length, x: prev + GAP / 2, y })
    cols = Math.max(cols, n + 2)
  })
  return { nodes, slots, edges, source, width: colX(cols) + PAD, height: rowY(flow.branches.length + 1) + 24 }
}

const samePlace = (a: FlowPlace, b: FlowPlace) => a.where === b.where && (a.where === 'trunk' || (b.where === 'branch' && a.branch === b.branch))

/** The flow as boxes linked on a canvas (desktop, #176): drag a block from the palette to a place, drag a box to move it, click to set it up. */
export default function FlowCanvas({ files, calibrated, channels }: { files: AudioFile[]; calibrated: number; channels: number }) {
  const t = useT()
  const { flow, setFlow } = useBatchFlow()
  const [sel, setSel] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [dragging, setDragging] = useState<Drag | null>(null)
  const L = useMemo(() => layout(flow), [flow])
  // #229: a long branch is drawn smaller so it fits the area (down to 80 %), beyond that the area scrolls and says so
  const view = useRef<HTMLDivElement>(null)
  const [viewW, setViewW] = useState(0)
  useEffect(() => {
    const el = view.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { setViewW(el.clientWidth); setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) })
    ro.observe(el); setViewW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const zoom = viewW > 0 ? Math.max(MIN_ZOOM, Math.min(1, (viewW - 4) / L.width)) : 1
  const [atEnd, setAtEnd] = useState(false)
  const scrolls = viewW > 0 && L.width * zoom > viewW + 2 && !atEnd
  const found = sel ? findBlock(flow, sel) : null
  const branchName = (i: number) => flow.branches[i].name || t('flow.branch', { n: i + 1 })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName
      if (!sel || (e.key !== 'Delete' && e.key !== 'Backspace') || /INPUT|SELECT|TEXTAREA/.test(tag ?? '')) return
      if (document.querySelector('[role=dialog]')) return
      e.preventDefault()
      setFlow(removeBlock(useBatchFlow.getState().flow, sel))
      setSel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sel, setFlow])

  const canDrop = (d: Drag | null, place: FlowPlace) => {
    if (!d) return false
    const type = 'type' in d ? d.type : findBlock(flow, d.move)?.block.type
    return !(place.where === 'trunk' && type && branchOnly(type))
  }
  const drop = (d: Drag, place: FlowPlace, index: number) => {
    if (!canDrop(d, place)) return
    if ('type' in d) {
      const b = newBlock(d.type)
      setFlow(insertBlock(flow, place, index, b))
      setSel(b.id)
      return
    }
    const f = findBlock(flow, d.move)
    if (!f) return
    let at = index
    if (samePlace(f.place, place) && f.index < index) at -= 1
    if (samePlace(f.place, place) && f.index === at) return
    setFlow(insertBlock(removeBlock(flow, f.block.id), place, at, f.block))
  }
  const readDrag = (e: DragEvent): Drag | null => {
    try { return JSON.parse(e.dataTransfer.getData(DRAG)) } catch { return dragging }
  }
  /** Click on a palette item: after the selected box, or at the end of the first branch. */
  const append = (type: FlowBlockType) => {
    const analysis = branchOnly(type)
    let place: FlowPlace = { where: 'branch', branch: 0 }
    let index = listAt(flow, place).length
    if (found && !(found.place.where === 'trunk' && analysis)) { place = found.place; index = found.index + 1 }
    const b = newBlock(type)
    setFlow(insertBlock(flow, place, index, b))
    setSel(b.id)
  }

  const groups = ['condition', 'dsp', 'orders', 'analysis', 'metric', 'batch'] as const
  return (
    <div className="grid grid-cols-[170px_1fr_270px] min-h-[440px] rounded-xl border border-border overflow-hidden bg-surface" data-testid="flow-canvas">
      <aside className="border-r border-border p-2 overflow-y-auto max-h-[560px]" aria-label={t('flow.palette')}>
        {groups.map(g => (
          <div key={g} className="mb-2.5">
            <p className="eyebrow mb-1 flex items-center gap-1.5"><span className={clsx('w-2 h-2 rounded-sm', GROUP_COLOR[g])} aria-hidden="true" />{t('flow.group.' + g)}</p>
            {FLOW_BLOCKS.filter(b => b.group === g).map(b => (
              <button key={b.type} type="button" draggable data-testid={`flow-pal-${b.type}`}
                onDragStart={e => { const d: Drag = { type: b.type }; e.dataTransfer.setData(DRAG, JSON.stringify(d)); e.dataTransfer.effectAllowed = 'copy'; setDragging(d) }}
                onDragEnd={() => { setDragging(null); setOver(null) }}
                onClick={() => append(b.type)} title={t('flow.palTip')}
                className="w-full text-left rounded-lg border border-border bg-panel px-2 py-1.5 mb-1 text-xs text-fg hover:border-teal cursor-grab active:cursor-grabbing">
                {t('flow.block.' + b.type)}
              </button>
            ))}
          </div>
        ))}
      </aside>

      <div className="relative min-w-0">
      {scrolls && <button type="button" onClick={() => view.current?.scrollBy({ left: 300, behavior: 'smooth' })} data-testid="flow-canvas-more"
        className="absolute right-2 bottom-2 z-10 flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] text-fg-soft shadow hover:text-fg">
        {t('flow.canvasMore')} <ArrowRight size={12} /></button>}
      <div ref={view} className="relative overflow-auto max-h-[560px] h-full bg-dark" data-testid="flow-canvas-view"
        onScroll={e => { const el = e.currentTarget; setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) }}
        style={{ backgroundImage: 'radial-gradient(circle, rgb(var(--c-muted) / 0.14) 1px, transparent 1px)', backgroundSize: '22px 22px' }}
        onClick={e => { if (e.target === e.currentTarget) setSel(null) }}>
        <div style={{ width: L.width * zoom, height: L.height * zoom }}>
        <div className="relative origin-top-left" style={{ width: L.width, height: L.height, transform: zoom < 1 ? `scale(${zoom})` : undefined }} onClick={e => { if (e.target === e.currentTarget) setSel(null) }}>
          <svg className="absolute inset-0 pointer-events-none" width={L.width} height={L.height} aria-hidden="true">
            {L.edges.map((e, i) => (
              <path key={i} d={e.d} fill="none" strokeWidth={2} strokeLinejoin="round"
                stroke={e.color === 'trunk' ? 'rgb(var(--c-orange))' : e.color === 'analysis' ? 'rgb(var(--c-teal))' : 'rgb(var(--c-field))'} opacity={0.85} />
            ))}
          </svg>

          <div className="absolute rounded-xl border border-teal/60 bg-surface px-2.5 py-2 shadow-lg" style={{ left: L.source.x, top: L.source.y, width: W, height: H }} data-testid="flow-canvas-source">
            <p className="text-xs font-semibold text-fg flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-teal" aria-hidden="true" />{t('flow.source')}</p>
            <p className="text-[11px] text-muted truncate">{t(files.length === 1 ? 'flow.nFilesOne' : 'flow.nFiles', { n: files.length })}</p>
            <label className="text-[11px] text-muted flex items-center gap-1">
              {t('flow.tachoShort')}
              <select value={flow.tacho ?? ''} onChange={e => setFlow({ ...flow, tacho: e.target.value === '' ? null : Number(e.target.value) })}
                className="bg-panel border border-border rounded px-1 text-[11px] text-fg" data-testid="flow-tacho" title={t('flow.tachoTip')}>
                <option value="">{t('flow.tachoNone')}</option>
                {Array.from({ length: Math.max(channels, 2) }, (_, i) => <option key={i} value={i}>{channels === 2 ? `${i + 1} (${['L', 'R'][i]})` : i + 1}</option>)}
              </select>
            </label>
            <span className="sr-only">{calibrated ? t('flow.cal', { n: calibrated }) : t('flow.uncalAll')}</span>
          </div>

          {L.slots.map((s, i) => {
            const key = `${s.place.where}${s.place.where === 'branch' ? s.place.branch : ''}:${s.index}`
            const ok = canDrop(dragging, s.place)
            return (
              <div key={i} data-testid="flow-slot"
                onDragOver={e => { if (ok || !dragging) { e.preventDefault(); setOver(key) } }}
                onDragLeave={() => setOver(o => (o === key ? null : o))}
                onDrop={e => { e.preventDefault(); const d = readDrag(e); setOver(null); setDragging(null); if (d) drop(d, s.place, s.index) }}
                className={clsx('absolute rounded-md transition-colors', dragging && ok && 'border border-dashed border-teal/60', over === key && ok && 'bg-teal/25')}
                style={{ left: s.x - 14, top: s.y - 6, width: 28, height: H + 12 }} />
            )
          })}

          {L.nodes.map((n, i) => n.block ? (
            <button key={n.block.id} type="button" draggable data-testid={`flow-node-${n.block.type}`}
              onDragStart={e => { const d: Drag = { move: n.block!.id }; e.dataTransfer.setData(DRAG, JSON.stringify(d)); e.dataTransfer.effectAllowed = 'move'; setDragging(d) }}
              onDragEnd={() => { setDragging(null); setOver(null) }}
              onClick={() => setSel(n.block!.id)} aria-pressed={sel === n.block.id}
              title={`${blockName(t, n.block)}: ${blockSummary(t, n.block)}`} aria-label={`${t('flow.edit')}: ${blockName(t, n.block)}`}
              className={clsx('absolute text-left rounded-xl border bg-surface px-2.5 py-2 shadow-lg cursor-grab active:cursor-grabbing',
                sel === n.block.id ? 'border-teal ring-2 ring-teal/30' : 'border-border hover:border-field')}
              style={{ left: n.x, top: n.y, width: W, height: H }}>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-fg truncate">
                <span className={clsx('w-2 h-2 rounded-sm shrink-0', GROUP_COLOR[groupOf(n.block)])} aria-hidden="true" />
                <span className="truncate">{blockName(t, n.block)}</span>
              </span>
              <span className="block text-[11px] text-muted leading-tight line-clamp-2 mt-0.5">{blockSummary(t, n.block)}</span>
              <span className="flex gap-1 mt-1">{isAnalysis(n.block) && <Chip tone="ok">{t('flow.analysis')}</Chip>}{isBatchBlock(n.block) && <Chip tone="accent">{t('flow.batchChip')}</Chip>}{isHeavy(n.block) && <Chip tone="warn">{t('flow.heavy')}</Chip>}</span>
            </button>
          ) : (
            // the empty box of a new branch takes the drop over its whole area, not only the thin slot beside it (#208)
            <div key={`empty${i}`} data-testid="flow-empty-drop"
              onDragOver={e => { if (canDrop(dragging, n.place) || !dragging) { e.preventDefault(); setOver(`empty${i}`) } }}
              onDragLeave={() => setOver(o => (o === `empty${i}` ? null : o))}
              onDrop={e => { e.preventDefault(); const d = readDrag(e); setOver(null); setDragging(null); if (d) drop(d, n.place, 0) }}
              className={clsx('absolute rounded-xl border border-dashed text-[11px] text-muted grid place-items-center text-center px-2 transition-colors',
                over === `empty${i}` && canDrop(dragging, n.place) ? 'border-teal bg-teal/15' : 'border-field')}
              style={{ left: n.x, top: n.y, width: W, height: H }}>{t('flow.dropHere')}</div>
          ))}

          <span className="absolute text-[11px] text-muted" style={{ left: PAD, top: 4 }}>{t('flow.trunk')}</span>
          {flow.branches.map((_, bi) => (
            <span key={bi} className="absolute text-[11px] text-muted" style={{ left: L.nodes.find(n => n.place.where === 'branch' && n.place.branch === bi)!.x, top: L.nodes.find(n => n.place.where === 'branch' && n.place.branch === bi)!.y - 17 }}>
              {bi + 1} · {branchName(bi)}
            </span>
          ))}
        </div>
        </div>
      </div>
      </div>

      <aside className="border-l border-border p-3 overflow-y-auto max-h-[560px]" data-testid="flow-inspector">
        {found ? (
          <>
            <p className="eyebrow">{t('flow.group.' + groupOf(found.block))}</p>
            <h3 className="text-sm font-semibold text-fg mb-1">{blockName(t, found.block)}</h3>
            <BlockFields flow={flow} block={found.block} onChange={p => setFlow(updateBlock(flow, found.block.id, p))} />
            <div className="grid grid-cols-3 gap-1.5 mt-3">
              <button type="button" className="btn btn-secondary" title={t('flow.left')} aria-label={t('flow.left')} onClick={() => setFlow(moveBlock(flow, found.block.id, -1))}><ArrowLeft size={13} /></button>
              <button type="button" className="btn btn-secondary" title={t('flow.right')} aria-label={t('flow.right')} onClick={() => setFlow(moveBlock(flow, found.block.id, 1))}><ArrowRight size={13} /></button>
              <button type="button" className="btn btn-secondary text-orange" title={t('flow.remove')} aria-label={t('flow.remove')} data-testid="flow-block-remove"
                onClick={() => { setFlow(removeBlock(flow, found.block.id)); setSel(null) }}><Trash2 size={13} /></button>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-1.5"><p className="eyebrow">{t('flow.branches')}</p><InfoTip label={t('flow.branches')}>{t('flow.branchesTip')}</InfoTip></div>
            {flow.branches.map((b, bi) => (
              <div key={b.id} className="flex items-center gap-1.5">
                <span className="text-[11px] text-muted w-4">{bi + 1}</span>
                <input value={b.name} placeholder={t('flow.branch', { n: bi + 1 })} onChange={e => setFlow(renameBranch(flow, bi, e.target.value))} aria-label={t('flow.renameBranch')}
                  className="flex-1 min-w-0 bg-panel border border-border rounded-lg px-2 py-1 text-xs text-fg" />
                {flow.branches.length > 1 && (
                  <button type="button" title={t('flow.removeBranch')} aria-label={t('flow.removeBranch')} className="text-muted hover:text-orange p-1"
                    onClick={() => { if (window.confirm(t('flow.removeBranchConfirm', { name: branchName(bi) }))) setFlow(removeBranch(flow, bi)) }}><X size={13} /></button>
                )}
              </div>
            ))}
            {flow.branches.length < MAX_FLOW_BRANCHES && (
              <button type="button" className="btn btn-secondary self-start" onClick={() => setFlow(addBranch(flow))} data-testid="flow-add-branch"><Plus size={13} /> {t('flow.addBranch')}</button>
            )}
            <p className="text-[11px] text-muted">{t('flow.inspectorHint')}</p>
            <p className="text-[11px] text-muted">{t('flow.canvasHint')}</p>
          </div>
        )}
      </aside>
    </div>
  )
}
