import { exportXlsx } from '../../api/exportApi'
import { t } from '../../i18n'
import { aboveFullScale, judge, describeLimit, hasLimit, type Verdict } from '../../utils/batchLimits'
import { correlationMatrix, correlationTest, MIN_FILES_CORRELATION } from '../../utils/stats'
import type { BatchLimit, BatchRow, BatchSkip, FieldType, TonalityPrecision } from '../../types'
import { isMetricColumn, modelsWithDomain } from './config'
import { useStore } from '../../store/useStore'
import { BINAURAL_METRICS } from '../../utils/channelState'
import type { Column } from './useBatchTable'
import { juryUnit } from './useBatchTable'
import type { JuryRegression } from './useJuryRegression'
import { isRegression } from '../../utils/regression'
import type { ExportMeta } from '../../api/provenance'
import type { Blocked, TargetSet } from '../../utils/targetSets'
import { columnName, setTitle } from './targets/words'

const num = (r: BatchRow, k: string): number | null => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? r[k] : null)

/** One sheet with the Pearson and the Spearman matrix of every column (and the number of files behind each pair), or null when there is too little to correlate. */
export function correlationSheet(rows: BatchRow[], columns: Column[]): Record<string, any> | null {
  const usable = columns.filter(c => rows.filter(r => num(r, c.key) != null).length >= 2)
  if (rows.length < 3 || usable.length < 2) return null            // two points always give r = ±1: nothing to report
  const data = usable.map(c => rows.map(r => num(r, c.key)))
  const heads = usable.map(c => c.label)
  const uniq = heads.map((h, i) => (heads.indexOf(h) === i ? h : `${h} (${i + 1})`))   // a column name must be unique in the sheet
  const lab = t('batch.xlsx.variable'), method = t('batch.xlsx.method')
  const columnsOut: Record<string, any[]> = { [method]: [], [lab]: [] }
  uniq.forEach(h => { columnsOut[h] = [] })
  const block = (name: string, r: (number | null)[][]) => {
    usable.forEach((_, i) => {
      columnsOut[method].push(name); columnsOut[lab].push(uniq[i])
      uniq.forEach((h, j) => columnsOut[h].push(r[i][j] == null ? '' : r[i][j]))
    })
  }
  const P = correlationMatrix(data, 'pearson'), S = correlationMatrix(data, 'spearman')
  block(t('batch.corr.pearson'), P.r)
  block(t('batch.corr.spearman'), S.r)
  block(t('batch.xlsx.pairs'), P.n.map(l => l.map(v => v)) as any)
  // p-values (two-sided t test) of both coefficients and the Fisher 95 % interval of Pearson's r; the diagonal has none.
  block(t('batch.xlsx.pValue', { m: t('batch.corr.pearson') }), P.p)
  block(t('batch.xlsx.pValue', { m: t('batch.corr.spearman') }), S.p)
  const ci = (side: 0 | 1) => P.r.map((line, i) => line.map((v, j) => (i === j ? null : correlationTest(v, P.n[i][j], 'pearson')?.ci?.[side] ?? null)))
  block(t('batch.xlsx.ciLow'), ci(0))
  block(t('batch.xlsx.ciHigh'), ci(1))
  const notes = [t('batch.xlsx.corrNote', { n: rows.length })]
  if (rows.length < MIN_FILES_CORRELATION) notes.push(t('batch.corr.fewFiles', { n: rows.length, min: MIN_FILES_CORRELATION }))
  notes.push(t('batch.corr.note'))
  return { sheet_name: t('batch.xlsx.sheet'), columns: columnsOut, notes }
}

/** The applied target set as the exports say it: the set, what of it was not checked, and each row as the verdict saw it. */
export interface ExportTargets {
  set: TargetSet
  modified: boolean
  missing: string[]                                  // table limits with no calculated column
  missingFlow: number                                // flow limits of the set not in the flow
}

