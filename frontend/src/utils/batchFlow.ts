// Batch processing flow (#174-#177): the chain of blocks the Batch page applies to every file, the jobs it sends to
// POST /api/flow/run (one per file and analysis), and how the answers become overlaid curves and table columns.
// Pure: dev-tests/test_batch_flow.js runs it under Node.
//
// A flow is a common trunk of processing blocks, then one or more branches; each branch is a list of blocks where
// processing blocks and analyses can be mixed: an analysis gets the trunk plus the processing blocks above it in its
// branch. Stage 1 (#175) is a flow with one branch (a serial chain); stage 2 (#176) adds branches and the file format.

export const BATCH_FLOW_FORMAT = 'pysqa-batch-flow'
export const BATCH_FLOW_VERSION = 1
export const MAX_FLOW_STEPS = 12          // processing blocks of one chain (backend flow_service.MAX_STEPS)
export const MAX_FLOW_BRANCHES = 6
export const MAX_BRANCH_BLOCKS = 16

export type FlowStepType = 'weighting' | 'filter' | 'window' | 'trim' | 'gain' | 'vk'
export type FlowAnalysisType = 'spectrum' | 'octave' | 'envelope' | 'orders' | 'metric'
/** Blocks that work on the whole batch (#188, #189): after an analysis in a branch, computed in the browser once every file answered. */
export type FlowBatchType = 'stats' | 'limit'
export type FlowBlockType = FlowStepType | FlowAnalysisType | FlowBatchType
export type FlowParams = Record<string, string | number | boolean>

export interface FlowBlock { id: string; type: FlowBlockType; params: FlowParams }
export interface FlowBranch { id: string; name: string; blocks: FlowBlock[] }
export interface BatchFlow {
  tacho: number | null                    // the tachometer channel of the files (from 0), for the order map
  trunk: FlowBlock[]                      // processing blocks only
  branches: FlowBranch[]
  groups?: string                         // groups by name (#188): parts of file names separated by commas ("base, var")
}

export type FlowGroup = 'condition' | 'dsp' | 'orders' | 'analysis' | 'metric' | 'batch'

/** A field of a block's settings. `options`: a choice; otherwise a number (min/max) or free text. */
export interface FlowField { key: string; kind: 'number' | 'select' | 'text' | 'metric' | 'bool' | 'mask' | 'curve' | 'value'; min?: number; max?: number; step?: number; unit?: string; options?: string[]
  /** Folded under "Advanced" in the block's settings (#229): the defaults suit most lines. */
  advanced?: boolean }
export interface FlowBlockDef { type: FlowBlockType; group: FlowGroup; analysis: boolean; batch?: boolean; defaults: FlowParams; fields: FlowField[]; icon: string }
export const MAX_MASK_CHARS = 20000

export const FLOW_METRICS = [
  'loudness_zwk', 'loudness_ecma', 'sharpness_din', 'sharpness_aures', 'sharpness_bismarck', 'sharpness_fastl',
  'roughness_dw', 'roughness_ecma', 'fluctuation_ecma', 'tonality_ecma', 'tonality_aures', 'tonal_audibility',
  'ipm', 'tnr_ecma', 'pr_ecma', 'sii_ansi', 'level_laf', 'level_las', 'modulation_spectrum',
] as const

