import type { FlowChart, FlowResult } from '../../../utils/batchFlow'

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
