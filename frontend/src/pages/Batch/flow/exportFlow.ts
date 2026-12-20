import { fieldShown, fileCalibrated, flowCharts, flowColumns, seriesData, type FlowBlock, type FlowChart, type FlowResult } from '../../../utils/batchFlow'
import type { FlowBatch } from '../../../utils/flowBatch'
import type { ExportMeta } from '../../../api/provenance'
import { blockName, fileNotes, fileWarnings, fittedText, limitDefinition, limitName, passText, setName, tableColumns, verdictWhy } from './labels'

const cell = (v: unknown) => (v == null ? '' : String(v))
const quote = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

type Data = { x: (number | null)[]; y: (number | null)[] }
const sameAxis = (all: Data[]) => all.every(d => d.x.length === all[0].x.length && d.x.every((x, i) => x === all[0].x[i]))

/** The curves of one chart as CSV (semicolon), x then one column per file; files with another x axis get their own pair of columns.
 *  The curves at full resolution (#204); headers in the page's language, after the provenance lines `head` and the chain (#207). */
export function flowChartCsv(chart: FlowChart, res: FlowResult, title: string, opts: { t?: T; labelOf?: (s: string) => string; head?: string[] } = {}): string {
  const t = opts.t ?? ((k: string) => k)
  const L = opts.labelOf ?? (s => s)
  const xName = L(chart.x_label)
  const lines: string[] = [...(opts.head ?? []), `# ${title}`, `# ${xName}; ${L(chart.y_label)}${chart.unit ? ` (${chart.unit})` : ''}`,
    `# ${opts.t ? `${t('flow.x.chain')}: ` : ''}${res.jobs.find(j => j.id === chart.jobId)?.steps.join(' → ') || '—'}`]
  if (opts.t) lines.push(`# ${t('flow.x.calibrated')}: ${chart.series.map(s => `${s.name} ${t(s.calibrated ? 'flow.x.yes' : 'flow.x.no')}`).join(', ')}`)
  const data = chart.series.map(seriesData)
  const head = (s: FlowChart['series'][number]) => `${s.name}${s.unit ? ` (${s.unit})` : ''}`
  if (sameAxis(data)) {
    lines.push([xName, ...chart.series.map(head)].map(quote).join(';'))
    data[0].x.forEach((x, i) => lines.push([cell(x), ...data.map(d => cell(d.y[i]))].join(';')))
  } else {
    lines.push(chart.series.flatMap(s => [`${xName} · ${s.name}`, head(s)]).map(quote).join(';'))
    const n = Math.max(...data.map(d => d.x.length))
    for (let i = 0; i < n; i++) lines.push(data.flatMap(d => [cell(d.x[i]), cell(d.y[i])]).join(';'))
  }
  return lines.join('\n') + '\n'
}

// ---- Excel (#177): one sheet of single values, one sheet per chart (x, then one column per file), the Metadata sheet ----

type T = (key: string, vars?: Record<string, string | number>) => string
export interface FlowSheet { sheet_name: string; columns: Record<string, (number | string | null)[]>; notes?: string[] }

/** A long name cut to n characters keeping its end ("… · Statistics", the curve), so two sheets of one analysis stay apart (#207). */
function shorten(s: string, n: number): string {
  if (s.length <= n) return s
  const k = s.lastIndexOf(' · ')
  const tail = k > 0 ? s.slice(k) : ''
  if (tail && tail.length <= n - 6) return s.slice(0, n - tail.length - 1).trimEnd() + '…' + tail
  return s.slice(0, n - 1).trimEnd() + '…'
}

/** A sheet name Excel accepts: no []:*?/\, at most 31 characters, unique in the workbook. */
export function sheetName(raw: string, used: Set<string>): string {
  const base = shorten(raw.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim(), 31) || 'Sheet'
  let name = base, n = 2
  while (used.has(name.toLowerCase())) { const sfx = ` (${n++})`; name = base.slice(0, 31 - sfx.length) + sfx }
  used.add(name.toLowerCase())
  return name
}

/** Column names stay unique when two files share a name. */
function uniqueKey(raw: string, cols: Record<string, unknown>): string {
  const name = /[ \n]/.test(raw) ? raw : `${raw} `     // the server title-cases a name without a space ("rpm" → "Rpm"); a trailing space keeps it as written
  let k = name, n = 2
  while (k in cols) k = `${name} (${n++})`
  return k
}

/** The sheets of a flow result. `title(chart)` names a chart as the screen does; `scalarLabel` names a single value. With `batch`
 *  (#188, #189) the values sheet also has each file's group and the limits (pass, margin, worst point), and every chart with
 *  statistics gets a sheet of them (mean, σ, min, max and n per group). */
