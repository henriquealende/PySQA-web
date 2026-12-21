// Batch processing flow (#174-#177): utils/batchFlow.ts (pure) — jobs, requests, validation, results as charts and columns,
// the delta against A, the file format and the editing helpers. Run: node dev-tests/test_batch_flow.js (after npm ci in frontend/).
const { loadTs, check, close, done } = require('./ts_load')
const F = loadTs('utils/batchFlow.ts')

// ── Jobs: an analysis gets the trunk and the processing blocks above it in its branch
const w = F.newBlock('weighting', { curve: 'A' }), hp = F.newBlock('filter', { kind: 'highpass', f1: 60 })
const oct = F.newBlock('octave'), ord = F.newBlock('orders', { cuts: '2, 4' }), win = F.newBlock('window'), met = F.newBlock('metric', { key: 'loudness_zwk' })
const flow = { tacho: 1, trunk: [w], branches: [{ id: 'r1', name: 'Ordens', blocks: [hp, ord, win, met] }, { id: 'r2', name: '', blocks: [oct] }] }
const jobs = F.flowJobs(flow)
check('one job per analysis, in order', jobs.map(j => j.analysis.type).join() === 'orders,metric,octave', jobs.map(j => j.analysis.type))
check('orders get trunk + high-pass', jobs[0].steps.map(s => s.type).join() === 'weighting,filter')
check('the metric after the window gets trunk + high-pass + window (the order map in between is not a step)', jobs[1].steps.map(s => s.type).join() === 'weighting,filter,window')
check('a second branch gets only the trunk', jobs[2].steps.map(s => s.type).join() === 'weighting' && jobs[2].branchIndex === 1)

// ── Request body
const body = F.jobRequest(jobs[0], { channel: 0, tacho: 1, section: [1, 5], fieldType: 'free', precision: 'exact' })
check('request: steps, analysis, tachometer, section', body.steps.length === 2 && body.analysis.type === 'orders' && body.tacho_channel === 1 && body.t0 === 1 && body.t1 === 5)
check('request: automatic RPM step is left out', !('rpm_step' in body.analysis.params))
check('request: cuts stay text', body.analysis.params.cuts === '2, 4')
const b2 = F.jobRequest(jobs[1], { channel: 2, tacho: 1, section: null, fieldType: 'diffuse', precision: 'fast' })
check('request: no tachometer for a metric, no section, field type', b2.tacho_channel === null && !('t0' in b2) && b2.field_type === 'diffuse' && b2.channel === 2)
const snd = F.jobRequest({ ...jobs[0], analysis: { ...ord, params: { ...ord.params, rpm_source: 'sound' } } }, { channel: 0, tacho: 1, section: null, fieldType: 'free', precision: 'exact' })
check('request: RPM from the sound sends no tachometer', snd.tacho_channel === null)
const strNum = F.jobRequest({ ...jobs[2], steps: [{ id: 'x', type: 'gain', params: { db: '6' } }] }, { channel: 0, tacho: null, section: null, fieldType: 'free', precision: 'exact' })
check('request: a number typed as text becomes a number', strNum.steps[0].params.db === 6)

// ── Validation
check('a valid flow has no errors', F.validateFlow(flow).length === 0, JSON.stringify(F.validateFlow(flow)))
check('no analysis', F.validateFlow({ tacho: null, trunk: [], branches: [{ id: 'a', name: '', blocks: [w] }] })[0].key === 'flow.err.noAnalysis')
check('orders from the tachometer with no tachometer channel', F.validateFlow({ ...flow, tacho: null }).some(e => e.key === 'flow.err.noTacho'))
check('orders without cuts', F.validateFlow({ ...flow, branches: [{ id: 'a', name: '', blocks: [F.newBlock('orders', { cuts: ' , ' })] }] }).some(e => e.key === 'flow.err.noCuts'))
check('band-pass with f2 <= f1', F.validateFlow({ ...flow, trunk: [F.newBlock('filter', { kind: 'bandpass', f1: 500, f2: 100 })] }).some(e => e.key === 'flow.err.band'))
check('too many steps', F.validateFlow({ tacho: null, trunk: Array.from({ length: 13 }, () => F.newBlock('gain')), branches: [{ id: 'a', name: '', blocks: [oct] }] }).some(e => e.key === 'flow.err.tooManySteps'))

// ── Estimate: metrics from the server model, quick analyses from a fixed rate, 96 kHz costs twice
const est = (j, d, fs, m) => F.jobSeconds(j, d, fs, m).s
check('metric estimate uses the model', close(est(jobs[1], 10, 48000, () => 30), 30 + 3 * 0.02 * 10, 1e-9))
check('unknown metric time: a guess, flagged', F.jobSeconds(jobs[1], 10, 48000, () => null).known === false)
check('quick analysis at 96 kHz costs twice the 48 kHz one', close(est(jobs[2], 10, 96000, () => null) - 0.2, 2 * (est(jobs[2], 10, 48000, () => null) - 0.2), 1e-9))

// ── Results: charts and the delta
const ans = (id, name, y, scal) => ({ ok: true, answer: { audio_id: id, name, analysis: 'octave', duration_s: 1, calibrated: true, steps: [],
  curves: [{ key: 'octave', label: '1/3 octave', x: [100, 200, 400], y, x_label: 'Hz', y_label: 'L', unit: 'dB', x_scale: 'log', kind: 'bands', delta: 'diff' }],
  scalars: [{ key: 'total_db', label: 'Total level', value: scal, unit: 'dB' }] } })
const res = {
  jobs: [{ id: oct.id, branchIndex: 1, type: 'octave', label: '1/3', steps: ['A'] }],
  files: [{ audio_id: 'a', name: 'A' }, { audio_id: 'b', name: 'B' }, { audio_id: 'c', name: 'C' }],
  cells: { [oct.id]: { a: ans('a', 'A', [50, 60, 70], 72), b: ans('b', 'B', [52, null, 71], 73.5), c: { ok: false, error: 'too long' } } },
  ranAt: 0, flow,
}
const charts = F.flowCharts(res)
check('one chart per curve key, one series per file that answered', charts.length === 1 && charts[0].series.length === 2, charts.length)
const d = F.deltaSeries(charts[0])
check('delta: A is 0, B minus A, gaps stay gaps', d[0].y.join() === '0,0,0' && d[1].y[0] === 2 && d[1].y[1] === null && d[1].y[2] === 1, JSON.stringify(d.map(s => s.y)))
const other = { ...charts[0], series: [charts[0].series[0], { audio_id: 'z', name: 'Z', x: [150, 300], y: [10, 20], unit: 'dB', calibrated: true }] }
const di = F.deltaSeries(other)
check('delta on A\'s axis: interpolated, null outside', di[1].y[0] === null && close(di[1].y[1], 13.3333 - 60, 1e-3) && di[1].y[2] === null, JSON.stringify(di[1].y))

// ── Columns
const cols = F.flowColumns(res)
check('a column per job and scalar, labelled by the job', cols.columns.length === 1 && cols.columns[0].label === '1/3 · Total level' && F.isFlowColumn(cols.columns[0].key))
check('values per file (a failed file has none)', cols.values.a[cols.columns[0].key] === 72 && cols.values.b[cols.columns[0].key] === 73.5 && !cols.values.c)

// ── File format
const text = F.serializeFlow(flow)
const back = F.parseFlow(text)
check('round trip keeps blocks, params, ids and the tachometer', JSON.stringify(back) === JSON.stringify(flow), text.slice(0, 200))
const thrown = (input) => { try { F.parseFlow(input); return '' } catch (e) { return e.message } }
check('not JSON', thrown('{nope') === 'flow.err.json')
check('another format', thrown(JSON.stringify({ format: 'other', version: 1, flow })) === 'flow.err.format')
check('a newer version', thrown(JSON.stringify({ format: F.BATCH_FLOW_FORMAT, version: 99, flow })) === 'flow.err.newer')
check('an unknown block', thrown({ tacho: null, trunk: [], branches: [{ id: 'a', blocks: [{ id: 'x', type: 'rm -rf' }] }] }) === 'flow.err.block')
check('an analysis in the trunk is refused', thrown({ tacho: null, trunk: [{ id: 'x', type: 'octave' }], branches: [{ id: 'a', blocks: [] }] }) === 'flow.err.block')
const clamp = F.parseFlow({ tacho: '3', trunk: [{ id: '../evil', type: 'gain', params: { db: 900, extra: 'x' } }], branches: [{ id: 'a', blocks: [{ id: 'm', type: 'metric', params: { key: 'nope' } }, { id: 'f', type: 'filter', params: { kind: 'notch', order: '8' } }] }] })
check('values clamped, unknown params dropped, unsafe ids replaced', clamp.trunk[0].params.db === 60 && !('extra' in clamp.trunk[0].params) && /^[A-Za-z0-9_-]+$/.test(clamp.trunk[0].id) && clamp.tacho === 3)
check('unknown metric and option fall back to the defaults, a numeric option stays a number', clamp.branches[0].blocks[0].params.key === 'loudness_zwk' && clamp.branches[0].blocks[1].params.kind === 'highpass' && clamp.branches[0].blocks[1].params.order === 8)
const dup = F.parseFlow({ tacho: null, trunk: [{ id: 'same', type: 'gain' }], branches: [{ id: 'same', blocks: [{ id: 'same', type: 'octave' }] }] })
check('duplicate ids are made unique', new Set([dup.trunk[0].id, dup.branches[0].id, dup.branches[0].blocks[0].id]).size === 3)
check('the default flow is valid and warns nothing', F.validateFlow(F.defaultFlow()).length === 0 && F.flowWarnings(F.defaultFlow()).length === 0 && F.parseFlow(F.serializeFlow(F.defaultFlow())).branches.length === 2)
check('the default flow: no weighting before the loudness, the 1/3 octave weighted inside', (() => { const j = F.flowJobs(F.defaultFlow())
  const lj = j.find(x => x.analysis.type === 'metric'), oj = j.find(x => x.analysis.type === 'octave')
  return lj && !lj.steps.some(s => s.type === 'weighting') && oj && oj.analysis.params.weighting === 'A' })())
