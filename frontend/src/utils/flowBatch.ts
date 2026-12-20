// Batch blocks of the processing flow (#188, #189): statistics of the batch on each curve (mean, ± standard deviation, min/max
// envelope, per group) and limits with pass/fail (a mask read from CSV, or a tolerance around the batch mean or a golden unit).
// Computed in the browser from the answers of /api/flow/run, so changing a batch block or the groups needs no new run.
// Pure: dev-tests/test_batch_flow.js runs it under Node.
import {
  batchTarget, flowCharts, isBatchBlock, parseMaskPoints, sameScale,
  type BatchFlow, type FlowBlock, type FlowChart, type FlowColumn, type FlowResult, type FlowSeries,
} from './batchFlow'

// ── Groups ───────────────────────────────────────────────────────────────────

/** The parts of a group rule, in order: "base, var" → ["base", "var"]. */
export const groupTokens = (rule: string | undefined): string[] =>
  [...new Set(String(rule ?? '').split(/[,;]/).map(s => s.trim()).filter(Boolean))].slice(0, 12)

/** The group of each file: a manual choice (`edits`, '' = no group) wins; otherwise the first part of the rule its name contains
 *  (case ignored); otherwise '' (no group). */
export function fileGroups(files: { audio_id: string; name: string }[], rule: string | undefined, edits: Record<string, string> = {}): Record<string, string> {
  const tokens = groupTokens(rule)
  const out: Record<string, string> = {}
  for (const f of files) {
    if (Object.prototype.hasOwnProperty.call(edits, f.audio_id)) { out[f.audio_id] = String(edits[f.audio_id] ?? '').trim().slice(0, 40); continue }
    const name = f.name.toLowerCase()
    out[f.audio_id] = tokens.find(t => name.includes(t.toLowerCase())) ?? ''
  }
  return out
}

/** The groups in use, in the rule's order and then by name. */
export function groupList(groups: Record<string, string>, rule?: string): string[] {
  const used = new Set(Object.values(groups).filter(Boolean))
  const tokens = groupTokens(rule).filter(t => used.has(t))
  return [...tokens, ...[...used].filter(g => !tokens.includes(g)).sort()]
}

// ── Statistics ───────────────────────────────────────────────────────────────

export type MeanKind = 'auto' | 'energy' | 'arith'
/** dB levels are averaged as energy (10·lg of the mean of 10^(L/10)) in 'auto'; anything else arithmetically. */
export const energyFor = (kind: MeanKind | string, unit: string): boolean => kind === 'energy' || (kind !== 'arith' && /^dB/.test(unit))

export function meanOf(v: number[], energy: boolean): number | null {
  if (!v.length) return null
  if (!energy) return v.reduce((s, x) => s + x, 0) / v.length
  return 10 * Math.log10(v.reduce((s, x) => s + 10 ** (x / 10), 0) / v.length)
}

/** Sample standard deviation (n − 1) of the values as they are (in dB for levels); null under 2 values. */
export function stdOf(v: number[]): number | null {
  if (v.length < 2) return null
  const m = v.reduce((s, x) => s + x, 0) / v.length
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1))
}

/** Linear interpolation of (xs, ys) at xq (in log10 x when `log`); null outside the range or next to a gap. */
export function interpAt(xs: (number | null)[], ys: (number | null)[], xq: number, log = false): number | null {
  let lo = -1
  for (let i = 0; i < xs.length; i++) { const x = xs[i]; if (x == null) continue; if (x <= xq) lo = i; else break }
  if (lo < 0) return null
  const x0 = xs[lo]!, y0 = ys[lo]
  if (x0 === xq) return y0 ?? null
  const hi = lo + 1
  if (hi >= xs.length || xs[hi] == null || y0 == null || ys[hi] == null) return null
  const x1 = xs[hi]!, y1 = ys[hi]!
  const f = log && x0 > 0 && xq > 0 ? (Math.log10(xq) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0)) : (xq - x0) / (x1 - x0)
  return y0 + (y1 - y0) * f
}

const r4 = (v: number | null) => (v == null ? null : Math.round(v * 1e4) / 1e4)
const sameX = (a: (number | null)[], b: (number | null)[]) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]))