export const FLOW_BLOCKS: FlowBlockDef[] = [
  { type: 'trim', group: 'condition', analysis: false, icon: '✂', defaults: { start_s: 0, end_cut_s: 0 },
    fields: [{ key: 'start_s', kind: 'number', min: 0, max: 3600, step: 0.1, unit: 's' }, { key: 'end_cut_s', kind: 'number', min: 0, max: 3600, step: 0.1, unit: 's' }] },
  { type: 'gain', group: 'condition', analysis: false, icon: '±', defaults: { db: 0 },
    fields: [{ key: 'db', kind: 'number', min: -60, max: 60, step: 0.5, unit: 'dB' }] },
  { type: 'weighting', group: 'dsp', analysis: false, icon: 'A', defaults: { curve: 'A' },
    fields: [{ key: 'curve', kind: 'select', options: ['A', 'C', 'Z'] }] },
  { type: 'filter', group: 'dsp', analysis: false, icon: '∿', defaults: { kind: 'highpass', f1: 20, f2: 5000, order: 4 },
    fields: [{ key: 'kind', kind: 'select', options: ['highpass', 'lowpass', 'bandpass', 'bandstop'] },
      { key: 'f1', kind: 'number', min: 1, max: 96000, step: 1, unit: 'Hz' }, { key: 'f2', kind: 'number', min: 1, max: 96000, step: 1, unit: 'Hz' },
      { key: 'order', kind: 'select', options: ['2', '4', '6', '8'] }] },
  { type: 'window', group: 'dsp', analysis: false, icon: '◠', defaults: { kind: 'tukey', fade_ms: 50 },
    fields: [{ key: 'kind', kind: 'select', options: ['tukey', 'hann', 'hamming', 'blackman'] }, { key: 'fade_ms', kind: 'number', min: 0, max: 10000, step: 5, unit: 'ms' }] },
  { type: 'orders', group: 'orders', analysis: true, icon: '◎',
    defaults: { cuts: '1, 2', rpm_source: 'tacho', ppr: 1, ref_order: 1, rpm_min: 500, rpm_max: 6000, max_order: 20, order_resolution: 0.125, rpm_step: 0 },
    fields: [{ key: 'cuts', kind: 'text' }, { key: 'rpm_source', kind: 'select', options: ['tacho', 'sound'] }, { key: 'ppr', kind: 'number', min: 1, max: 10000, step: 1 },
      { key: 'ref_order', kind: 'number', min: 0.01, max: 200, step: 0.5 }, { key: 'rpm_min', kind: 'number', min: 1, max: 200000, step: 50, unit: 'rpm' },
      { key: 'rpm_max', kind: 'number', min: 1, max: 200000, step: 50, unit: 'rpm' }, { key: 'max_order', kind: 'number', min: 1, max: 200, step: 1 },
      { key: 'order_resolution', kind: 'select', options: ['1', '0.5', '0.25', '0.125', '0.0625'] },
      { key: 'rpm_step', kind: 'number', min: 0, max: 5000, step: 10, unit: 'rpm' }] },
  { type: 'vk', group: 'orders', analysis: false, icon: '≋',
    defaults: { mode: 'extract', orders: '1, 2', bandwidth: 5, poles: 2, rpm_source: 'tacho', ppr: 1, ref_order: 1, rpm_min: 500, rpm_max: 6000 },
    fields: [{ key: 'mode', kind: 'select', options: ['extract', 'remove'] }, { key: 'orders', kind: 'text' },
      { key: 'bandwidth', kind: 'number', min: 0.1, max: 200, step: 0.5, unit: 'Hz' }, { key: 'poles', kind: 'select', options: ['1', '2'] },
      { key: 'rpm_source', kind: 'select', options: ['tacho', 'sound'] }, { key: 'ppr', kind: 'number', min: 1, max: 10000, step: 1 },
      { key: 'ref_order', kind: 'number', min: 0.01, max: 200, step: 0.5 }, { key: 'rpm_min', kind: 'number', min: 1, max: 200000, step: 50, unit: 'rpm' },
      { key: 'rpm_max', kind: 'number', min: 1, max: 200000, step: 50, unit: 'rpm' }] },
  { type: 'spectrum', group: 'analysis', analysis: true, icon: '▁▃', defaults: { df: 2, window: 'hann' },
    fields: [{ key: 'df', kind: 'number', min: 0.05, max: 1000, step: 0.5, unit: 'Hz' }, { key: 'window', kind: 'select', options: ['hann', 'hamming', 'blackman', 'flattop', 'rect'] }] },
  { type: 'octave', group: 'analysis', analysis: true, icon: '▥', defaults: { weighting: 'Z' },
    fields: [{ key: 'weighting', kind: 'select', options: ['Z', 'A', 'C'] }] },
  { type: 'envelope', group: 'analysis', analysis: true, icon: '⌇', defaults: { mod_max_hz: 500 },
    fields: [{ key: 'mod_max_hz', kind: 'number', min: 2, max: 2000, step: 10, unit: 'Hz' }] },
  { type: 'metric', group: 'metric', analysis: true, icon: 'Ψ',
    defaults: { key: 'loudness_zwk', x_rpm: false, rpm_source: 'tacho', ppr: 1, ref_order: 1, rpm_min: 500, rpm_max: 6000, rpm_step: 0 },
    fields: [{ key: 'key', kind: 'metric' }, { key: 'x_rpm', kind: 'bool' }, { key: 'rpm_source', kind: 'select', options: ['tacho', 'sound'] },
      { key: 'ppr', kind: 'number', min: 1, max: 10000, step: 1 }, { key: 'ref_order', kind: 'number', min: 0.01, max: 200, step: 0.5 },
      { key: 'rpm_min', kind: 'number', min: 1, max: 200000, step: 50, unit: 'rpm' }, { key: 'rpm_max', kind: 'number', min: 1, max: 200000, step: 50, unit: 'rpm' },
      { key: 'rpm_step', kind: 'number', min: 0, max: 5000, step: 10, unit: 'rpm' }] },
  { type: 'stats', group: 'batch', analysis: false, batch: true, icon: 'μ', defaults: { mean: 'median', band: 'pct', by_group: true, hide_files: false },
    fields: [{ key: 'mean', kind: 'select', options: ['median', 'auto', 'energy', 'arith'] }, { key: 'band', kind: 'select', options: ['pct', 'std', 'minmax', 'both', 'none'] },
      { key: 'by_group', kind: 'bool' }, { key: 'hide_files', kind: 'bool' }] },
  { type: 'limit', group: 'batch', analysis: false, batch: true, icon: '⊤',
    defaults: { on_curve: '', limit_mode: 'mask', mask: '', golden: '', ref_group: '', apply_group: '', fail_points: 1, smooth_pts: 1, ref_stat: 'median', ref_reject: true, min_ref: 5, tol_kind: 'fixed', k_sigma: 3, tol_min: 0.5,
      tol_up: 3, two_sided: false, tol_down: 3, x_min: 0, x_max: 0, min_cover: 95,
      on_value: '', v_ref: 'abs', v_up: '', v_lo: '', need_cal: true, outside_fail: false, on_warning: 'open', unit: '', x_unit: '', set_id: '', set_name: '', set_saved: '', set_index: 0, set_count: 0, set_hash: '' },
    fields: [{ key: 'limit_mode', kind: 'select', options: ['mask', 'mean', 'golden', 'value'] }, { key: 'on_curve', kind: 'curve' }, { key: 'on_value', kind: 'value' },
      { key: 'v_ref', kind: 'select', options: ['abs', 'median', 'golden'] },
      { key: 'mask', kind: 'mask' }, { key: 'golden', kind: 'text' }, { key: 'ref_group', kind: 'text' }, { key: 'apply_group', kind: 'text' },
      { key: 'ref_stat', kind: 'select', options: ['median', 'arith', 'energy'], advanced: true }, { key: 'ref_reject', kind: 'bool', advanced: true },
      { key: 'min_ref', kind: 'number', min: 2, max: 1000, step: 1, advanced: true },
      { key: 'tol_kind', kind: 'select', options: ['fixed', 'sigma'] }, { key: 'k_sigma', kind: 'number', min: 0.5, max: 10, step: 0.5 },
      { key: 'tol_min', kind: 'number', min: 0, max: 200, step: 0.1, advanced: true },
      { key: 'tol_up', kind: 'number', min: 0, max: 200, step: 0.5 },
      { key: 'two_sided', kind: 'bool' }, { key: 'tol_down', kind: 'number', min: 0, max: 200, step: 0.5 },
      { key: 'v_up', kind: 'text' }, { key: 'v_lo', kind: 'text' },
      { key: 'x_min', kind: 'number', min: 0, max: 1e6, step: 1 }, { key: 'x_max', kind: 'number', min: 0, max: 1e6, step: 1 },
      { key: 'smooth_pts', kind: 'number', min: 1, max: 51, step: 2, advanced: true }, { key: 'fail_points', kind: 'number', min: 1, max: 50, step: 1, advanced: true },
      { key: 'min_cover', kind: 'number', min: 0, max: 100, step: 5, unit: '%', advanced: true },
      { key: 'need_cal', kind: 'bool', advanced: true }, { key: 'outside_fail', kind: 'bool', advanced: true },
      { key: 'on_warning', kind: 'select', options: ['open', 'fail'], advanced: true },
      // the units a limit was written in and the target set it came from (#402); absent in a block typed by hand
      { key: 'unit', kind: 'text', advanced: true }, { key: 'x_unit', kind: 'text' }, { key: 'set_id', kind: 'text' }, { key: 'set_name', kind: 'text' },
      { key: 'set_saved', kind: 'text' }, { key: 'set_index', kind: 'number', min: 0, max: 63 }, { key: 'set_count', kind: 'number', min: 0, max: 64 },
      { key: 'set_hash', kind: 'text' }] },
]