// a weighting before a metric, or before a weighted 1/3 octave, is advised against (the flow still runs)
const wFlow = { tacho: null, trunk: [F.newBlock('weighting', { curve: 'A' })], branches: [{ id: 'r1', name: '', blocks: [F.newBlock('metric', { key: 'loudness_zwk' }), F.newBlock('octave', { weighting: 'A' }), F.newBlock('octave', { weighting: 'Z' }), F.newBlock('spectrum')] }] }
const ws = F.flowWarnings(wFlow)
check('warning: weighting before a metric and before a weighted 1/3 octave, not before Z bands or a spectrum',
  ws.length === 2 && ws[0].key === 'flow.warn.weightMetric' && ws[0].vars.metric === 'loudness_zwk' && ws[1].key === 'flow.warn.weightTwice' && F.validateFlow(wFlow).length === 0)
check('a Z weighting block warns nothing', F.flowWarnings({ ...wFlow, trunk: [F.newBlock('weighting', { curve: 'Z' })] }).length === 0)

// ── Editing
let f2 = F.insertBlock(flow, { where: 'trunk' }, 1, F.newBlock('gain', { db: 3 }))
check('insert in the trunk', f2.trunk.length === 2 && f2.trunk[1].type === 'gain')
check('an analysis cannot go in the trunk', F.insertBlock(flow, { where: 'trunk' }, 0, F.newBlock('octave')).trunk.length === 1)
f2 = F.moveBlock(f2, f2.trunk[1].id, -1)
check('move up', f2.trunk[0].type === 'gain')
f2 = F.updateBlock(f2, hp.id, { f1: 80 })
check('update keeps the other params', F.findBlock(f2, hp.id).block.params.f1 === 80 && F.findBlock(f2, hp.id).block.params.kind === 'highpass')
f2 = F.removeBlock(f2, hp.id)
check('remove', !F.findBlock(f2, hp.id))
check('chain to an analysis', F.chainTo(flow, met.id).map(b => b.type).join() === 'weighting,filter,window,metric')
let f3 = F.addBranch(flow, 'x')
check('add / rename / remove a branch', f3.branches.length === 3 && F.renameBranch(f3, 2, 'y').branches[2].name === 'y' && F.removeBranch(f3, 2).branches.length === 2)
check('the last branch cannot be removed', F.removeBranch({ ...flow, branches: [flow.branches[0]] }, 0).branches.length === 1)
check('every block has a definition with defaults for its fields', F.FLOW_BLOCKS.every(b => b.fields.every(f => f.key in b.defaults)))

// A result read back from a project file (#176)
const saved = { jobs: [{ id: oct.id, branchIndex: 0, type: 'octave', label: 'x', steps: ['A'] }, { id: 'bad id!', type: 'x' }],
  files: [{ audio_id: 'aaaaaaaa01', name: 'a.wav' }, { audio_id: 'zzzzzzzz09', name: 'z.wav' }],
  cells: { [oct.id]: { aaaaaaaa01: { ok: true, answer: { name: 'a.wav', curves: [{ key: 'bands', x: [1, 2, 'x'], y: [3, null, 5], kind: '<script>' }, { key: 'bad', x: [1], y: [] }],
    scalars: [{ key: 'total_db', value: 'NaN' }, { key: 'k', value: 70 }] } }, zzzzzzzz09: { ok: true, answer: {} } } },
  ranAt: 5, flow: JSON.parse(F.serializeFlow(flow)) }
const fr = F.parseFlowResult(saved, new Set(['aaaaaaaa01']))
const cell = fr && fr.cells[oct.id].aaaaaaaa01
check('saved result: jobs with unsafe ids and unknown files dropped', fr && fr.jobs.length === 1 && fr.files.length === 1 && !fr.cells[oct.id].zzzzzzzz09)
check('saved result: curves cleaned (numbers only, matched lengths, known kinds)', cell.ok && cell.answer.curves.length === 1 && cell.answer.curves[0].x[2] === null && cell.answer.curves[0].kind === 'line')
check('saved result: non-numeric scalars become null', cell.answer.scalars[0].value === null && cell.answer.scalars[1].value === 70)
check('saved result: garbage refused', F.parseFlowResult({ jobs: 3 }, new Set()) === null && F.parseFlowResult({ ...saved, flow: { format: 'x' } }, new Set(['aaaaaaaa01'])) === null)
check('saved result: charts drawn from it', F.flowCharts(fr).length === 1)

// Vold-Kalman block (#177)
const vkb = F.newBlock('vk', { orders: '2', mode: 'remove' })
const vkFlow = { tacho: 1, trunk: [vkb], branches: [{ id: 'r1', name: '', blocks: [F.newBlock('metric', { key: 'level_laf' })] }] }
const vkReq = F.jobRequest(F.flowJobs(vkFlow)[0], { channel: 0, tacho: 1, section: null, fieldType: 'free', precision: 'exact' })
check('VK in the trunk: the tachometer goes with a metric job, orders stay text', vkReq.tacho_channel === 1 && vkReq.steps[0].params.orders === '2' && vkReq.steps[0].params.mode === 'remove' && vkReq.steps[0].params.bandwidth === 5)
check('VK from the sound: no tachometer sent', F.jobRequest(F.flowJobs({ ...vkFlow, trunk: [F.newBlock('vk', { rpm_source: 'sound' })] })[0], { channel: 0, tacho: 1, section: null, fieldType: 'free', precision: 'exact' }).tacho_channel === null)
check('VK needs a tachometer channel and an order', F.validateFlow({ ...vkFlow, tacho: null }).some(e => e.key === 'flow.err.noTacho')
  && F.validateFlow({ ...vkFlow, trunk: [F.newBlock('vk', { orders: ' ' })] }).some(e => e.key === 'flow.err.noVkOrders'))
check('VK makes the estimate grow with the orders', F.jobSeconds(F.flowJobs({ ...vkFlow, trunk: [F.newBlock('vk', { orders: '1,2,3' })] })[0], 10, 48000, () => 1).s > F.jobSeconds(F.flowJobs(vkFlow)[0], 10, 48000, () => 1).s)
check('VK survives a save and open', F.parseFlow(F.serializeFlow(vkFlow)).trunk[0].type === 'vk')

// Excel of a run (#177)
const X = loadTs('pages/Batch/flow/exportFlow.ts')
const used = new Set()
check('sheet names: forbidden characters out, 31 characters, unique', X.sheetName('Ordem 2 / RPM: [x]', used) === 'Ordem 2 RPM x' && X.sheetName('Ordem 2 / RPM: [x]', used) === 'Ordem 2 RPM x (2)'
  && X.sheetName('a'.repeat(40), used).length === 31 && X.sheetName('a'.repeat(40), used).length === 31 && used.size === 4)
const okAns = (id, ys, x = [100, 200]) => ({ ok: true, answer: { audio_id: id, name: id, curves: [{ key: 'bands', label: 'L', x, y: ys, x_label: 'Frequency (Hz)', y_label: 'Level', unit: 'dB', x_scale: 'log', kind: 'bands', delta: 'diff' }],
  scalars: [{ key: 'total_db', label: 'Total', value: ys[0], unit: 'dB' }] } })
const run = { jobs: [{ id: 'o1', branchIndex: 0, type: 'octave', label: 'Oitava', steps: ['A'] }], files: [{ audio_id: 'f1', name: 'x.wav' }, { audio_id: 'f2', name: 'x.wav' }],
  cells: { o1: { f1: okAns('f1', [60, 61]), f2: okAns('f2', [70, 71]) } }, ranAt: 1, flow }
const tt = (k) => k
const sh = X.flowSheets(run, tt, c => 'Oitava', (k, l) => l)
check('Excel: a values sheet and one sheet per chart', sh.length === 3 && sh[0].sheet_name === 'flow.x.values' && sh[1].sheet_name === 'Oitava' && sh[2].sheet_name === 'flow.x.flowSheet')
check('Excel: one column per file, same names kept apart', Object.keys(sh[1].columns).length === 3 && sh[1].columns['x.wav (dB)'][1] === 61 && sh[1].columns['x.wav (dB) (2)'][0] === 70)
check('Excel: single values per file, after the calibration column', Object.values(sh[0].columns)[2].join() === '60,70' && Object.keys(sh[0].columns)[1] === 'flow.x.calibrated')
const run2 = { ...run, cells: { o1: { f1: okAns('f1', [60, 61]), f2: okAns('f2', [70, 71, 72], [100, 200, 400]) } } }
check('Excel: files on another x axis get their own x column', Object.keys(X.flowSheets(run2, tt, () => 'O', (k, l) => l)[1].columns).length === 4)
const meta = X.flowMeta(run, tt, () => 1)
check('Excel metadata: chain of each analysis, channel of each file', meta.extra.some(r => r[0] === 'Oitava' && r[1] === 'A') && meta.channels.f2[0] === 1 && meta.metric_keys.includes('loudness_zwk'))

// ── Wave 1 of the NVH review (#180, #181, #185, #190) ──
const ansU = (id, ys, unit, cal) => ({ ok: true, answer: { audio_id: id, name: id, calibrated: cal, curves: [{ key: 'spectrum', label: 'Spectrum', x: [100, 200], y: ys, x_label: 'Frequency (Hz)', y_label: 'Level', unit, x_scale: 'log', kind: 'line', delta: 'diff' }],
  scalars: [{ key: 'peak_db', label: 'Peak level', value: ys[0], unit }] } })
const mixed = { ...run, files: [{ audio_id: 'f1', name: 'cal' }, { audio_id: 'f2', name: 'raw' }, { audio_id: 'f3', name: 'cal2' }],
  cells: { o1: { f1: ansU('f1', [60, 61], 'dB(A)', true), f2: ansU('f2', [-50, -49], 'dBFS(A)', false), f3: ansU('f3', [63, 65], 'dB(A)', true) } } }
