import { BATCH_METRICS } from '../config'
import { FILE_COLORS, FILE_DASH, letterOf } from '../../../utils/compare'
import { serverLabel } from '../../../i18n/serverLabels'
import { blockDef, flowCharts, flowColumns, parseBound, parseMaskPoints, type FlowBlock, type FlowChart, type FlowColumn, type FlowResult } from '../../../utils/batchFlow'
import { blockModified } from '../../../utils/targetSets'
import { limitColumns, SET_PENDING, VERDICT_COLUMN, xUnit, type BatchFlag, type FlowBatch, type LimitResult, type StatSet } from '../../../utils/flowBatch'

type T = (key: string, vars?: Record<string, string | number>) => string

export const metricName = (key: string): string => BATCH_METRICS.find(m => m.key === key)?.label ?? key

/** The name of a block as the user reads it: "Filter", or the metric for a metric block. */
export function blockName(t: T, b: FlowBlock): string {
  if (b.type === 'metric') return metricName(String(b.params.key))
  return t('flow.block.' + b.type)
}

const opt = (t: T, v: unknown) => t('flow.o.' + String(v))

/** One line with the settings that matter, for the block's card. */
export function blockSummary(t: T, b: FlowBlock): string {
  const p = b.params
  switch (b.type) {
    case 'trim': return `${t('flow.f.start_s')} ${p.start_s} s · ${t('flow.f.end_cut_s')} ${p.end_cut_s} s`
    case 'gain': return `${Number(p.db) > 0 ? '+' : ''}${p.db} dB`
    case 'weighting': return p.curve === 'Z' ? 'Z (—)' : `${p.curve} · IEC 61672-1`
    case 'filter': return `${opt(t, p.kind)} · ${p.kind === 'bandpass' || p.kind === 'bandstop' ? `${p.f1}–${p.f2}` : p.f1} Hz · ${t('flow.f.order')} ${p.order} · ${t('flow.zeroPhase')}`
    case 'window': return p.kind === 'tukey' ? `${opt(t, 'tukey')} · ${p.fade_ms} ms` : opt(t, p.kind)
    case 'orders': return `${t('flow.f.cuts')}: ${p.cuts} · ${opt(t, p.rpm_source)}`
    case 'vk': return `${opt(t, p.mode)} ${p.orders} · ${p.bandwidth} Hz`
    case 'spectrum': return `Δf ${p.df} Hz · ${opt(t, p.window)}`
    case 'octave': return `${t('flow.f.weighting')} ${p.weighting} · IEC 61260-1`
    case 'envelope': return `${t('flow.f.mod_max_hz')} ${p.mod_max_hz} Hz`
    case 'metric': return p.x_rpm ? `${t('flow.block.metric')} · × RPM` : t('flow.block.metric')
    case 'stats': return `${opt(t, p.mean)} · ${opt(t, p.band)}${p.by_group ? ` · ${t('flow.f.by_group')}` : ''}`
    case 'limit': {
      if (p.limit_mode === 'mask') return `${opt(t, 'mask')} · ${t('flow.mask.points', { n: parseMaskPoints(String(p.mask ?? '')).length })}`
      if (p.limit_mode === 'value') return valueRule(t, p)
      const ref = p.limit_mode === 'mean' ? refText(t, p) : opt(t, p.limit_mode)
      return `${ref}${p.limit_mode === 'golden' && p.golden ? ` "${p.golden}"` : ''} ${tolText(t, p)}`
    }
  }
  return ''
}

/** The reference of a "mean" limit in words (#212): "Mediana do lote", "Média aritmética de "ok"". */
export function refText(t: T, p: FlowBlock['params']): string {
  const stat = ['median', 'arith', 'energy'].includes(String(p.ref_stat)) ? String(p.ref_stat) : 'median'
  const g = String(p.ref_group ?? '').trim()
  return g ? t('flow.lim.ref.' + stat + 'Of', { g }) : t('flow.lim.ref.' + stat)
}