/** The lines that name the set and say what of it was not checked: the Excel sheet and the report share them. */
export function targetLines(c: ExportContext): [string, string][] {
  const g = c.targets
  if (!g) return []
  const out: [string, string][] = [[t('tg.setWord'), setTitle(t, g.set, g.modified, c.locale)]]
  if (g.set.description) out.push([t('tg.setDescription'), g.set.description])
  return out
}
export function targetNotes(c: ExportContext): string[] {
  const g = c.targets
  if (!g) return []
  const out: string[] = []
  if (g.missing.length) out.push(t('tg.leftColumns', { list: g.missing.map(k => columnName(t, k)).join(', ') }))
  if (g.missingFlow) out.push(t('tg.leftFlow', { n: g.missingFlow }))
  if (blockedOf(c).some(b => Object.entries(b).some(([k, why]) => (why === 'unit' || why === 'stat') && hasLimit(c.limits[k])))) out.push(t('tg.blockedNote'))
  return out
}
/** The rows the marks of the limits are read from: without what may not be compared (no calibration, another scale...). */
export const judgedRows = (c: ExportContext): BatchRow[] => c.judged?.map(j => j.row) ?? c.rows
/** Why, per row and column. */
export const blockedOf = (c: ExportContext): Record<string, Blocked>[] => c.judged?.map(j => j.blocked) ?? c.rows.map(() => ({}))
/** Does a limit of the row go unjudged because the file has no calibration? */
export const uncalUnjudged = (c: ExportContext, i: number): boolean =>
  Object.entries(blockedOf(c)[i] ?? {}).some(([k, why]) => why === 'uncal' && hasLimit(c.limits[k]))

export interface ExportContext {
  sessionId: string
  rows: BatchRow[]
  columns: Column[]
  keys: string[]                                   // the metrics calculated
  verdicts: Verdict[]
  limits: Record<string, BatchLimit>
  limited: string[]
  fieldType: FieldType
  precision: TonalityPrecision
  annoyance: string[]
  statOf: (k: string) => string
  keyLabel: (k: string) => string
  colHeader: (k: string) => string
  locale: string
  reg?: JuryRegression
  sort?: { key: string; dir: 'asc' | 'desc' } | null   // the order of the table (the report ranks by it)
  skipped?: BatchSkip[]                              // what was not calculated, and why (the report lists it)
  targets?: ExportTargets | null                     // the applied target set (#402)
  judged?: { row: BatchRow; blocked: Record<string, Blocked> }[]   // each row as the verdict saw it (#409), in the order of `rows`
}

/** The jury regression as a sheet: the coefficients with their statistics and the fit summary (issue #27). */
export function regressionSheet(reg: JuryRegression | undefined): Record<string, any> | null {
  const r = reg?.result
  if (!reg?.jury || !isRegression(r)) return null
  const cols: Record<string, any[]> = {
    [t('bj.term')]: r.terms.map((_, i) => (i === 0 ? t('bj.intercept') : reg.predictors[i - 1].label)),
    // every header has a space: the server title-cases one-word headers ("t" would become "T")
    [t('bj.coef')]: r.terms.map(x => x.coef), [t('bj.se')]: r.terms.map(x => x.se), [t('bj.xlsx.t')]: r.terms.map(x => x.t), [t('bj.xlsx.p')]: r.terms.map(x => x.p),
    [t('bj.ciLow')]: r.terms.map(x => x.ci[0]), [t('bj.ciHigh')]: r.terms.map(x => x.ci[1]),
    [t('bj.xlsx.beta')]: r.terms.map(x => x.beta ?? ''), [t('bj.xlsx.vif')]: r.terms.map(x => x.vif ?? ''),
  }
  const notes = [
    t('bj.xlsx.target', { label: reg.jury.label, unit: juryUnit(reg.jury) || '—' }),
    `n = ${r.n}; R² = ${r.r2}; ${t('bj.r2adj')} = ${r.r2adj}; F(${r.k}, ${r.df}) = ${r.F ?? ''}; p = ${r.pF ?? ''}; s = ${r.s}`,
    `${t('bj.q2')} = ${r.q2}; ${t('bj.rmsecv')} = ${r.rmseCv}; PRESS = ${r.press}`,
    t('bj.note'),
  ]
  return { sheet_name: t('bj.xlsx.sheet'), columns: cols, notes }
}