const mc = F.flowCharts(mixed)[0]
check('#180: each series keeps its unit and calibration; the chart says it is mixed', mc.series[1].unit === 'dBFS(A)' && !mc.series[1].calibrated && mc.mixed && mc.unit === 'dB(A) / dBFS(A)')
const md = F.deltaSeries(mc)
check('#180: no Δ between a calibrated and an uncalibrated file', md[1].y.every(v => v == null) && md[2].y.join() === '3,4')
const mr = F.deltaSeries(mc, 'f3')
check('#190: Δ against a chosen reference', mr[2].y.join() === '0,0' && mr[0].y.join() === '-3,-4')
check('#180: a column lists every unit of its files', F.flowColumns(mixed).columns[0].unit === 'dB(A) / dBFS(A)')
check('#180: fileCalibrated reads the answers', F.fileCalibrated(mixed, 'f1') && !F.fileCalibrated(mixed, 'f2'))
const mx = X.flowSheets(mixed, tt, () => 'S', (k, l) => l)[1]
check('#180: Excel columns carry each file\'s unit and mark the uncalibrated one', 'raw (dBFS(A)) [flow.uncalShort]' in mx.columns && 'cal (dB(A))' in mx.columns)
const same = F.flowCharts({ ...mixed, cells: { o1: { f1: ansU('f1', [60, 61], 'dB SPL', true), f3: ansU('f3', [63, 65], 'dB SPL', true) } } })[0]
check('#180: files on one scale are not mixed', !same.mixed && same.unit === 'dB SPL')
const winFlow = { ...F.defaultFlow(), trunk: [F.newBlock('window', { kind: 'hann' })] }
check('#185: a whole-record window before an analysis warns, Tukey does not',
  F.flowWarnings(winFlow).filter(w => w.key === 'flow.warn.window').length === 2 && F.flowWarnings(winFlow)[0].vars.window === 'hann'
  && F.flowWarnings({ ...F.defaultFlow(), trunk: [F.newBlock('window', { kind: 'tukey' })] }).length === 0)
const savedW = F.parseFlowResult(JSON.parse(JSON.stringify({ ...mixed, cells: { o1: { f1: { ok: true, answer: { ...mixed.cells.o1.f1.answer, warnings: ['RPM!'] } } } } })), new Set(['f1']))
check('#182: server warnings survive a saved project', savedW.cells.o1.f1.answer.warnings[0] === 'RPM!')
const L = loadTs('pages/Batch/flow/labels.ts')
check('#181: metric statistics keep their symbol; ISO 532-1 global is the stationary N',
  L.scalarText(tt, 'n5', 'LAF5') === 'LAF5' && L.scalarText(tt, 'max', 'Kmax') === 'Kmax' && L.scalarText(tt, 'max', 'Max') === 'flow.s.max'
  && L.scalarText(tt, 'global', 'Stationary N') === 'flow.s.stationaryN' && L.scalarText(tt, 'global', 'LAeq') === 'LAeq' && L.scalarText(tt, 'global', 'Global') === 'flow.s.global')
// ── Wave 2 (#183, #186, #187)
const mx2 = F.newBlock('metric', { key: 'loudness_zwk', x_rpm: true })
check('#186: a metric × RPM from the tachometer needs it; a plain metric does not',
  F.needsTacho(mx2) && !F.needsTacho(F.newBlock('metric', { key: 'loudness_zwk' })) && !F.needsTacho(F.newBlock('metric', { key: 'loudness_zwk', x_rpm: true, rpm_source: 'sound' })))
const fl2 = { ...F.defaultFlow(), tacho: 1, branches: [{ id: 'r1', name: '', blocks: [mx2] }] }
const rq = F.jobRequest(F.flowJobs(fl2)[0], { channel: 0, tacho: 1, section: null, fieldType: 'free', precision: 'exact' })
const rq0 = F.jobRequest(F.flowJobs({ ...fl2, branches: [{ id: 'r1', name: '', blocks: [F.newBlock('metric', { key: 'loudness_zwk' })] }] })[0], { channel: 0, tacho: 1, section: null, fieldType: 'free', precision: 'exact' })
check('#186: the request carries the tachometer and the RPM settings only when × RPM is on',
  rq.tacho_channel === 1 && rq.analysis.params.x_rpm === true && rq.analysis.params.ppr === 1 && !('rpm_step' in rq.analysis.params)
  && rq0.tacho_channel === null && !('x_rpm' in rq0.analysis.params) && !('ppr' in rq0.analysis.params))
check('#186: × RPM survives a saved flow', F.parseFlow(F.serializeFlow(fl2)).branches[0].blocks[0].params.x_rpm === true)
const mapOf = (z) => ({ key: 'order_map', label: 'Order map', x: [1000, 2000], y: [1, 2, 3], z, x_label: 'RPM', y_label: 'Order', unit: 'dB SPL' })
const resM = { jobs: [{ id: 'j', branchIndex: 0, type: 'orders', label: 'Ordens', steps: [] }], files: [{ audio_id: 'a', name: 'A' }, { audio_id: 'b', name: 'B' }],
  cells: { j: { a: { ok: true, answer: { audio_id: 'a', name: 'A', calibrated: true, curves: [], scalars: [], info: { cut_orders: [2] }, maps: [mapOf([[50, 60], [70, null], [40, 45]])] } },
    b: { ok: true, answer: { audio_id: 'b', name: 'B', calibrated: true, curves: [], scalars: [], maps: [mapOf([[80, 81], [20, 30], [10, 11]])] } } } }, ranAt: 1, flow }
const ms = F.flowMaps(resM)
check('#187: one map set per job and key, every file, one colour range for the batch',
  ms.length === 1 && ms[0].files.length === 2 && ms[0].zmax === 81 && ms[0].zmin === 1 && ms[0].files[0].cuts.join() === '2')
const savedM = F.parseFlowResult(JSON.parse(JSON.stringify(resM)), new Set(['a', 'b']))
check('#187: maps survive a saved project; a map whose rows do not match its axes is dropped',
  savedM.cells.j.a.answer.maps[0].z[1][1] === null
  && F.parseFlowResult({ ...resM, cells: { j: { a: { ok: true, answer: { ...resM.cells.j.a.answer, maps: [mapOf([[1, 2]])] } } } } }, new Set(['a'])).cells.j.a.answer.maps.length === 0)
const FF = loadTs('pages/Batch/flow/flowFit.ts')
const table = { metrics: { loudness_zwk: { fits_s_48k: 30, bound: 'time' } } }
const jobsF = F.flowJobs({ ...F.defaultFlow(), trunk: [F.newBlock('trim', { start_s: 2, end_cut_s: 1 })], branches: [{ id: 'r', name: '', blocks: [F.newBlock('metric', { key: 'loudness_zwk' })] }, { id: 's', name: '', blocks: [F.newBlock('spectrum')] }] })
const filesF = [{ audio_id: 'long', duration_s: 40, sample_rate: 48000 }, { audio_id: 'short', duration_s: 20, sample_rate: 48000 }]
const mf = FF.flowMisfits(table, filesF, jobsF, () => null, 'exact')
check('#183: only the metric cell of the long file does not fit (trims counted)', mf.length === 1 && mf[0].audio_id === 'long' && mf[0].workS === 37 && mf[0].trimS === 3)
const fsec = FF.fittedSection(mf[0], filesF[0], null)
check('#183: the first stretch that fits keeps room for the trims', fsec[0] === 0 && Math.abs(fsec[1] - (28.5 + 3)) < 1e-9, fsec)
check('#183: no limits table, nothing refused', FF.flowMisfits(null, filesF, jobsF, () => null, 'exact').length === 0)
check('#183: a section starts where the file\'s section does', FF.fittedSection(mf[0], filesF[0], [5, 40])[0] === 5)
check('#181: a named branch names its job', L.jobLabel('Sem ordem 24', 'Loudness') === 'Sem ordem 24 · Loudness' && L.jobLabel('  ', 'Loudness') === 'Loudness')
// ── Batch blocks (#188, #189): statistics of the batch and limits, computed in the browser
const B = loadTs('utils/flowBatch.ts')
const octB = F.newBlock('octave'), stB = F.newBlock('stats', { by_group: true, band: 'both', mean: 'auto' })
const limB = F.newBlock('limit', { limit_mode: 'mask', mask: '# f; max; min\n100; 75\n1000; 65,5; 40\n4000; 65' })
const flowB = { tacho: null, trunk: [], groups: 'base, var', branches: [{ id: 'rb', name: '', blocks: [octB, stB, limB] }] }
check('#188: batch blocks are not jobs nor steps', F.flowJobs(flowB).length === 1 && F.flowJobs(flowB)[0].steps.length === 0)
check('#188: a batch block works on the analysis above it', F.batchTarget(flowB, limB.id).id === octB.id)
check('#188: a batch block never goes in the trunk', F.insertBlock(flowB, { where: 'trunk' }, 0, F.newBlock('stats')) === flowB && F.branchOnly('limit') && !F.branchOnly('filter'))
check('#188: without an analysis above it, the flow does not run', F.validateFlow({ ...flowB, branches: [{ id: 'x', name: '', blocks: [F.newBlock('stats'), F.newBlock('octave')] }] }).some(e => e.key === 'flow.err.batchNoAnalysis'))
check('#189: an empty mask and a golden without a name are refused',
  F.validateFlow({ ...flowB, branches: [{ id: 'x', name: '', blocks: [octB, F.newBlock('limit', { mask: 'a;b' })] }] }).some(e => e.key === 'flow.err.noMask')
  && F.validateFlow({ ...flowB, branches: [{ id: 'x', name: '', blocks: [octB, F.newBlock('limit', { limit_mode: 'golden' })] }] }).some(e => e.key === 'flow.err.noGolden'))
check('#188: changing batch blocks or groups needs no new run', F.runSignature(flowB) === F.runSignature({ ...flowB, groups: 'x', branches: [{ ...flowB.branches[0], blocks: [octB] }] })
  && F.runSignature(flowB) !== F.runSignature({ ...flowB, branches: [{ ...flowB.branches[0], blocks: [F.newBlock('spectrum'), stB] }] }))