export const blockDef = (type: string): FlowBlockDef | undefined => FLOW_BLOCKS.find(b => b.type === type)
export const isAnalysis = (b: FlowBlock): boolean => !!blockDef(b.type)?.analysis
export const isBatchBlock = (b: Pick<FlowBlock, 'type'>): boolean => !!blockDef(b.type)?.batch
/** Analyses and batch blocks only go in a branch, never in the common trunk. */
export const branchOnly = (type: string): boolean => { const d = blockDef(type); return !!(d?.analysis || d?.batch) }

let seq = 0
/** A new id: unique in this tab, short, safe in a JSON key. */
export function newBlockId(prefix = 'b'): string {
  seq += 1
  return `${prefix}${Date.now().toString(36).slice(-4)}${seq.toString(36)}${Math.floor(Math.random() * 36 ** 2).toString(36)}`
}

export function newBlock(type: FlowBlockType, params: FlowParams = {}): FlowBlock {
  const def = blockDef(type)
  return { id: newBlockId(), type, params: { ...(def?.defaults ?? {}), ...params } }
}

/** The flow a new user sees: a 10 Hz high-pass (DC and infrasound out, the 25 Hz band of ISO 532-1 untouched) in the trunk;
 *  branch 1 the A-weighted 1/3 octave (weighting inside the analysis), branch 2 the loudness of the unweighted signal:
 *  a psychoacoustic model has its own ear filter, so it never gets a weighting before it. */
