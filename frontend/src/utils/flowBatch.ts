// Batch blocks of the processing flow (#188, #189): statistics of the batch on each curve (mean, ± standard deviation, min/max
// envelope, per group) and limits with pass/fail (a mask read from CSV, or a tolerance around the batch mean or a golden unit).
// Computed in the browser from the answers of /api/flow/run, so changing a batch block or the groups needs no new run.
// Pure: dev-tests/test_batch_flow.js runs it under Node.
import {
  batchTarget, flowCharts, isBatchBlock, parseBound, parseMaskPoints, sameScale, seriesData, warnedFiles,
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

export function medianOf(v: number[]): number | null {
  if (!v.length) return null
  const s = [...v].sort((a, b) => a - b), h = s.length >> 1
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2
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
  energy: boolean; unit: string; calibrated: boolean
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
  const energy = energyFor(mean, scale.unit)
  const out: StatSet = { group, files: used.map(s => s.audio_id), excluded: pool.filter(s => !sameScale(s, scale)).map(s => s.audio_id),
    x: xs, mean: [], std: [], min: [], max: [], n: [], energy, unit: scale.unit, calibrated: scale.calibrated,
    warned: asked.filter(s => warned.has(s.audio_id)).map(s => s.audio_id) }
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
export type LimitReason = 'scale' | 'none' | 'ref' | 'warn' | 'uncal' | 'nofile' | 'outside' | 'golden'
/** `margin` and `x_worst` are given only when the comparison decided (#215): a file not evaluated has none in the table, the sheet
 *  or the report (`raw_margin` keeps what the comparison gave, for the tip). The golden unit is the reference, not a checked file. */
export interface LimitFile { audio_id: string; pass: boolean | null; margin: number | null; x_worst: number | null; n: number; reason?: LimitReason
  raw_margin?: number | null
  uncovered?: number                       // points of the curve (inside x min/max) outside the mask's x range: not checked
  value?: number | null }                  // a value limit: the file's value
export type LimitProblem = 'noChart' | 'noMask' | 'noGolden' | 'noRef' | 'ambiguousGolden' | 'noValue' | 'goldenWarn'
export interface LimitResult {
  block: FlowBlock; jobId: string; chartId: string | null; curveKey: string
  line: { x: number[]; up: (number | null)[]; lo: (number | null)[] } | null
  files: LimitFile[]
  ref: string | null                       // golden: its audio id; mean: the group ('' = every file)
  refN?: number                            // mean: files in the reference (each file is compared with the mean of the others, #199)
  refStat?: RefStat                        // mean: the statistic of the reference (#212)
  refWarned?: string[]                     // mean: files left out of the reference because their analysis warned (#212)
  matches?: string[]                       // golden: the names that matched when more than one did
  value?: { key: string; label: string; unit: string; up: number | null; lo: number | null }   // a value limit (#200)
  problem?: LimitProblem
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
  if (f.reason === 'scale' || f.reason === 'nofile') return f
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
function refCurveOf(r: NonNullable<ReturnType<typeof refColumns>>, stat: RefStat | string, reject: boolean, leave?: string): (number | null)[] {
  const cols = [...r.cols.entries()].filter(([id]) => id !== leave).map(([, c]) => c)
  return r.xs.map((_, i) => r4(refValue(cols.map(c => c[i]).filter((v): v is number => v != null), stat, reject, r.scale.unit)))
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
  const band = (refX: number[], refY: (number | null)[]) => {
    const ups = refY.map(v => (v == null ? null : r4(v + up)))
    const los = refY.map(v => (v == null || !p.two_sided ? null : r4(v - dn)))
    return { x: refX, up: ups, lo: los }
  }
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
    const g = findGolden(files.filter(f => chart.series.some(s => s.audio_id === f.audio_id)), String(p.golden ?? ''))
    if (g.matches.length) return { ...res, problem: 'ambiguousGolden', matches: g.matches }
    const s = g.id ? chart.series.find(x => x.audio_id === g.id) : undefined
    if (!s) return { ...res, problem: 'noGolden' }
    // a golden unit whose own analysis warned is no reference: nothing is decided against it (#212)
    if (warned.has(s.audio_id)) return { ...res, ref: s.audio_id, problem: 'goldenWarn' }
    const d = seriesData(s)
    const refX = d.x.filter((x): x is number => x != null)
    res.line = band(refX, onAxis(s, refX, log))
    scale = s; res.ref = s.audio_id
    lineFor = () => res.line
  } else {
    const grp = String(p.ref_group ?? '').trim()
    const inGroup = grp ? chart.series.filter(s => (groups[s.audio_id] ?? '').toLowerCase() === grp.toLowerCase()) : chart.series
    // #212: a file whose analysis warned (wrong pulses, implausible RPM...) is no reference for the others
    const ids = inGroup.filter(s => !warned.has(s.audio_id)).map(s => s.audio_id)
    const stat = (['median', 'arith', 'energy'].includes(String(p.ref_stat)) ? String(p.ref_stat) : 'median') as RefStat
    const reject = p.ref_reject !== false
    const rc = ids.length ? refColumns(chart, ids) : null
    if (!rc) return { ...res, problem: 'noRef' }
    res.line = band(rc.xs, refCurveOf(rc, stat, reject)); scale = rc.scale; res.ref = grp; res.refN = rc.cols.size; res.refStat = stat
    res.refWarned = inGroup.filter(s => warned.has(s.audio_id)).map(s => s.audio_id)
    // leave one out (#199): a file of the reference is compared with the reference of the others, so it does not pull its own limit
    lineFor = s => {
      if (!rc.cols.has(s.audio_id)) return res.line
      return rc.cols.size > 1 ? band(rc.xs, refCurveOf(rc, stat, reject, s.audio_id)) : null
    }
  }
  for (const s of chart.series) {
    let f: LimitFile
    if (scale && !sameScale(s, scale)) f = { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'scale' }
    else {
      const line = lineFor(s)
      if (!line) f = { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'ref' }
      else {
        let margin = Infinity, worst: number | null = null, n = 0, uncovered = 0
        const d = seriesData(s)
        d.x.forEach((x, i) => {
          const y = d.y[i]
          if (x == null || y == null || x < xMin || x > xMax) return
          if (maskRange && (x < maskRange[0] || x > maskRange[1])) { uncovered += 1; return }
          const u = interpAt(line.x, line.up, x, log), l = interpAt(line.x, line.lo, x, log)
          if (u == null && l == null) return
          n += 1
          const m = Math.min(u == null ? Infinity : u - y, l == null ? Infinity : y - l)
          if (m < margin) { margin = m; worst = x }
        })
        f = n ? { audio_id: s.audio_id, pass: margin >= 0, margin: r4(margin), x_worst: worst, n } : { audio_id: s.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'none' }
        if (maskRange) {
          f.uncovered = uncovered
          if (uncovered > 0 && p.outside_fail && f.pass !== false) f = { ...f, pass: false, reason: 'outside' }
        }
      }
    }
    let done = settle(f, p, s, warned, p.limit_mode === 'mask')
    // #215: the golden unit is the reference, compared with itself it would always pass: not counted
    if (p.limit_mode === 'golden' && s.audio_id === res.ref && done.reason !== 'scale') done = { ...done, pass: null, margin: null, x_worst: null, raw_margin: null, reason: 'golden' }
    res.files.push(done)
  }
  return res
}

/** A limit on a single value of the analysis (#200: LAeq ≤ x, N5 ≤ y, the maximum of order 2 ≤ z): v_up and/or v_lo. */
export function evalValueLimit(block: FlowBlock, res: FlowResult, jobId: string, warned: Set<string> = new Set()): LimitResult {
  const p = block.params
  const key = String(p.on_value ?? '')
  const upB = parseBound(p.v_up), loB = parseBound(p.v_lo)
  const out: LimitResult = { block, jobId, chartId: null, curveKey: '', line: null, files: [], ref: null }
  if (!key || (upB == null && loB == null)) return { ...out, problem: 'noValue' }
  let label = '', unit = ''
  for (const f of res.files) {
    const c = res.cells[jobId]?.[f.audio_id]
    if (!c?.ok) { out.files.push({ audio_id: f.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'nofile' }); continue }
    const sc = c.answer.scalars.find(s => s.key === key)
    if (sc) { label ||= sc.label; unit ||= sc.unit }
    const v = sc?.value
    if (v == null || !Number.isFinite(v)) { out.files.push({ audio_id: f.audio_id, pass: null, margin: null, x_worst: null, n: 0, reason: 'none', value: null }); continue }
    const margin = r4(Math.min(upB == null ? Infinity : upB - v, loB == null ? Infinity : v - loB))
    out.files.push(settle({ audio_id: f.audio_id, pass: margin! >= 0, margin, x_worst: null, n: 1, value: v }, p,
      { calibrated: c.answer.calibrated, unit: sc?.unit ?? '' }, warned, true))
  }
  out.value = { key, label, unit, up: upB, lo: loB }
  return out
}

// ── One verdict per file (#200) ──────────────────────────────────────────────

/** The verdict of a file over every limit of the flow: failed when one limit failed (`failed` lists them), passed only when every
 *  limit was checked and passed; otherwise not evaluated (`open` lists the limits that could not decide). */
export interface FileVerdict { audio_id: string; pass: boolean | null; failed: string[]; open: string[] }
export function fileVerdicts(limits: LimitResult[], files: { audio_id: string }[]): Record<string, FileVerdict> {
  const out: Record<string, FileVerdict> = {}
  if (!limits.length) return out
  for (const f of files) {
    const v: FileVerdict = { audio_id: f.audio_id, pass: null, failed: [], open: [] }
    for (const l of limits) {
      const lf = l.problem ? undefined : l.files.find(x => x.audio_id === f.audio_id)
      if (lf?.pass === false) v.failed.push(l.block.id)
      else if (lf?.pass !== true) v.open.push(l.block.id)
    }
    v.pass = v.failed.length ? false : v.open.length ? null : true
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
}

/** The batch blocks of `flow` (the editor's flow: they need no new run) applied to a result. */
export function flowBatch(res: FlowResult, flow: BatchFlow, edits: Record<string, string> = {}): FlowBatch {
  const groups = fileGroups(res.files, flow.groups, edits)
  const charts = flowCharts(res)
  const out: FlowBatch = { groups, groupNames: groupList(groups, flow.groups), stats: {}, limits: [], verdicts: {} }
  for (const { block, jobId } of batchBlocks(flow, res)) {
    if (block.type === 'stats') {
      const warned = warnedFiles(res, jobId)
      for (const c of charts.filter(x => x.jobId === jobId)) if (!out.stats[c.id]) out.stats[c.id] = { block, sets: chartStats(c, block, groups, flow.groups, warned) }
    } else if (block.type === 'limit') {
      const warned = warnedFiles(res, jobId)
      out.limits.push(block.params.limit_mode === 'value' ? evalValueLimit(block, res, jobId, warned)
        : evalLimit(block, limitChart(charts, jobId, String(block.params.on_curve ?? '')), jobId, groups, res.files, warned))
    }
  }
  out.verdicts = fileVerdicts(out.limits, res.files)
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