const backB = F.parseFlow(F.serializeFlow(flowB))
check('#188: the file keeps the batch blocks, the mask and the groups', backB.groups === 'base, var' && backB.branches[0].blocks[2].params.mask === limB.params.mask && backB.branches[0].blocks[1].params.band === 'both')
check('#188: a batch block in the trunk of a file is refused', (() => { try { F.parseFlow({ trunk: [stB], branches: [{ blocks: [] }] }); return false } catch { return true } })())
const mp = F.parseMaskPoints('x;up;lo\n# note\n1000; 65,5; 40\n100;75\n4000;65;-\n2 3 1')
check('#189: mask: header and comments skipped, decimal comma with ";", "-" = no lower, spaces, sorted',
  mp.length === 4 && mp[0].x === 2 && mp[1].x === 100 && mp[2].up === 65.5 && mp[2].lo === 40 && mp[3].lo === null, mp)

const filesB = [{ audio_id: 'b1', name: 'BASE_01.wav' }, { audio_id: 'b2', name: 'base_02.wav' }, { audio_id: 'v1', name: 'var_01.wav' }, { audio_id: 'v2', name: 'var_02.wav' }, { audio_id: 'u', name: 'base_uncal.wav' }]
const gB = B.fileGroups(filesB, 'base, var', { v2: 'outlier' })
check('#188: groups by name (case ignored), a manual choice wins', gB.b1 === 'base' && gB.b2 === 'base' && gB.v1 === 'var' && gB.v2 === 'outlier' && gB.u === 'base')
check('#188: group list in the rule\'s order, then by name', B.groupList(gB, 'var, base').join() === 'var,base,outlier')
check('#188: energy mean of 60 and 70 dB = 67.40 dB; arithmetic otherwise; sample σ',
  Math.abs(B.meanOf([60, 70], true) - 67.4036) < 1e-3 && B.meanOf([1, 3], false) === 2 && Math.abs(B.stdOf([60, 70]) - 7.0711) < 1e-3 && B.stdOf([5]) === null)
const xs = [100, 1000, 4000]
const ansB = (id, y, cal = true) => ({ ok: true, answer: { audio_id: id, name: id, analysis: 'octave', duration_s: 1, calibrated: cal, steps: [], scalars: [],
  curves: [{ key: 'octave', label: '1/3 octave', x: xs, y, x_label: 'Frequency (Hz)', y_label: 'Band level', unit: cal ? 'dB SPL' : 'dBFS', x_scale: 'log', kind: 'bands', delta: 'diff' }] } })
const resB = { jobs: [{ id: octB.id, branchIndex: 0, type: 'octave', label: 'Oct', steps: [] }], files: filesB, ranAt: 0, flow: flowB,
  cells: { [octB.id]: { b1: ansB('b1', [70, 60, 50]), b2: ansB('b2', [72, 62, 52]), v1: ansB('v1', [74, 66, 60]), v2: ansB('v2', [76, 68, 70]), u: ansB('u', [-20, -30, -40], false) } } }
const fbB = B.flowBatch(resB, flowB, { v2: 'outlier' })
const setsB = fbB.stats[`${octB.id}:octave`].sets
const baseSet = setsB.find(s => s.group === 'base')
check('#188: one set per group; the uncalibrated file of "base" is left out', setsB.map(s => s.group).join() === 'base,var,outlier' && baseSet.files.join() === 'b1,b2' && baseSet.excluded.join() === 'u')
check('#188: energy mean, σ, min, max and n of a group', Math.abs(baseSet.mean[0] - B.meanOf([70, 72], true)) < 1e-3 && Math.abs(baseSet.std[0] - Math.SQRT2) < 1e-3 && baseSet.min[1] === 60 && baseSet.max[1] === 62 && baseSet.n[2] === 2)
const allSet = B.seriesStats(F.flowCharts(resB)[0], 'arith')
check('#188: without groups, one set over the files of the main scale (arithmetic on request)', allSet.group === '' && allSet.files.length === 4 && allSet.mean[0] === 73 && !allSet.energy)
check('#188: a stem chart has no statistics', B.seriesStats({ ...F.flowCharts(resB)[0], kind: 'stem' }, 'auto') === null)
const dm = B.deltaToCurve(F.flowCharts(resB)[0], { x: allSet.x, y: allSet.mean, unit: 'dB SPL', calibrated: true })
check('#188: Δ against the batch mean; a file on another scale gets none', dm.find(s => s.audio_id === 'b1').y[0] === -3 && dm.find(s => s.audio_id === 'u').y.every(v => v === null))
const L1 = fbB.limits[0]
const lf = id => L1.files.find(f => f.audio_id === id)
check('#189: mask: margin = smallest distance to the limit, with where', lf('b1').pass === true && lf('b1').margin === 5 && lf('b1').x_worst === 100, lf('b1'))
check('#189: mask: a file over the limit fails, by how much and where', lf('v2').pass === false && lf('v2').margin === -5 && lf('v2').x_worst === 4000 && lf('v1').pass === false && lf('v1').margin === -0.5)
check('#198: an absolute mask on an uncalibrated file: not evaluated, never passed', lf('u').pass === null && lf('u').reason === 'uncal', lf('u'))
const noCal = B.evalLimit(F.newBlock('limit', { limit_mode: 'mask', mask: limB.params.mask, need_cal: false }), F.flowCharts(resB)[0], octB.id, gB, filesB)
check('#189: mask: the lower line counts too (calibration not required)', noCal.files.find(f => f.audio_id === 'u').pass === false && noCal.files.find(f => f.audio_id === 'u').x_worst === 1000)
const chB = F.flowCharts(resB)[0]
const rng = B.evalLimit(F.newBlock('limit', { limit_mode: 'mask', mask: limB.params.mask, x_min: 2000 }), chB, octB.id, gB, filesB)
check('#189: only points inside the x range are checked', rng.files.find(f => f.audio_id === 'v1').pass === true && rng.files.find(f => f.audio_id === 'v1').n === 1)
// apply_group '*' (#226): the base's mean judges the variants as well (by default a group's limit judges its group only)
const meanL = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, ref_group: 'base', apply_group: '*', tol_up: 3 }), chB, octB.id, gB, filesB)
check('#189: mean of a group + tolerance: the base passes, the variants fail; the uncalibrated file is not checked',
  meanL.files.find(f => f.audio_id === 'b2').pass === true && meanL.files.find(f => f.audio_id === 'v2').pass === false && meanL.files.find(f => f.audio_id === 'u').reason === 'scale', meanL.files)
const gold = B.evalLimit(F.newBlock('limit', { limit_mode: 'golden', golden: 'base_02', tol_up: 2, two_sided: true, tol_down: 2 }), chB, octB.id, gB, filesB)
check('#189: golden ± tolerance on both sides', gold.ref === 'b2' && gold.files.find(f => f.audio_id === 'b1').pass === true && gold.files.find(f => f.audio_id === 'b1').margin === 0
  && gold.files.find(f => f.audio_id === 'v1').pass === false && gold.line.lo[0] === 70)
check('#189: no golden file, no group: said, nothing checked',
  B.evalLimit(F.newBlock('limit', { limit_mode: 'golden', golden: 'zzz' }), chB, octB.id, gB, filesB).problem === 'noGolden'
  && B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, ref_group: 'nope' }), chB, octB.id, gB, filesB).problem === 'noRef')
const lc = B.limitColumns(resB, fbB, () => 'Oct · Limit', { pass: 'Pass', margin: 'Margin', worst: 'Worst', verdict: 'Verdict' })
check('#189/#200: limit columns: the verdict first, then pass 1/0, margin in dB, worst point in Hz', lc.columns.length === 4 && lc.columns[0].key === B.VERDICT_COLUMN
  && lc.values.b1[`flow:${limB.id}:pass`] === 1 && lc.values.v2[`flow:${limB.id}:pass`] === 0 && lc.values.u[B.VERDICT_COLUMN] === null
  && lc.columns[2].unit === 'dB' && lc.columns[3].unit === 'Hz')
check('#189: the curves an order map gives', B.curveOptions(F.newBlock('orders', { cuts: '2, 4.5' })).join() === 'overall,order_2,order_4.5' && B.curveOptions(F.newBlock('metric', { x_rpm: true })).includes('rpm'))
const XB = loadTs('pages/Batch/flow/exportFlow.ts')
const tB = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k)
const shB = XB.flowSheets(resB, tB, c => c.title, (k, l) => l, s => s, fbB)
check('#188/#189: Excel: the values sheet has the group and the verdict; a statistics sheet per chart',
  shB[0].columns['flow.group'][3] === 'outlier' && Object.values(shB[0].columns).some(col => String(col[0]).includes('flow.lim.ok'))
  && shB.some(s => s.sheet_name.includes('flow.st.sheet') && Object.keys(s.columns).some(k => k.includes(' σ'))))

// ── Wave 5 (#198-#208): a verdict to trust
const chB5 = F.flowCharts(resB)[0]
// #198: a configuration warning never gives "passed"
const resW = { ...resB, cells: { [octB.id]: { ...resB.cells[octB.id], b1: { ok: true, answer: { ...resB.cells[octB.id].b1.answer, warnings: ['RPM out of range'] } } } } }
check('#198: the files of a job with a configuration warning', [...F.warnedFiles(resW, octB.id)].join() === 'b1')
const fbW = B.flowBatch(resW, flowB, { v2: 'outlier' })
check('#198: a file with a configuration warning is not evaluated, not passed', fbW.limits[0].files.find(f => f.audio_id === 'b1').pass === null
  && fbW.limits[0].files.find(f => f.audio_id === 'b1').reason === 'warn' && fbW.verdicts.b1.pass === null)