/** The tolerance of a mean or golden limit: "+3 / −3", "+3 (só acima)", "± 3σ (mín. 0,5)" (#201). */
export function tolText(t: T, p: FlowBlock['params']): string {
  if (p.limit_mode === 'mean' && p.tol_kind === 'sigma')
    return `${p.two_sided ? '±' : '+'} ${p.k_sigma}σ (${t('flow.lim.tolMin', { v: Number(p.tol_min) || 0 })})${p.two_sided ? '' : ` (${t('flow.lim.upOnly')})`}`
  return p.two_sided ? `+${p.tol_up} / −${p.tol_down}` : `+${p.tol_up} (${t('flow.lim.upOnly')})`
}

const offset = (v: number) => (v >= 0 ? `+ ${v}` : `− ${-v}`)
/** A value limit as a rule: "LAeq ≤ 80", "60 ≤ N5 ≤ 80" (#200); relative to the batch or the golden (#201): "N5 ≤ mediana + 2". */
export function valueRule(t: T, p: FlowBlock['params'], label = ''): string {
  const name = String(p.on_value ?? '') ? scalarText(t, String(p.on_value), label) : t('flow.cv.choose')
  const up0 = parseBound(p.v_up), lo0 = parseBound(p.v_lo)
  const rel = p.v_ref === 'median' || p.v_ref === 'golden' ? t('flow.lim.vref.' + p.v_ref) : ''
  const up = up0 == null ? null : rel ? `${rel} ${offset(up0)}` : String(up0)
  const lo = lo0 == null ? null : rel ? `${rel} ${offset(lo0)}` : String(lo0)
  if (up != null && lo != null) return `${lo} ≤ ${name} ≤ ${up}`
  if (up != null) return `${name} ≤ ${up}`
  if (lo != null) return `${name} ≥ ${lo}`
  return name
}

/** Heavy blocks: the metrics the server measures in tens of seconds per minute of audio, and the order map. */
export const isHeavy = (b: FlowBlock): boolean =>
  b.type === 'vk' || (b.type === 'metric' && ['loudness_ecma', 'roughness_ecma', 'tonality_ecma', 'fluctuation_ecma', 'loudness_zwk', 'tonality_aures'].includes(String(b.params.key)))

export const GROUP_COLOR: Record<string, string> = {
  condition: 'bg-muted', dsp: 'bg-orange', orders: 'bg-amber', analysis: 'bg-teal', metric: 'bg-teal', batch: 'bg-purple-400',
}
export const groupOf = (b: FlowBlock) => blockDef(b.type)?.group ?? 'analysis'

const TEXT: Record<string, string> = {
  'Spectrum': 'flow.c.spectrum', 'Level': 'flow.c.level', 'Frequency (Hz)': 'flow.c.freq', '1/3 octave': 'flow.c.octave', 'Band level': 'flow.c.band',
  'Envelope spectrum': 'flow.c.envSpec', 'Modulation depth': 'flow.c.modDepth', 'Modulation frequency (Hz)': 'flow.c.modFreq', 'RPM': 'RPM', 'Order level': 'flow.c.orderLevel',
  'Overall': 'flow.c.overall', 'Order': 'flow.c.orderAxis', 'Overall level': 'flow.c.overallLevel', 'Time (s)': 'flow.c.time',
}

/** The name of a curve key of the server (the curve a limit checks). */
export function curveName(t: T, key: string): string {
  if (!key) return t('flow.cv.first')
  const m = /^order_(.+)$/.exec(key)
  if (m) return t('flow.c.order', { o: m[1] })
  const k: Record<string, string> = { spectrum: 'flow.c.spectrum', octave: 'flow.c.octave', envelope_spectrum: 'flow.c.envSpec', overall: 'flow.c.overall',
    time: 'flow.cv.time', specific: 'flow.cv.specific', rpm: 'flow.cv.rpm' }
  return k[key] ? t(k[key]) : key
}

/** A label the server sent (always English) in the language of the page. */
export function serverText(t: T, text: string): string {
  if (!text) return text
  const k = TEXT[text]
  if (k) return k === 'RPM' ? 'RPM' : t(k)
  const m = /^Order (.+)$/.exec(text)
  if (m) return t('flow.c.order', { o: m[1] })
  return serverLabel(text, t) ?? text
}

