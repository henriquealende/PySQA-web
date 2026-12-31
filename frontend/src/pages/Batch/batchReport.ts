/**
 * The parts of the Batch report (issue #52) that do not depend on the screen: a bar chart per column with its limits, the correlation of every
 * pair of columns, the ranking, the pass/fail summary per limit, the formulas of the annoyance and user models, and the calculations that were
 * skipped. Pure (texts come translated through `tr`), so dev-tests/test_batch_report.js checks it; api/report.ts puts the blocks in order and turns
 * the figures into images.
 */
import type { ReportBlock, Cell } from '../../utils/report'
import { cellVerdict, describeLimit, hasLimit } from '../../utils/batchLimits'
import { correlationMatrix, correlationTest, rankColumn, MIN_FILES_CORRELATION } from '../../utils/stats'
import { describeModel, isModelKey } from '../../utils/batchModels'
import { AUDIO_EXT_RE } from '../../utils/audioFormats'
import type { BatchLimit, BatchModel, BatchRow, BatchSkip, BatchStat, MetricKey } from '../../types'
import type { Column } from './useBatchTable'

type Tr = (key: string, vars?: Record<string, string | number>) => string
type Obj = Record<string, any>

const value = (r: BatchRow, key: string): number | null => (typeof r[key] === 'number' && Number.isFinite(r[key]) ? r[key] : null)
const fileName = (r: BatchRow) => r.name.replace(AUDIO_EXT_RE, '')
const title = (c: Column) => (c.unit ? `${c.label} (${c.unit})` : c.label)
/** Columns with at least two files that have a value. */
export const reportColumns = (rows: BatchRow[], columns: Column[]) => columns.filter((c) => rows.filter((r) => value(r, c.key) != null).length >= 2)

const TEAL = '#3f9c84', AMBER = '#e08a2c', ORANGE = '#d9582a', FAIL = '#d64545', MISS = '#9aa7b2', TEXT = '#1d2733', GRID = '#dde3e8'

/** One bar per file for a column, drawn for white paper; with a limit, the bars that fail are red and hatched and the limits are dashed lines. */
export function barFigure(rows: BatchRow[], col: Column, lim: BatchLimit | undefined, judged: BatchRow[] = rows,
  blocked: Record<string, string>[] = []): { data: Obj[]; layout: Obj; height: number } {
  const verdicts = judged.map((r, i) => cellVerdict(value(r, col.key), lim, blocked[i]?.[col.key]))
  const base = col.kind === 'metric' ? TEAL : col.kind === 'jury' ? ORANGE : AMBER
  const many = rows.length > 8
  const shapes: Obj[] = []
  if (hasLimit(lim)) for (const v of [lim!.min, lim!.max]) if (v != null) shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: v, y1: v, line: { color: FAIL, width: 1.5, dash: 'dash' } })
  const axis = { color: '#3b4a59', gridcolor: GRID, zerolinecolor: '#b9c4cd', linecolor: '#9aa7b2', tickfont: { size: 11, color: '#3b4a59' } }
  return {
    data: [{
      x: rows.map(fileName), y: rows.map((r) => value(r, col.key)), type: 'bar',
      marker: { color: verdicts.map((v) => (v === 'fail' ? FAIL : v === 'missing' || v === 'unjudged' ? MISS : base)), pattern: { shape: verdicts.map((v) => (v === 'fail' ? '/' : '')), fgcolor: '#ffffff', size: 6, solidity: 0.3 } },
      text: rows.map((r) => { const v = value(r, col.key); return v == null ? '' : String(Number(v.toPrecision(4))) }), textposition: 'outside', textfont: { size: 11, color: TEXT }, cliponaxis: false,
    }],
    layout: {
      paper_bgcolor: '#ffffff', plot_bgcolor: '#ffffff', font: { family: 'Inter, system-ui, sans-serif', size: 12, color: TEXT },
      title: { text: title(col), font: { size: 14, color: TEXT }, x: 0, xanchor: 'left' },
      showlegend: false, shapes, bargap: 0.3, margin: { l: 60, r: 16, t: 40, b: many ? 100 : 50 },
      xaxis: { ...axis, type: 'category', tickangle: many ? -45 : 0, automargin: true },
      yaxis: { ...axis, title: { text: title(col), font: { size: 12, color: TEXT } }, rangemode: 'tozero', automargin: true },
    },
    height: many ? 380 : 320,
  }
}