/** The scale most series of a chart are on (unit and calibration): the statistics and Δ use only those. */
export function chartScale(chart: FlowChart): Pick<FlowSeries, 'unit' | 'calibrated'> | null {
  let best: FlowSeries | null = null, nBest = 0
  for (const s of chart.series) {
    const n = chart.series.filter(o => sameScale(o, s)).length
    if (n > nBest) { best = s; nBest = n }
  }
  return best ? { unit: best.unit, calibrated: best.calibrated } : null
}

/** The values of series `s` on the x axis `xs` (its own values when the axes match, else interpolated). */
function onAxis(s: FlowSeries, xs: number[], log: boolean): (number | null)[] {
  if (sameX(s.x, xs)) return s.y.map(v => (v == null || !Number.isFinite(v) ? null : v))
  return xs.map(x => interpAt(s.x, s.y, x, log))
}

export interface StatSet {
  group: string                  // '' = every file of the chart
  files: string[]                // audio ids used
  excluded: string[]             // audio ids left out: another unit or calibration state than the chart's scale
  x: number[]; mean: (number | null)[]; std: (number | null)[]; min: (number | null)[]; max: (number | null)[]; n: number[]
  energy: boolean; unit: string; calibrated: boolean
}

/** The statistics of one chart over `ids` (all its series when absent), on the x axis of the series with the most points. */
export function seriesStats(chart: FlowChart, mean: MeanKind | string, ids?: string[], group = ''): StatSet | null {
  if (chart.kind === 'stem') return null                     // components at their own frequencies: nothing to average point by point
  const scale = chartScale(chart)
  if (!scale) return null
  const pool = chart.series.filter(s => !ids || ids.includes(s.audio_id))
  const used = pool.filter(s => sameScale(s, scale))
  if (!used.length) return null
  const base = used.reduce((a, b) => (b.y.filter(v => v != null).length > a.y.filter(v => v != null).length ? b : a))
  const xs = base.x.filter((x): x is number => x != null && Number.isFinite(x))
  const log = chart.x_scale === 'log'
  const cols = used.map(s => onAxis(s, xs, log))
  const energy = energyFor(mean, scale.unit)
  const out: StatSet = { group, files: used.map(s => s.audio_id), excluded: pool.filter(s => !sameScale(s, scale)).map(s => s.audio_id),
    x: xs, mean: [], std: [], min: [], max: [], n: [], energy, unit: scale.unit, calibrated: scale.calibrated }
  xs.forEach((_, i) => {
    const v = cols.map(c => c[i]).filter((x): x is number => x != null)
    out.n.push(v.length)
    out.mean.push(r4(meanOf(v, energy)))
    out.std.push(r4(stdOf(v)))
    out.min.push(v.length ? Math.min(...v) : null)
    out.max.push(v.length ? Math.max(...v) : null)
  })
  return out
}

/** The statistics a stats block asks for on a chart: one set per group when it groups and groups exist, else one for all. */
export function chartStats(chart: FlowChart, block: FlowBlock, groups: Record<string, string>, rule?: string): StatSet[] {
  const names = block.params.by_group ? groupList(Object.fromEntries(chart.series.map(s => [s.audio_id, groups[s.audio_id] ?? '']))
    , rule) : []
  if (!names.length) { const s = seriesStats(chart, String(block.params.mean)); return s ? [s] : [] }
  const out: StatSet[] = []
  for (const g of names) {
    const s = seriesStats(chart, String(block.params.mean), chart.series.filter(x => groups[x.audio_id] === g).map(x => x.audio_id), g)
    if (s) out.push(s)
  }
  return out
}

/** Each series minus a reference curve (the batch or a group mean), on the reference's x axis. Off-scale series: all null. */
export function deltaToCurve(chart: FlowChart, ref: { x: number[]; y: (number | null)[]; unit: string; calibrated: boolean }): FlowSeries[] {
  const log = chart.x_scale === 'log'
  return chart.series.map(s => ({
    ...s, x: ref.x,
    y: !sameScale(s, ref) ? ref.x.map(() => null) : ref.x.map((xq, i) => {
      const r = ref.y[i]
      const v = sameX(s.x, ref.x) ? s.y[i] : interpAt(s.x, s.y, xq, log)
      return r == null || v == null ? null : r4(v - r)
    }),
  }))
}

// ── Limits ───────────────────────────────────────────────────────────────────