export function defaultFlow(): BatchFlow {
  return { tacho: null, trunk: [newBlock('filter', { kind: 'highpass', f1: 10, order: 4 })],
    branches: [{ id: newBlockId('r'), name: '', blocks: [newBlock('octave', { weighting: 'A' })] },
      { id: newBlockId('r'), name: '', blocks: [newBlock('metric', { key: 'loudness_zwk' })] }] }
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

export interface FlowJob {
  id: string                      // the analysis block's id
  branchId: string
  branchIndex: number
  analysis: FlowBlock
  steps: FlowBlock[]              // trunk + the processing blocks above it in its branch
}

/** One job per analysis block, in the order they appear. */
export function flowJobs(flow: BatchFlow): FlowJob[] {
  const out: FlowJob[] = []
  flow.branches.forEach((br, bi) => {
    const local: FlowBlock[] = []
    for (const b of br.blocks) {
      if (isBatchBlock(b)) continue                      // computed in the browser on the answers (flowBatch.ts)
      if (isAnalysis(b)) out.push({ id: b.id, branchId: br.id, branchIndex: bi, analysis: b, steps: [...flow.trunk.filter(x => !isAnalysis(x)), ...local] })
      else local.push(b)
    }
  })
  return out
}

/** The request body of a job for one file (without session and file). */
export function jobRequest(job: FlowJob, opts: { channel: number; tacho: number | null; section: [number, number] | null; fieldType: string; precision: string }) {
  const toNum = (v: unknown) => (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v)
  const params = (b: FlowBlock): FlowParams => {
    const p: FlowParams = {}
    for (const [k, v] of Object.entries(b.params)) p[k] = k === 'cuts' || k === 'key' || k === 'kind' || k === 'curve' || k === 'window' || k === 'weighting' || k === 'rpm_source' || k === 'mode' || k === 'orders' ? v : (toNum(v) as any)
    if ((b.type === 'orders' || b.type === 'metric') && !Number(p.rpm_step)) delete p.rpm_step
    if (b.type === 'metric' && !p.x_rpm) for (const k of ['x_rpm', 'rpm_source', 'ppr', 'ref_order', 'rpm_min', 'rpm_max', 'rpm_step']) delete p[k]
    return p
  }
  const usesTacho = needsTacho(job.analysis) || job.steps.some(needsTacho)
  return {
    steps: job.steps.map(s => ({ type: s.type, params: params(s) })),
    analysis: { type: job.analysis.type, params: params(job.analysis) },
    channel: opts.channel,
    tacho_channel: usesTacho ? opts.tacho : null,
    ...(opts.section ? { t0: opts.section[0], t1: opts.section[1] } : {}),
    field_type: opts.fieldType, precision: opts.precision,
  }
}

/** Advice, not errors (the flow still runs): a frequency weighting before an analysis that already weights or models the ear.
 *  Every metric does: the psychoacoustic ones filter by the outer and middle ear (ISO 532-1, ECMA-418-2, DIN 45692 ...), the sound
 *  level meter applies A itself, TNR/PR, SII and tonal audibility read the unweighted spectrum. A weighted 1/3 octave after a
 *  weighting block weights twice. Keys `flow.warn.*`, one per analysis. */
export function flowWarnings(flow: BatchFlow): { key: string; jobId: string; vars: Record<string, string | number> }[] {
  const out: { key: string; jobId: string; vars: Record<string, string | number> }[] = []
  for (const j of flowJobs(flow)) {
    const w = j.steps.find(s => s.type === 'weighting' && s.params.curve !== 'Z')
    const win = j.steps.find(s => s.type === 'window' && s.params.kind !== 'tukey')
    if (win) out.push({ key: 'flow.warn.window', jobId: j.id, vars: { window: String(win.params.kind) } })
    if (!w) continue
    const curve = String(w.params.curve)
    if (j.analysis.type === 'metric') out.push({ key: 'flow.warn.weightMetric', jobId: j.id, vars: { curve, metric: String(j.analysis.params.key) } })
    else if (j.analysis.type === 'octave' && j.analysis.params.weighting !== 'Z') out.push({ key: 'flow.warn.weightTwice', jobId: j.id, vars: { curve, inner: String(j.analysis.params.weighting) } })
  }
  return out
}

/** A block that reads the RPM from the tachometer channel: the order map or a Vold-Kalman block with rpm_source tacho. */
export const needsTacho = (b: FlowBlock): boolean => (b.type === 'orders' || b.type === 'vk' || (b.type === 'metric' && !!b.params.x_rpm)) && (b.params.rpm_source ?? 'tacho') === 'tacho'
const hasNumber = (v: unknown) => String(v ?? '').split(/[,;]/).some(s => s.trim() && Number.isFinite(Number(s)))

/** What would stop the flow from running, as text keys with values (`flow.err.*`). Empty: it can run. */
export function validateFlow(flow: BatchFlow): { key: string; vars?: Record<string, string | number> }[] {
  const errs: { key: string; vars?: Record<string, string | number> }[] = []
  const jobs = flowJobs(flow)
  if (!jobs.length) errs.push({ key: 'flow.err.noAnalysis' })
  for (const j of jobs) {
    if (j.steps.length > MAX_FLOW_STEPS) errs.push({ key: 'flow.err.tooManySteps', vars: { n: MAX_FLOW_STEPS } })
    if ((needsTacho(j.analysis) || j.steps.some(needsTacho)) && flow.tacho == null) errs.push({ key: 'flow.err.noTacho' })
    if (j.analysis.type === 'orders' && !hasNumber(j.analysis.params.cuts)) errs.push({ key: 'flow.err.noCuts' })
    for (const s of j.steps) {
      if (s.type === 'vk' && !hasNumber(s.params.orders)) errs.push({ key: 'flow.err.noVkOrders' })
      if (s.type === 'filter' && (s.params.kind === 'bandpass' || s.params.kind === 'bandstop') && Number(s.params.f2) <= Number(s.params.f1))
        errs.push({ key: 'flow.err.band' })
    }
  }
  for (const br of flow.branches) for (const b of br.blocks) {
    if (!isBatchBlock(b)) continue
    if (!batchTarget(flow, b.id)) errs.push({ key: 'flow.err.batchNoAnalysis' })
    if (b.type === 'limit' && b.params.limit_mode === 'mask' && !parseMaskPoints(String(b.params.mask ?? '')).length) errs.push({ key: 'flow.err.noMask' })
    if (b.type === 'limit' && b.params.limit_mode === 'golden' && !String(b.params.golden ?? '').trim()) errs.push({ key: 'flow.err.noGolden' })
    if (b.type === 'limit' && b.params.limit_mode === 'value' && (!String(b.params.on_value ?? '') || (parseBound(b.params.v_up) == null && parseBound(b.params.v_lo) == null)))
      errs.push({ key: 'flow.err.noValue' })
    if (b.type === 'limit' && b.params.limit_mode === 'value' && (badBound(b.params.v_up) || badBound(b.params.v_lo)))
      errs.push({ key: 'flow.err.badBound' })
  }
  return errs.filter((e, i) => errs.findIndex(x => x.key === e.key) === i)
}

/** A bound typed but not a number ("3 dB", "10%"): refused, never read as no bound (a silent missing side passed wrongly). */
export function badBound(v: unknown): boolean {
  return String(v ?? '').trim() !== '' && parseBound(v) == null
}

/** A bound of a value limit typed as text: a number (decimal comma accepted) or null when empty. */
export function parseBound(v: unknown): number | null {
  const s = String(v ?? '').trim().replace(',', '.')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** The analysis a batch block works on: the nearest analysis above it in its branch (null: none). */
export function batchTarget(flow: BatchFlow, id: string): FlowBlock | null {
  for (const br of flow.branches) {
    const k = br.blocks.findIndex(b => b.id === id)
    if (k < 0) continue
    for (let i = k - 1; i >= 0; i--) if (isAnalysis(br.blocks[i])) return br.blocks[i]
    return null
  }
  return null
}

/** What the server computes: the flow without its batch blocks and groups. A result stays current while only those change,
 *  since they are recomputed in the browser from the answers. */
export function runSignature(flow: BatchFlow): string {
  return JSON.stringify({ tacho: flow.tacho, trunk: flow.trunk, branches: flow.branches.map(b => ({ ...b, blocks: b.blocks.filter(x => !isBatchBlock(x)) })) })
}

/** The points of a limit mask (#189): one line per point, `x; upper; lower` (lower optional, empty or "-" = none). Separators ";" or
 *  tab (a decimal comma is then read as a point), otherwise "," or spaces. Lines whose x is not a number (headers, "#") are skipped. */
export interface MaskPoint { x: number; up: number | null; lo: number | null }
export function parseMaskPoints(text: string): MaskPoint[] {
  const out: MaskPoint[] = []
  for (const raw of text.slice(0, MAX_MASK_CHARS).split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const semi = /[;\t]/.test(line)
    const parts = (semi ? line.split(/\s*[;\t]\s*/).map(s => s.replace(',', '.')) : line.split(/\s*,\s*|\s+/))
    const num = (s: string | undefined) => { if (s == null || s.trim() === '' || s.trim() === '-') return null; const n = Number(s); return Number.isFinite(n) ? n : null }
    const x = num(parts[0])
    if (x == null) continue
    const up = num(parts[1]), lo = num(parts[2])
    if (up == null && lo == null) continue
    out.push({ x, up, lo })
  }
  return out.sort((a, b) => a.x - b.x)
}

// ── Estimate ─────────────────────────────────────────────────────────────────

/** Seconds per second of 48 kHz audio of the quick analyses (Render, 1 CPU; rough, with a margin) and of each processing block. */
const QUICK_RATE: Record<string, number> = { spectrum: 0.03, octave: 0.08, envelope: 0.05, orders: 0.25, step: 0.02, vk: 0.12 }

/** Expected seconds of a job on a file: the server's model or its record for a metric, a fixed rate for the rest. */
export function jobSeconds(job: FlowJob, durationS: number, fs: number, metricSeconds: (metric: string, d: number, fs: number) => number | null): { s: number; known: boolean } {
  const factor = Math.max(fs, 48000) / 48000
  let s = job.steps.length * QUICK_RATE.step * durationS * factor
  for (const v of job.steps.filter(x => x.type === 'vk')) {
    const n = String(v.params.orders ?? '').split(/[,;]/).filter(x => x.trim() && Number.isFinite(Number(x))).length
    s += QUICK_RATE.vk * durationS * factor * Math.max(1, n) * (n > 1 ? 4 : 1)     // a joint extraction usually settles in a few sweeps
  }
  if (job.analysis.type === 'metric') {
    const m = metricSeconds(String(job.analysis.params.key), durationS, fs)
    if (m == null) return { s: s + 2.5 * durationS * factor, known: false }
    return { s: s + m, known: true }
  }
  return { s: s + (QUICK_RATE[job.analysis.type] ?? 0.1) * durationS * factor + 0.2, known: true }
}

// ── Results ──────────────────────────────────────────────────────────────────

/** `x`/`y` are for drawing (each bucket's maximum when the analysis gave more points); `full` is the curve at the resolution asked
 *  for (or bucket means, `averaged`), which the statistics, limits and exports read (#204); `n_points` = the points the analysis gave. */
export interface FlowCurve { key: string; label: string; x: (number | null)[]; y: (number | null)[]; x_label: string; y_label: string; unit: string; x_scale: 'linear' | 'log'; kind: 'line' | 'bands' | 'stem'; delta: 'diff' | 'none'
  full?: { x: (number | null)[]; y: (number | null)[]; averaged?: string }; n_points?: number }
export interface FlowScalar { key: string; label: string; value: number | null; unit: string }
export interface FlowAnswer { audio_id: string; name: string; analysis: string; duration_s: number; calibrated: boolean; steps: string[]; cached_chain?: boolean; curves: FlowCurve[]; scalars: FlowScalar[]; info?: Record<string, unknown>; elapsed_s?: number; warnings?: string[]; maps?: FlowMap[]
  /** Information that does not block a verdict (#222: a hint about the RPM read from the sound). */
  notes?: string[]
  /** The warnings of `warnings` that concern the recording, not this analysis (#227: clipping, the tachometer's RPM, the tachometer
   *  analysed): the browser applies them to every analysis of the file. */
  recording_warnings?: string[]
  /** The level of the analysed channel before the chain (#221): RMS and peak in dBFS (0 dBFS = full-scale sine), clipping found. */
  signal?: { rms_dbfs: number | null; peak_dbfs: number | null; clipped: number }
  /** Set by the browser (#206): the cell was computed on this stretch (s) instead of the file's section ("first stretch that fits"). */
  fitted?: [number, number] }
/** A 2D map of one file (#187): z[y][x], x the RPM steps, y the orders or the frequencies; null where nothing was measured. */
export interface FlowMap { key: string; label: string; x: number[]; y: number[]; z: (number | null)[][]; x_label: string; y_label: string; unit: string }
export type FlowCell = { ok: true; answer: FlowAnswer } | { ok: false; error: string }
export interface FlowResult {
  jobs: { id: string; branchIndex: number; type: string; label: string; steps: string[] }[]
  files: { audio_id: string; name: string }[]
  cells: Record<string, Record<string, FlowCell>>   // job id → audio id → answer
  ranAt: number
  flow: BatchFlow                                   // the flow as it ran (the editor may change afterwards)
}

/** One chart of the results: a curve key of one job, one series per file that has it. Each series keeps its own unit and
 *  calibration (#180): `unit` is the units of the chart joined with " / ", `mixed` says the series are not on one scale. */
export interface FlowChart { id: string; jobId: string; curveKey: string; title: string; x_label: string; y_label: string; unit: string; x_scale: 'linear' | 'log'; kind: FlowCurve['kind']; delta: FlowCurve['delta'];
  mixed: boolean; series: FlowSeries[] }
export interface FlowSeries { audio_id: string; name: string; x: (number | null)[]; y: (number | null)[]; unit: string; calibrated: boolean
  full?: { x: (number | null)[]; y: (number | null)[] } }

/** The values the statistics, limits and exports read: the whole curve when the drawn one was reduced (#204). */
export const seriesData = (s: Pick<FlowSeries, 'x' | 'y' | 'full'>): { x: (number | null)[]; y: (number | null)[] } => s.full ?? s

/** The files whose answer for a job carries a configuration warning (#198: RPM out of range, the tachometer analysed...). */
/** Files with a warning about the recording itself in any analysis (#227): it holds for every analysis of the file. */
export function recordingWarnedFiles(res: FlowResult): Set<string> {
  const out = new Set<string>()
  for (const row of Object.values(res.cells)) for (const [id, c] of Object.entries(row)) if (c.ok && (c.answer.recording_warnings?.length ?? 0) > 0) out.add(id)
  return out
}

/** Whether a field of a block's settings applies to its current choices (the dialog shows it, the Flow sheet lists it, #229). */
export function fieldShown(block: FlowBlock, key: string): boolean {
  const p = block.params
  if (block.type === 'filter' && key === 'f2') return p.kind === 'bandpass' || p.kind === 'bandstop'
  if (block.type === 'window' && key === 'fade_ms') return p.kind === 'tukey'
  if (block.type === 'orders' && ['ref_order', 'rpm_min', 'rpm_max'].includes(key)) return p.rpm_source === 'sound'
  if (block.type === 'orders' && key === 'ppr') return p.rpm_source !== 'sound'
  if (block.type === 'limit') {
    if (key === 'unit') return !!p.unit                  // the unit a target set wrote the limit in
    if (key === 'x_unit' || key.startsWith('set_')) return false
    const mode = p.limit_mode
    const vref = p.v_ref
    const curve = mode === 'mean' || mode === 'golden'
    const sigma = mode === 'mean' && p.tol_kind === 'sigma'
    if (key === 'mask' || key === 'outside_fail') return mode === 'mask'
    if (key === 'golden') return mode === 'golden' || (mode === 'value' && vref === 'golden')
    if (key === 'ref_group') return mode === 'mean' || (mode === 'value' && vref === 'median')
    if (key === 'ref_stat' || key === 'ref_reject' || key === 'tol_kind') return mode === 'mean'
    if (key === 'min_ref') return mode === 'mean' || (mode === 'value' && vref === 'median')
    if (key === 'k_sigma' || key === 'tol_min') return sigma
    if (key === 'two_sided') return curve
    if (key === 'tol_up') return curve && !sigma
    if (key === 'tol_down') return curve && !sigma && !!p.two_sided
    if (key === 'on_value' || key === 'v_up' || key === 'v_lo' || key === 'v_ref') return mode === 'value'
    if (['on_curve', 'x_min', 'x_max', 'min_cover', 'smooth_pts', 'fail_points'].includes(key)) return mode !== 'value'
    if (key === 'need_cal') return mode === 'mask' || mode === 'value'
    if (key === 'on_warning' || key === 'apply_group' || key === 'limit_mode') return true
  }
  if (block.type === 'metric' && key !== 'key' && key !== 'x_rpm') {
    if (!p.x_rpm) return false
    if (['ref_order', 'rpm_min', 'rpm_max'].includes(key)) return p.rpm_source === 'sound' || key !== 'ref_order'
    if (key === 'ppr') return p.rpm_source !== 'sound'
  }
  return true
}

export function warnedFiles(res: FlowResult, jobId: string): Set<string> {
  const out = new Set<string>()
  for (const [id, c] of Object.entries(res.cells[jobId] ?? {})) if (c.ok && (c.answer.warnings?.length ?? 0) > 0) out.add(id)
  return out
}

/** Whether a file of the run was calibrated (any analysis that answered says so). */
export function fileCalibrated(res: FlowResult, audioId: string): boolean {
  return res.jobs.some(j => { const c = res.cells[j.id]?.[audioId]; return !!(c?.ok && c.answer.calibrated) })
}

/** The units of a list joined, each once: "dB(A)", or "dB SPL / dBFS" when the files differ. */
export const joinUnits = (units: string[]): string => [...new Set(units.filter(Boolean))].join(' / ')

/** Two series are on one scale when they have the same unit and the same calibration state (a sone of an uncalibrated
 *  file is not a sone). */
export const sameScale = (a: Pick<FlowSeries, 'unit' | 'calibrated'>, b: Pick<FlowSeries, 'unit' | 'calibrated'>) => a.unit === b.unit && a.calibrated === b.calibrated

export function flowCharts(res: FlowResult): FlowChart[] {
  const out: FlowChart[] = []
  for (const job of res.jobs) {
    const keys: string[] = []
    const first: Record<string, FlowCurve> = {}
    for (const f of res.files) {
      const c = res.cells[job.id]?.[f.audio_id]
      if (!c?.ok) continue
      for (const cv of c.answer.curves) if (!keys.includes(cv.key)) { keys.push(cv.key); first[cv.key] = cv }
    }
    for (const k of keys) {
      const cv = first[k]
      const series = res.files.flatMap(f => {
        const c = res.cells[job.id]?.[f.audio_id]
        const curve = c?.ok ? c.answer.curves.find(x => x.key === k) : undefined
        return curve && c?.ok ? [{ audio_id: f.audio_id, name: f.name, x: curve.x, y: curve.y, unit: curve.unit, calibrated: c.answer.calibrated,
          ...(curve.full ? { full: { x: curve.full.x, y: curve.full.y } } : {}) }] : []
      })
      out.push({ id: `${job.id}:${k}`, jobId: job.id, curveKey: k, title: cv.label, x_label: cv.x_label, y_label: cv.y_label, unit: joinUnits(series.map(s => s.unit)),
        x_scale: cv.x_scale, kind: cv.kind, delta: cv.delta, mixed: series.some(s => !sameScale(s, series[0])), series })
    }
  }
  return out
}

/** Linear interpolation of (xs, ys) at xq; outside the range or next to a gap: null. */
function interp(xs: (number | null)[], ys: (number | null)[], xq: number): number | null {
  let lo = -1
  for (let i = 0; i < xs.length; i++) { const x = xs[i]; if (x == null) continue; if (x <= xq) lo = i; else break }
  if (lo < 0) return null
  const x0 = xs[lo]!, y0 = ys[lo]
  if (x0 === xq) return y0 ?? null
  const hi = lo + 1
  if (hi >= xs.length || xs[hi] == null || y0 == null || ys[hi] == null) return null
  const x1 = xs[hi]!, y1 = ys[hi]!
  return y0 + (y1 - y0) * (xq - x0) / (x1 - x0)
}

/** Each series minus the reference series (the first one, or `refId`), on the reference's x axis. The reference becomes 0.
 *  A series on another scale than the reference (another unit, or calibrated against uncalibrated) gets no Δ: all null (#180). */
export function deltaSeries(chart: FlowChart, refId?: string): FlowChart['series'] {
  const ref = chart.series.find(s => s.audio_id === refId) ?? chart.series[0]
  if (!ref) return []
  return chart.series.map(s => ({
    ...s, x: ref.x,
    y: !sameScale(s, ref) ? ref.x.map(() => null) : ref.x.map((xq, i) => {
      const r = ref.y[i]
      if (xq == null || r == null) return null
      const v = s === ref ? r : interp(s.x, s.y, xq)
      return v == null ? null : Math.round((v - r) * 1e4) / 1e4
    }),
  }))
}

// ── Table columns ────────────────────────────────────────────────────────────

export const FLOW_COLUMN_PREFIX = 'flow:'
export const flowColumnKey = (jobId: string, scalarKey: string) => `${FLOW_COLUMN_PREFIX}${jobId}:${scalarKey}`
export const isFlowColumn = (k: string) => k.startsWith(FLOW_COLUMN_PREFIX)

export interface FlowColumn { key: string; jobId: string; scalarKey: string; label: string; unit: string }

/** The single values of the run as Batch columns (job order, then the order the server lists them), with the values per file.
 *  A column's unit lists every unit its files gave ("dB SPL / dBFS" with an uncalibrated file). */
export function flowColumns(res: FlowResult, scalarLabel: (key: string, label: string) => string = (_k, l) => l): { columns: FlowColumn[]; values: Record<string, Record<string, number | null>> } {
  const columns: FlowColumn[] = []
  const values: Record<string, Record<string, number | null>> = {}
  for (const job of res.jobs) {
    for (const f of res.files) {
      const c = res.cells[job.id]?.[f.audio_id]
      if (!c?.ok) continue
      for (const s of c.answer.scalars) {
        const key = flowColumnKey(job.id, s.key)
        const col = columns.find(x => x.key === key)
        if (!col) columns.push({ key, jobId: job.id, scalarKey: s.key, label: `${job.label} · ${scalarLabel(s.key, s.label)}`, unit: s.unit })
        else if (s.unit) col.unit = joinUnits([...col.unit.split(' / '), s.unit])
        ;(values[f.audio_id] ??= {})[key] = s.value
      }
    }
  }
  return { columns, values }
}

// ── File format (stage 2) ────────────────────────────────────────────────────

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/

/** The flow as a file: `{format, version, flow}`. */
export function serializeFlow(flow: BatchFlow): string {
  return JSON.stringify({ format: BATCH_FLOW_FORMAT, version: BATCH_FLOW_VERSION, flow }, null, 2)
}

/** Reads a flow written by serializeFlow (or the bare flow object); unknown blocks, bad ids and values out of range are refused or clamped. */
export function parseFlow(input: unknown): BatchFlow {
  let obj: any = input
  if (typeof input === 'string') {
    try { obj = JSON.parse(input) } catch { throw new Error('flow.err.json') }
  }
  if (obj && obj.format !== undefined) {
    if (obj.format !== BATCH_FLOW_FORMAT) throw new Error('flow.err.format')
    if (typeof obj.version !== 'number' || obj.version > BATCH_FLOW_VERSION) throw new Error('flow.err.newer')
    obj = obj.flow
  }
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.branches)) throw new Error('flow.err.format')
  const seen = new Set<string>()
  const block = (b: any, trunk: boolean): FlowBlock => {
    const def = b && typeof b === 'object' ? blockDef(b.type) : undefined
    if (!def) throw new Error('flow.err.block')
    if (trunk && (def.analysis || def.batch)) throw new Error('flow.err.block')
    let id = typeof b.id === 'string' && ID_RE.test(b.id) && !seen.has(b.id) ? b.id : newBlockId()
    while (seen.has(id)) id = newBlockId()
    seen.add(id)
    const params: FlowParams = { ...def.defaults }
    for (const f of def.fields) {
      const v = b.params?.[f.key]
      if (v === undefined) continue
      if (f.kind === 'number') {
        const n = Number(v)
        if (Number.isFinite(n)) params[f.key] = Math.min(f.max ?? n, Math.max(f.min ?? n, n))
      } else if (f.kind === 'select') {
        if (f.options!.includes(String(v))) params[f.key] = typeof def.defaults[f.key] === 'number' ? Number(v) : String(v)
      } else if (f.kind === 'metric') {
        if ((FLOW_METRICS as readonly string[]).includes(String(v))) params[f.key] = String(v)
      } else if (f.kind === 'bool') params[f.key] = !!v
      else if (f.kind === 'mask') params[f.key] = String(v).slice(0, MAX_MASK_CHARS)
      else params[f.key] = String(v).slice(0, f.kind === 'curve' || f.kind === 'value' ? 80 : 200)
    }
    return { id, type: def.type, params }
  }
  const trunk = (Array.isArray(obj.trunk) ? obj.trunk : []).slice(0, MAX_FLOW_STEPS).map((b: any) => block(b, true))
  const branches: FlowBranch[] = obj.branches.slice(0, MAX_FLOW_BRANCHES).map((br: any) => {
    let id = typeof br?.id === 'string' && ID_RE.test(br.id) && !seen.has(br.id) ? br.id : newBlockId('r')
    seen.add(id)
    return { id, name: typeof br?.name === 'string' ? br.name.slice(0, 60) : '',
      blocks: (Array.isArray(br?.blocks) ? br.blocks : []).slice(0, MAX_BRANCH_BLOCKS).map((b: any) => block(b, false)) }
  })
  if (!branches.length) throw new Error('flow.err.format')
  const tacho = obj.tacho == null ? null : Math.max(0, Math.min(63, Math.floor(Number(obj.tacho)) || 0))
  const groups = typeof obj.groups === 'string' ? obj.groups.slice(0, 200) : ''
  return { tacho, trunk, branches, ...(groups ? { groups } : {}) }
}