/** A job's name in charts, columns, Excel and the report: the branch name the user gave, then the analysis (#181). */
export const jobLabel = (branch: string | undefined, analysis: string) => (branch?.trim() ? `${branch.trim()} · ${analysis}` : analysis)

/** The name of a single value (scalars of /api/flow/run). The statistics of a metric carry its own symbol from the server
 *  (N5, LAF5, Kmax...; #181); results saved before that say "N5" and "Max". */
export function scalarText(t: T, key: string, label: string): string {
  if (key === 'n5' && label) return label
  if (key === 'max') return label && label !== 'Max' ? label : t('flow.s.max')
  if (key === 'global') return label === 'Stationary N' ? t('flow.s.stationaryN') : label && label !== 'Global' ? label : t('flow.s.global')
  const m = /^order_(.+)_(max|rpm)$/.exec(key)
  if (m) return t(m[2] === 'max' ? 'flow.s.orderMax' : 'flow.s.orderRpm', { o: m[1] })
  const k = 'flow.s.' + key
  const v = t(k)
  return v === k ? label : v
}

/** The title of a result chart: the job's name, its branch when two jobs share a name, and the curve when the job has several. */
export function chartTitle(t: T, res: FlowResult, c: FlowChart): string {
  const job = res.jobs.find(j => j.id === c.jobId)
  const multi = res.jobs.filter(j => j.label === job?.label).length > 1
  const branch = multi && job ? ` (${t('flow.branch', { n: job.branchIndex + 1 })})` : ''
  const single = flowCharts(res).filter(x => x.jobId === c.jobId).length <= 1
  return `${job?.label ?? ''}${branch}${single ? '' : ` · ${serverText(t, c.title)}`}`
}

const PLOTLY_DASH: Record<string, string> = { solid: 'solid', dash: 'dash' }
/** Colour, dash and letter of the i-th file of the run; past 8 files the colours repeat dotted. */
export function fileStyle(i: number) {
  const slot = i % FILE_COLORS.length
  return { color: FILE_COLORS[slot], dash: i >= FILE_COLORS.length ? 'dot' : PLOTLY_DASH[FILE_DASH[slot]], letter: letterOf(i) }
}

/** The name of a limit block in columns and legends: its analysis, the curve when one is chosen, and a number when an analysis has several. */
export function limitName(t: T, res: FlowResult, l: LimitResult, all: LimitResult[]): string {
  const job = res.jobs.find(j => j.id === l.jobId)
  const same = all.filter(x => x.jobId === l.jobId)
  const nth = same.length > 1 ? ` ${same.indexOf(l) + 1}` : ''
  const what = l.value ? scalarText(t, l.value.key, l.value.label) : l.curveKey ? curveName(t, l.curveKey) : ''
  return `${job?.label ?? ''} · ${t('flow.block.limit')}${nth}${what ? ` (${what})` : ''}`
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Number(v.toPrecision(4)).toString())