const fmt = (v: number | null | undefined, digits = 3): Cell => (v == null || !Number.isFinite(v) ? null : Number(v.toPrecision(digits)))
const pText = (p: number | null | undefined, locale = 'en'): Cell => (p == null || !Number.isFinite(p) ? null : p < 0.001 ? `< ${(0.001).toLocaleString(locale)}` : Number(p.toPrecision(2)))

/** Every pair of columns: n, Pearson r with p and the Fisher 95 % interval, Spearman ρ with p. Pairs with p < 0.05 for r are marked. */
export function correlationBlocks(rows: BatchRow[], columns: Column[], tr: Tr, locale = 'en'): ReportBlock[] {
  const dec = (v: Cell): string => (typeof v === 'number' ? v.toLocaleString(locale, { maximumSignificantDigits: 3 }) : String(v ?? ''))
  const usable = reportColumns(rows, columns)
  if (rows.length < 3 || usable.length < 2) return []
  const data = usable.map((c) => rows.map((r) => value(r, c.key)))
  const P = correlationMatrix(data, 'pearson'), S = correlationMatrix(data, 'spearman')
  const out: Cell[][] = []
  const marks: ('pass' | null)[] = []
  for (let i = 0; i < usable.length; i++) for (let j = i + 1; j < usable.length; j++) {
    const n = P.n[i][j]
    const ci = correlationTest(P.r[i][j], n, 'pearson')?.ci
    out.push([usable[i].label, usable[j].label, n, fmt(P.r[i][j]), pText(P.p[i][j], locale), ci ? `${dec(fmt(ci[0]))} … ${dec(fmt(ci[1]))}` : null, fmt(S.r[i][j]), pText(S.p[i][j], locale)])
    marks.push(P.p[i][j] != null && P.p[i][j]! < 0.05 ? 'pass' : null)
  }
  const notes = [tr('rep.b.corrNote')]
  if (rows.length < MIN_FILES_CORRELATION) notes.unshift(tr('batch.corr.fewFiles', { n: rows.length, min: MIN_FILES_CORRELATION }))
  return [
    { kind: 'heading', text: tr('rep.b.correlation') },
    {
      kind: 'table',
      head: [tr('rep.b.varA'), tr('rep.b.varB'), 'n', 'r (Pearson)', tr('rep.b.pOf', { m: 'r' }), tr('rep.b.ci'), 'ρ (Spearman)', tr('rep.b.pOf', { m: 'ρ' })],
      rows: out, numeric: [false, false, true, true, true, true, true, true],
      marks: [null, null, null, marks, marks, null, null, null],
      note: notes.join(' '),
    },
  ]
}

/** Files in order of a column (the one the table is sorted by; else the first annoyance, model or jury column, else the first metric), largest first. */
export function rankingBlocks(rows: BatchRow[], columns: Column[], sort: { key: string; dir: 'asc' | 'desc' } | null | undefined, tr: Tr): ReportBlock[] {
  const usable = reportColumns(rows, columns)
  const col = (sort && usable.find((c) => c.key === sort.key)) || usable.find((c) => c.kind !== 'metric') || usable[0]
  if (!col) return []
  const desc = sort && sort.key === col.key ? sort.dir === 'desc' : true
  const ranks = rankColumn(rows.map((r) => value(r, col.key)), desc)
  const order = rows.map((_, i) => i).filter((i) => ranks[i] != null).sort((a, b) => (ranks[a]! - ranks[b]!))
  const missing = rows.filter((_, i) => ranks[i] == null).map((r) => r.name)
  return [
    { kind: 'heading', text: tr('rep.b.ranking') },
    {
      kind: 'table', head: [tr('rep.b.position'), tr('rep.file'), title(col)],
      rows: order.map((i) => [ranks[i], rows[i].name, value(rows[i], col.key)]), numeric: [true, false, true],
      note: [tr(desc ? 'rep.b.rankDesc' : 'rep.b.rankAsc', { col: col.label }), missing.length ? tr('rep.b.rankMissing', { list: missing.join(', ') }) : ''].filter(Boolean).join(' '),
    },
  ]
}