// ── Editing (pure helpers the editor calls) ──────────────────────────────────

export type FlowPlace = { where: 'trunk' } | { where: 'branch'; branch: number }

export function listAt(flow: BatchFlow, place: FlowPlace): FlowBlock[] {
  return place.where === 'trunk' ? flow.trunk : flow.branches[place.branch]?.blocks ?? []
}

function withList(flow: BatchFlow, place: FlowPlace, list: FlowBlock[]): BatchFlow {
  if (place.where === 'trunk') return { ...flow, trunk: list }
  return { ...flow, branches: flow.branches.map((b, i) => (i === place.branch ? { ...b, blocks: list } : b)) }
}

export function insertBlock(flow: BatchFlow, place: FlowPlace, index: number, block: FlowBlock): BatchFlow {
  if (place.where === 'trunk' && branchOnly(block.type)) return flow     // analyses and batch blocks go in a branch
  const list = [...listAt(flow, place)]
  list.splice(Math.max(0, Math.min(index, list.length)), 0, block)
  return withList(flow, place, list)
}

export function removeBlock(flow: BatchFlow, id: string): BatchFlow {
  return { ...flow, trunk: flow.trunk.filter(b => b.id !== id), branches: flow.branches.map(br => ({ ...br, blocks: br.blocks.filter(b => b.id !== id) })) }
}

