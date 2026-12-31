// Batch blocks of the processing flow (#188, #189): statistics of the batch on each curve (mean, ± standard deviation, min/max
// envelope, per group) and limits with pass/fail (a mask read from CSV, or a tolerance around the batch mean or a golden unit).
// Computed in the browser from the answers of /api/flow/run, so changing a batch block or the groups needs no new run.
// Pure: dev-tests/test_batch_flow.js runs it under Node.
import {
  badBound, batchTarget, flowCharts, isBatchBlock, type FlowAnswer, parseBound, parseMaskPoints, sameScale, seriesData, warnedFiles, recordingWarnedFiles,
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

export type MeanKind = 'auto' | 'energy' | 'arith' | 'median'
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

export function medianOf(v: number[]): number | null {
  if (!v.length) return null
  const s = [...v].sort((a, b) => a - b), h = s.length >> 1
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2
}

/** The q-quantile (0..1) with linear interpolation between order statistics (numpy's default). */
export function percentileOf(v: number[], q: number): number | null {
  if (!v.length) return null
  const s = [...v].sort((a, b) => a - b)
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos)
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}

/** The robust spread of values (#201): 1.4826 · median |x − median| (the standard deviation of a normal sample); null under 3 values. */
export function madSigma(v: number[]): number | null {
  if (v.length < 3) return null
  const med = medianOf(v)!
  return 1.4826 * medianOf(v.map(x => Math.abs(x - med)))!
}

/** The statistic of a limit's reference (#212): the median (default: robust to a few bad units in the batch), the arithmetic mean of
 *  the values (in dB for levels) or the energy mean (levels only; anything else falls back to the arithmetic mean). With `reject`,
 *  values farther than 3 scaled MADs (1.4826·median |x − median|, the standard deviation of a normal sample) from the median are left
 *  out first, when there are 3 values or more. */
export type RefStat = 'median' | 'arith' | 'energy'
export const MAD_K = 3
export function refValue(v: number[], stat: RefStat | string, reject: boolean, unit: string): number | null {
  if (!v.length) return null
  let use = v
  if (reject && v.length >= 3) {
    const med = medianOf(v)!
    const lim = Math.max(MAD_K * 1.4826 * medianOf(v.map(x => Math.abs(x - med)))!, 1e-9)
    use = v.filter(x => Math.abs(x - med) <= lim)
  }
  if (stat === 'arith' || stat === 'energy') return meanOf(use, stat === 'energy' && /^dB/.test(unit))
  return medianOf(use)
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
  const d = seriesData(s)
  if (sameX(d.x, xs)) return d.y.map(v => (v == null || !Number.isFinite(v) ? null : v))
  return xs.map(x => interpAt(d.x, d.y, x, log))
}

export interface StatSet {
  group: string                  // '' = every file of the chart
  files: string[]                // audio ids used
  excluded: string[]             // audio ids left out: another unit or calibration state than the chart's scale
  warned?: string[]              // audio ids left out because their analysis warned about its configuration (#212)
  x: number[]; mean: (number | null)[]; std: (number | null)[]; min: (number | null)[]; max: (number | null)[]; n: number[]
  p10: (number | null)[]; p90: (number | null)[]   // the 10th and 90th percentiles (#223)
  energy: boolean; unit: string; calibrated: boolean
  median?: boolean                                 // `mean` holds the median (#223: the default, a few loud parts do not pull it)
}

/** The statistics of one chart over `ids` (all its series when absent), on the x axis of the series with the most points. */
export function seriesStats(chart: FlowChart, mean: MeanKind | string, ids?: string[], group = '', warned: Set<string> = new Set()): StatSet | null {
  if (chart.kind === 'stem') return null                     // components at their own frequencies: nothing to average point by point
  const scale = chartScale(chart)
  if (!scale) return null
  const asked = chart.series.filter(s => !ids || ids.includes(s.audio_id))
  const pool = asked.filter(s => !warned.has(s.audio_id))
  const used = pool.filter(s => sameScale(s, scale))
  if (!used.length) return null
  const count = (s: FlowSeries) => seriesData(s).y.filter(v => v != null).length
  const base = used.reduce((a, b) => (count(b) > count(a) ? b : a))
  const xs = seriesData(base).x.filter((x): x is number => x != null && Number.isFinite(x))
  const log = chart.x_scale === 'log'
  const cols = used.map(s => onAxis(s, xs, log))
  const median = mean === 'median'
  const energy = !median && energyFor(mean, scale.unit)
  const out: StatSet = { group, files: used.map(s => s.audio_id), excluded: pool.filter(s => !sameScale(s, scale)).map(s => s.audio_id),
    x: xs, mean: [], std: [], min: [], max: [], n: [], p10: [], p90: [], energy, unit: scale.unit, calibrated: scale.calibrated,
    warned: asked.filter(s => warned.has(s.audio_id)).map(s => s.audio_id), ...(median ? { median } : {}) }
  xs.forEach((_, i) => {
    const v = cols.map(c => c[i]).filter((x): x is number => x != null)
    out.n.push(v.length)
    out.mean.push(r4(median ? medianOf(v) : meanOf(v, energy)))
    out.p10.push(r4(percentileOf(v, 0.1)))
    out.p90.push(r4(percentileOf(v, 0.9)))
    out.std.push(r4(stdOf(v)))
    out.min.push(v.length ? Math.min(...v) : null)
    out.max.push(v.length ? Math.max(...v) : null)
  })
  return out
}

