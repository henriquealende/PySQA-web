/**
 * The analysis report (issue #52), browser side: collects what is on screen (results, small tables, the charts as
 * images, the provenance block) into a `ReportDoc`, then saves it as one HTML file, as a PDF file (#101, written in the
 * browser by `utils/reportPdf.ts`, loaded only then) or prints it. The HTML itself is written by the pure `utils/report.ts`.
 */
import { buildExport, rowCount, type ExportFile, type ExportRequest } from './exportData'
import { fetchMetric } from './audioApi'
import { fetchMetadata, getVersionInfo, type MetaRow } from './provenance'
import { metricLabel } from '../components/MetricSelector'
import { letter as statLetter } from '../components/MetricStats'
import { t, useLang } from '../i18n'
import { analysisFiles } from '../utils/fileRoles'
import { usePrefs } from '../store/usePrefs'
import { fileLegend, groupNumberedRows, isSafeImage, lightFigure, renderReportHtml, reportFileName, type Cell, type ReportBlock, type ReportDoc } from '../utils/report'
import { batchMeta, batchTable, blockedOf, correlationSheet, judgedRows, targetLines, targetNotes, type ExportContext } from '../pages/Batch/exportBatch'
import { isRegression } from '../utils/regression'
import { juryUnit } from '../pages/Batch/useBatchTable'
import { barFigure, correlationBlocks, formulaBlocks, limitBlocks, rankingBlocks, reportColumns, skippedBlocks } from '../pages/Batch/batchReport'
import { useStore } from '../store/useStore'
import { BATCH_METRICS } from '../pages/Batch/config'
import type { MetricKey } from '../types'
import { useBatchFlow } from '../store/useBatchFlow'
import { fileCalibrated, flowCharts, flowMaps, type FlowResult } from '../utils/batchFlow'
import { chartTitle, fileNotes, fileStyle, fileWarnings, fittedText, limitDefinition, limitName, passText, scalarText, serverText, setName, tableColumns, verdictWhy } from '../pages/Batch/flow/labels'
import { flowBatch } from '../utils/flowBatch'
import { flowMeta, flowParamsRows } from '../pages/Batch/flow/exportFlow'
import { headlineOf } from '../utils/headline'
import { metricChannel } from '../utils/channelState'
import pdfFontUrl from '../assets/fonts/DejaVuSans-subset.ttf?url'
import pdfFontBoldUrl from '../assets/fonts/DejaVuSans-Bold-subset.ttf?url'

// ─── What the user fills once (kept in this browser) ─────────────────────────────────────────────────────────────

export interface ReportPrefs { author: string; organisation: string; logo: string | null }
const PREFS_KEY = 'pysqa.report'
export const MAX_LOGO_BYTES = 400_000

export function readReportPrefs(): ReportPrefs {
  const p: ReportPrefs = { author: '', organisation: '', logo: null }
  try {
    const s = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')
    if (typeof s.author === 'string') p.author = s.author.slice(0, 200)
    if (typeof s.organisation === 'string') p.organisation = s.organisation.slice(0, 200)
    if (isSafeImage(s.logo)) p.logo = s.logo
  } catch { /* storage blocked or damaged: empty */ }
  return p
}

export function saveReportPrefs(p: ReportPrefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)) } catch { /* too large or blocked: not remembered */ }
}

export interface ReportOptions {
  title: string
  author: string
  organisation: string
  notes: string
  logo: string | null
  charts: boolean
  provenance: boolean
}

// ─── Charts ──────────────────────────────────────────────────────────────────────────────────────────────────────

const CHART_WIDTH = 720            // CSS pixels = the report's text column, so a chart is shown at its own size (fonts not shrunk); drawn at twice that for print

