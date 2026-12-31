/**
 * Product target sets (#402): the limits one product is judged by, kept in the account or passed on as a `.pysqa-metas` file.
 * The pure part; tested by `dev-tests/test_target_sets.js`.
 *
 * A set is only a source of limits: applying one fills the same table limits and flow limit blocks as typing, and the verdict
 * comes from the existing functions (`judgeRow`, `evalLimit`, `evalValueLimit`). What a set adds is what a typed number does
 * not say: the statistic and the unit it was written in, and every limit it has. So a limit whose column is not in the table,
 * was not computed, or is on another scale is never compared and never counted as passed.
 * Applying copies the values: editing or deleting the saved set changes nothing on screen, in an export or in a project.
 * Everything read back (file, account, project) is checked here; the server has the same rules (`backend/accounts/targets.py`).
 */
import { ANNOYANCE_MODELS, ANNOYANCE_UNIT, BATCH_METRICS } from '../pages/Batch/config'
import { hasLimit } from './batchLimits'
import {
  batchTarget, blockDef, isBatchBlock, MAX_BRANCH_BLOCKS, MAX_FLOW_BRANCHES, newBlock, newBlockId, parseBound, parseFlow, parseMaskPoints,
  type BatchFlow, type FlowBlock, type FlowParams,
} from './batchFlow'
import { BATCH_STATS, type BatchLimit, type BatchRow, type BatchStat } from '../types'

export const TARGETS_FORMAT = 'pysqa-targets'
export const TARGETS_VERSION = 1
export const TARGETS_EXT = '.pysqa-metas'
export const MAX_TARGETS_BYTES = 200_000        // under the account's 256 KB per item
export const MAX_SET_NAME = 80
export const MAX_DESCRIPTION = 500
export const MAX_UNIT = 20
export const MAX_TABLE_LIMITS = 60
export const MAX_FLOW_LIMITS = 12

/** A limit of a column of the Batch table. `unit` is the one the numbers were written in. */
export interface TargetLimit { metric: string; stat: BatchStat; min: number | null; max: number | null; unit: string }
/** A limit block of the flow and the analysis it checks. `limit` holds the block's own settings, with `unit` and `x_unit`. */
export interface TargetFlowLimit { analysis: { type: string; params: FlowParams }; limit: FlowParams }
export interface TargetSet { name: string; description: string; savedAt: string; limits: TargetLimit[]; flow: TargetFlowLimit[] }

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g
export const cleanSetText = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(CONTROL, ' ').trim().slice(0, max).trim() : '')
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export const isTableTarget = (key: string): boolean =>
  BATCH_METRICS.some(m => m.key === key) || ANNOYANCE_MODELS.some(a => `annoyance_${a.key}` === key)
const isMetric = (key: string) => BATCH_METRICS.some(m => m.key === key)
const isLevel = (key: string) => key === 'level_laf' || key === 'level_las'

// ── Reading and writing ──────────────────────────────────────────────────────

/** A file, item or project that cannot be read; `key` is the text that says why and what to do. */
export class TargetError extends Error {
  constructor(public readonly key: string) { super(key) }
}
export const fileErrorKey = (e: unknown): string => (e instanceof TargetError ? e.key : 'tg.err.format')
const bad = (): never => { throw new TargetError('tg.err.format') }

function parseLimit(v: unknown): TargetLimit {
  if (!isObj(v) || typeof v.metric !== 'string' || !isTableTarget(v.metric)) return bad()
  const stat = BATCH_STATS.find(s => s === v.stat)
  const bound = (b: unknown): number | null => (b == null ? null : num(b) && Math.abs(b) <= 1e12 ? b : bad())
  const min = bound(v.min), max = bound(v.max)
  const unit = typeof v.unit === 'string' && v.unit === cleanSetText(v.unit, MAX_UNIT) ? v.unit : bad()
  if (!stat || (stat !== 'global' && !isMetric(v.metric)) || (min == null && max == null)) return bad()
  return { metric: v.metric, stat, min, max, unit }
}

/** The limit settings a set may carry: a mask, or a bound on a single value. Comparisons with the batch or a golden part are
 *  not targets of a product (they have no scale of their own and name files). */
export const FLOW_KEYS = ['limit_mode', 'on_curve', 'on_value', 'mask', 'v_ref', 'v_up', 'v_lo', 'x_min', 'x_max', 'min_cover', 'smooth_pts',
  'fail_points', 'need_cal', 'outside_fail', 'on_warning', 'apply_group', 'unit', 'x_unit'] as const
