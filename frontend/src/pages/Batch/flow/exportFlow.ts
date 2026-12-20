import { fileCalibrated, flowCharts, flowColumns, type FlowChart, type FlowResult } from '../../../utils/batchFlow'
import type { FlowBatch } from '../../../utils/flowBatch'
import type { ExportMeta } from '../../../api/provenance'
import { passText, setName, tableColumns } from './labels'

const cell = (v: unknown) => (v == null ? '' : String(v))
const quote = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** The curves of one chart as CSV (semicolon), x then one column per file; files with another x axis get their own pair of columns. */
export function flowChartCsv(chart: FlowChart, res: FlowResult, title: string): string {
  const lines: string[] = [`# PySQA Web · ${title}`, `# ${chart.x_label}; ${chart.y_label}${chart.unit ? ` (${chart.unit})` : ''}`,
    `# ${res.jobs.find(j => j.id === chart.jobId)?.steps.join(' → ') || '—'}`]
  const ref = chart.series[0]
  const same = chart.series.every(s => s.x.length === ref.x.length && s.x.every((x, i) => x === ref.x[i]))
  if (same) {
    lines.push([chart.x_label, ...chart.series.map(s => s.name)].map(quote).join(';'))
    ref.x.forEach((x, i) => lines.push([cell(x), ...chart.series.map(s => cell(s.y[i]))].join(';')))
  } else {
    lines.push(chart.series.flatMap(s => [`${chart.x_label} · ${s.name}`, s.name]).map(quote).join(';'))
    const n = Math.max(...chart.series.map(s => s.x.length))
    for (let i = 0; i < n; i++) lines.push(chart.series.flatMap(s => [cell(s.x[i]), cell(s.y[i])]).join(';'))
  }
  return lines.join('\n') + '\n'
}

// ---- Excel (#177): one sheet of single values, one sheet per chart (x, then one column per file), the Metadata sheet ----

type T = (key: string, vars?: Record<string, string | number>) => string
export interface FlowSheet { sheet_name: string; columns: Record<string, (number | string | null)[]>; notes?: string[] }

/** A sheet name Excel accepts: no []:*?/\, at most 31 characters, unique in the workbook. */
export function sheetName(raw: string, used: Set<string>): string {
  const base = raw.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet'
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
        return pass ? (v == null ? null : passText(t, v)) : v
      })
    }
    sheets.push({ sheet_name: sheetName(t('flow.x.values'), used), columns })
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
    const ref = chart.series[0]
    const same = chart.series.every(s => s.x.length === ref.x.length && s.x.every((x, i) => x === ref.x[i]))
    if (same) {
      columns[xName] = ref.x
      for (const s of chart.series) columns[uniqueKey(head(s), columns)] = s.y
    } else {
      for (const s of chart.series) {
        columns[uniqueKey(`${xName} · ${s.name}`, columns)] = s.x
        columns[uniqueKey(head(s), columns)] = s.y
      }
    }
    sheets.push({ sheet_name: sheetName(title(chart), used), columns,
      notes: [`${labelOf(chart.y_label)}${unit}`, `${t('flow.x.chain')}: ${job?.steps.join(' → ') || '—'}`] })
    const sets = batch?.stats[chart.id]?.sets ?? []
    if (sets.length) {
      const sc: FlowSheet['columns'] = { [xName]: sets[0].x }
      for (const s of sets) {
        const name = setName(t, s)
        const on = (v: (number | null)[]) => sets[0].x.map(x => { const i = s.x.indexOf(x); return i < 0 ? null : v[i] })
        sc[uniqueKey(`${name}${unit}`, sc)] = on(s.mean)
        sc[uniqueKey(`${name} σ`, sc)] = on(s.std)
        sc[uniqueKey(`${name} min`, sc)] = on(s.min)
        sc[uniqueKey(`${name} max`, sc)] = on(s.max)
        sc[uniqueKey(`${name} n`, sc)] = on(s.n)
      }
      sheets.push({ sheet_name: sheetName(`${title(chart)} · ${t('flow.st.sheet')}`, used), columns: sc,
        notes: [t(sets[0].energy ? 'flow.st.noteEnergy' : 'flow.st.noteArith'), ...sets.filter(s => s.excluded.length).map(s => t('flow.st.excludedN', { n: s.excluded.length }))] })
    }
  }
  return sheets
}

/** What the server writes in the Metadata sheet: the chain of each analysis and the channel of each file. */
export function flowMeta(res: FlowResult, t: T, channelOf: (audioId: string) => number): ExportMeta {
  const metricKeys = [...new Set(res.flow.branches.flatMap(b => b.blocks).filter(b => b.type === 'metric').map(b => String(b.params.key)))]
  const extra: [string, string][] = [[t('pp.meta.view'), t('flow.tab.flow')]]
  for (const j of res.jobs) extra.push([j.label, j.steps.join(' → ') || '—'])
  if (res.flow.tacho != null) extra.push([t('flow.tacho'), String(res.flow.tacho + 1)])
  return { metric_keys: metricKeys, view: 'batch-flow', extra, channels: Object.fromEntries(res.files.map(f => [f.audio_id, [channelOf(f.audio_id)]])) }
}
