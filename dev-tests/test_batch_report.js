// The Batch report sections (issue #52): pages/Batch/batchReport.ts. Bar figure with limits, correlation pairs against
// utils/stats, ranking with ties and the table order, pass/fail per limit, the model formulas, the skipped list.
const { loadTs, check, done } = require('./ts_load')
const B = loadTs('pages/Batch/batchReport.ts')
const S = loadTs('utils/stats.ts')

const tr = (k, v) => (v ? `${k}${JSON.stringify(v)}` : k)
const cols = [
  { key: 'loudness_zwk', label: 'Loudness ZWK', short: 'N', unit: 'sone', kind: 'metric' },
  { key: 'sharpness_din', label: 'Sharpness DIN', short: 'S', unit: 'acum', kind: 'metric' },
  { key: 'annoyance_zwk', label: 'ZWK', short: 'PA', unit: 'AU', kind: 'annoyance' },
  { key: 'model_ab12cd', label: 'Meu modelo', short: 'M', unit: '', kind: 'model' },
  { key: 'empty', label: 'Vazia', short: 'V', unit: '', kind: 'metric' },
]
const N = [10, 12, 8, 15, 12, 9], Sh = [1.5, 1.8, 1.2, 2.1, 1.7, null], PA = [20, 25, 15, 32, 25, 18]
const rows = N.map((n, i) => ({ audio_id: 'id' + i, name: `s${i + 1}.wav`, section: null, calSens: null, uncalibrated: true,
  loudness_zwk: n, sharpness_din: Sh[i], annoyance_zwk: PA[i], model_ab12cd: n * 2, empty: i === 0 ? 1 : null }))

check('usable columns: one with a single value left out', B.reportColumns(rows, cols).map((c) => c.key).join() === 'loudness_zwk,sharpness_din,annoyance_zwk,model_ab12cd')

const lim = { min: null, max: 12 }
const fig = B.barFigure(rows, cols[0], lim)
check('bar: one bar per file, names without extension', fig.data[0].x.join() === 's1,s2,s3,s4,s5,s6' && fig.data[0].y[3] === 15)
check('bar: failing bar red and hatched', fig.data[0].marker.color[3] === '#d64545' && fig.data[0].marker.pattern.shape[3] === '/' && fig.data[0].marker.pattern.shape[0] === '')
check('bar: limit line', fig.layout.shapes.length === 1 && fig.layout.shapes[0].y0 === 12 && fig.layout.shapes[0].line.dash === 'dash')
check('bar: white paper', fig.layout.paper_bgcolor === '#ffffff' && fig.layout.yaxis.title.text === 'Loudness ZWK (sone)')
check('bar: no limit, no line, all teal', B.barFigure(rows, cols[0], undefined).layout.shapes.length === 0 && B.barFigure(rows, cols[0], undefined).data[0].marker.color.every((c) => c === '#3f9c84'))
check('bar: annoyance column amber', B.barFigure(rows, cols[2], undefined).data[0].marker.color[0] === '#e08a2c')

const corr = B.correlationBlocks(rows, cols, tr)
const table = corr[1]
check('correlation: 6 pairs of 4 columns', table.rows.length === 6)
const P = S.correlationMatrix([N, Sh], 'pearson')
const first = table.rows[0]
check('correlation: first pair N × S, n = 5 (one missing)', first[0] === 'Loudness ZWK' && first[1] === 'Sharpness DIN' && first[2] === 5)
check('correlation: r matches utils/stats', Math.abs(first[3] - P.r[0][1]) < 1e-3)
const nPa = table.rows.find((r) => r[0] === 'Loudness ZWK' && r[1] === 'ZWK')
check('correlation: significant pair marked', nPa && table.marks[3][table.rows.indexOf(nPa)] === 'pass')
check('correlation: CI text', typeof first[5] === 'string' && first[5].includes('…'))
check('correlation: few files warning (6 < 5? no)', !table.note.includes('fewFiles'))
const corrPt = B.correlationBlocks(rows, cols, tr, 'pt-BR')[1]
check('correlation: CI written with the language decimal sign', corrPt.rows.every((r) => r[5] == null || !/\d\.\d/.test(r[5])))
check('correlation: too few files → none', B.correlationBlocks(rows.slice(0, 2), cols, tr).length === 0)
check('correlation: under 5 files warns', B.correlationBlocks(rows.slice(0, 4), cols, tr)[1].note.startsWith('batch.corr.fewFiles'))