export const portableBlock = (p: FlowParams): boolean => p.limit_mode === 'mask' || (p.limit_mode === 'value' && (p.v_ref ?? 'abs') === 'abs')

const pick = (p: FlowParams): FlowParams => Object.fromEntries(FLOW_KEYS.filter(k => p[k] !== undefined).map(k => [k, p[k]]))

function parseFlowLimit(v: unknown): TargetFlowLimit {
  if (!isObj(v) || !isObj(v.analysis) || !isObj(v.limit)) return bad()
  const def = typeof v.analysis.type === 'string' ? blockDef(v.analysis.type) : undefined
  if (!def?.analysis) return bad()
  // the flow's own reader cleans both blocks: unknown settings go, numbers are clamped
  let blocks: FlowBlock[]
  try {
    blocks = parseFlow({ branches: [{ id: 'r', blocks: [{ type: def.type, params: v.analysis.params }, { type: 'limit', params: v.limit }] }] }).branches[0].blocks
  } catch { return bad() }
  const [analysis, block] = blocks
  const limit = pick(block.params)
  if (!portableBlock(limit)) return bad()
  limit.unit = cleanSetText(limit.unit, MAX_UNIT)
  limit.x_unit = cleanSetText(limit.x_unit, MAX_UNIT)
  if (limit.limit_mode === 'mask' ? !parseMaskPoints(String(limit.mask ?? '')).length
    : !limit.on_value || (parseBound(limit.v_up) == null && parseBound(limit.v_lo) == null)) return bad()
  if (!limit.unit) return bad()
  return { analysis: { type: analysis.type, params: analysis.params }, limit }
}

/** Reads a set from a file's text, an account item or a project. Throws `tg.err.*`. Nothing is left out silently: a set with
 *  one limit this version cannot read is refused whole. */
export function parseTargetSet(input: unknown): TargetSet {
  let obj: unknown = input
  if (typeof input === 'string') {
    if (input.length > MAX_TARGETS_BYTES) throw new TargetError('tg.err.size')
    try { obj = JSON.parse(input.replace(/^\ufeff/, '')) } catch { throw new TargetError('tg.err.json') }
  }
  if (!isObj(obj) || obj.format !== TARGETS_FORMAT || !num(obj.version)) return bad()
  if (obj.version > TARGETS_VERSION) throw new TargetError('tg.err.newer')
  const limits = Array.isArray(obj.limits) && obj.limits.length <= MAX_TABLE_LIMITS ? obj.limits.map(parseLimit) : bad()
  const flow = Array.isArray(obj.flow) && obj.flow.length <= MAX_FLOW_LIMITS ? obj.flow.map(parseFlowLimit) : bad()
  if (new Set(limits.map(l => l.metric)).size !== limits.length || !(limits.length + flow.length)) return bad()
  const name = cleanSetText(obj.name, MAX_SET_NAME)
  if (!name) return bad()
  const savedAt = typeof obj.savedAt === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(obj.savedAt) && !Number.isNaN(Date.parse(obj.savedAt)) ? obj.savedAt : ''
  return { name, description: cleanSetText(obj.description, MAX_DESCRIPTION), savedAt, limits, flow }
}

export const targetsPayload = (s: TargetSet): Record<string, unknown> =>
  ({ format: TARGETS_FORMAT, version: TARGETS_VERSION, name: s.name, description: s.description, savedAt: s.savedAt, limits: s.limits, flow: s.flow })
export const serializeTargetSet = (s: TargetSet): string => JSON.stringify(targetsPayload(s), null, 1)
export function readTargetSet(payload: unknown): TargetSet | null {
  try { return payload == null ? null : parseTargetSet(payload) } catch { return null }
}
export const setFileName = (name: string): string =>
  `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'metas'}${TARGETS_EXT}`

// ── Identity ─────────────────────────────────────────────────────────────────

function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(36)
}
/** The same content gives the same id: it ties the flow blocks to the set they came from. */
export const setId = (s: TargetSet): string => hash(JSON.stringify([s.name, s.savedAt, s.limits, s.flow]))
const blockHash = (p: FlowParams): string => hash(JSON.stringify(FLOW_KEYS.map(k => String(p[k] ?? ''))))