/** The table of the batch as columns (header → values), with the pass/fail marks of the cells and the notes under it: the Excel sheet and the report share it. */
export function batchTable(c: ExportContext): { columns: Record<string, any[]>; marks: Record<string, ('pass' | 'fail' | null)[]> | null; notes: string[]; domainText: string } {
  const { rows, columns, verdicts, limits, limited } = c
  const cols: Record<string, any[]> = { [t('pp.batch.colFile')]: rows.map(r => r.name) }
  if (rows.some(r => r.section)) cols[t('pp.batch.colSection')] = rows.map(r => r.section ? `${r.section[0]}-${r.section[1]}` : t('pp.batch.wholeFile'))
  if (rows.some(r => r.channel)) cols[t('pp.batch.colChannel')] = rows.map(r => r.channel ?? '')
  cols[t('pp.batch.colCalibration')] = rows.map(r => r.uncalibrated ? t('pp.batch.notCalibrated') : `${Number(Number(r.calSens).toPrecision(4))} mV/Pa`)
  columns.forEach(col => { cols[c.colHeader(col.key)] = rows.map(r => r[col.key] ?? '') })
  const notes: string[] = targetLines(c).map(([k, v]) => `${k}: ${v}`)
  notes.push(...targetNotes(c))
  const judged = judgedRows(c)
  if (rows.some(r => r.uncalibrated)) notes.push(t('pp.batch.uncalibratedNote'))
  const domainText = modelsWithDomain(c.annoyance).map(k => t('pp.batch.domain.' + k)).join('; ')
  if (domainText) notes.push(`${t('pp.batch.domainTitle')} ${domainText}${t('pp.batch.domainNote')}`)
  let marksOut: Record<string, ('pass' | 'fail' | null)[]> | null = null
  if (limited.length || c.targets) {
    // Cells that pass or fail are coloured in the workbook; the Result column says it in words as well
    const marks: Record<string, ('pass' | 'fail' | null)[]> = {}
    limited.forEach(k => { marks[c.colHeader(k)] = judged.map(r => { const v = judge(r[k], limits[k]); return v === 'pass' || v === 'fail' ? v : null }) })
    const text = (v: Verdict, i: number) => v === 'pass' ? t('pp.batch.pass') : v === 'fail' ? t('pp.batch.fail') : v === 'missing' ? t('pp.batch.incomplete')
      : v === 'unjudged' ? t('tg.notJudged') + (uncalUnjudged(c, i) ? ` (${t('tg.why.uncal')})` : '') : ''
    const mark = (v: Verdict) => v === 'pass' ? '✓' : v === 'fail' ? '✗' : ''
    const resultHeader = t('pp.batch.colResult')
    cols[resultHeader] = verdicts.map((v, i) => [mark(v), text(v, i)].filter(Boolean).join(' '))
    marks[resultHeader] = verdicts.map(v => v === 'pass' || v === 'fail' ? v : null)
    marksOut = marks
    const nPass = verdicts.filter(v => v === 'pass').length, nFail = verdicts.filter(v => v === 'fail').length, nMissing = verdicts.filter(v => v === 'missing').length
    // a limit on a column in dBFS says so: the same number means another thing in dB SPL
    const dbfs = (k: string) => (c.columns.find(x => x.key === k)?.unit.startsWith('dBFS') && !aboveFullScale(limits[k]) ? ' dBFS' : '')
    if (limited.length) notes.push(t('pp.batch.limitsNote', { list: limited.filter(k => hasLimit(limits[k])).map(k => `${c.keyLabel(k)} ${describeLimit(limits[k], c.locale)}${dbfs(k)}`).join('; ') }))
    const nUnjudged = verdicts.filter(v => v === 'unjudged').length
    notes.push(t('pp.batch.limitsSummary', { pass: nPass, fail: nFail, missing: nMissing }) + (nUnjudged ? ` · ${t('tg.summaryNotJudged', { n: nUnjudged })}` : ''))
    const uncal = rows.filter((_, i) => uncalUnjudged(c, i)).map(r => r.name)
    if (uncal.length) notes.push(t('tg.uncalNote', { list: uncal.join(', ') }))
  }
  return { columns: cols, marks: marksOut, notes, domainText }
}