export function updateBlock(flow: BatchFlow, id: string, params: FlowParams): BatchFlow {
  const up = (b: FlowBlock) => (b.id === id ? { ...b, params: { ...b.params, ...params } } : b)
  return { ...flow, trunk: flow.trunk.map(up), branches: flow.branches.map(br => ({ ...br, blocks: br.blocks.map(up) })) }
}

/** Moves a block one place up (-1) or down (+1) inside its list. */
export function moveBlock(flow: BatchFlow, id: string, dir: -1 | 1): BatchFlow {
  const move = (list: FlowBlock[]) => {
    const i = list.findIndex(b => b.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= list.length) return list
    const out = [...list];[out[i], out[j]] = [out[j], out[i]]
    return out
  }
  return { ...flow, trunk: move(flow.trunk), branches: flow.branches.map(br => ({ ...br, blocks: move(br.blocks) })) }
}

export function findBlock(flow: BatchFlow, id: string): { block: FlowBlock; place: FlowPlace; index: number } | null {
  const i = flow.trunk.findIndex(b => b.id === id)
  if (i >= 0) return { block: flow.trunk[i], place: { where: 'trunk' }, index: i }
  for (let bi = 0; bi < flow.branches.length; bi++) {
    const k = flow.branches[bi].blocks.findIndex(b => b.id === id)
    if (k >= 0) return { block: flow.branches[bi].blocks[k], place: { where: 'branch', branch: bi }, index: k }
  }
  return null
}