/** The Plotly charts visible inside `root`, drawn again on white and returned as PNG data URLs (in page order). */
export async function captureCharts(root: Element | null): Promise<ReportBlock[]> {
  if (!root) return []
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('.js-plotly-plot'))
    .filter((el) => !el.closest('[data-report-skip]') && el.offsetParent !== null && el.clientWidth > 50 && el.clientHeight > 50 && Array.isArray((el as any).data))
  if (!nodes.length) return []
  const Plotly = (await import('plotly.js-cartesian-dist-min')).default as any
  const out: ReportBlock[] = []
  for (const gd of nodes) {
    const g = gd as any
    // a phone's chart is drawn again at the report's width (its own is about half), with a usual aspect
    const narrow = gd.clientWidth < 640
    const width = narrow ? CHART_WIDTH : Math.min(CHART_WIDTH, Math.max(420, gd.clientWidth))
    const height = narrow ? 380 : Math.round(Math.max(240, Math.min(520, gd.clientHeight * (width / gd.clientWidth))))
    const fig = lightFigure(g.data, { ...g.layout, width, height, autosize: false })
    try {
      const src: string = await Plotly.toImage(fig, { format: 'png', width, height, scale: 2 })
      const title = (typeof g.layout?.title === 'object' ? g.layout.title.text : g.layout?.title) || ''
      const axes = [g.layout?.yaxis?.title, g.layout?.xaxis?.title].map((x: any) => (typeof x === 'object' ? x?.text : x)).filter(Boolean)
      out.push({ kind: 'image', src, alt: title || axes.join(' × ') || t('rep.chart'), title: title || undefined, width, height })
    } catch { /* a chart that cannot be drawn is left out */ }
  }
  return out
}

// ─── Building the document ───────────────────────────────────────────────────────────────────────────────────────

const MAX_TABLE_ROWS = 40
const MAX_TABLE_COLS = 9

async function docFrame(opts: ReportOptions, subtitle: string, blocks: ReportBlock[]): Promise<ReportDoc> {
  const lang = useLang.getState().lang
  const v = await getVersionInfo()
  const now = new Date()
  return {
    lang,
    title: opts.title.trim() || t('rep.defaultTitle'),
    subtitle,
    author: opts.author,
    organisation: opts.organisation,
    notes: opts.notes,
    logo: opts.logo,
    generated: `${now.toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-GB')} (${now.toISOString().replace('T', ' ').slice(0, 16)} UTC)`,
    footer: t('rep.footer', { app: v ? `${v.app} ${v.version}` : 'PySQA Web' }),
    labels: { author: t('rep.author'), organisation: t('rep.organisation'), date: t('rep.date'), notes: t('rep.notes'), page: t('rep.page') },
    blocks,
  }
}

function provenanceBlock(rows: MetaRow[]): ReportBlock[] {
  if (!rows.length) return []
  const g = groupNumberedRows(rows as [string, string][])
  if (!g) return [{ kind: 'heading', text: t('rep.provenance') }, { kind: 'kv', rows }]
  // The settings first, then one row per file (name, sample rate, channels, duration, calibration ...)
  return [{ kind: 'heading', text: t('rep.provenance') }, { kind: 'kv', rows: g.rest }, { kind: 'table', title: t('rep.files'), head: g.head, rows: g.table, numeric: g.head.map(() => false) }]
}

const STAT_KEYS = ['5', '10', '50', '90', '95'] as const
const LEVEL_KEYS = ['laeq', 'lceq', 'lzeq', 'lmax', 'lmin', 'l5', 'l10', 'l50', 'l90', 'l95', 'lcpeak', 'lzpeak', 'sel'] as const

export interface PostReportInput extends ExportRequest { files: ExportFile[]; root: Element | null }