/** The limit blocks of a flow that came from a set (from `setIdOf`, or from any set). */
export function setBlocks(flow: BatchFlow, setIdOf?: string): FlowBlock[] {
  return flow.branches.flatMap(br => br.blocks.filter(b => b.type === 'limit' && !!b.params.set_id && (!setIdOf || b.params.set_id === setIdOf)))
}
export const blockModified = (b: FlowBlock): boolean => !!b.params.set_hash && blockHash(b.params) !== b.params.set_hash

// ── What the table and the flow have of a set ────────────────────────────────

/** Table limits of a set whose column is not among `keys`. */
export const missingColumns = (s: TargetSet, keys: Iterable<string>): TargetLimit[] => {
  const have = new Set(keys)
  return s.limits.filter(l => !have.has(l.metric))
}
/** The flow limits of a set with no block in the flow (never added, or deleted since). */
export function missingFlow(s: TargetSet, flow: BatchFlow): number[] {
  const have = new Set(setBlocks(flow, setId(s)).map(b => Number(b.params.set_index)))
  return s.flow.map((_, i) => i).filter(i => !have.has(i))
}

/** Was a limit of the set changed, removed or added by hand since it was applied? A limit that was never put in the flow is
 *  not a change (it is reported as left out). */
export function setModified(s: TargetSet, limits: Record<string, BatchLimit>, statOf: (k: string) => BatchStat, flow: BatchFlow): boolean {
  const limited = Object.keys(limits).filter(k => hasLimit(limits[k]))
  if (limited.length !== s.limits.length) return true
  for (const t of s.limits) {
    const l = limits[t.metric]
    if (!l || (l.min ?? null) !== t.min || (l.max ?? null) !== t.max) return true
    if (isMetric(t.metric) && statOf(t.metric) !== t.stat) return true
  }
  return setBlocks(flow, setId(s)).some(blockModified)
}

// ── The guard in front of the table's verdict ────────────────────────────────

/** Why a value is not compared with the set's limit of its column. */
export type Blocked = 'column' | 'unit' | 'uncal' | 'stat'

/** The unit of a row's value in a column: the level meters of an uncalibrated file are in dBFS (#345). */
export const valueUnit = (row: BatchRow, key: string, unitOf: (k: string) => string): string => (isLevel(key) ? (row.dbfs ? 'dBFS' : 'dB') : unitOf(key))

/**
 * The row the set's verdict is made from: the row itself, without the values that cannot be compared with the set's limits
 * (`judge` then says "missing", never "pass"). Typed limits (no set) are not touched.
 * As in the flow's limits, an absolute target does not judge an uncalibrated file (one written in dBFS does).
 */
export function guardRow(row: BatchRow, set: TargetSet | null, columns: Set<string>, statOf: (k: string) => BatchStat,
  unitOf: (k: string) => string): { row: BatchRow; blocked: Record<string, Blocked> } {
  const blocked: Record<string, Blocked> = {}
  if (!set) return { row, blocked }
  for (const t of set.limits) {
    const k = t.metric
    if (!columns.has(k)) blocked[k] = 'column'
    else if (row[k] == null) continue
    else if (valueUnit(row, k, unitOf) !== t.unit) blocked[k] = 'unit'
    else if (row.uncalibrated && t.unit !== 'dBFS') blocked[k] = 'uncal'
    // a column shows the global value when a metric has no time series: that is not the N5 the target was written for
    else if (t.stat !== 'global' && statOf(k) === t.stat && row.raw?.[k] && row.raw[k]![t.stat] == null) blocked[k] = 'stat'
  }
  const out: BatchRow = { ...row }
  for (const k of Object.keys(blocked)) out[k] = null
  return { row: out, blocked }
}

export type SetVerdict = 'pass' | 'fail' | 'missing' | 'none'
/** The set's limits in the flow for one file: every one must have been checked and passed. `limits` = the flow's limit results. */
export function flowPart(set: TargetSet, limits: { block: FlowBlock; problem?: string; files: { audio_id: string; pass: boolean | null; reason?: string }[] }[],
  audioId: string): SetVerdict {
  if (!set.flow.length) return 'none'
  const id = setId(set)
  let open = false, applied = 0
  for (let i = 0; i < set.flow.length; i++) {
    const mine = limits.filter(l => l.block.params.set_id === id && Number(l.block.params.set_index) === i)
    const got = mine.flatMap(l => (l.problem ? [{ audio_id: audioId, pass: null, reason: 'problem' }] : l.files.filter(f => f.audio_id === audioId)))
    if (!got.length) { open = true; continue }
    if (got.every(f => f.reason === 'scope')) continue
    applied += 1
    if (got.some(f => f.pass === false)) return 'fail'
    if (got.some(f => f.pass !== true && f.reason !== 'scope')) open = true
  }
  return open || !applied ? 'missing' : 'pass'
}
/** The table's limits and the flow's limits of a set, together. */
export function bothParts(table: SetVerdict, flow: SetVerdict): SetVerdict {
  if (table === 'fail' || flow === 'fail') return 'fail'
  if (table === 'missing' || flow === 'missing') return 'missing'
  return table === 'pass' || flow === 'pass' ? 'pass' : 'none'
}