/** What the batch tells the server for the metadata block (Excel sheet, report): versions, files, calibrations, standards and what each column shows. */
export function batchMeta(c: ExportContext, hasCorrelation: boolean): ExportMeta {
  const { rows } = c
  const domainText = modelsWithDomain(c.annoyance).map(k => t('pp.batch.domain.' + k)).join('; ')
  const metricKeys = c.keys.filter(isMetricColumn)
  const extra: [string, string][] = [
    [t('pp.meta.view'), t('pp.batch.sheetName')],
    [t('pp.meta.fieldType'), t(c.fieldType === 'diffuse' ? 'pp.meta.diffuse' : 'pp.meta.free')],
    [t('pp.meta.batchStats'), metricKeys.map(k => `${c.keyLabel(k)}: ${t('pp.batch.stat.' + c.statOf(k))}`).join('; ')],
  ]
  if (useStore.getState().binaural && metricKeys.some(k => BINAURAL_METRICS.includes(k))) extra.push([t('pp.meta.binaural'), t('pp.meta.binauralBatch')])
  if (metricKeys.includes('tonality_ecma')) extra.push([t('pp.meta.precision'), t(c.precision === 'fast' ? 'pp.meta.fast' : 'pp.meta.exact')])
  if (c.annoyance.length) extra.push([t('pp.meta.batchModels'), t('pp.meta.silGlobal')])
  extra.push(...targetLines(c))
  if (domainText) extra.push([t('pp.batch.domainTitle').replace(/[:.]$/, ''), `${domainText}${t('pp.batch.domainNote')}`])
  const withSection = rows.filter(r => r.section)
  if (withSection.length) extra.push([t('pp.meta.section'), withSection.map(r => `${r.name}: ${t('pp.meta.sectionValue', { a: r.section![0], b: r.section![1] })}`).join('; ')])
  if (hasCorrelation) extra.push([t('batch.xlsx.sheet'), t('batch.xlsx.metaCorr', { n: rows.length })])
  if (c.reg?.jury) {
    const j = c.reg.jury
    extra.push([t('bj.column'), t('bj.xlsx.meta', { label: j.label, kind: t('bj.kind.' + j.kind), n: j.listeners ?? '—' })])
  }
  return { metric_keys: metricKeys, view: 'batch', extra, channels: Object.fromEntries(rows.filter(r => r.channel).map(r => [r.audio_id, [r.channelIndex ?? 0]])) }
}

/** The Excel file of the batch: the table, the Correlation sheet (when there are enough files and columns) and the Metadata sheet. */
export async function exportBatchXlsx(c: ExportContext): Promise<void> {
  const table = batchTable(c)
  const sheet: Record<string, any> = { sheet_name: t('pp.batch.sheetName'), columns: table.columns }
  if (table.marks) sheet.marks = table.marks
  if (table.notes.length) sheet.notes = table.notes
  const sheets = [sheet]
  const corr = correlationSheet(c.rows, c.columns)
  if (corr) sheets.push(corr)
  const regSheet = regressionSheet(c.reg)
  if (regSheet) sheets.push(regSheet)
  await exportXlsx(c.sessionId, c.rows.map(r => r.audio_id), sheets, 'pysqa_export.xlsx', batchMeta(c, !!corr))
}