export function addBranch(flow: BatchFlow, name = ''): BatchFlow {
  if (flow.branches.length >= MAX_FLOW_BRANCHES) return flow
  return { ...flow, branches: [...flow.branches, { id: newBlockId('r'), name, blocks: [] }] }
}

export function removeBranch(flow: BatchFlow, index: number): BatchFlow {
  if (flow.branches.length <= 1) return flow
  return { ...flow, branches: flow.branches.filter((_, i) => i !== index) }
}

export function renameBranch(flow: BatchFlow, index: number, name: string): BatchFlow {
  return { ...flow, branches: flow.branches.map((b, i) => (i === index ? { ...b, name: name.slice(0, 60) } : b)) }
}

/** The blocks that reach an analysis, in order (for "Chain so far"). */
export function chainTo(flow: BatchFlow, id: string): FlowBlock[] {
  const f = findBlock(flow, id)
  if (!f) return []
  if (f.place.where === 'trunk') return flow.trunk.slice(0, f.index + 1)
  const br = flow.branches[f.place.branch].blocks
  return [...flow.trunk, ...br.slice(0, f.index + 1).filter(b => !isAnalysis(b) || b.id === id)]
}

// ---- A result read back from a project file (#176): only what the screen draws, checked ---------------------------------

const MAX_KEEP_POINTS = 4000
const str = (v: unknown, n = 200): string => (typeof v === 'string' ? v.slice(0, n) : '')
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const numArr = (v: unknown, cap = MAX_KEEP_POINTS): (number | null)[] => (Array.isArray(v) ? v.slice(0, cap).map(numOrNull) : [])
const MAX_FULL_POINTS = 16384             // backend flow_service.FULL_CURVE_POINTS

function cleanCurve(c: any): FlowCurve | null {
  if (!c || typeof c !== 'object' || typeof c.key !== 'string') return null
  const x = numArr(c.x), y = numArr(c.y)
  if (!x.length || x.length !== y.length) return null
  const fx = c.full && typeof c.full === 'object' ? numArr(c.full.x, MAX_FULL_POINTS) : [], fy = c.full && typeof c.full === 'object' ? numArr(c.full.y, MAX_FULL_POINTS) : []
  return { key: str(c.key, 80), label: str(c.label), x, y, x_label: str(c.x_label), y_label: str(c.y_label), unit: str(c.unit, 20),
    x_scale: c.x_scale === 'log' ? 'log' : 'linear', kind: c.kind === 'bands' || c.kind === 'stem' ? c.kind : 'line', delta: c.delta === 'none' ? 'none' : 'diff',
    ...(fx.length && fx.length === fy.length ? { full: { x: fx, y: fy, ...(c.full.averaged ? { averaged: str(c.full.averaged, 10) } : {}) } } : {}),
    ...(Number.isFinite(c.n_points) ? { n_points: Number(c.n_points) } : {}) }
}