/** The statistics a stats block asks for on a chart: one set per group when it groups and groups exist, else one for all. Files
 *  whose analysis warned about its configuration are left out (#212). */
export function chartStats(chart: FlowChart, block: FlowBlock, groups: Record<string, string>, rule?: string, warned: Set<string> = new Set()): StatSet[] {
  const names = block.params.by_group ? groupList(Object.fromEntries(chart.series.map(s => [s.audio_id, groups[s.audio_id] ?? '']))
    , rule) : []
  if (!names.length) { const s = seriesStats(chart, String(block.params.mean), undefined, '', warned); return s ? [s] : [] }
  const out: StatSet[] = []
  for (const g of names) {
    const s = seriesStats(chart, String(block.params.mean), chart.series.filter(x => groups[x.audio_id] === g).map(x => x.audio_id), g, warned)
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

/** Why a file has no pass/fail (or failed without exceeding): another scale than the reference, no checked point, no reference left
 *  (the mean without the file itself), a configuration warning of its analysis (#198), not calibrated for an absolute limit,
 *  no answer for the analysis, points outside the mask with "outside = fail". */
export type LimitReason = 'scale' | 'unit' | 'none' | 'ref' | 'warn' | 'uncal' | 'nofile' | 'outside' | 'golden' | 'cover' | 'scope'
/** `margin` and `x_worst` are given only when the comparison decided (#215): a file not evaluated has none in the table, the sheet
 *  or the report (`raw_margin` keeps what the comparison gave, for the tip). The golden unit is the reference, not a checked file. */
export interface LimitFile { audio_id: string; pass: boolean | null; margin: number | null; x_worst: number | null; n: number; reason?: LimitReason
  raw_margin?: number | null
  uncovered?: number                       // points of the curve (inside x min/max) outside the mask's x range: not checked
  cover?: number                           // % of the limit's x range the file's curve covers (#220)
  value?: number | null }                  // a value limit: the file's value
export type LimitProblem = 'noChart' | 'noMask' | 'noGolden' | 'noRef' | 'ambiguousGolden' | 'noValue' | 'goldenWarn' | 'smallRef'
export interface LimitResult {
  block: FlowBlock; jobId: string; chartId: string | null; curveKey: string
  line: { x: number[]; up: (number | null)[]; lo: (number | null)[] } | null
  files: LimitFile[]
  ref: string | null                       // golden: its audio id; mean: the group ('' = every file)
  refN?: number                            // mean: files in the reference (each file is compared with the mean of the others, #199)
  refStat?: RefStat                        // mean: the statistic of the reference (#212)
  refWarned?: string[]                     // mean: files left out of the reference because their analysis warned (#212)
  matches?: string[]                       // golden: the names that matched when more than one did
  value?: { key: string; label: string; unit: string; up: number | null; lo: number | null    // a value limit (#200)
    rel?: 'median' | 'golden'; base?: number | null }                                       // bounds as offsets from the batch median or the golden (#201)
  minRef?: number                          // the fewest reference files the limit accepts (#223)
  goldens?: string[]                       // golden: one per group when several are named (#226)
  scope?: string[]                         // the groups the limit applies to (#226); absent = every file
  fewSigma?: number                        // a k·σ tolerance estimated from this many files only (< SIGMA_MIN_FILES, #228)
  problem?: LimitProblem
}

/** Under this many reference files a robust σ is a rough estimate: the limit says so (#228). */
export const SIGMA_MIN_FILES = 10

/** The groups a limit applies to (#226): `apply_group` ('*' = every file; empty = the reference group of a mean or median limit
 *  when one is set, else every file; otherwise a list of groups). A variant's limit does not judge the other variant's parts. */
export function limitScope(p: FlowBlock['params'], groups: Record<string, string>): { groups: string[]; has: (id: string) => boolean } {
  const raw = String(p.apply_group ?? '').trim()
  const usesRef = p.limit_mode === 'mean' || (p.limit_mode === 'value' && p.v_ref === 'median')
  const text = raw === '*' ? '' : raw || (usesRef ? String(p.ref_group ?? '').trim() : '')
  const list = text.split(/[,;]/).map(s => s.trim()).filter(Boolean)
  const low = list.map(s => s.toLowerCase())
  return { groups: list, has: low.length ? id => low.includes((groups[id] ?? '').toLowerCase()) : () => true }
}

/** The golden units of a limit (#226): one name, or one per group ("A_ok, B_ok"); each file is compared with the golden of its group. */
function goldensOf(files: { audio_id: string; name: string }[], text: string): { ids: string[]; matches: string[]; missing: boolean } {
  const names = String(text ?? '').split(/[,;]/).map(s => s.trim()).filter(Boolean)
  const ids: string[] = []
  for (const n of names) {
    const g = findGolden(files, n)
    if (g.matches.length) return { ids: [], matches: g.matches, missing: false }
    if (!g.id) return { ids: [], matches: [], missing: true }
    if (!ids.includes(g.id)) ids.push(g.id)
  }
  return { ids, matches: [], missing: !ids.length }
}
const goldenOfGroup = (ids: string[], groups: Record<string, string>, id: string): string | null =>
  ids.length === 1 ? ids[0] : ids.find(g => (groups[g] ?? '').toLowerCase() === (groups[id] ?? '').toLowerCase()) ?? null

/** A curve smoothed over n points (#228): the energy mean for levels in dB, the arithmetic mean otherwise; gaps stay gaps. */
export function smoothCurve(y: (number | null)[], n: number, energy: boolean): (number | null)[] {
  const h = Math.floor(Math.max(1, Math.round(n)) / 2)
  if (h < 1) return y
  return y.map((v, i) => {
    if (v == null) return null
    const w: number[] = []
    for (let j = Math.max(0, i - h); j <= Math.min(y.length - 1, i + h); j++) if (y[j] != null) w.push(y[j]!)
    return meanOf(w, energy)
  })
}

/** The margin of a file when a limit fails only on k consecutive checked points (#228): the smallest, over every run of k points,
 *  of the largest margin in the run (a run fails only when all its points exceed). Gives the margin and the x of the run's middle. */
export function runMargin(pts: { x: number; m: number }[], k: number): { margin: number; x: number | null } {
  if (!pts.length) return { margin: Infinity, x: null }
  const n = Math.min(Math.max(1, Math.round(k)), pts.length)
  let best = Infinity, bx: number | null = null
  for (let i = 0; i + n <= pts.length; i++) {
    let mx = -Infinity
    for (let j = i; j < i + n; j++) mx = Math.max(mx, pts[j].m)
    if (mx < best) {
      best = mx
      // the worst point of the run: the one closest to the limit among the run's points (its smallest margin)
      let mi = i
      for (let j = i; j < i + n; j++) if (pts[j].m < pts[mi].m) mi = j
      bx = pts[mi].x
    }
  }
  return { margin: best, x: bx }
}

/** The chart a limit checks: its curve (`curve`), or the first curve of its analysis. */
export function limitChart(charts: FlowChart[], jobId: string, curve: string): FlowChart | null {
  const own = charts.filter(c => c.jobId === jobId)
  return (curve ? own.find(c => c.curveKey === curve) : own[0]) ?? null
}

/** Units that do not depend on the calibration: a limit on them needs none. */
const CAL_FREE = /^(%|Hz|rpm|s)?$/
const stripExt = (s: string) => s.replace(/\.(wav|flac|aiff?|aif)$/i, '')

/** The golden unit of a limit (#199): the file whose name (without extension) is the text, case ignored; else the only one whose
 *  name contains it. Several matches and no exact one: ambiguous (no verdict, the names are listed). */
export function findGolden(files: { audio_id: string; name: string }[], text: string): { id: string | null; matches: string[] } {
  const key = stripExt(String(text ?? '').trim()).toLowerCase()
  if (!key) return { id: null, matches: [] }
  const exact = files.filter(f => stripExt(f.name).toLowerCase() === key)
  if (exact.length === 1) return { id: exact[0].audio_id, matches: [] }
  const part = exact.length ? exact : files.filter(f => f.name.toLowerCase().includes(key))
  if (part.length === 1) return { id: part[0].audio_id, matches: [] }
  return { id: null, matches: part.map(f => f.name) }
}

/** The fail-safe rules every limit applies after the comparison (#198): a file whose analysis warned about its configuration is
 *  never "passed" (not evaluated, or failed with on_warning = fail); an absolute limit on an uncalibrated file is not evaluated. */
function settle(f: LimitFile, p: FlowBlock['params'], s: { calibrated: boolean; unit: string }, warned: Set<string>, absolute: boolean): LimitFile {
  if (f.reason === 'scale' || f.reason === 'unit' || f.reason === 'nofile') return f
  // #215: a file the limit could not decide on shows no margin nor worst point (a filter "margin < 0" would count it as failed)
  const blank = (g: LimitFile): LimitFile => ({ ...g, margin: null, x_worst: null, raw_margin: f.margin })
  if (absolute && p.need_cal !== false && !s.calibrated && !CAL_FREE.test(s.unit.trim())) return blank({ ...f, pass: null, reason: 'uncal' })
  if (warned.has(f.audio_id)) return blank({ ...f, pass: p.on_warning === 'fail' ? false : null, reason: 'warn' })
  return f
}

/** The reference of a "mean" limit (#212): the values of the reference files on one x axis (the one with the most points), and the
 *  reference curve with one file left out (#199) or none. */
function refColumns(chart: FlowChart, ids: string[]): { xs: number[]; cols: Map<string, (number | null)[]>; scale: Pick<FlowSeries, 'unit' | 'calibrated'> } | null {
  if (chart.kind === 'stem') return null
  const scale = chartScale(chart)
  if (!scale) return null
  const used = chart.series.filter(s => ids.includes(s.audio_id) && sameScale(s, scale))
  if (!used.length) return null
  const count = (s: FlowSeries) => seriesData(s).y.filter(v => v != null).length
  const base = used.reduce((a, b) => (count(b) > count(a) ? b : a))
  const xs = seriesData(base).x.filter((x): x is number => x != null && Number.isFinite(x))
  const log = chart.x_scale === 'log'
  return { xs, cols: new Map(used.map(s => [s.audio_id, onAxis(s, xs, log)])), scale }
}
function refCurveOf(r: NonNullable<ReturnType<typeof refColumns>>, stat: RefStat | string, reject: boolean, leave?: string): { y: (number | null)[]; spread: (number | null)[] } {
  const cols = [...r.cols.entries()].filter(([id]) => id !== leave).map(([, c]) => c)
  const y: (number | null)[] = [], spread: (number | null)[] = []
  r.xs.forEach((_, i) => {
    const v = cols.map(c => c[i]).filter((x): x is number => x != null)
    y.push(r4(refValue(v, stat, reject, r.scale.unit)))
    spread.push(madSigma(v))
  })
  return { y, spread }
}

/** Limit coverage (#220): the share (%) of [x0, x1] where the curve has a value, on 200 points (log-spaced on a log axis). A run-up
 *  that stopped early, or an order cut with holes, covers only part of the range: its margin there says nothing about the rest. */
export const COVER_POINTS = 200
export function coverage(xs: (number | null)[], ys: (number | null)[], x0: number, x1: number, log: boolean): number {
  if (!(x1 > x0)) return 100
  const lg = log && x0 > 0
  let hit = 0
  for (let i = 0; i < COVER_POINTS; i++) {
    const f = i / (COVER_POINTS - 1)
    const xq = lg ? 10 ** (Math.log10(x0) + f * (Math.log10(x1) - Math.log10(x0))) : x0 + f * (x1 - x0)
    if (interpAt(xs, ys, xq, lg) != null) hit += 1
  }
  return Math.round(hit / COVER_POINTS * 1000) / 10
}

/** The x range where a limit line has a bound (flow review 6): a reference whose ends are empty (orders cut above the
 *  sampling limit, a coast-down shorter than the others) covers less than its x axis, and coverage measured against the bare
 *  axis left good parts not evaluated. Null when the line has no bound at all. */
export function lineSpan(line: { x: number[]; up: (number | null)[]; lo: (number | null)[] }): [number, number] | null {
  const ok = (i: number) => line.up[i] != null || line.lo[i] != null
  let a = 0, b = line.x.length - 1
  while (a <= b && !ok(a)) a++
  while (b >= a && !ok(b)) b--
  return a <= b ? [line.x[a], line.x[b]] : null
}

/** Checks every file of a chart against a limit block. Margin = the smallest distance to the limit over the checked points, in
 *  the curve's unit (negative: exceeded), with the x where it is smallest. Files on another scale than the reference: not checked.
 *  The curves are read at full resolution (`seriesData`, #204). `warned`: files whose analysis carries a configuration warning. */
export function evalLimit(block: FlowBlock, chart: FlowChart | null, jobId: string, groups: Record<string, string>, files: { audio_id: string; name: string }[],
  warned: Set<string> = new Set()): LimitResult {
  const p = block.params
  const res: LimitResult = { block, jobId, chartId: chart?.id ?? null, curveKey: String(p.on_curve ?? ''), line: null, files: [], ref: null }
  if (!chart || !chart.series.length) return { ...res, problem: 'noChart' }
  const log = chart.x_scale === 'log'
  const xMin = Number(p.x_min) > 0 ? Number(p.x_min) : -Infinity
  const xMax = Number(p.x_max) > 0 ? Number(p.x_max) : Infinity
  const up = Number(p.tol_up) || 0, dn = Number(p.tol_down) || 0
  // #201: a tolerance of k robust standard deviations of the reference files at each point, never under tol_min
  const sigma = p.limit_mode === 'mean' && p.tol_kind === 'sigma'
  const kS = Number(p.k_sigma) > 0 ? Number(p.k_sigma) : 3, tolMin = Math.max(0, Number(p.tol_min) || 0)
  const band = (refX: number[], refY: (number | null)[], spread?: (number | null)[]) => {
    const tol = (i: number, fixed: number) => (sigma ? (spread?.[i] == null ? null : Math.max(kS * spread[i]!, tolMin)) : fixed)
    const ups = refY.map((v, i) => { const d = tol(i, up); return v == null || d == null ? null : r4(v + d) })
    const los = refY.map((v, i) => { const d = tol(i, dn); return v == null || d == null || !p.two_sided ? null : r4(v - d) })
    return { x: refX, up: ups, lo: los }
  }
  const minCover = Number.isFinite(Number(p.min_cover)) && p.min_cover !== '' && p.min_cover != null ? Math.min(100, Math.max(0, Number(p.min_cover))) : 95
  // the limit line each file is checked against (the mean without the file itself differs from file to file)
  let lineFor: (s: FlowSeries) => { x: number[]; up: (number | null)[]; lo: (number | null)[] } | null
  let scale: Pick<FlowSeries, 'unit' | 'calibrated'> | null = null
  let maskRange: [number, number] | null = null
  if (p.limit_mode === 'mask') {
    const pts = parseMaskPoints(String(p.mask ?? ''))
    if (!pts.length) return { ...res, problem: 'noMask' }
    res.line = { x: pts.map(q => q.x), up: pts.map(q => q.up), lo: pts.map(q => q.lo) }
    maskRange = [pts[0].x, pts[pts.length - 1].x]
    lineFor = () => res.line
  } else if (p.limit_mode === 'golden') {
    const g = goldensOf(files.filter(f => chart.series.some(s => s.audio_id === f.audio_id)), String(p.golden ?? ''))
    if (g.matches.length) return { ...res, problem: 'ambiguousGolden', matches: g.matches }
    const gs = g.ids.map(id => chart.series.find(x => x.audio_id === id)).filter((x): x is FlowSeries => !!x)
    if (g.missing || !gs.length) return { ...res, problem: 'noGolden' }
    // a golden unit whose own analysis warned is no reference: nothing is decided against it (#212)
    const bad = gs.find(s => warned.has(s.audio_id))
    if (bad) return { ...res, ref: bad.audio_id, problem: 'goldenWarn' }
    const lines = new Map(gs.map(s => {
      const refX = seriesData(s).x.filter((x): x is number => x != null)
      return [s.audio_id, band(refX, onAxis(s, refX, log))]
    }))
    res.line = lines.get(gs[0].audio_id)!
    scale = gs[0]; res.ref = gs[0].audio_id
    if (gs.length > 1) res.goldens = gs.map(s => s.audio_id)
    lineFor = s => { const gid = goldenOfGroup(gs.map(x => x.audio_id), groups, s.audio_id); return gid ? lines.get(gid)! : null }
  } else {
    const grp = String(p.ref_group ?? '').trim()
    const inGroup = grp ? chart.series.filter(s => (groups[s.audio_id] ?? '').toLowerCase() === grp.toLowerCase()) : chart.series
    // #212: a file whose analysis warned (wrong pulses, implausible RPM...) is no reference for the others
    const ids = inGroup.filter(s => !warned.has(s.audio_id)).map(s => s.audio_id)
    const stat = (['median', 'arith', 'energy'].includes(String(p.ref_stat)) ? String(p.ref_stat) : 'median') as RefStat
    const reject = p.ref_reject !== false
    const rc = ids.length ? refColumns(chart, ids) : null
    if (!rc) return { ...res, problem: 'noRef' }
    const all = refCurveOf(rc, stat, reject)
    res.line = band(rc.xs, all.y, all.spread); scale = rc.scale; res.ref = grp; res.refN = rc.cols.size; res.refStat = stat
    res.refWarned = inGroup.filter(s => warned.has(s.audio_id)).map(s => s.audio_id)
    // #223: a reference of a handful of files is no reference (one odd unit moves it, and k·σ needs a spread)
    res.minRef = p.min_ref == null || p.min_ref === '' ? 5 : Math.max(2, Number(p.min_ref) || 2)
    if (rc.cols.size < res.minRef) return { ...res, problem: 'smallRef' }
    if (sigma && rc.cols.size < SIGMA_MIN_FILES) res.fewSigma = rc.cols.size
    // leave one out (#199): a file of the reference is compared with the reference of the others, so it does not pull its own limit
    lineFor = s => {
      if (!rc.cols.has(s.audio_id)) return res.line
      if (rc.cols.size <= 1) return null
      const o = refCurveOf(rc, stat, reject, s.audio_id)
      return band(rc.xs, o.y, o.spread)
    }
  }
  const scope = limitScope(p, groups)
  if (scope.groups.length) res.scope = scope.groups
  // several golden units with no scope given: the limit applies to the groups that have one
  const inScope = (id: string) => scope.has(id) && (!res.goldens || !!String(p.apply_group ?? '').trim() || !!goldenOfGroup(res.goldens, groups, id))
  const smoothN = Math.max(1, Math.round(Number(p.smooth_pts) || 1)), runK = Math.max(1, Math.round(Number(p.fail_points) || 1))
  const energy = /^dB/.test(String(chart.unit ?? '').trim())
  // #402: a limit that says its units is compared only with a curve in those units (a target in dB SPL never with dBFS or dB(A))
  const wantUnit = String(p.unit ?? ''), wantX = String(p.x_unit ?? '')
  for (const s of chart.series) {
    let f: LimitFile
    if (!inScope(s.audio_id)) { res.files.push({ audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'scope' }); continue }
    if ((wantUnit && s.unit !== wantUnit) || (wantX && xUnit(chart.x_label) !== wantX)) f = { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'unit' }
    else if (scale && !sameScale(s, scale)) f = { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'scale' }
    else {
      const line = lineFor(s)
      if (!line) f = { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'ref' }
      else {
        let n = 0, uncovered = 0
        const d0 = seriesData(s)
        // #228: the curve smoothed over smooth_pts points, and a failure only on fail_points consecutive points (one noisy line is no defect)
        const d = smoothN > 1 && chart.kind !== 'stem' ? { x: d0.x, y: smoothCurve(d0.y, smoothN, energy) } : d0
        const pts: { x: number; m: number }[] = []
        d.x.forEach((x, i) => {
          const y = d.y[i]
          if (x == null || y == null || x < xMin || x > xMax) return
          if (maskRange && (x < maskRange[0] || x > maskRange[1])) { uncovered += 1; return }
          const u = interpAt(line.x, line.up, x, log), l = interpAt(line.x, line.lo, x, log)
          if (u == null && l == null) return
          n += 1
          pts.push({ x, m: Math.min(u == null ? Infinity : u - y, l == null ? Infinity : y - l) })
        })
        const rm = runMargin(pts, runK)
        const margin = rm.margin, worst = rm.x
        f = n ? { audio_id: s.audio_id, pass: margin >= 0, margin: r4(margin), x_worst: worst, n } : { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'none' }
        // #220: the part of the limit's range the curve covers; under min_cover a pass says nothing (an exceedance stays a failure)
        if (n && chart.kind !== 'stem') {
          const lx = maskRange ?? lineSpan(line) ?? [line.x[0], line.x[line.x.length - 1]]
          const x0 = Math.max(lx[0], xMin), x1 = Math.min(lx[1], xMax)
          f.cover = coverage(d.x, d.y, x0, x1, log)
          if (f.pass === true && f.cover < minCover) f = { ...f, pass: null, reason: 'cover', margin: null, x_worst: null, raw_margin: f.margin }
        }
        if (maskRange) {
          f.uncovered = uncovered
          if (uncovered > 0 && p.outside_fail && f.pass !== false) f = { ...f, pass: false, reason: 'outside' }
        }
      }
    }
    let done = settle(f, p, s, warned, p.limit_mode === 'mask')
    // #215: the golden unit is the reference, compared with itself it would always pass: not counted
    if (p.limit_mode === 'golden' && (res.goldens ?? [res.ref]).includes(s.audio_id) && done.reason !== 'scale') done = { ...done, pass: null, margin: null, x_worst: null, raw_margin: null, reason: 'golden' }
    res.files.push(done)
  }
  return res
}

/** A limit on a single value of the analysis (#200: LAeq ≤ x, N5 ≤ y, the maximum of order 2 ≤ z): v_up and/or v_lo. */
export function evalValueLimit(block: FlowBlock, res: FlowResult, jobId: string, warned: Set<string> = new Set(), groups: Record<string, string> = {}): LimitResult {
  const p = block.params
  const key = String(p.on_value ?? '')
  const upB = parseBound(p.v_up), loB = parseBound(p.v_lo)
  const out: LimitResult = { block, jobId, chartId: null, curveKey: '', line: null, files: [], ref: null }
  if (!key || (upB == null && loB == null) || badBound(p.v_up) || badBound(p.v_lo)) return { ...out, problem: 'noValue' }
  const rel = p.v_ref === 'median' || p.v_ref === 'golden' ? p.v_ref : null
  let label = '', unit = ''
  const vals = res.files.map(f => {
    const c = res.cells[jobId]?.[f.audio_id]
    if (!c?.ok) return { id: f.audio_id, name: f.name, ok: false, v: null as number | null, cal: false, unit: '' }
    const sc = c.answer.scalars.find(s => s.key === key)
    if (sc) { label ||= sc.label; unit ||= sc.unit }
    const v = sc?.value
    return { id: f.audio_id, name: f.name, ok: true, v: v == null || !Number.isFinite(v) ? null : v, cal: c.answer.calibrated, unit: sc?.unit ?? '' }
  })
  out.value = { key, label, unit, up: upB, lo: loB, ...(rel ? { rel } : {}) }
  // #201: bounds relative to the batch (median of the other files) or to the golden unit; the files on the other calibration state are not compared
  let baseFor: (id: string) => number | null = () => 0
  let calRef: boolean | null = null
  const scope = limitScope(p, groups)
  if (scope.groups.length) out.scope = scope.groups
  if (rel === 'median') {
    // #226: the median of the reference group when one is named (each variant against its own parts)
    const grp = String(p.ref_group ?? '').trim().toLowerCase()
    const inRef = (id: string) => !grp || (groups[id] ?? '').toLowerCase() === grp
    if (grp) out.ref = String(p.ref_group).trim()
    const pool0 = vals.filter(x => x.v != null && !warned.has(x.id) && inRef(x.id))
    calRef = pool0.filter(x => x.cal).length * 2 >= pool0.length
    const pool = pool0.filter(x => x.cal === calRef)
    out.refN = pool.length; out.refStat = 'median'; out.ref ??= ''
    out.refWarned = vals.filter(x => x.v != null && warned.has(x.id) && inRef(x.id)).map(x => x.id)
    out.minRef = p.min_ref == null || p.min_ref === '' ? 5 : Math.max(2, Number(p.min_ref) || 2)
    out.value.base = r4(medianOf(pool.map(x => x.v!)))
    if (pool.length < out.minRef) return { ...out, problem: 'smallRef' }
    baseFor = id => medianOf(pool.filter(x => x.id !== id).map(x => x.v!))
  } else if (rel === 'golden') {
    const g = goldensOf(vals.filter(x => x.ok).map(x => ({ audio_id: x.id, name: x.name })), String(p.golden ?? ''))
    if (g.matches.length) return { ...out, problem: 'ambiguousGolden', matches: g.matches }
    const gvs = g.ids.map(id => vals.find(x => x.id === id)!)
    if (g.missing || !gvs.length || gvs.some(x => x.v == null)) return { ...out, problem: 'noGolden' }
    out.ref = gvs[0].id
    if (gvs.length > 1) out.goldens = gvs.map(x => x.id)
    const bad = gvs.find(x => warned.has(x.id))
    if (bad) return { ...out, ref: bad.id, problem: 'goldenWarn' }
    calRef = gvs[0].cal; out.value.base = gvs[0].v
    baseFor = id => { const gid = goldenOfGroup(g.ids, groups, id); return gid ? vals.find(x => x.id === gid)!.v : null }
  }
  const explicit = !!String(p.apply_group ?? '').trim()
  for (const x of vals) {
    if (!scope.has(x.id) || (out.goldens && !explicit && !goldenOfGroup(out.goldens, groups, x.id))) {
      out.files.push({ audio_id: x.id, pass: null, margin: null, x_worst: null, n: 0, reason: 'scope' }); continue
    }
    if (!x.ok) { out.files.push({ audio_id: x.id, pass: null, margin: null, x_worst: null, n: 0, reason: 'nofile' }); continue }
    if (x.v == null) { out.files.push({ audio_id: x.id, pass: null, margin: null, x_worst: null, n: 0, reason: 'none', value: null }); continue }
    if (rel === 'golden' && (out.goldens ?? [out.ref]).includes(x.id)) { out.files.push({ audio_id: x.id, pass: null, margin: null, x_worst: null, n: 0, reason: 'golden', value: x.v }); continue }
    if (p.unit && x.unit !== p.unit) { out.files.push({ audio_id: x.id, pass: null, margin: null, x_worst: null, n: 0, reason: 'unit', value: x.v }); continue }
    if (calRef != null && x.cal !== calRef) { out.files.push({ audio_id: x.id, pass: null, margin: null, x_worst: null, n: 0, reason: 'scale', value: x.v }); continue }
    const b = baseFor(x.id)
    if (b == null) { out.files.push({ audio_id: x.id, pass: null, margin: null, x_worst: null, n: 0, reason: 'ref', value: x.v }); continue }
    const margin = r4(Math.min(upB == null ? Infinity : b + upB - x.v, loB == null ? Infinity : x.v - (b + loB)))
    out.files.push(settle({ audio_id: x.id, pass: margin! >= 0, margin, x_worst: null, n: 1, value: x.v }, p,
      { calibrated: x.cal, unit: x.unit }, warned, !rel))
  }
  return out
}

// ── Plausibility across the batch (#221) ─────────────────────────────────────

/** A file of a batch that does not look like the others: a channel 30 dB or more under the median RMS of its group (a dead or
 *  unplugged microphone), or a tachometer RPM (maximum or minimum of the run) more than 20 % off the median of its group (an aborted
 *  run, a wrong number of pulses per revolution). Checked when the group has 3 files or more; such a file is "not evaluated". */
export type FlagKind = 'dead' | 'rpm_max' | 'rpm_min'
export interface BatchFlag { kind: FlagKind; value: number; median: number }
export const DEAD_DB = 30, RPM_DEV = 0.2, PLAUSIBLE_MIN = 3

export function batchFlags(res: FlowResult, jobId: string, groups: Record<string, string> = {}): Record<string, BatchFlag[]> {
  const out: Record<string, BatchFlag[]> = {}
  const cells = res.files.map(f => ({ id: f.audio_id, c: res.cells[jobId]?.[f.audio_id] }))
    .filter((x): x is { id: string; c: { ok: true; answer: FlowAnswer } } => !!x.c?.ok)
  const check = (pick: (a: FlowAnswer) => number | null | undefined, odd: (v: number, med: number) => boolean, kind: FlagKind) => {
    const all = cells.map(x => ({ id: x.id, g: groups[x.id] ?? '', v: pick(x.c.answer) })).filter((x): x is { id: string; g: string; v: number } => x.v != null && Number.isFinite(x.v))
    for (const x of all) {
      const same = all.filter(o => o.g === x.g)
      const pool = same.length >= PLAUSIBLE_MIN ? same : all
      if (pool.length < PLAUSIBLE_MIN) continue
      const med = medianOf(pool.map(o => o.v))!
      if (odd(x.v, med)) (out[x.id] ??= []).push({ kind, value: x.v, median: r4(med)! })
    }
  }
  check(a => a.signal?.rms_dbfs, (v, m) => v < m - DEAD_DB, 'dead')
  for (const k of ['rpm_max', 'rpm_min'] as const)
    check(a => a.scalars.find(s => s.key === k)?.value, (v, m) => m > 0 && Math.abs(v / m - 1) > RPM_DEV, k)
  return out
}

// ── One verdict per file (#200) ──────────────────────────────────────────────

/** The verdict of a file over every limit of the flow: failed when one limit failed (`failed` lists them), passed only when every
 *  limit was checked and passed; otherwise not evaluated (`open` lists the limits that could not decide). */
export interface FileVerdict { audio_id: string; pass: boolean | null; failed: string[]; open: string[] }
export const SET_PENDING = 'set-pending'
export function fileVerdicts(limits: LimitResult[], files: { audio_id: string }[], pending = false): Record<string, FileVerdict> {
  const out: Record<string, FileVerdict> = {}
  if (!limits.length) return out
  for (const f of files) {
    const v: FileVerdict = { audio_id: f.audio_id, pass: null, failed: [], open: [] }
    let applied = 0
    for (const l of limits) {
      const lf = l.problem ? undefined : l.files.find(x => x.audio_id === f.audio_id)
      if (lf?.reason === 'scope') continue                 // #226: the limit is for another group
      applied += 1
      if (lf?.pass === false) v.failed.push(l.block.id)
      else if (lf?.pass !== true) v.open.push(l.block.id)
    }
    if (pending) v.open.push(SET_PENDING)                  // #402: a limit of the applied target set was not checked
    v.pass = v.failed.length ? false : v.open.length || !applied ? null : true
    out[f.audio_id] = v
  }
  return out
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
  verdicts: Record<string, FileVerdict>                               // audio id → its verdict over every limit (empty: no limit)
  flags: Record<string, Record<string, BatchFlag[]>>                  // job id → audio id → what looks wrong against the batch (#221)
  warned: Record<string, string[]>                                    // job id → the files with a warning there (own, recording or batch, #227)
}

/** The batch blocks of `flow` (the editor's flow: they need no new run) applied to a result. */
export function flowBatch(res: FlowResult, flow: BatchFlow, edits: Record<string, string> = {}): FlowBatch {
  const groups = fileGroups(res.files, flow.groups, edits)
  const charts = flowCharts(res)
  const out: FlowBatch = { groups, groupNames: groupList(groups, flow.groups), stats: {}, limits: [], verdicts: {}, flags: {}, warned: {} }
  for (const j of res.jobs) { const f = batchFlags(res, j.id, groups); if (Object.keys(f).length) out.flags[j.id] = f }
  // a file the server warned about, or that does not look like the rest of the batch (#221), is no reference and gets no verdict
  // #227: a warning about the recording (clipping, the tachometer's RPM, a dead channel, an aborted run) holds for every analysis of the file
  const recWarned = new Set([...recordingWarnedFiles(res), ...Object.values(out.flags).flatMap(f => Object.keys(f))])
  const warnedOf = (jobId: string) => new Set([...warnedFiles(res, jobId), ...recWarned])
  for (const j of res.jobs) { const w = warnedOf(j.id); if (w.size) out.warned[j.id] = [...w] }
  for (const { block, jobId } of batchBlocks(flow, res)) {
    if (block.type === 'stats') {
      const warned = warnedOf(jobId)
      for (const c of charts.filter(x => x.jobId === jobId)) if (!out.stats[c.id]) out.stats[c.id] = { block, sets: chartStats(c, block, groups, flow.groups, warned) }
    } else if (block.type === 'limit') {
      const warned = warnedOf(jobId)
      out.limits.push(block.params.limit_mode === 'value' ? evalValueLimit(block, res, jobId, warned, groups)
        : evalLimit(block, limitChart(charts, jobId, String(block.params.on_curve ?? '')), jobId, groups, res.files, warned))
    }
  }
  // #402: a set applied to the flow has `set_count` limits; while one is not in the flow or not in this run, no file passes
  const checked: Record<string, Set<number>> = {}
  for (const l of out.limits) if (l.block.params.set_id) (checked[String(l.block.params.set_id)] ??= new Set()).add(Number(l.block.params.set_index))
  const pending = flow.branches.some(br => br.blocks.some(b => b.type === 'limit' && !!b.params.set_id
    && (checked[String(b.params.set_id)]?.size ?? 0) < Number(b.params.set_count)))
  out.verdicts = fileVerdicts(out.limits, res.files, pending)
  return out
}

/** The x unit of a chart for the "worst point" column. */
export const xUnit = (xLabel: string): string => (/hz/i.test(xLabel) ? 'Hz' : /rpm/i.test(xLabel) ? 'rpm' : /time|\(s\)/i.test(xLabel) ? 's' : '')

/** The limit results as Batch columns: pass (1 / 0), margin and the worst point, per limit block. `name(limit)` names it. */
export const VERDICT_COLUMN = 'flow:verdict:pass'

export function limitColumns(res: FlowResult, b: FlowBatch, name: (l: LimitResult) => string, labels: { pass: string; margin: string; worst: string; verdict: string })
  : { columns: (FlowColumn & { pass?: boolean })[]; values: Record<string, Record<string, number | null>> } {
  const columns: (FlowColumn & { pass?: boolean })[] = []
  const values: Record<string, Record<string, number | null>> = {}
  const charts = flowCharts(res)
  if (b.limits.length) {
    // the verdict of each file over every limit comes first (#200)
    columns.push({ key: VERDICT_COLUMN, jobId: 'verdict', scalarKey: 'pass', label: labels.verdict, unit: '', pass: true })
    for (const [id, v] of Object.entries(b.verdicts)) (values[id] ??= {})[VERDICT_COLUMN] = v.pass == null ? null : v.pass ? 1 : 0
  }
  for (const l of b.limits) {
    if (l.problem) continue
    const chart = charts.find(c => c.id === l.chartId)
    const base = name(l)
    const key = (k: string) => `flow:${l.block.id}:${k}`
    const unit = l.value ? l.value.unit : (chart?.unit ?? '')
    columns.push({ key: key('pass'), jobId: l.block.id, scalarKey: 'pass', label: `${base} · ${labels.pass}`, unit: '', pass: true },
      { key: key('margin'), jobId: l.block.id, scalarKey: 'margin', label: `${base} · ${labels.margin}`, unit: /^dB/.test(unit) ? 'dB' : unit })
    if (!l.value) columns.push({ key: key('worst'), jobId: l.block.id, scalarKey: 'worst', label: `${base} · ${labels.worst}`, unit: xUnit(chart?.x_label ?? '') })
    for (const f of l.files) {
      const v = (values[f.audio_id] ??= {})
      v[key('pass')] = f.pass == null ? null : f.pass ? 1 : 0
      v[key('margin')] = f.margin
      if (!l.value) v[key('worst')] = f.x_worst
    }
  }
  return { columns, values }
}

/** The single values an analysis gives, as the server names them (for a value limit, #200). */
export function valueOptions(analysis: FlowBlock | null): string[] {
  if (!analysis) return []
  switch (analysis.type) {
    case 'spectrum': return ['peak_db', 'peak_hz']
    case 'octave': return ['total_db']
    case 'envelope': return ['mod_depth', 'mod_peak_hz']
    case 'orders': return [...String(analysis.params.cuts ?? '').split(/[,;]/).map(s => Number(s.trim())).filter(sOk).flatMap(o => [`order_${o}_max`, `order_${o}_rpm`]), 'rpm_min', 'rpm_max']
    case 'metric': return ['global', 'n5', 'max', ...(analysis.params.x_rpm ? ['rpm_of_max'] : [])]
  }
  return []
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