const failW = B.evalLimit(F.newBlock('limit', { limit_mode: 'mask', mask: limB.params.mask, on_warning: 'fail' }), chB5, octB.id, gB, filesB, F.warnedFiles(resW, octB.id))
check('#198: or failed, when the limit says so', failW.files.find(f => f.audio_id === 'b1').pass === false && failW.files.find(f => f.audio_id === 'b1').reason === 'warn')
const narrow = B.evalLimit(F.newBlock('limit', { limit_mode: 'mask', mask: '100; 80\n1000; 80' }), chB5, octB.id, gB, filesB)
check('#198: points outside the mask\'s x range are counted, not checked', narrow.files.find(f => f.audio_id === 'b1').uncovered === 1 && narrow.files.find(f => f.audio_id === 'b1').pass === true)
const narrowF = B.evalLimit(F.newBlock('limit', { limit_mode: 'mask', mask: '100; 80\n1000; 80', outside_fail: true }), chB5, octB.id, gB, filesB)
check('#198: "outside the mask = fail"', narrowF.files.find(f => f.audio_id === 'b1').pass === false && narrowF.files.find(f => f.audio_id === 'b1').reason === 'outside')
// #199: the mean without the file itself; the golden by its exact name
const filesO = [{ audio_id: 'o1', name: 'p1' }, { audio_id: 'o2', name: 'p2' }, { audio_id: 'o3', name: 'p3' }]
const ansO = (id, v) => ({ ok: true, answer: { ...ansB(id, [v, v, v]).answer } })
const resO = { jobs: resB.jobs, files: filesO, ranAt: 0, flow: flowB, cells: { [octB.id]: { o1: ansO('o1', 70), o2: ansO('o2', 70), o3: ansO('o3', 76) } } }
const meanO = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, tol_up: 4 }), F.flowCharts(resO)[0], octB.id, {}, filesO)
check('#199: an outlier does not pull its own limit up (mean of the others: 70 + 4 < 76)', meanO.files.find(f => f.audio_id === 'o3').pass === false
  && meanO.files.find(f => f.audio_id === 'o3').margin === -2 && meanO.refN === 3, meanO.files)
check('#199: the two good parts still pass (mean of 70 and 76 dB + 4)', meanO.files.find(f => f.audio_id === 'o1').pass === true)
const g1 = B.findGolden([{ audio_id: 'a', name: 'good1' }, { audio_id: 'b', name: 'good10' }], 'Good1.wav')
const g2 = B.findGolden([{ audio_id: 'a', name: 'good1' }, { audio_id: 'b', name: 'good10' }], 'good')
check('#199: golden by the exact name (extension and case ignored); a part that matches several is ambiguous', g1.id === 'a' && !g1.matches.length && g2.id === null && g2.matches.join() === 'good1,good10')
check('#199: an ambiguous golden gives no verdict', B.evalLimit(F.newBlock('limit', { limit_mode: 'golden', golden: 'base_0' }), chB5, octB.id, gB, filesB).problem === 'ambiguousGolden')
// #200: limits on single values, one verdict per file
const metB = F.newBlock('metric', { key: 'level_laf' })
const sc = (id, v, cal = true, warn = []) => ({ ok: true, answer: { audio_id: id, name: id, analysis: 'metric', duration_s: 1, calibrated: cal, steps: [], curves: [], warnings: warn,
  scalars: [{ key: 'global', label: 'LAeq', value: v, unit: cal ? 'dB(A)' : 'dBFS(A)' }, { key: 'peak_hz', label: 'Peak frequency', value: 1000, unit: 'Hz' }] } })
const resV = { jobs: [{ id: metB.id, branchIndex: 0, type: 'metric', label: 'LAF', steps: [] }], files: filesO, ranAt: 0,
  flow: { tacho: null, trunk: [], branches: [{ id: 'rv', name: '', blocks: [metB] }] },
  cells: { [metB.id]: { o1: sc('o1', 78), o2: sc('o2', 82), o3: sc('o3', -10, false) } } }
const vl = B.evalValueLimit(F.newBlock('limit', { limit_mode: 'value', on_value: 'global', v_up: '80', v_lo: '60' }), resV, metB.id)
const vf = id => vl.files.find(f => f.audio_id === id)
check('#200: value limit: 78 passes with 2 dB to spare, 82 fails by 2, an uncalibrated level is not evaluated',
  vf('o1').pass === true && vf('o1').margin === 2 && vf('o2').pass === false && vf('o2').margin === -2 && vf('o3').pass === null && vf('o3').reason === 'uncal' && vl.value.unit === 'dB(A)', vl.files)
const vHz = B.evalValueLimit(F.newBlock('limit', { limit_mode: 'value', on_value: 'peak_hz', v_lo: '900' }), resV, metB.id)
check('#200: a frequency needs no calibration', vHz.files.every(f => f.pass === true))
check('#200: a value limit without bounds is refused', F.validateFlow({ tacho: null, trunk: [], branches: [{ id: 'x', name: '', blocks: [metB, F.newBlock('limit', { limit_mode: 'value', on_value: 'global' })] }] }).some(e => e.key === 'flow.err.noValue')
  && F.parseBound('79,5') === 79.5 && F.parseBound('') === null)
const verd = B.fileVerdicts([vl, vHz], filesO)
check('#200: verdict = failed if any limit failed, passed only if all passed, else not evaluated',
  verd.o1.pass === true && verd.o2.pass === false && verd.o2.failed.join() === vl.block.id && verd.o3.pass === null && verd.o3.open.join() === vl.block.id)
const flowV = { ...resV.flow, branches: [{ id: 'rv', name: '', blocks: [metB, vl.block, vHz.block] }] }
const fbV = B.flowBatch(resV, flowV)
check('#200: the flow\'s batch computes the value limits and the verdicts', fbV.limits.length === 2 && fbV.limits[0].value && fbV.verdicts.o2.pass === false)
check('#200: value options of an analysis', B.valueOptions(F.newBlock('metric', { x_rpm: true })).join() === 'global,n5,max,rpm_of_max' && B.valueOptions(F.newBlock('orders', { cuts: '2' })).includes('order_2_max')
  && B.valueOptions(F.newBlock('envelope')).includes('mod_depth'))
const vW = B.evalValueLimit(vl.block, { ...resV, cells: { [metB.id]: { ...resV.cells[metB.id], o1: sc('o1', 78, true, ['RPM']) } } }, metB.id, new Set(['o1']))
check('#198/#200: a value limit follows the warning rule too', vW.files.find(f => f.audio_id === 'o1').pass === null)
// #204: the statistics and limits read the whole curve
const fullC = { ...resB.cells[octB.id].b1.answer.curves[0], key: 'spectrum', kind: 'line', x: [100, 4000], y: [70, 50], full: { x: [100, 1000, 2000, 4000], y: [60, 61, 62, 50] }, n_points: 4 }
const resF = { ...resB, cells: { [octB.id]: { b1: { ok: true, answer: { ...resB.cells[octB.id].b1.answer, curves: [fullC] } }, b2: { ok: true, answer: { ...resB.cells[octB.id].b2.answer, curves: [{ ...fullC, full: { x: [100, 1000, 2000, 4000], y: [62, 63, 64, 52] } }] } } } } }
const chF = F.flowCharts(resF)[0]
const stF = B.seriesStats(chF, 'arith')
check('#204: the statistics read the whole curve, not the drawn maxima', stF.x.length === 4 && stF.mean[0] === 61 && chF.series[0].y[0] === 70)
const lmF = B.evalLimit(F.newBlock('limit', { limit_mode: 'mask', mask: '100; 65\n4000; 65' }), chF, octB.id, {}, resF.files)
check('#204: a limit on the whole curve (the drawn 70 dB maximum would fail)', lmF.files.find(f => f.audio_id === 'b1').pass === true && lmF.files.find(f => f.audio_id === 'b1').n === 4)
const csvF = XB.flowChartCsv(chF, resF, 'T', { t: tB, labelOf: s => `<${s}>`, head: ['# app: x'] })
check('#204/#207: CSV of the whole curve, headers in the page\'s language, provenance and calibration lines', csvF.startsWith('# app: x') && csvF.includes('<Frequency (Hz)>;') && csvF.includes('flow.x.calibrated')
  && csvF.trim().split('\n').filter(l => !l.startsWith('#')).length === 5)
const keptF = F.parseFlowResult(JSON.parse(JSON.stringify({ ...resF, cells: { [octB.id]: { b1: { ok: true, answer: { ...resF.cells[octB.id].b1.answer, fitted: [0, 23] } } } } })), new Set(['b1']))
check('#204/#206: a project keeps the whole curve and the reduced stretch', keptF.cells[octB.id].b1.answer.curves[0].full.y.length === 4 && keptF.cells[octB.id].b1.answer.fitted.join() === '0,23')
// #206, #207: marks and texts
check('#206: the cells computed on a shorter stretch are named', L.fittedText(keptF, 'b1') === 'Oct: 0–23 s' && L.fittedText(resB, 'b1') === '')
const defM = L.limitDefinition(tB, resB, fbB.limits[0])
check('#207: a limit\'s definition lists the mask points, the calibration and the warning rule', defM.includes('100 Hz → 75') && defM.includes('flow.lim.needCalNote') && defM.includes('flow.lim.warnNone'))
check('#207: the summary of a one-sided tolerance says so', L.blockSummary(tB, F.newBlock('limit', { limit_mode: 'golden', golden: 'g', tol_up: 2 })).includes('flow.lim.upOnly'))
check('#200: why a file failed', L.verdictWhy(tB, resV, fbV, 'o2').startsWith('flow.verdictFailed'))
const shV = XB.flowSheets(resV, tB, c => c.title, (k, l) => l, s => s, fbV)
check('#200/#207: Excel: the verdict and its reason, and a sheet with every limit\'s definition', Object.keys(shV[0].columns).some(k => k.startsWith('flow.verdictWhyCol'))
  && shV.some(s => s.sheet_name.startsWith('flow.lim.title') && s.columns['flow.lim.col.def'].length === 2))
const usedN = new Set()
const n1 = XB.sheetName('Branch with a long name · Loudness ECMA-418-2 · Time', usedN), n2 = XB.sheetName('Branch with a long name · Loudness ECMA-418-2 · Specific', usedN)
check('#207: long sheet names keep their end, so they differ without "(2)"', n1.length <= 31 && n2.length <= 31 && n1.endsWith('· Time') && n2.endsWith('· Specific') && !n2.includes('(2)'), [n1, n2])