export function flowSheets(res: FlowResult, t: T, title: (c: FlowChart) => string, scalarLabel: (key: string, label: string) => string,
  labelOf: (s: string) => string = s => s, batch?: FlowBatch): FlowSheet[] {
  const used = new Set<string>()
  const sheets: FlowSheet[] = []
  const cols = batch ? tableColumns(t, res, batch) : flowColumns(res, scalarLabel)
  const hasGroups = !!batch && Object.values(batch.groups).some(Boolean)
  if (cols.columns.length || hasGroups) {
    const columns: FlowSheet['columns'] = { [t('flow.x.file')]: res.files.map(f => f.name),
      [t('flow.x.calibrated')]: res.files.map(f => t(fileCalibrated(res, f.audio_id) ? 'flow.x.yes' : 'flow.x.no')) }
    if (hasGroups) columns[t('flow.group')] = res.files.map(f => batch!.groups[f.audio_id] || null)
    for (const c of cols.columns) {
      const pass = 'pass' in c && !!c.pass
      columns[uniqueKey(`${c.label}${c.unit ? ` (${c.unit})` : ''}`, columns)] = res.files.map(f => {
        const v = cols.values[f.audio_id]?.[c.key] ?? null
        // #229: a file without a verdict says so (an empty cell reads as "not run")
        if (pass && v == null && c.key === 'flow:verdict:pass' && batch?.verdicts[f.audio_id]) return t('flow.x.notEvaluated')
        return pass ? (v == null ? null : passText(t, v)) : v
      })
      // the verdict says why (#200)
      if (batch && c.key === 'flow:verdict:pass') columns[uniqueKey(t('flow.verdictWhyCol'), columns)] = res.files.map(f => verdictWhy(t, res, batch, f.audio_id) || null)
    }
    const fitted = res.files.some(f => fittedText(res, f.audio_id))
    if (fitted) columns[uniqueKey(t('flow.fittedCol'), columns)] = res.files.map(f => fittedText(res, f.audio_id) || null)
    // #216: the warnings and notes of each file, so the workbook says why a file was not evaluated
    const warns = res.files.map(f => fileWarnings(t, res, batch, f.audio_id).join(' | '))
    if (warns.some(Boolean)) columns[uniqueKey(t('flow.x.warnings'), columns)] = warns.map(w => w || null)
    const notes = res.files.map(f => fileNotes(res, f.audio_id).join(' | '))
    if (notes.some(Boolean)) columns[uniqueKey(t('flow.x.notes'), columns)] = notes.map(w => w || null)
    sheets.push({ sheet_name: sheetName(t('flow.x.values'), used), columns, ...(fitted ? { notes: [t('flow.fittedNote')] } : {}) })
  }
  if (batch?.limits.length) {
    // every limit with its whole definition and its counts (#207)
    const ls = batch.limits
    sheets.push({ sheet_name: sheetName(t('flow.lim.title'), used), columns: {
      [t('flow.lim.col.name')]: ls.map(l => limitName(t, res, l, ls)),
      [t('flow.lim.col.def')]: ls.map(l => limitDefinition(t, res, l)),
      [t('flow.lim.col.pass')]: ls.map(l => (l.problem ? null : l.files.filter(f => f.pass === true).length)),
      [t('flow.lim.col.fail')]: ls.map(l => (l.problem ? null : l.files.filter(f => f.pass === false).length)),
      [t('flow.lim.col.none')]: ls.map(l => (l.problem ? null : l.files.filter(f => f.pass == null).length)),
      [t('flow.lim.col.problem')]: ls.map(l => (l.problem ? t('flow.lim.problem.' + l.problem) : null)),
    } })
  }
  for (const chart of flowCharts(res)) {
    if (!chart.series.length) continue
    const job = res.jobs.find(j => j.id === chart.jobId)
    const xName = labelOf(chart.x_label) || 'x'
    const unit = chart.unit ? ` (${chart.unit})` : ''
    // each file's column carries its own unit, and says when the file was not calibrated (#180)
    const anyCal = chart.series.some(s => s.calibrated)
    const head = (s: FlowChart['series'][number]) => `${s.name}${s.unit ? ` (${s.unit})` : ''}${anyCal && !s.calibrated ? ` [${t('flow.uncalShort')}]` : ''}`
    const columns: FlowSheet['columns'] = {}
    // the curves at the resolution the analysis gave (#204), not the reduced ones drawn on screen
    const data = chart.series.map(seriesData)
    if (sameAxis(data)) {
      columns[xName] = data[0].x
      chart.series.forEach((s, i) => { columns[uniqueKey(head(s), columns)] = data[i].y })
    } else {
      chart.series.forEach((s, i) => {
        columns[uniqueKey(`${xName} · ${s.name}`, columns)] = data[i].x
        columns[uniqueKey(head(s), columns)] = data[i].y
      })
    }
    const averaged = res.files.some(f => { const c = res.cells[chart.jobId]?.[f.audio_id]; return !!(c?.ok && c.answer.curves.some(cv => cv.key === chart.curveKey && cv.full?.averaged)) })
    sheets.push({ sheet_name: sheetName(title(chart), used), columns,
      notes: [title(chart), `${labelOf(chart.y_label)}${unit}`, `${t('flow.x.chain')}: ${job?.steps.join(' → ') || '—'}`, ...(averaged ? [t('flow.reducedAveraged')] : [])] })
    const sets = batch?.stats[chart.id]?.sets ?? []
    if (sets.length) {
      const sc: FlowSheet['columns'] = { [xName]: sets[0].x }
      for (const s of sets) {
        const name = setName(t, s)
        const on = (v: (number | null)[]) => sets[0].x.map(x => { const i = s.x.indexOf(x); return i < 0 ? null : v[i] })
        sc[uniqueKey(`${name}${unit}`, sc)] = on(s.mean)
        sc[uniqueKey(`${name} σ`, sc)] = on(s.std)
        if (s.p10) { sc[uniqueKey(`${name} P10`, sc)] = on(s.p10); sc[uniqueKey(`${name} P90`, sc)] = on(s.p90) }
        sc[uniqueKey(`${name} min`, sc)] = on(s.min)
        sc[uniqueKey(`${name} max`, sc)] = on(s.max)
        sc[uniqueKey(`${name} n`, sc)] = on(s.n)
      }
      sheets.push({ sheet_name: sheetName(`${title(chart)} · ${t('flow.st.sheet')}`, used), columns: sc,
        notes: [t(sets[0].median ? 'flow.st.noteMedian' : sets[0].energy ? 'flow.st.noteEnergy' : 'flow.st.noteArith'), ...sets.filter(s => s.excluded.length).map(s => t('flow.st.excludedN', { n: s.excluded.length })),
          ...sets.filter(s => s.warned?.length).map(s => t('flow.st.warnedN', { n: s.warned!.length }))] })
    }
  }
  sheets.push(flowParamsSheet(res, t, batch, used))
  return sheets
}