function cleanMap(m: any): FlowMap | null {
  if (!m || typeof m !== 'object' || !Array.isArray(m.x) || !Array.isArray(m.y) || !Array.isArray(m.z)) return null
  const x = m.x.slice(0, 2000).map(numOrNull), y = m.y.slice(0, 1000).map(numOrNull)
  if (!x.length || !y.length || x.includes(null) || y.includes(null) || m.z.length !== y.length) return null
  const z = m.z.map((row: unknown) => (Array.isArray(row) && row.length === x.length ? row.map(numOrNull) : null))
  if (z.includes(null)) return null
  return { key: str(m.key, 40), label: str(m.label), x: x as number[], y: y as number[], z, x_label: str(m.x_label), y_label: str(m.y_label), unit: str(m.unit, 20) }
}

/** The maps of a run (#187): for each job and map key, the map of every file that has one, with one colour range for all
 *  (the loudest cell of the batch down to `dyn` dB below it), so the files can be compared by eye. */
export interface FlowMapSet { id: string; jobId: string; key: string; label: string; unit: string; zmax: number; zmin: number; files: { audio_id: string; name: string; map: FlowMap; cuts: number[] }[] }
export function flowMaps(res: FlowResult, dyn = 80): FlowMapSet[] {
  const out: FlowMapSet[] = []
  for (const job of res.jobs) {
    const byKey: Record<string, FlowMapSet> = {}
    for (const f of res.files) {
      const c = res.cells[job.id]?.[f.audio_id]
      if (!c?.ok) continue
      const cuts = Array.isArray(c.answer.info?.cut_orders) ? (c.answer.info!.cut_orders as unknown[]).map(Number).filter(Number.isFinite) : []
      for (const m of c.answer.maps ?? []) {
        const set = byKey[m.key] ??= { id: `${job.id}:${m.key}`, jobId: job.id, key: m.key, label: m.label, unit: m.unit, zmax: -Infinity, zmin: 0, files: [] }
        set.files.push({ audio_id: f.audio_id, name: f.name, map: m, cuts })
        for (const row of m.z) for (const v of row) if (v != null && v > set.zmax) set.zmax = v
        if (m.unit !== set.unit) set.unit = joinUnits([...set.unit.split(' / '), m.unit])
      }
    }
    for (const s of Object.values(byKey)) { s.zmin = s.zmax - dyn; out.push(s) }
  }
  return out
}

/** The flow result of a project file, or null. `known`: the audio ids of the project; cells of other files are dropped. */
export function parseFlowResult(input: unknown, known: Set<string>): FlowResult | null {
  const r = input as any
  if (!r || typeof r !== 'object' || !Array.isArray(r.jobs) || !Array.isArray(r.files) || !r.cells || typeof r.cells !== 'object') return null
  let flow: BatchFlow
  try { flow = parseFlow(r.flow) } catch { return null }
  const jobs = r.jobs.slice(0, 64).filter((j: any) => j && typeof j.id === 'string' && ID_RE.test(j.id)).map((j: any) => ({
    id: j.id, branchIndex: Number.isInteger(j.branchIndex) ? j.branchIndex : 0, type: str(j.type, 20), label: str(j.label),
    steps: Array.isArray(j.steps) ? j.steps.slice(0, MAX_FLOW_STEPS + 1).map((x: unknown) => str(x, 60)) : [],
  }))
  const files = r.files.filter((f: any) => f && known.has(f.audio_id)).map((f: any) => ({ audio_id: f.audio_id as string, name: str(f.name) }))
  const cells: FlowResult['cells'] = {}
  for (const j of jobs) {
    const row = r.cells[j.id]
    if (!row || typeof row !== 'object') continue
    cells[j.id] = {}
    for (const f of files) {
      const c = row[f.audio_id]
      if (!c || typeof c !== 'object') continue
      if (c.ok !== true) { cells[j.id][f.audio_id] = { ok: false, error: str(c.error, 400) }; continue }
      const a = c.answer ?? {}
      cells[j.id][f.audio_id] = { ok: true, answer: {
        audio_id: f.audio_id, name: str(a.name) || f.name, analysis: str(a.analysis, 20), duration_s: numOrNull(a.duration_s) ?? 0, calibrated: a.calibrated === true,
        steps: Array.isArray(a.steps) ? a.steps.slice(0, MAX_FLOW_STEPS + 1).map((x: unknown) => str(x, 60)) : [],
        curves: (Array.isArray(a.curves) ? a.curves.slice(0, 32) : []).map(cleanCurve).filter((x: FlowCurve | null): x is FlowCurve => !!x),
        scalars: (Array.isArray(a.scalars) ? a.scalars.slice(0, 64) : []).filter((x: any) => x && typeof x.key === 'string')
          .map((x: any) => ({ key: str(x.key, 80), label: str(x.label), value: numOrNull(x.value), unit: str(x.unit, 20) })),
        warnings: Array.isArray(a.warnings) ? a.warnings.slice(0, 8).map((x: unknown) => str(x, 400)).filter(Boolean) : [],
        notes: Array.isArray(a.notes) ? a.notes.slice(0, 8).map((x: unknown) => str(x, 400)).filter(Boolean) : [],
        recording_warnings: Array.isArray(a.recording_warnings) ? a.recording_warnings.slice(0, 8).map((x: unknown) => str(x, 400)).filter(Boolean) : [],
        ...(a.signal && typeof a.signal === 'object' ? { signal: { rms_dbfs: numOrNull(a.signal.rms_dbfs), peak_dbfs: numOrNull(a.signal.peak_dbfs),
          clipped: Math.max(0, Math.round(numOrNull(a.signal.clipped) ?? 0)) } } : {}),
        maps: (Array.isArray(a.maps) ? a.maps.slice(0, 4) : []).map(cleanMap).filter((m: FlowMap | null): m is FlowMap => !!m),
        ...(Array.isArray(a.fitted) && a.fitted.length === 2 && a.fitted.every((v: unknown) => Number.isFinite(v)) ? { fitted: [Number(a.fitted[0]), Number(a.fitted[1])] as [number, number] } : {}),
      } }
    }
  }
  if (!files.length || !jobs.length) return null
  return { jobs, files, cells, ranAt: numOrNull(r.ranAt) ?? 0, flow }
}