export interface LimitFile { audio_id: string; pass: boolean | null; margin: number | null; x_worst: number | null; n: number; reason?: 'scale' | 'none' | 'ref' }
export interface LimitResult {
  block: FlowBlock; jobId: string; chartId: string | null; curveKey: string
  line: { x: number[]; up: (number | null)[]; lo: (number | null)[] } | null
  files: LimitFile[]
  ref: string | null                       // golden: its audio id; mean: the group ('' = every file)
  problem?: 'noChart' | 'noMask' | 'noGolden' | 'noRef'
}

/** The chart a limit checks: its curve (`curve`), or the first curve of its analysis. */
export function limitChart(charts: FlowChart[], jobId: string, curve: string): FlowChart | null {
  const own = charts.filter(c => c.jobId === jobId)
  return (curve ? own.find(c => c.curveKey === curve) : own[0]) ?? null
}

/** Checks every file of a chart against a limit block. Margin = the smallest distance to the limit over the checked points, in
 *  the curve's unit (negative: exceeded), with the x where it is smallest. Files on another scale than the reference: not checked. */
export function evalLimit(block: FlowBlock, chart: FlowChart | null, jobId: string, groups: Record<string, string>, files: { audio_id: string; name: string }[]): LimitResult {
  const p = block.params
  const res: LimitResult = { block, jobId, chartId: chart?.id ?? null, curveKey: String(p.on_curve ?? ''), line: null, files: [], ref: null }
  if (!chart || !chart.series.length) return { ...res, problem: 'noChart' }
  const log = chart.x_scale === 'log'
  const xMin = Number(p.x_min) > 0 ? Number(p.x_min) : -Infinity
  const xMax = Number(p.x_max) > 0 ? Number(p.x_max) : Infinity
  let upAt: (x: number) => number | null, loAt: (x: number) => number | null
  let scale: Pick<FlowSeries, 'unit' | 'calibrated'> | null = null
  if (p.limit_mode === 'mask') {
    const pts = parseMaskPoints(String(p.mask ?? ''))
    if (!pts.length) return { ...res, problem: 'noMask' }
    const xs = pts.map(q => q.x), ups = pts.map(q => q.up), los = pts.map(q => q.lo)
    upAt = x => interpAt(xs, ups, x, log)
    loAt = x => interpAt(xs, los, x, log)
    res.line = { x: xs, up: ups, lo: los }
  } else {
    let refX: number[], refY: (number | null)[]
    if (p.limit_mode === 'golden') {
      const key = String(p.golden ?? '').trim().toLowerCase()
      const g = key ? files.find(f => f.name.toLowerCase().includes(key) && chart.series.some(s => s.audio_id === f.audio_id)) : undefined
      const s = g && chart.series.find(x => x.audio_id === g.audio_id)
      if (!s) return { ...res, problem: 'noGolden' }
      refX = s.x.filter((x): x is number => x != null); refY = onAxis(s, refX, log)
      scale = s; res.ref = s.audio_id
    } else {
      const grp = String(p.ref_group ?? '').trim()
      const ids = grp ? chart.series.filter(s => (groups[s.audio_id] ?? '').toLowerCase() === grp.toLowerCase()).map(s => s.audio_id) : undefined
      const st = ids && !ids.length ? null : seriesStats(chart, 'auto', ids)
      if (!st) return { ...res, problem: 'noRef' }
      refX = st.x; refY = st.mean; scale = st; res.ref = grp
    }
    const up = Number(p.tol_up) || 0, dn = Number(p.tol_down) || 0
    const ups = refY.map(v => (v == null ? null : r4(v + up)))
    const los = refY.map(v => (v == null || !p.two_sided ? null : r4(v - dn)))
    upAt = x => interpAt(refX, ups, x, log)
    loAt = x => interpAt(refX, los, x, log)
    res.line = { x: refX, up: ups, lo: los }
  }
  for (const s of chart.series) {
    if (scale && !sameScale(s, scale)) { res.files.push({ audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'scale' }); continue }
    let margin = Infinity, worst: number | null = null, n = 0
    s.x.forEach((x, i) => {
      const y = s.y[i]
      if (x == null || y == null || x < xMin || x > xMax) return
      const u = upAt(x), l = loAt(x)
      if (u == null && l == null) return
      n += 1
      const m = Math.min(u == null ? Infinity : u - y, l == null ? Infinity : y - l)
      if (m < margin) { margin = m; worst = x }
    })
    res.files.push(n ? { audio_id: s.audio_id, pass: margin >= 0, margin: r4(margin), x_worst: worst, n } : { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'none' })
  }
  return res
}

// ── Everything a run's batch blocks give ─────────────────────────────────────