/** The report of the Post-Processing view on screen: A and the files compared with it. */
export async function buildPostReport(req: PostReportInput, opts: ReportOptions): Promise<ReportDoc> {
  const data = await buildExport(req)
  const blocks: ReportBlock[] = []
  const files = req.files
  const isMetric = req.viewMode === 'normal' && req.metricKey !== 'none'

  if (isMetric) {
    const results = await Promise.all(files.map((f) => fetchMetric(req.sessionId, f.audioId, req.metricKey, req.fieldType, f.section, { precision: req.precision }).catch(() => null)))
    const unit = results.find((r) => r?.unit)?.unit ?? ''
    const label = metricLabel(req.metricKey)
    blocks.push({ kind: 'heading', text: t('rep.results') })
    const standard = (await getVersionInfo())?.standards?.[req.metricKey]
    // the value the result card shows large (#280): N5 or the stationary N of the ISO 532-1 loudness, named in the header
    const hl = results.map((r) => headlineOf(req.metricKey, r, req.loudnessMethod))
    const hk = hl.find((h) => h.value !== null)?.kind ?? 'global'
    const hName = hk === 'n5' ? `${label} · ${t('plot.metric.n5')}` : hk === 'nst' ? `${label} · ${t('plot.metric.nStationary')}` : label
    const head = [t('rep.file'), `${hName}${unit ? ` (${unit})` : ''}`, t('rep.section'), t('rep.calibration')]
    const anyEars = results.some((r) => r?.ears)
    if (anyEars) head.push(t('rep.ears'))
    blocks.push({
      kind: 'table',
      head,
      rows: files.map((f, i) => {
        const r = results[i]
        const row: Cell[] = [
          files.length > 1 ? `${f.letter}: ${f.name}` : f.name,
          r?.error ? t('rep.notComputed') : hl[i].value,
          f.section ? `${f.section[0]}–${f.section[1]} s` : t('pp.export.wholeFile'),
          r?.calibrated === false ? t('rep.uncalibrated') : t('rep.calibrated'),
        ]
        if (anyEars) row.push(r?.ears ? `L ${r.ears.L} · R ${r.ears.R}` : '')
        return row
      }),
      numeric: head.map((_, j) => j === 1),
      note: standard ? t('rep.standard', { s: standard }) : undefined,
    })
    // Statistics over time (N5 ... N95, L5 ... L95)
    const withStats = files.map((f, i) => ({ f, s: results[i]?.stats })).filter((x) => x.s)
    if (withStats.length) {
      const L = statLetter(req.metricKey)
      const showMean = !req.metricKey.startsWith('level_')
      const sh = [t('rep.file'), ...(showMean ? [t('rep.mean')] : []), t('rep.min'), t('rep.max'), ...STAT_KEYS.map((p) => `${L}${p}`)]
      blocks.push({
        kind: 'table', title: t('rep.statsTitle', { unit: unit || '–' }), head: sh,
        rows: withStats.map(({ f, s }) => [files.length > 1 ? f.letter : f.name, ...(showMean ? [s!.mean] : []), s!.min, s!.max, ...STAT_KEYS.map((p) => s!.exceeded[p])]),
        note: t('rep.statsNote', { L }),
      })
    }
    // Sound level meter: the single values
    const withLevels = files.map((f, i) => ({ f, lv: results[i]?.levels })).filter((x) => x.lv)
    if (withLevels.length) {
      const keys = LEVEL_KEYS.filter((k) => withLevels.some((x) => x.lv![k] != null))
      blocks.push({
        kind: 'table', title: t('rep.levelsTitle', { unit: [...new Set(results.filter((r) => r?.levels).map((r) => r!.unit ?? 'dB'))].join(', ') }), head: [t('rep.file'), ...keys.map((k) => t(`rep.level.${k}`))],
        rows: withLevels.map(({ f, lv }) => [files.length > 1 ? f.letter : f.name, ...keys.map((k) => lv![k] ?? null)]),
      })
    }
  } else {
    blocks.push({ kind: 'heading', text: t('rep.results') })
    blocks.push({ kind: 'kv', rows: [[t('rep.view'), data.label], [t('rep.files'), files.map((f) => (files.length > 1 ? `${f.letter}: ${f.name}` : f.name)).join('; ')]] })
  }

  if (opts.charts) {
    const charts = await captureCharts(req.root)
    if (charts.length) {
      blocks.push({ kind: 'heading', text: t('rep.charts') })
      // The app draws the file legend outside the chart: the report repeats it with the same colours and dashes
      if (files.length > 1) blocks.push({ kind: 'legend', items: fileLegend(analysisFiles(useStore.getState().files).map((f) => f.audio_id),
        files.map((f) => ({ id: f.audioId, label: `${f.letter}: ${f.name}` })), usePrefs.getState().resolved) })
      blocks.push(...charts)
    }
  }

  // Small tables in full (bands, octave levels ...); the long ones are in the Excel export
  const small = data.sheets.filter((s) => s.id !== 'summary' && rowCount(s) <= MAX_TABLE_ROWS && Object.keys(s.columns).length <= MAX_TABLE_COLS)
  const long = data.sheets.filter((s) => s.id !== 'summary' && !small.includes(s))
  if (small.length || long.length) blocks.push({ kind: 'heading', text: t('rep.data') })
  small.forEach((s) => {
    const head = Object.keys(s.columns)
    const n = rowCount(s)
    blocks.push({ kind: 'table', title: s.name, head, rows: Array.from({ length: n }, (_, i) => head.map((h) => s.columns[h][i] as Cell)) })
  })
  if (long.length) blocks.push({ kind: 'text', muted: true, text: t('rep.longTables', { list: long.map((s) => `${s.name} (${rowCount(s).toLocaleString(useLang.getState().lang === 'pt' ? 'pt-BR' : 'en-US')})`).join('; ') }) })

  if (opts.provenance) {
    const md = await fetchMetadata(req.sessionId, files.map((f) => f.audioId), data.meta)
    blocks.push(...provenanceBlock(md.rows))
  }
  return docFrame(opts, data.label, blocks)
}