/** Every block of the flow with all its parameters (#216), so a workbook alone says how its numbers were made. Processing and
 *  analysis blocks as they ran; batch blocks (statistics, limits) as they were applied to this result. */
export function flowParamsRows(res: FlowResult, t: T, batch?: FlowBatch): [string, string, string][] {
  const applied = new Map<string, FlowBlock>()
  for (const l of batch?.limits ?? []) applied.set(l.block.id, l.block)
  for (const s of Object.values(batch?.stats ?? {})) applied.set(s.block.id, s.block)
  const label = (k: string) => { const v = t('flow.f.' + k); return v === 'flow.f.' + k ? k : v }
  // only the settings the block's choices use (#229: a golden name is not listed for a mask limit)
  const params = (b0: FlowBlock) => { const b = applied.get(b0.id) ?? b0; return Object.entries(b.params)
    .filter(([k, v]) => v !== '' && v != null && fieldShown(b, k)).map(([k, v]) => `${label(k)}: ${typeof v === 'boolean' ? t(v ? 'flow.x.yes' : 'flow.x.no') : String(v).replace(/\n/g, ' / ')}`).join('; ') }
  const rows: [string, string, string][] = []
  const f = res.flow
  const src = [f.tacho != null ? `${t('flow.tacho')}: ${f.tacho + 1}` : '', f.groups ? `${t('flow.groups')}: ${f.groups}` : ''].filter(Boolean).join('; ')
  rows.push([t('flow.x.source'), '—', src || '—'])
  for (const b of f.trunk) rows.push([t('flow.x.trunk'), blockName(t, b), params(b)])
  f.branches.forEach((br, i) => { for (const b of br.blocks) rows.push([br.name?.trim() || t('flow.branch', { n: i + 1 }), blockName(t, b), params(b)]) })
  return rows
}
function flowParamsSheet(res: FlowResult, t: T, batch: FlowBatch | undefined, used: Set<string>): FlowSheet {
  const rows = flowParamsRows(res, t, batch)
  return { sheet_name: sheetName(t('flow.x.flowSheet'), used), columns: {
    [t('flow.x.where')]: rows.map(r => r[0]), [t('flow.x.block')]: rows.map(r => r[1]), [t('flow.x.params')]: rows.map(r => r[2]) } }
}

/** What the server writes in the Metadata sheet: the chain of each analysis and the channel of each file. */
export function flowMeta(res: FlowResult, t: T, channelOf: (audioId: string) => number): ExportMeta {
  const metricKeys = [...new Set(res.flow.branches.flatMap(b => b.blocks).filter(b => b.type === 'metric').map(b => String(b.params.key)))]
  const extra: [string, string][] = [[t('pp.meta.view'), t('flow.tab.flow')]]
  for (const j of res.jobs) extra.push([j.label, j.steps.join(' → ') || '—'])
  if (res.flow.tacho != null) extra.push([t('flow.tacho'), String(res.flow.tacho + 1)])
  return { metric_keys: metricKeys, view: 'batch-flow', extra, channels: Object.fromEntries(res.files.map(f => [f.audio_id, [channelOf(f.audio_id)]])) }
}