export interface BatchStatBlock { block: FlowBlock; jobId: string }
/** The batch blocks of a flow with the analysis they work on, keeping those whose analysis is in the result. */
export function batchBlocks(flow: BatchFlow, res: FlowResult): BatchStatBlock[] {
  const out: BatchStatBlock[] = []
  for (const br of flow.branches) for (const b of br.blocks) {
    if (!isBatchBlock(b)) continue
    const target = batchTarget(flow, b.id)
    if (target && res.jobs.some(j => j.id === target.id)) out.push({ block: b, jobId: target.id })
  }
  return out
}

export interface FlowBatch {
  groups: Record<string, string>
  groupNames: string[]
  stats: Record<string, { block: FlowBlock; sets: StatSet[] }>       // chart id → the stats of the (first) stats block on its job
  limits: LimitResult[]
}

/** The batch blocks of `flow` (the editor's flow: they need no new run) applied to a result. */
export function flowBatch(res: FlowResult, flow: BatchFlow, edits: Record<string, string> = {}): FlowBatch {
  const groups = fileGroups(res.files, flow.groups, edits)
  const charts = flowCharts(res)
  const out: FlowBatch = { groups, groupNames: groupList(groups, flow.groups), stats: {}, limits: [] }
  for (const { block, jobId } of batchBlocks(flow, res)) {
    if (block.type === 'stats') {
      for (const c of charts.filter(x => x.jobId === jobId)) if (!out.stats[c.id]) out.stats[c.id] = { block, sets: chartStats(c, block, groups, flow.groups) }
    } else if (block.type === 'limit') {
      out.limits.push(evalLimit(block, limitChart(charts, jobId, String(block.params.on_curve ?? '')), jobId, groups, res.files))
    }
  }
  return out
}

/** The x unit of a chart for the "worst point" column. */
export const xUnit = (xLabel: string): string => (/hz/i.test(xLabel) ? 'Hz' : /rpm/i.test(xLabel) ? 'rpm' : /time|\(s\)/i.test(xLabel) ? 's' : '')

/** The limit results as Batch columns: pass (1 / 0), margin and the worst point, per limit block. `name(limit)` names it. */
export function limitColumns(res: FlowResult, b: FlowBatch, name: (l: LimitResult) => string, labels: { pass: string; margin: string; worst: string })
  : { columns: (FlowColumn & { pass?: boolean })[]; values: Record<string, Record<string, number | null>> } {
  const columns: (FlowColumn & { pass?: boolean })[] = []
  const values: Record<string, Record<string, number | null>> = {}
  const charts = flowCharts(res)
  for (const l of b.limits) {
    if (l.problem) continue
    const chart = charts.find(c => c.id === l.chartId)
    const base = name(l)
    const key = (k: string) => `flow:${l.block.id}:${k}`
    columns.push({ key: key('pass'), jobId: l.block.id, scalarKey: 'pass', label: `${base} · ${labels.pass}`, unit: '', pass: true },
      { key: key('margin'), jobId: l.block.id, scalarKey: 'margin', label: `${base} · ${labels.margin}`, unit: /^dB/.test(chart?.unit ?? '') ? 'dB' : (chart?.unit ?? '') },
      { key: key('worst'), jobId: l.block.id, scalarKey: 'worst', label: `${base} · ${labels.worst}`, unit: xUnit(chart?.x_label ?? '') })
    for (const f of l.files) {
      const v = (values[f.audio_id] ??= {})
      v[key('pass')] = f.pass == null ? null : f.pass ? 1 : 0
      v[key('margin')] = f.margin
      v[key('worst')] = f.x_worst
    }
  }
  return { columns, values }
}

/** The curves an analysis gives, as the server names them (for the curve a limit checks). */
export function curveOptions(analysis: FlowBlock | null): string[] {
  if (!analysis) return []
  switch (analysis.type) {
    case 'spectrum': return ['spectrum']
    case 'octave': return ['octave']
    case 'envelope': return ['envelope_spectrum']
    case 'orders': return ['overall', ...String(analysis.params.cuts ?? '').split(/[,;]/).map(s => Number(s.trim())).filter(sOk).map(o => `order_${o}`)]
    case 'metric': return ['time', 'specific', ...(analysis.params.x_rpm ? ['rpm'] : [])]
  }
  return []
}
const sOk = (n: number) => Number.isFinite(n) && n > 0