/** The report of the Batch table on screen, with its charts, the jury regression (when there is one) and the provenance block. */
export async function buildBatchReport(c: ExportContext, root: Element | null, opts: ReportOptions): Promise<ReportDoc> {
  const tb = batchTable(c)
  const head = Object.keys(tb.columns)
  const blocks: ReportBlock[] = [
    { kind: 'heading', text: t('rep.results') },
    {
      kind: 'table', head,
      rows: c.rows.map((_, i) => head.map((h) => tb.columns[h][i] as Cell)),
      marks: tb.marks ? head.map((h) => tb.marks![h] ?? null) : undefined,
      note: tb.notes.join(' ') || undefined,
    },
  ]
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v)
  if (c.targets) blocks.push({ kind: 'kv', rows: [...targetLines(c), ...targetNotes(c).map((n): [string, string] => ['', n])] })
  blocks.push(...limitBlocks(judgedRows(c), c.columns, c.limits, c.limited, c.locale, tr, c.targets ? c.verdicts : undefined, blockedOf(c)))
  blocks.push(...rankingBlocks(c.rows, c.columns, c.sort, tr))

  if (opts.charts) {
    // One bar chart per column, drawn for paper whatever chart is open on screen; then the other charts on screen (scatter, matrix)
    const Plotly = (await import('plotly.js-cartesian-dist-min')).default as any
    const bars: ReportBlock[] = []
    for (const col of reportColumns(c.rows, c.columns)) {
      const fig = barFigure(c.rows, col, c.limits[col.key], judgedRows(c), blockedOf(c))
      try {
        const src: string = await Plotly.toImage({ data: fig.data, layout: { ...fig.layout, width: CHART_WIDTH, height: fig.height } }, { format: 'png', width: CHART_WIDTH, height: fig.height, scale: 2 })
        bars.push({ kind: 'image', src, alt: col.label, width: CHART_WIDTH, height: fig.height })
      } catch { /* left out */ }
    }
    const screen = await captureCharts(root)
    if (bars.length || screen.length) blocks.push({ kind: 'heading', text: t('rep.charts') }, ...bars, ...screen)
  }

  blocks.push(...correlationBlocks(c.rows, c.columns, tr, c.locale))

  const reg = c.reg?.result
  if (c.reg?.jury && isRegression(reg)) {
    blocks.push({ kind: 'heading', text: t('rep.regression') })
    blocks.push({
      kind: 'table', head: [t('bj.term'), t('bj.coef'), t('bj.se'), 'p', t('bj.ciLow'), t('bj.ciHigh')],
      rows: reg.terms.map((x, i) => [i === 0 ? t('bj.intercept') : c.reg!.predictors[i - 1].label, x.coef, x.se, x.p, x.ci[0], x.ci[1]]),
      note: `${t('bj.xlsx.target', { label: c.reg.jury.label, unit: juryUnit(c.reg.jury) || '—' })} n = ${reg.n}; R² = ${reg.r2}; ${t('bj.r2adj')} = ${reg.r2adj}; ${t('bj.q2')} = ${reg.q2}.`,
    })
  }
  const shortOf = (k: MetricKey) => BATCH_METRICS.find((m) => m.key === k)?.short ?? k
  blocks.push(...formulaBlocks(c.columns, c.annoyance, useStore.getState().batchModels, shortOf, (s) => t('pp.batch.stat.' + s), c.locale, tr))
  blocks.push(...skippedBlocks(c.skipped ?? [], c.keyLabel, tr))
  const flow = useBatchFlow.getState().result
  if (flow) blocks.push(...await flowReportBlocks(flow, opts.charts))
  if (opts.provenance) {
    const md = await fetchMetadata(c.sessionId, c.rows.map((r) => r.audio_id), batchMeta(c, !!correlationSheet(c.rows, c.columns)))
    blocks.push(...provenanceBlock(md.rows))
  }
  return docFrame(opts, t('rep.batchSubtitle', { n: c.rows.length }), blocks)
}