/** The whole definition of a limit for the report and Excel (#207): the rule, its range, the reference and the fail-safe options. */
export function limitDefinition(t: T, res: FlowResult, l: LimitResult): string {
  const p = l.block.params
  const charts = flowCharts(res)
  const chart = charts.find(c => c.id === l.chartId)
  const xu = xUnit(chart?.x_label ?? '')
  const parts: string[] = []
  if (p.limit_mode === 'value') parts.push(valueRule(t, p, l.value?.label) + (l.value?.unit ? ` ${l.value.unit}` : ''))
  else if (p.limit_mode === 'mask') {
    const pts = parseMaskPoints(String(p.mask ?? ''))
    parts.push(`${t('flow.o.mask')}: ${pts.map(q => `${fmt(q.x)}${xu ? ' ' + xu : ''} → ${q.up ?? '—'}${q.lo != null ? ` / ${q.lo}` : ''}`).join('; ')}${chart?.unit ? ` (${chart.unit})` : ''}`)
  } else {
    const ref = p.limit_mode === 'golden' ? t('flow.lim.golden', { file: res.files.find(f => f.audio_id === l.ref)?.name ?? String(p.golden ?? '') })
      : refText(t, p)
    parts.push(`${ref} ${tolText(t, p)}`)
    if (p.limit_mode === 'mean') parts.push(refNote(t, l))
  }
  if (p.limit_mode === 'value' && l.value?.rel) {
    if (l.value.rel === 'golden') parts.push(t('flow.lim.golden', { file: res.files.find(f => f.audio_id === l.ref)?.name ?? String(p.golden ?? '') }))
    else parts.push(refNote(t, l))
    if (l.value.base != null) parts.push(t('flow.lim.vbase', { v: fmt(l.value.base), unit: l.value.unit }))
  }
  if (p.limit_mode !== 'value') parts.push(t('flow.lim.coverNote', { n: Number(p.min_cover ?? 95) }))
  if (p.limit_mode !== 'value' && (Number(p.x_min) > 0 || Number(p.x_max) > 0))
    parts.push(`${t('flow.lim.range')}: ${Number(p.x_min) > 0 ? fmt(Number(p.x_min)) : '…'} – ${Number(p.x_max) > 0 ? fmt(Number(p.x_max)) : '…'} ${xu}`.trim())
  if (l.scope?.length) parts.push(t('flow.lim.scope', { g: l.scope.join(', ') }))
  if (p.limit_mode !== 'value' && Number(p.smooth_pts) > 1) parts.push(t('flow.lim.smoothNote', { n: Number(p.smooth_pts) }))
  if (p.limit_mode !== 'value' && Number(p.fail_points) > 1) parts.push(t('flow.lim.runNote', { n: Number(p.fail_points) }))
  if ((p.limit_mode === 'mask' || p.limit_mode === 'value') && p.need_cal !== false) parts.push(t('flow.lim.needCalNote'))
  if (p.limit_mode === 'mask' && p.outside_fail) parts.push(t('flow.f.outside_fail'))
  parts.push(t(p.on_warning === 'fail' ? 'flow.lim.warnFail' : 'flow.lim.warnNone'))
  if (p.set_id) {
    // #402: the target set the block came from, its saved date and whether it was changed since
    const date = p.set_saved ? ` (${t('tg.savedOn', { date: new Date(String(p.set_saved)).toLocaleDateString() })})` : ''
    parts.push(`${t('tg.fromSet', { name: String(p.set_name) })}${date}${blockModified(l.block) ? ` — ${t('tg.modified')}` : ''}${p.unit ? ` · ${p.unit}` : ''}`)
  }
  return parts.join(' · ')
}

/** How the reference of a "mean" limit was made (#199, #212): leave one out, the outlier rule, the files left out for a warning. */
export function refNote(t: T, l: LimitResult): string {
  const p = l.block.params
  const parts = [t('flow.lim.looNote', { n: l.refN ?? 0 })]
  if (p.ref_reject !== false && p.limit_mode === 'mean') parts.push(t('flow.lim.rejectNote'))
  if (l.minRef) parts.push(t('flow.lim.minRefNote', { n: l.minRef }))
  if (l.refWarned?.length) parts.push(t('flow.lim.refWarned', { n: l.refWarned.length }))
  return parts.join(' ')
}

/** Why a file got its verdict: the limits it failed, or those that could not decide (#200). */
export function verdictWhy(t: T, res: FlowResult, batch: FlowBatch, audioId: string): string {
  const v = batch.verdicts[audioId]
  if (!v) return ''
  const name = (id: string) => { if (id === SET_PENDING) return t('flow.verdictSetPending'); const l = batch.limits.find(x => x.block.id === id); return l ? limitName(t, res, l, batch.limits) : id }
  if (v.failed.length) return t('flow.verdictFailed', { limits: v.failed.map(name).join('; ') })
  if (v.open.length) {
    // #216: say which warning left the file open, not only "a configuration warning"
    const warned = v.open.some(id => batch.limits.find(x => x.block.id === id)?.files.find(f => f.audio_id === audioId)?.reason === 'warn')
    const w = warned ? fileWarnings(t, res, batch, audioId) : []
    return t('flow.verdictOpen', { limits: v.open.map(name).join('; ') }) + (w.length ? ` (${w.join('; ')})` : '')
  }
  return ''
}