// ── Saving what is on screen ─────────────────────────────────────────────────

export type LeftReason = 'column' | 'relative' | 'unit' | 'incomplete' | 'many'
export interface SetDraft { limits: TargetLimit[]; flow: TargetFlowLimit[]; left: { key: string; reason: LeftReason }[] }

/** The limits on screen as a set's lists. `unitOf` = the unit each table column is written in; `flowUnits` = the unit and x unit
 *  of each limit block, from the flow's last results (a block applied from a set already says them). What cannot be kept is
 *  listed in `left`, never dropped in silence. */
export function draftFromScreen(limits: Record<string, BatchLimit>, statOf: (k: string) => BatchStat, unitOf: (k: string) => string,
  flow: BatchFlow, flowUnits: Record<string, { unit: string; x_unit: string }>): SetDraft {
  const out: SetDraft = { limits: [], flow: [], left: [] }
  for (const [k, l] of Object.entries(limits)) {
    if (!hasLimit(l)) continue
    if (!isTableTarget(k)) { out.left.push({ key: k, reason: 'column' }); continue }
    if (out.limits.length >= MAX_TABLE_LIMITS) { out.left.push({ key: k, reason: 'many' }); continue }
    out.limits.push({ metric: k, stat: isMetric(k) ? statOf(k) : 'global', min: l.min ?? null, max: l.max ?? null, unit: unitOf(k) })
  }
  for (const br of flow.branches) for (const b of br.blocks) {
    if (b.type !== 'limit') continue
    const target = batchTarget(flow, b.id)
    const left = (reason: LeftReason) => out.left.push({ key: b.id, reason })
    if (!portableBlock(b.params)) { left('relative'); continue }
    const units = b.params.unit ? { unit: String(b.params.unit), x_unit: String(b.params.x_unit ?? '') } : flowUnits[b.id]
    if (!target) { left('incomplete'); continue }
    if (!units?.unit) { left('unit'); continue }
    if (out.flow.length >= MAX_FLOW_LIMITS) { left('many'); continue }
    try {
      out.flow.push(parseFlowLimit({ analysis: { type: target.type, params: target.params }, limit: { ...pick(b.params), ...units } }))
    } catch { left('incomplete') }
  }
  return out
}
export const unitOfColumn = (key: string, rows: BatchRow[] | null): string => {
  if (isLevel(key)) return rows?.length && rows.every(r => r.dbfs) ? 'dBFS' : 'dB'
  return isMetric(key) ? BATCH_METRICS.find(m => m.key === key)!.unit : ANNOYANCE_UNIT
}

// ── Applying ─────────────────────────────────────────────────────────────────

/** The settings of an analysis that change the curve or value a limit is about. */
const SAME: Record<string, string[]> = { metric: ['key', 'x_rpm'], octave: ['weighting'], spectrum: ['df', 'window'], envelope: ['mod_max_hz'],
  orders: ['cuts', 'order_resolution'] }
export const sameAnalysis = (a: Pick<FlowBlock, 'type' | 'params'>, b: TargetFlowLimit['analysis']): boolean =>
  a.type === b.type && (SAME[a.type] ?? []).every(k => String(a.params[k] ?? '').replace(/\s+/g, '') === String(b.params[k] ?? '').replace(/\s+/g, ''))

export type FlowStepKind = 'add' | 'replace' | 'branch' | 'left'
export interface FlowPlan { flow: BatchFlow; steps: { index: number; kind: FlowStepKind }[]; removed: number }

/**
 * The flow with the set's limit blocks. A block of another set goes away; a block already on the same analysis for the same
 * curve or value is replaced; an analysis the flow does not have leaves the limit out, unless `addAnalyses` (then it gets a
 * branch of its own). Blocks the person typed elsewhere stay.
 */