/** The processing flow of the Batch (#177): the chain of each analysis, the single values and every chart, drawn for paper. */
export async function flowReportBlocks(res: FlowResult, charts: boolean): Promise<ReportBlock[]> {
  const tr = (k: string, v?: Record<string, string | number>) => t(k, v)
  const blocks: ReportBlock[] = [{ kind: 'heading', text: t('flow.tab.flow') },
    { kind: 'kv', title: t('flow.x.chain'), rows: res.jobs.map((j) => [j.label, j.steps.join(' → ') || '—'] as [string, string]) }]
  const fb = useBatchFlow.getState()
  const batch = flowBatch(res, fb.flow, fb.groupEdits)               // the batch blocks and groups as the screen shows them (#188, #189)
  const cols = tableColumns(tr, res, batch)
  const hasGroups = Object.values(batch.groups).some(Boolean)
  const anyCal = res.files.some((f) => fileCalibrated(res, f.audio_id))
  const uncal = (id: string) => anyCal && !fileCalibrated(res, id)
  if (cols.columns.length) {
    // one table per group of columns, so a wide set of values still fits the page
    for (let i = 0; i < cols.columns.length; i += MAX_TABLE_COLS - 1) {
      const part = cols.columns.slice(i, i + MAX_TABLE_COLS - 1)
      blocks.push({ kind: 'table', title: i === 0 ? t('flow.values') : undefined, head: [t('flow.x.file'), ...part.map((c) => `${c.label}${c.unit ? ` (${c.unit})` : ''}`)],
        rows: res.files.slice(0, MAX_TABLE_ROWS).map((f, fi) => [`${fileStyle(fi).letter} · ${f.name}${uncal(f.audio_id) ? ` (${t('flow.uncalShort')})` : ''}${hasGroups && batch.groups[f.audio_id] ? ` [${batch.groups[f.audio_id]}]` : ''}`,
          ...part.map((c) => { const v = cols.values[f.audio_id]?.[c.key] ?? null; return c.pass ? passText(tr, v) : v })]),
        numeric: [false, ...part.map((c) => !c.pass)] })
    }
  }
  // the verdict of each file that did not pass, and why (#200); the cells computed on a shorter stretch (#206)
  const notPassed = res.files.filter((f) => batch.verdicts[f.audio_id] && batch.verdicts[f.audio_id].pass !== true)
  if (notPassed.length) blocks.push({ kind: 'kv', title: t('flow.verdict'), rows: notPassed.map((f) => [`${fileStyle(res.files.indexOf(f)).letter} · ${f.name}`, verdictWhy(tr, res, batch, f.audio_id)] as [string, string]) })
  const fitted = res.files.filter((f) => fittedText(res, f.audio_id))
  if (fitted.length) blocks.push({ kind: 'kv', title: t('flow.fittedCol'), rows: fitted.map((f) => [f.name, fittedText(res, f.audio_id)] as [string, string]) })
  // #216: the warnings and notes in full, and every block's parameters
  const warned = res.files.map((f) => [f.name, fileWarnings(tr, res, batch, f.audio_id).join(' | ')] as [string, string]).filter((r) => r[1])
  if (warned.length) blocks.push({ kind: 'kv', title: t('flow.x.warnings'), rows: warned })
  const noted = res.files.map((f) => [f.name, fileNotes(res, f.audio_id).join(' | ')] as [string, string]).filter((r) => r[1])
  if (noted.length) blocks.push({ kind: 'kv', title: t('flow.x.notes'), rows: noted })
  blocks.push({ kind: 'kv', title: t('flow.x.flowSheet'), rows: flowParamsRows(res, tr, batch).map(([w, b, p]) => [`${w} · ${b}`, p] as [string, string]) })
  for (const l of batch.limits) {
    const fail = l.files.filter((f) => f.pass === false).length
    // every limit with its whole definition (#207), so the report says what was checked
    blocks.push({ kind: 'kv', title: limitName(tr, res, l, batch.limits), rows: [[t('flow.lim.col.def'), limitDefinition(tr, res, l)] as [string, string], ...(l.problem
      ? [[t('flow.lim.title'), t('flow.lim.problem.' + l.problem)]]
      : [[t('flow.lim.ok'), String(l.files.filter((f) => f.pass === true).length)], [t('flow.lim.fail'), String(fail)],
        [t('flow.lim.col.none'), String(l.files.filter((f) => f.pass == null).length)]]) as [string, string][]] })
  }
  if (charts) {
    const Plotly = (await import('plotly.js-cartesian-dist-min')).default as any
    const height = 360
    for (const ch of flowCharts(res)) {
      const index = Object.fromEntries(res.files.map((f, i) => [f.audio_id, i]))
      const data = ch.series.map((s) => {
        const st = fileStyle(index[s.audio_id])
        const mark = ch.series.some((o) => o.calibrated) && !s.calibrated ? ` (${t('flow.uncalShort')})` : ''
        return { x: s.x, y: s.y, name: `${st.letter} · ${s.name}${mark}`, type: 'scatter', mode: ch.kind === 'stem' ? 'markers' : 'lines',
          line: { color: st.color, dash: st.dash, width: 1.5, shape: ch.kind === 'bands' ? 'hvh' : 'linear' }, marker: { color: st.color, size: 5 }, connectgaps: ch.kind === 'line' }
      }) as any[]
      const sets = batch.stats[ch.id]?.sets ?? []
      if (sets.length || batch.limits.some((l) => l.chartId === ch.id)) {
        const fig = await import('../pages/Batch/flow/statFigure')
        const gi = (g: string) => Math.max(0, batch.groupNames.indexOf(g))
        data.push(...fig.statTraces(sets, String(batch.stats[ch.id]?.block.params.band ?? 'std'), (s) => (s.group ? fig.groupColor(gi(s.group)) : fig.BATCH_COLOR), (s) => setName(tr, s), ch.kind === 'bands', ch.unit))
        for (const l of batch.limits.filter((x) => x.chartId === ch.id)) data.push(...fig.limitTraces(l, limitName(tr, res, l, batch.limits), ch.kind === 'bands', ch.unit))
      }
      const title = chartTitle(tr, res, ch)
      const layout = { width: CHART_WIDTH, height, autosize: false, margin: { l: 60, r: 16, t: 36, b: 70 }, title: { text: title },
        showlegend: true, legend: { orientation: 'h', y: -0.22 },
        xaxis: { title: { text: serverText(tr, ch.x_label) }, type: ch.x_scale === 'log' ? 'log' : 'linear' },
        yaxis: { title: { text: `${serverText(tr, ch.y_label)}${ch.unit ? ` (${ch.unit})` : ''}` } } }
      try {
        const src: string = await Plotly.toImage(lightFigure(data, layout), { format: 'png', width: CHART_WIDTH, height, scale: 2 })
        blocks.push({ kind: 'image', src, alt: title, width: CHART_WIDTH, height })
      } catch { /* left out */ }
    }
    // the 2D maps of the order analyses (#187), one image per file (at most 8 per map), the batch's colour range
    const { mapTraces, mapLayout } = await import('../pages/Batch/flow/mapFigure')
    for (const set of flowMaps(res)) {
      for (let i = 0; i < Math.min(set.files.length, 8); i++) {
        const f = set.files[i]
        const title = `${res.jobs.find((j) => j.id === set.jobId)?.label ?? ''} · ${t(set.key === 'freq_map' ? 'flow.map.freq' : 'flow.map.order')} · ${fileStyle(res.files.findIndex((x) => x.audio_id === f.audio_id)).letter} · ${f.name}`
        const layout = { ...mapLayout(set, tr), width: CHART_WIDTH, height, autosize: false, margin: { l: 60, r: 16, t: 36, b: 50 }, title: { text: title } }
        try {
          const src: string = await Plotly.toImage(lightFigure(mapTraces(set, i, useStore.getState().orderParams?.cmap, t('flow.map.orderLine')), layout), { format: 'png', width: CHART_WIDTH, height, scale: 2 })
          blocks.push({ kind: 'image', src, alt: title, width: CHART_WIDTH, height })
        } catch { /* left out */ }
      }
    }
  }
  return blocks
}