const num1 = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Number(v.toPrecision(3)).toString())
/** A batch plausibility flag in words (#221). */
export function flagText(t: T, f: BatchFlag): string {
  if (f.kind === 'dead') return t('flow.flag.dead', { v: num1(f.value), m: num1(f.median) })
  return t('flow.flag.' + f.kind, { v: num1(f.value), m: num1(f.median) })
}

/** Every warning of a file: the server's (configuration, clipping, RPM) and the batch's (#221), with the analysis when the run has several. */
export function fileWarnings(t: T, res: FlowResult, batch: FlowBatch | undefined, audioId: string): string[] {
  const out: string[] = []
  const many = res.jobs.length > 1
  const add = (line: string) => { if (!out.includes(line)) out.push(line) }
  // #227: a warning about the recording (clipping, the tachometer, a dead channel...) is said once, not once per analysis
  for (const j of res.jobs) {
    const c = res.cells[j.id]?.[audioId]
    const rec = new Set(c?.ok ? c.answer.recording_warnings ?? [] : [])
    for (const w of c?.ok ? c.answer.warnings ?? [] : []) add(many && !rec.has(w) ? `${j.label}: ${w}` : w)
    for (const f of batch?.flags[j.id]?.[audioId] ?? []) add(flagText(t, f))
  }
  return out
}

/** The notes of a file (#222: information that does not block a verdict). */
export function fileNotes(res: FlowResult, audioId: string): string[] {
  const out: string[] = []
  for (const j of res.jobs) {
    const c = res.cells[j.id]?.[audioId]
    for (const n of c?.ok ? c.answer.notes ?? [] : []) { const line = res.jobs.length > 1 ? `${j.label}: ${n}` : n; if (!out.includes(line)) out.push(line) }
  }
  return out
}

/** The cells of a file computed on a shorter stretch than its section (#206): "Loudness: 0–23 s; …", or ''. */
export function fittedText(res: FlowResult, audioId: string): string {
  const out: string[] = []
  for (const j of res.jobs) {
    const c = res.cells[j.id]?.[audioId]
    if (c?.ok && c.answer.fitted) out.push(`${j.label}: ${fmt(c.answer.fitted[0])}–${fmt(c.answer.fitted[1])} s`)
  }
  return out.join('; ')
}

/** The label of a statistics set: the batch mean, or the mean of a group. */
export const setName = (t: T, s: StatSet): string => (s.median ? (s.group ? t('flow.st.medianOf', { g: s.group }) : t('flow.st.medianAll'))
  : s.group ? t('flow.st.meanOf', { g: s.group }) : t('flow.st.meanAll'))

/** The single values of a run and its limits (pass, margin, worst point) as one list of columns with their values per file. */
export function tableColumns(t: T, res: FlowResult, batch: FlowBatch) {
  const base = flowColumns(res, (k, l) => scalarText(t, k, l))
  const lim = limitColumns(res, batch, l => limitName(t, res, l, batch.limits), { pass: t('flow.lim.pass'), margin: t('flow.lim.margin'), worst: t('flow.lim.worst'), verdict: t('flow.verdict') })
  const values: Record<string, Record<string, number | null>> = {}
  for (const f of res.files) values[f.audio_id] = { ...(base.values[f.audio_id] ?? {}), ...(lim.values[f.audio_id] ?? {}) }
  // the verdict first (#200), then the values, then each limit's pass, margin and worst point
  const verdict = lim.columns.filter(c => c.key === VERDICT_COLUMN)
  return { columns: [...verdict, ...base.columns, ...lim.columns.filter(c => c.key !== VERDICT_COLUMN)] as (FlowColumn & { pass?: boolean })[], values }
}

/** A pass column's cell: ✓ / ✗ / —. */
export const passText = (t: T, v: number | null | undefined): string => (v == null ? '—' : v ? `✓ ${t('flow.lim.ok')}` : `✗ ${t('flow.lim.fail')}`)