/** Per column with a limit: the limit, how many files pass and fail, and which fail; then the files that fail any limit. */
export function limitBlocks(rows: BatchRow[], columns: Column[], limits: Record<string, BatchLimit>, limited: string[], locale: string, tr: Tr,
  verdicts?: string[],                                  // against a target set, which also counts what has no column
  blocked: Record<string, string>[] = []): ReportBlock[] {   // per row, what may not be compared (#409)
  const cols = limited.map((k) => columns.find((c) => c.key === k)).filter((c): c is Column => !!c && hasLimit(limits[c.key]))
  if (!cols.length) return []
  const cells = cols.map((c) => rows.map((r, i) => cellVerdict(value(r, c.key), limits[c.key], blocked[i]?.[c.key])))
  const withUnjudged = cells.some((v) => v.includes('unjudged'))         // the column only shows when there is something in it
  const body = cols.map((c, j) => {
    const v = cells[j]
    const n = (what: string) => v.filter((x) => x === what).length
    const fails = rows.filter((_, i) => v[i] === 'fail').map((r) => r.name)
    return [title(c), describeLimit(limits[c.key], locale), n('pass'), n('fail'), ...(withUnjudged ? [n('unjudged')] : []), n('missing'), fails.join(', ') || '–'] as Cell[]
  })
  const failing = rows.filter((_, i) => cells.some((v) => v[i] === 'fail'))
  const passAll = verdicts ? verdicts.filter((v) => v === 'pass').length
    : rows.filter((_, i) => cells.every((v) => v[i] === 'pass')).length
  return [
    { kind: 'heading', text: tr('rep.b.limits') },
    {
      kind: 'table', head: [tr('rep.b.column'), tr('rep.b.limit'), tr('pp.batch.pass'), tr('pp.batch.fail'), ...(withUnjudged ? [tr('tg.notJudged')] : []), tr('pp.batch.incomplete'), tr('rep.b.failing')],
      rows: body, numeric: [false, false, true, true, ...(withUnjudged ? [true] : []), true, false],
      marks: [null, null, body.map(() => 'pass'), body.map((r) => (Number(r[3]) > 0 ? 'fail' : null)), ...(withUnjudged ? [null] : []), null, null],
      note: tr('rep.b.limitsTotal', { all: passAll, n: rows.length, fail: failing.length }),
    },
  ]
}

/** How each annoyance and user model is calculated, so the report explains its own columns. */
export function formulaBlocks(columns: Column[], annoyance: string[], models: BatchModel[], shortOf: (k: MetricKey) => string, statLabel: (s: BatchStat) => string, locale: string, tr: Tr): ReportBlock[] {
  const rows: [string, string][] = []
  for (const a of ['sil', 'zwk', 'more', 'di']) if (annoyance.includes(a)) rows.push([tr(`rep.b.f.${a}.name`), tr(`rep.b.f.${a}`)])
  for (const c of columns.filter((x) => isModelKey(x.key))) {
    const m = models.find((x) => `model_${x.id}` === c.key)
    if (m) rows.push([`${m.name}${m.unit ? ` (${m.unit})` : ''}`, describeModel(m, shortOf, locale, statLabel)])
  }
  if (!rows.length) return []
  return [{ kind: 'heading', text: tr('rep.b.formulas') }, { kind: 'kv', rows }, { kind: 'text', muted: true, text: tr('rep.b.formulasNote') }]
}

/** What was not calculated, and why (memory, time, a file too short for a metric) or what failed. */
export function skippedBlocks(skipped: BatchSkip[], keyLabel: (k: string) => string, tr: Tr): ReportBlock[] {
  if (!skipped.length) return []
  return [
    { kind: 'heading', text: tr('rep.b.skipped') },
    {
      kind: 'table', head: [tr('rep.file'), tr('rep.b.column'), tr('rep.b.status'), tr('rep.b.reason')],
      rows: skipped.map((s) => [s.name, keyLabel(s.metric), tr(s.failed ? 'rep.b.failed' : 'rep.b.notRun'), s.reason]),
      marks: [null, null, skipped.map((s) => (s.failed ? 'fail' : null)), null],
      note: tr('rep.b.skippedNote'),
    },
  ]
}