/** The report of the processing flow alone (the button of the Flow tab). */
export async function buildFlowReport(res: FlowResult, opts: ReportOptions): Promise<ReportDoc> {
  const blocks = await flowReportBlocks(res, opts.charts)
  if (opts.provenance) {
    const md = await fetchMetadata(useStore.getState().sessionId, res.files.map((f) => f.audio_id), flowMeta(res, t, metricChannel))
    blocks.push(...provenanceBlock(md.rows))
  }
  return docFrame(opts, t('rep.batchSubtitle', { n: res.files.length }), blocks)
}

// ─── Output ──────────────────────────────────────────────────────────────────────────────────────────────────────

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Saves the report as one HTML file. */
export function saveReportHtml(doc: ReportDoc) {
  download(new Blob([renderReportHtml(doc)], { type: 'text/html;charset=utf-8' }), reportFileName(doc.title))
}

let pdfFonts: Promise<{ regular: string; bold: string }> | null = null

async function fontBase64(url: string): Promise<string> {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`font ${r.status}`)
  const bytes = new Uint8Array(await r.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** A GIF or WebP logo redrawn as PNG (jsPDF embeds PNG and JPEG as they are); null when it cannot be read. */
function logoForPdf(src: string | null | undefined): Promise<string | null> {
  if (!isSafeImage(src)) return Promise.resolve(null)
  if (/^data:image\/(png|jpeg);/.test(src)) return Promise.resolve(src)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.naturalWidth; c.height = img.naturalHeight
      const g = c.getContext('2d')
      if (!g) { resolve(null); return }
      g.drawImage(img, 0, 0)
      resolve(c.toDataURL('image/png'))
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** Saves the report as a PDF file made in this browser (no print dialog, so it works the same on a phone). */
export async function saveReportPdf(doc: ReportDoc) {
  pdfFonts ??= Promise.all([fontBase64(pdfFontUrl), fontBase64(pdfFontBoldUrl)]).then(([regular, bold]) => ({ regular, bold }))
  const [{ renderReportPdf }, fonts, logo] = await Promise.all([import('../utils/reportPdf'), pdfFonts.catch((e) => { pdfFonts = null; throw e }), logoForPdf(doc.logo)])
  const bytes = renderReportPdf({ ...doc, logo }, fonts)
  download(new Blob([bytes], { type: 'application/pdf' }), reportFileName(doc.title, 'pdf'))
}

/** Opens the browser's print dialog on the report (choose "Save as PDF" there), from a hidden frame of this page. */
export function printReport(doc: ReportDoc): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    frame.srcdoc = renderReportHtml(doc)
    frame.onload = () => {
      const w = frame.contentWindow
      if (!w) { frame.remove(); resolve(); return }
      const images = Array.from(w.document.images)
      Promise.all(images.map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r })))).then(() => {
        w.focus()
        w.print()
        setTimeout(() => { frame.remove(); resolve() }, 1000)
      })
    }
    document.body.appendChild(frame)
  })
}