// ── Wave 6 (#212, #215): a robust reference, and no margin where nothing was decided
check('#212: median and the 3-MAD rule', B.medianOf([3, 1, 2]) === 2 && B.medianOf([1, 2, 3, 4]) === 2.5
  && Math.abs(B.refValue([70, 70.4, 69.8, 90], 'arith', true, 'dB') - (70 + 70.4 + 69.8) / 3) < 1e-9
  && B.refValue([70, 70, 70, 90], 'arith', false, 'dB') === 75 && B.refValue([70, 90], 'arith', true, 'dB') === 80)
check('#212: the energy mean only for dB units', Math.abs(B.refValue([70, 76], 'energy', false, 'dB SPL') - B.meanOf([70, 76], true)) < 1e-9 && B.refValue([1, 3], 'energy', false, 'sone') === 2)
// a contaminated batch: 8 good parts around 70 dB and 5 bad ones 6 dB higher, limit = reference + 3 dB (one-sided)
const goodV = [70, 70.3, 69.8, 70.1, 69.9, 70.4, 69.6, 70.2], badV = [76, 76.2, 75.8, 76.1, 75.9]
const filesC = [...goodV.map((_, i) => ({ audio_id: `g${i}`, name: `good_${i}` })), ...badV.map((_, i) => ({ audio_id: `x${i}`, name: `bad_${i}` }))]
const resC = (vals, ids) => ({ jobs: resB.jobs, files: ids, ranAt: 0, flow: flowB,
  cells: { [octB.id]: Object.fromEntries(ids.map((f, i) => [f.audio_id, ansO(f.audio_id, vals[i])])) } })
const rc = resC([...goodV, ...badV], filesC)
const chC = F.flowCharts(rc)[0]
const oldWay = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, ref_stat: 'energy', ref_reject: false, tol_up: 3 }), chC, octB.id, {}, filesC)
check('#212: the energy mean of a contaminated batch lets a bad part pass (the case of the evaluation)', oldWay.files.find(f => f.audio_id === 'x0').pass === true)
const robust = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, tol_up: 3 }), chC, octB.id, {}, filesC)
check('#212: the median (default) fails every bad part and passes every good one', robust.refStat === 'median'
  && badV.every((_, i) => robust.files.find(f => f.audio_id === `x${i}`).pass === false)
  && goodV.every((_, i) => robust.files.find(f => f.audio_id === `g${i}`).pass === true), robust.files.map(f => [f.audio_id, f.margin]))
// 2 bad parts in 15, limit ± 3 dB: no good part is rejected
const good13 = [70, 70.3, 69.8, 70.1, 69.9, 70.4, 69.6, 70.2, 70, 70.1, 69.9, 70.3, 69.7]
const files15 = [...good13.map((_, i) => ({ audio_id: `g${i}`, name: `good_${i}` })), { audio_id: 'x0', name: 'bad_0' }, { audio_id: 'x1', name: 'bad_1' }]
const r15 = resC([...good13, 82, 83], files15)
for (const stat of ['median', 'arith', 'energy']) {
  const l15 = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, ref_stat: stat, tol_up: 3, two_sided: true, tol_down: 3 }), F.flowCharts(r15)[0], octB.id, {}, files15)
  check(`#212: 2 bad parts in 15 (± 3 dB, ${stat} with the 3-MAD rule): every good part passes, both bad ones fail`,
    good13.every((_, i) => l15.files.find(f => f.audio_id === `g${i}`).pass === true) && ['x0', 'x1'].every(id => l15.files.find(f => f.audio_id === id).pass === false),
    l15.files.map(f => [f.audio_id, f.margin]))
}
// a file whose analysis warned is no reference (and not in the statistics)
const rcW = { ...rc, cells: { [octB.id]: { ...rc.cells[octB.id], x0: { ok: true, answer: { ...rc.cells[octB.id].x0.answer, warnings: ['pulses'] } } } } }
const wSet = F.warnedFiles(rcW, octB.id)
const lW = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, tol_up: 3 }), F.flowCharts(rcW)[0], octB.id, {}, filesC, wSet)
check('#212: a warned file is left out of the reference, and said', lW.refN === 12 && lW.refWarned.join() === 'x0')
const stW = B.chartStats(F.flowCharts(rcW)[0], F.newBlock('stats', { by_group: false }), {}, '', wSet)
check('#212: and out of the batch statistics', stW[0].files.length === 12 && stW[0].warned.join() === 'x0')
check('#212: the explicit group of the reference', B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, ref_group: 'good', tol_up: 3 }), chC, octB.id,
  Object.fromEntries(filesC.map(f => [f.audio_id, f.name.startsWith('good') ? 'good' : 'bad'])), filesC).refN === 8)
// #215
const xw = lW.files.find(f => f.audio_id === 'x0')
check('#215: a file not evaluated has no margin nor worst point; the raw margin stays for the tip', xw.pass === null && xw.margin === null && xw.x_worst === null && typeof xw.raw_margin === 'number', xw)
check('#215: an uncalibrated file under an absolute limit: no margin either', lf('u').margin === null && lf('u').x_worst === null)
const gL = B.evalLimit(F.newBlock('limit', { limit_mode: 'golden', golden: 'good_0', tol_up: 3 }), chC, octB.id, {}, filesC)
const gSelf = gL.files.find(f => f.audio_id === 'g0')
check('#215: the golden unit is not counted among its own passes', gSelf.pass === null && gSelf.reason === 'golden' && gSelf.margin === null
  && gL.files.filter(f => f.pass === true).length === 7)
check('#212: a golden unit whose analysis warned decides nothing', B.evalLimit(F.newBlock('limit', { limit_mode: 'golden', golden: 'bad_0', tol_up: 3 }), F.flowCharts(rcW)[0], octB.id, {}, filesC, wSet).problem === 'goldenWarn')
const lcW = B.limitColumns(rcW, { ...B.flowBatch(rcW, flowB), limits: [lW], verdicts: B.fileVerdicts([lW], filesC) }, () => 'L', { pass: 'P', margin: 'M', worst: 'W', verdict: 'V' })
check('#215: the margin column is empty for a file not evaluated', lcW.values.x0[`flow:${lW.block.id}:margin`] === null && lcW.values.x1[`flow:${lW.block.id}:margin`] < 0)
check('#212: the summary and the definition name the reference', L.blockSummary(tB, F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, ref_group: 'ok', tol_up: 3 })).startsWith('flow.lim.ref.medianOf')
  && L.limitDefinition(tB, rcW, lW).includes('flow.lim.rejectNote') && L.limitDefinition(tB, rcW, lW).includes('flow.lim.refWarned'))
check('#212: old flows get the median and the 3-MAD rule', (() => { const p = F.parseFlow(JSON.parse(JSON.stringify({ ...F.defaultFlow(), branches: [{ id: 'r', name: '', blocks: [{ id: 'l', type: 'limit', params: { limit_mode: 'mean' } }] }] }))).branches[0].blocks[0].params; return p.ref_stat === 'median' && p.ref_reject === true })())
check('#214: the envelope block asks how far to look for modulation, not for an unused low-pass', F.newBlock('envelope').params.mod_max_hz === 500 && !('lpf_hz' in F.newBlock('envelope').params))
// ── Wave 7 (#201, #216, #220, #221, #223)
// #220: a run-up that stopped early covers only part of the reference's RPM range: its pass says nothing about the rest
const rpmX = Array.from({ length: 41 }, (_, i) => 1000 + i * 100)
const ansR = (id, y) => ({ ok: true, answer: { audio_id: id, name: id, analysis: 'orders', duration_s: 1, calibrated: true, steps: [], scalars: [],
  curves: [{ key: 'order_2', label: 'Order 2', x: rpmX, y, x_label: 'RPM', y_label: 'Order level', unit: 'dB SPL', x_scale: 'linear', kind: 'line', delta: 'diff' }] } })
const filesR = Array.from({ length: 7 }, (_, i) => ({ audio_id: `r${i}`, name: `run_${i}` }))
const yFull = i => rpmX.map(x => 60 + x / 1000 + i * 0.1)
const cellsR = Object.fromEntries(filesR.map((f, i) => [f.audio_id, ansR(f.audio_id, i === 6 ? rpmX.map((x, k) => (k < 15 ? 60 + x / 1000 : null)) : yFull(i))]))
const resR = { jobs: [{ id: octB.id, branchIndex: 0, type: 'orders', label: 'Ord', steps: [] }], files: filesR, ranAt: 0, flow: flowB, cells: { [octB.id]: cellsR } }
const chR = F.flowCharts(resR)[0]
const covL = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_up: 3, two_sided: true, tol_down: 3 }), chR, octB.id, {}, filesR)
const ab = covL.files.find(f => f.audio_id === 'r6')
check('#220: an aborted run-up (35 % of the range) is not evaluated, with its coverage', ab.pass === null && ab.reason === 'cover' && ab.cover < 40 && ab.margin === null, ab)
check('#220: complete runs cover 100 % and pass', covL.files.filter(f => f.audio_id !== 'r6').every(f => f.pass === true && f.cover === 100), covL.files)
check('#220: min_cover 0 restores the old behaviour', B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_up: 3, min_cover: 0 }), chR, octB.id, {}, filesR).files.find(f => f.audio_id === 'r6').pass === true)
const holes = { ...cellsR, r5: ansR('r5', yFull(5).map((v, k) => (k % 3 === 1 ? null : v))) }
const covH = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_up: 3 }), F.flowCharts({ ...resR, cells: { [octB.id]: holes } })[0], octB.id, {}, filesR)
check('#220: a curve full of holes is not evaluated either', covH.files.find(f => f.audio_id === 'r5').reason === 'cover', covH.files.find(f => f.audio_id === 'r5'))
check('#220: coverage on a log axis', B.coverage([100, 1000], [1, 1], 100, 10000, true) === 50 && B.coverage([0, 1], [1, 1], 0, 1, false) === 100)
const failEarly = { ...cellsR, r6: ansR('r6', rpmX.map((x, k) => (k < 15 ? 70 + x / 1000 : null))) }
check('#220: an exceedance on the part that was measured still fails', B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_up: 3 }), F.flowCharts({ ...resR, cells: { [octB.id]: failEarly } })[0], octB.id, {}, filesR).files.find(f => f.audio_id === 'r6').pass === false)