export function applyToFlow(set: TargetSet, flow: BatchFlow, addAnalyses = false): FlowPlan {
  const id = setId(set)
  let removed = 0
  const branches = flow.branches.map(br => ({ ...br, blocks: br.blocks.filter(b => {
    const other = b.type === 'limit' && !!b.params.set_id && b.params.set_id !== id
    if (other) removed += 1
    return !other
  }) }))
  const out: BatchFlow = { ...flow, branches }
  const steps: FlowPlan['steps'] = []
  const used = new Set<string>()
  set.flow.forEach((t, index) => {
    const params: FlowParams = { ...blockDef('limit')!.defaults, ...t.limit }
    Object.assign(params, { set_id: id, set_name: set.name, set_saved: set.savedAt, set_index: index, set_count: set.flow.length, set_hash: blockHash(params) })
    for (const br of out.branches) {
      const at = br.blocks.findIndex(b => blockDef(b.type)?.analysis && sameAnalysis(b, t.analysis))
      if (at < 0) continue
      let end = at + 1
      while (end < br.blocks.length && isBatchBlock(br.blocks[end])) end += 1
      const old = br.blocks.slice(at + 1, end).find(b => b.type === 'limit' && !used.has(b.id) && (Number(b.params.set_index) === index && b.params.set_id === id
        || !b.params.set_id && b.params.limit_mode === t.limit.limit_mode
        && (t.limit.limit_mode === 'mask' ? String(b.params.on_curve ?? '') === String(t.limit.on_curve ?? '') : b.params.on_value === t.limit.on_value)))
      if (old) { br.blocks = br.blocks.map(b => (b === old ? { ...b, params } : b)); used.add(old.id); steps.push({ index, kind: 'replace' }); return }
      if (br.blocks.length >= MAX_BRANCH_BLOCKS) continue
      const block: FlowBlock = { id: newBlockId(), type: 'limit', params }
      br.blocks = [...br.blocks.slice(0, end), block, ...br.blocks.slice(end)]
      used.add(block.id); steps.push({ index, kind: 'add' }); return
    }
    if (addAnalyses && out.branches.length < MAX_FLOW_BRANCHES) {
      const block: FlowBlock = { id: newBlockId(), type: 'limit', params }
      out.branches = [...out.branches, { id: newBlockId('r'), name: '', blocks: [newBlock(t.analysis.type as FlowBlock['type'], t.analysis.params), block] }]
      used.add(block.id); steps.push({ index, kind: 'branch' }); return
    }
    steps.push({ index, kind: 'left' })
  })
  return { flow: out, steps, removed }
}

/** The flow without the blocks of any set (when the applied set is taken off). */
export const withoutSetBlocks = (flow: BatchFlow): BatchFlow =>
  ({ ...flow, branches: flow.branches.map(br => ({ ...br, blocks: br.blocks.filter(b => !(b.type === 'limit' && b.params.set_id)) })) })

export interface TableStep { limit: TargetLimit; old: BatchLimit | null; oldStat: BatchStat | null; inTable: boolean }
export interface ApplyPlan {
  table: TableStep[]
  dropped: string[]                                    // typed limits of columns the set does not limit: they go away
  limits: Record<string, BatchLimit>
  stats: Record<string, BatchStat>
  flow: FlowPlan
}
/** What applying a set would do, to be shown before it is done. The table's limits become the set's. */
export function planApply(set: TargetSet, limits: Record<string, BatchLimit>, stats: Record<string, BatchStat>, statOf: (k: string) => BatchStat,
  columns: Iterable<string>, flow: BatchFlow): ApplyPlan {
  const have = new Set(columns)
  const table: TableStep[] = set.limits.map(t => ({
    limit: t, old: hasLimit(limits[t.metric]) && (limits[t.metric].min !== t.min || limits[t.metric].max !== t.max) ? limits[t.metric] : null,
    oldStat: isMetric(t.metric) && statOf(t.metric) !== t.stat ? statOf(t.metric) : null,
    inTable: have.has(t.metric),
  }))
  return {
    table,
    dropped: Object.keys(limits).filter(k => hasLimit(limits[k]) && !set.limits.some(t => t.metric === k)),
    limits: Object.fromEntries(set.limits.map(t => [t.metric, { min: t.min, max: t.max }])),
    stats: { ...stats, ...Object.fromEntries(set.limits.filter(t => isMetric(t.metric)).map(t => [t.metric, t.stat])) },
    flow: applyToFlow(set, flow),
  }
}