let rk = B.rankingBlocks(rows, cols, null, tr)[1]
check('ranking: default = first non-metric column (ZWK), largest first', rk.head[2] === 'ZWK (AU)' && rk.rows[0][1] === 's4.wav' && rk.rows[0][0] === 1)
check('ranking: ties share the position', rk.rows[1][0] === 2 && rk.rows[2][0] === 2 && rk.rows[3][0] === 4)
rk = B.rankingBlocks(rows, cols, { key: 'sharpness_din', dir: 'asc' }, tr)[1]
check('ranking: follows the table sort (ascending)', rk.rows[0][1] === 's3.wav' && rk.note.includes('rep.b.rankAsc'))
check('ranking: file without value named', rk.rows.length === 5 && rk.note.includes('s6.wav'))

const lb = B.limitBlocks(rows, cols, { loudness_zwk: lim, sharpness_din: { min: 1.3, max: null } }, ['loudness_zwk', 'sharpness_din'], 'pt-BR', tr)[1]
check('limits: one row per limited column', lb.rows.length === 2)
check('limits: N ≤ 12 → 5 pass, 1 fail (s4)', lb.rows[0][2] === 5 && lb.rows[0][3] === 1 && lb.rows[0][5] === 's4.wav')
check('limits: missing value counted', lb.rows[1][4] === 1 && lb.rows[1][5] === 's3.wav')
check('limits: total line', lb.note.includes('"fail":2'))
check('limits: every file judged: no "not judged" column', lb.head.length === 6 && !lb.head.includes('tg.notJudged'))
const uncal = rows.map((_, i) => (i === 1 ? { loudness_zwk: 'uncal' } : {}))     // the second file has no calibration (#409)
const lbu = B.limitBlocks(rows, cols, { loudness_zwk: lim }, ['loudness_zwk'], 'pt-BR', tr, undefined, uncal)[1]
check('limits: a value not judged has its own column and is neither pass nor missing', lbu.head[4] === 'tg.notJudged' && lbu.head[5] === 'pp.batch.incomplete'
  && lbu.rows[0][2] === 4 && lbu.rows[0][3] === 1 && lbu.rows[0][4] === 1 && lbu.rows[0][5] === 0 && lbu.note.includes('"all":4'), JSON.stringify(lbu.rows))
const figu = B.barFigure(rows, cols[0], lim, rows, uncal)
check('bars: a value not judged is grey, not teal nor red', figu.data[0].marker.color[1] !== figu.data[0].marker.color[0] && figu.data[0].marker.pattern.shape[1] === '')
check('limits: none set → nothing', B.limitBlocks(rows, cols, {}, [], 'pt-BR', tr).length === 0)

const fb = B.formulaBlocks(cols, ['zwk', 'sil'], [{ id: 'ab12cd', name: 'Meu modelo', unit: 'u', intercept: 1, weights: { loudness_zwk: 2 }, on: true }], (k) => ({ loudness_zwk: 'N' })[k] ?? k, (s) => s, 'pt-BR', tr)
check('formulas: annoyance in fixed order, then the user model', fb[1].rows.map((r) => r[0]).join('|') === 'rep.b.f.sil.name|rep.b.f.zwk.name|Meu modelo (u)' && fb[1].rows[2][1] === '1 + 2·N')
check('formulas: none → nothing', B.formulaBlocks(cols.slice(0, 2), [], [], (k) => k, (s) => s, 'pt-BR', tr).length === 0)

const sk = B.skippedBlocks([{ name: 'a.wav', metric: 'loudness_ecma', reason: 'memória' }, { name: 'b.wav', metric: 'ipm', reason: 'erro', failed: true }], (k) => k.toUpperCase(), tr)[1]
check('skipped: rows with status and reason', sk.rows[0].join('|') === 'a.wav|LOUDNESS_ECMA|rep.b.notRun|memória' && sk.rows[1][2] === 'rep.b.failed' && sk.marks[2][1] === 'fail')
check('skipped: none → nothing', B.skippedBlocks([], (k) => k, tr).length === 0)
done()