// #223: a reference needs at least min_ref files (default 5)
const small = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', ref_group: 'base', tol_up: 3 }), chB, octB.id, gB, filesB)
check('#223: a reference of 2 files gives no verdict by default', small.problem === 'smallRef' && small.refN === 2 && small.minRef === 5)
check('#223: old flows get min_ref 5', (() => { const p7 = F.parseFlow(JSON.parse(JSON.stringify({ ...F.defaultFlow(), branches: [{ id: 'r', name: '', blocks: [{ id: 'l', type: 'limit', params: { limit_mode: 'mean' } }] }] }))).branches[0].blocks[0].params; return p7.min_ref === 5 && p7.min_cover === 95 && p7.tol_kind === 'fixed' && p7.v_ref === 'abs' })())
// #223: median and P10–P90 by default
check('#223: percentiles as numpy', B.percentileOf([1, 2, 3, 4, 5], 0.1) === 1.4 && B.percentileOf([1, 2, 3, 4, 5], 0.9) === 4.6 && B.percentileOf([7], 0.9) === 7)
const stMed = B.chartStats(chC, F.newBlock('stats', { by_group: false }), {}, '')[0]
check('#223: the stats block defaults to the median and the P10–P90 band', F.newBlock('stats').params.mean === 'median' && F.newBlock('stats').params.band === 'pct'
  && stMed.median === true && stMed.mean[0] === B.medianOf([...goodV, ...badV]) && Math.abs(stMed.p90[0] - B.percentileOf([...goodV, ...badV], 0.9)) < 1e-3, stMed)
check('#223: a few loud parts pull the energy mean, not the median', B.chartStats(chC, F.newBlock('stats', { by_group: false, mean: 'energy' }), {}, '')[0].mean[0] > stMed.mean[0] + 1.5)
check('#223: the set is named a median', L.setName(tB, stMed) === 'flow.st.medianAll')

// #201: tolerance of k robust σ, leave one out
const r15b = resC([...good13, 82, 83], files15)
const sig = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_kind: 'sigma', k_sigma: 3, tol_min: 0.5, two_sided: true }), F.flowCharts(r15b)[0], octB.id, {}, files15)
const sd = B.madSigma(good13.concat([82, 83]))
check('#201: robust σ = 1.4826 · MAD', Math.abs(B.madSigma([1, 2, 3, 4, 100]) - 1.4826) < 1e-9 && B.madSigma([1, 2]) === null)
check('#201: k·σ: the line is median ± max(3σ, tol_min)', Math.abs(sig.line.up[0] - (70 + Math.max(3 * sd, 0.5))) < 1e-3 && Math.abs(sig.line.lo[0] - (70 - Math.max(3 * sd, 0.5))) < 1e-3, [sig.line.up[0], sd])
check('#201: k·σ: the good parts pass, the bad ones fail', good13.every((_, i) => sig.files.find(f => f.audio_id === `g${i}`).pass === true) && ['x0', 'x1'].every(id => sig.files.find(f => f.audio_id === id).pass === false))
const flat = resC(good13.map(() => 70), good13.map((_, i) => ({ audio_id: `g${i}`, name: `g${i}` })))
check('#201: tol_min keeps a tolerance where the batch has no spread', B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_kind: 'sigma', tol_min: 0.5 }), F.flowCharts(flat)[0], octB.id, {}, flat.files).line.up[0] === 70.5)
check('#201: the summary says k σ', L.blockSummary(tB, F.newBlock('limit', { limit_mode: 'mean', tol_kind: 'sigma', k_sigma: 3, two_sided: true })).includes('± 3σ'))
// #201: a single value relative to the batch median or to the golden
const ansV7 = (id, v, cal = true, w) => ({ ok: true, answer: { audio_id: id, name: id, analysis: 'metric', duration_s: 1, calibrated: cal, steps: [], curves: [],
  scalars: [{ key: 'n5', label: 'N5', value: v, unit: 'sone' }], ...(w ? { warnings: [w] } : {}) } })
const vVals7 = [10, 10.2, 9.9, 10.1, 9.8, 10.3, 13]
const filesV7 = vVals7.map((_, i) => ({ audio_id: `v${i}`, name: `unit_${i}` }))
const resV7 = { jobs: [{ id: 'mj', branchIndex: 0, type: 'metric', label: 'N', steps: [] }], files: filesV7, ranAt: 0, flow: flowB,
  cells: { mj: Object.fromEntries(filesV7.map((f, i) => [f.audio_id, ansV7(f.audio_id, vVals7[i])])) } }
const vMed7 = B.evalValueLimit(F.newBlock('limit', { limit_mode: 'value', on_value: 'n5', v_ref: 'median', v_up: '1', v_lo: '-1' }), resV7, 'mj')
check('#201: value vs the batch median: the odd unit fails, the others pass', vMed7.files.find(f => f.audio_id === 'v6').pass === false
  && filesV7.slice(0, 6).every(f => vMed7.files.find(x => x.audio_id === f.audio_id).pass === true) && vMed7.value.rel === 'median' && vMed7.refN === 7, vMed7.files)
check('#201: relative bounds need no calibration', B.evalValueLimit(F.newBlock('limit', { limit_mode: 'value', on_value: 'n5', v_ref: 'median', v_up: '1' }),
  { ...resV7, cells: { mj: Object.fromEntries(filesV7.map((f, i) => [f.audio_id, ansV7(f.audio_id, vVals7[i], false)])) } }, 'mj').files.find(f => f.audio_id === 'v0').pass === true)
const vGold7 = B.evalValueLimit(F.newBlock('limit', { limit_mode: 'value', on_value: 'n5', v_ref: 'golden', golden: 'unit_0', v_up: '0.5' }), resV7, 'mj')
check('#201: value vs the golden: its own row is the reference', vGold7.ref === 'v0' && vGold7.files.find(f => f.audio_id === 'v0').reason === 'golden'
  && vGold7.files.find(f => f.audio_id === 'v5').pass === true && vGold7.files.find(f => f.audio_id === 'v6').pass === false && vGold7.value.base === 10)
check('#201: the rule reads "N5 ≤ median + 1"', L.valueRule(tB, { on_value: 'n5', v_ref: 'median', v_up: '1' }, 'N5') === 'N5 ≤ flow.lim.vref.median + 1')
check('#201/#223: a relative value limit also needs min_ref files', B.evalValueLimit(F.newBlock('limit', { limit_mode: 'value', on_value: 'n5', v_ref: 'median', v_up: '1', min_ref: 8 }), resV7, 'mj').problem === 'smallRef')

// #221: plausibility across the batch: a dead channel, a run cut short
const ansP = (id, rms, rpmMax) => ({ ok: true, answer: { ...ansR(id, yFull(0)).answer, signal: { rms_dbfs: rms, peak_dbfs: rms + 10, clipped: 0 },
  scalars: [{ key: 'rpm_max', label: 'RPM max', value: rpmMax, unit: 'rpm' }, { key: 'rpm_min', label: 'RPM min', value: 1000, unit: 'rpm' }] } })
const plaus = [[-20, 5000], [-21, 5000], [-19, 4980], [-22, 5010], [-75, 5000], [-20, 3000], [-20, 5000]]
const resP = { ...resR, cells: { [octB.id]: Object.fromEntries(filesR.map((f, i) => [f.audio_id, ansP(f.audio_id, ...plaus[i])])) } }
const fl = B.batchFlags(resP, octB.id)
check('#221: a channel 30 dB under the batch median is flagged', fl.r4?.[0].kind === 'dead' && fl.r4[0].median === -20, fl)
check('#221: a run 40 % short of the batch RPM is flagged; a normal one is not', fl.r5?.[0].kind === 'rpm_max' && !fl.r0 && !fl.r2, fl)
check('#221: fewer than 3 files: nothing is judged', Object.keys(B.batchFlags({ ...resP, files: filesR.slice(4, 6) }, octB.id)).length === 0)
const flowP = { ...flowB, groups: '', branches: [{ id: 'b', name: '', blocks: [octB, F.newBlock('limit', { limit_mode: 'mean', tol_up: 3, on_curve: 'order_2' })] }] }
const fbP = B.flowBatch(resP, flowP)
check('#221: a flagged file is out of the reference and gets no verdict', fbP.limits[0].refN === 5 && fbP.verdicts.r4.pass === null && fbP.verdicts.r5.pass === null && fbP.verdicts.r0.pass === true, fbP.limits[0])
const wTxt = L.fileWarnings(tB, resP, fbP, 'r4')
check('#221/#216: the warning says what was found, and the verdict repeats it', wTxt.length === 1 && wTxt[0].startsWith('flow.flag.dead') && L.verdictWhy(tB, resP, fbP, 'r4').includes('flow.flag.dead'))
const resP2 = { ...resR, cells: { [octB.id]: Object.fromEntries(filesR.map((f, i) => [f.audio_id, ansP(f.audio_id, -20, i < 4 ? 5000 : 3000)])) } }
check('#221: groups are judged apart (3 slow runs are a group, not 3 faults)', Object.keys(B.batchFlags(resP2, octB.id)).join() === 'r4,r5,r6'
  && Object.keys(B.batchFlags(resP2, octB.id, { r0: 'fast', r1: 'fast', r2: 'fast', r3: 'fast', r4: 'slow', r5: 'slow', r6: 'slow' })).length === 0)

// #222, #221: notes and the signal survive a save and open
const saved7 = F.parseFlowResult(JSON.parse(JSON.stringify({ ...resP, cells: { [octB.id]: { ...resP.cells[octB.id], r0: { ok: true, answer: { ...resP.cells[octB.id].r0.answer, notes: ['ratio'] } } } } })), new Set(filesR.map(f => f.audio_id)))
check('#222/#221: notes and the signal level are kept in the project file', saved7.cells[octB.id].r0.answer.notes[0] === 'ratio' && saved7.cells[octB.id].r4.answer.signal.rms_dbfs === -75)
check('#222: notes do not block a verdict', F.warnedFiles(saved7, octB.id).size === 0 && L.fileNotes(saved7, 'r0')[0] === 'ratio')

