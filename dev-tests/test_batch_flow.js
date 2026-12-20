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
check('Excel: a values sheet and one sheet per chart', sh.length === 2 && sh[0].sheet_name === 'flow.x.values' && sh[1].sheet_name === 'Oitava')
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
done()