// #216: the workbook carries every block's parameters and the warnings of each file
const shP = X.flowSheets(resP, tB, () => 'Ord', (k, l) => l, s => s, fbP)
const flowSh = shP.find(x => x.sheet_name === 'flow.x.flowSheet')
const valSh = shP.find(x => x.sheet_name === 'flow.x.values')
check('#216: a Flow sheet lists each block with its parameters', !!flowSh && flowSh.columns['flow.x.params'].some(p7 => p7.includes('min_cover: 95') && !p7.includes('tol_up') && !p7.includes('golden')), flowSh && flowSh.columns)
check('#216: the values sheet has the warning text of each file', !!valSh && valSh.columns['flow.x.warnings '][4].startsWith('flow.flag.dead') && valSh.columns['flow.x.warnings '][0] === null, valSh && Object.keys(valSh.columns))

// ── Wave 8 (#226-#229) ───────────────────────────────────────────────────────
// #226: a limit applies to its reference group only; two variants with their own goldens
const files8 = [...[70, 70.2, 69.8, 70.1, 69.9].map((_, i) => ({ audio_id: `a${i}`, name: `A_${i}` })), ...[75, 75.2, 74.8, 75.1, 74.9].map((_, i) => ({ audio_id: `b${i}`, name: `B_${i}` }))]
const vals8 = [70, 70.2, 69.8, 70.1, 69.9, 75, 75.2, 74.8, 75.1, 74.9]
const r8 = resC(vals8, files8)
const g8 = Object.fromEntries(files8.map(f => [f.audio_id, f.name.slice(0, 2)]))
const mA8 = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', ref_group: 'A_', tol_up: 2 }), F.flowCharts(r8)[0], octB.id, g8, files8)
check('#226: a mean limit of group A judges the A parts only (B is out of scope, not failed)', files8.slice(0, 5).every(f => mA8.files.find(x => x.audio_id === f.audio_id).pass === true)
  && files8.slice(5).every(f => mA8.files.find(x => x.audio_id === f.audio_id).reason === 'scope') && mA8.scope.join() === 'A_', mA8.files)
const mAll8 = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', ref_group: 'A_', apply_group: '*', tol_up: 2 }), F.flowCharts(r8)[0], octB.id, g8, files8)
check('#226: apply_group "*" keeps judging every file against the group', mAll8.files.find(x => x.audio_id === 'b0').pass === false && !mAll8.scope)
const gold8 = B.evalLimit(F.newBlock('limit', { limit_mode: 'golden', golden: 'A_0, B_0', tol_up: 0.5 }), F.flowCharts(r8)[0], octB.id, g8, files8)
check('#226: one golden per group: each part against the golden of its variant', gold8.goldens.join() === 'a0,b0' && gold8.files.find(x => x.audio_id === 'b1').pass === true
  && gold8.files.find(x => x.audio_id === 'a1').pass === true && ['a0', 'b0'].every(id => gold8.files.find(x => x.audio_id === id).reason === 'golden'), gold8.files)
const resV8 = { ...resV7, files: files8, cells: { mj: Object.fromEntries(files8.map((f, i) => [f.audio_id, ansV7(f.audio_id, vals8[i])])) } }
const vm8 = B.evalValueLimit(F.newBlock('limit', { limit_mode: 'value', on_value: 'n5', v_ref: 'median', ref_group: 'B_', v_up: '1', v_lo: '-1' }), resV8, 'mj', new Set(), g8)
check('#226: a value limit vs the median of its group', vm8.refN === 5 && files8.slice(5).every(f => vm8.files.find(x => x.audio_id === f.audio_id).pass === true)
  && files8.slice(0, 5).every(f => vm8.files.find(x => x.audio_id === f.audio_id).reason === 'scope'), vm8.files)
const vd8 = B.fileVerdicts([mA8, vm8], files8)
check('#226: the verdict counts only the limits of the file\'s group', vd8.a0.pass === true && vd8.b0.pass === true && !vd8.a0.open.length)
check('#226: a file no limit applies to is not passed', B.fileVerdicts([mA8], files8).b0.pass === null)
// #228: smoothing and n consecutive points
check('#228: runMargin: one point over does not fail with k = 3, three in a row do', B.runMargin([{ x: 1, m: 1 }, { x: 2, m: -2 }, { x: 3, m: 1 }, { x: 4, m: 1 }], 3).margin === 1
  && B.runMargin([{ x: 1, m: 1 }, { x: 2, m: -2 }, { x: 3, m: -1 }, { x: 4, m: -0.5 }], 3).margin === -0.5 && B.runMargin([{ x: 1, m: 1 }, { x: 2, m: -2 }], 1).margin === -2)
check('#228: smoothing in dB is an energy mean, gaps stay', Math.abs(B.smoothCurve([60, 70, 60], 3, true)[1] - 10 * Math.log10((2 * 1e6 + 1e7) / 3)) < 1e-9 && B.smoothCurve([1, null, 3], 3, false)[1] === null
  && B.smoothCurve([1, 2, 3], 1, false)[1] === 2)
const sig8 = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_kind: 'sigma' }), F.flowCharts(r8)[0], octB.id, {}, files8)
check('#228: a k·σ tolerance from 10 files is not flagged', sig8.fewSigma === undefined)
const sig8b = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_kind: 'sigma', ref_group: 'A_' }), F.flowCharts(r8)[0], octB.id, g8, files8)
check('#228: … with 5 files', sig8b.fewSigma === 5)
// #227: a recording warning of one analysis holds for the others
const flow8 = { tacho: null, trunk: [], groups: '', branches: [{ id: 'rb', name: '', blocks: [octB, F.newBlock('limit', { limit_mode: 'mean', min_ref: 2, tol_up: 3 })] }] }
const r8w = { ...r8, flow: flow8, jobs: [...r8.jobs, { id: 'oj', branchIndex: 1, type: 'orders', label: 'Orders', steps: [] }],
  cells: { ...r8.cells, oj: { a1: { ok: true, answer: { audio_id: 'a1', name: 'A_1', analysis: 'orders', duration_s: 1, calibrated: true, steps: [], curves: [], scalars: [],
    warnings: ['RPM out'], recording_warnings: ['RPM out'] } } } } }
const fb8 = B.flowBatch(r8w, flow8)
check('#227: a file whose recording warned in another branch is not evaluated here', fb8.limits[0].files.find(f => f.audio_id === 'a1').reason === 'warn')
check('#227: the recording warning is listed once, without the branch name', L.fileWarnings(tB, r8w, fb8, 'a1').join('|') === 'RPM out')
check('#227: parseFlowResult keeps the recording warnings', F.parseFlowResult(JSON.parse(JSON.stringify(r8w)), new Set(files8.map(f => f.audio_id))).cells.oj.a1.answer.recording_warnings[0] === 'RPM out')
// #229: only the fields a mode uses
check('#229: fieldShown: a mask limit has no golden, a value limit no curve, a mean limit the reference group',
  !F.fieldShown(F.newBlock('limit', { limit_mode: 'mask' }), 'golden') && !F.fieldShown(F.newBlock('limit', { limit_mode: 'value' }), 'on_curve')
  && F.fieldShown(F.newBlock('limit', { limit_mode: 'mean' }), 'ref_group') && F.fieldShown(F.newBlock('limit', { limit_mode: 'value', v_ref: 'median' }), 'ref_group'))
// ── Flow review 6: coverage against the bounded part of the reference; a bound that is not a number
// every file's curve is empty above 4000 rpm (orders cut above the sampling limit): the reference is too, and a complete part is
// complete over the part that has a reference
const endsEmpty = Object.fromEntries(filesR.map((f, i) => [f.audio_id, ansR(f.audio_id, yFull(i).map((v, k) => (rpmX[k] > 4000 ? null : v)))]))
const chE = F.flowCharts({ ...resR, cells: { [octB.id]: endsEmpty } })[0]
const covE = B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_up: 3 }), chE, octB.id, {}, filesR)
check('review 6: a reference with empty ends: complete parts cover 100 % and pass', covE.files.every(f => f.pass === true && f.cover === 100), covE.files)
const gE = B.evalLimit(F.newBlock('limit', { limit_mode: 'golden', golden: 'run_0', tol_up: 3 }), chE, octB.id, {}, filesR)
check('review 6: the same with a golden unit', gE.files.filter(f => f.audio_id !== 'r0').every(f => f.pass === true && f.cover === 100), gE.files)
check('review 6: the span of a limit line skips its empty ends', JSON.stringify(B.lineSpan({ x: [1, 2, 3, 4], up: [null, 5, 6, null], lo: [null, null, null, null] })) === '[2,3]'
  && B.lineSpan({ x: [1, 2], up: [null, null], lo: [null, null] }) === null)
check('review 6: an aborted run-up is still not evaluated against a reference with empty ends', B.evalLimit(F.newBlock('limit', { limit_mode: 'mean', tol_up: 3 }),
  F.flowCharts({ ...resR, cells: { [octB.id]: { ...endsEmpty, r6: cellsR.r6 } } })[0], octB.id, {}, filesR).files.find(f => f.audio_id === 'r6').reason === 'cover')
const vBad = F.newBlock('limit', { limit_mode: 'value', on_value: 'global', v_up: '80', v_lo: '3 dB' })
check('review 6: a bound with its unit typed ("3 dB") is not a missing side: the limit decides nothing', B.evalValueLimit(vBad, resV, metB.id).problem === 'noValue')
check('review 6: and the flow is refused with a message', F.validateFlow({ tacho: null, trunk: [], branches: [{ id: 'r', name: '', blocks: [met, vBad] }] }).some(e => e.key === 'flow.err.badBound')
  && F.badBound('10%') && !F.badBound('') && !F.badBound(' 2,5 ') && !F.badBound('-3'))
check('#229: the limit fields with good defaults are folded', ['ref_reject', 'min_ref', 'min_cover', 'tol_min', 'need_cal', 'outside_fail', 'on_warning', 'fail_points', 'smooth_pts']
  .every(k => F.FLOW_BLOCKS.find(b => b.type === 'limit').fields.find(f => f.key === k).advanced === true))
done()
