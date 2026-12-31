// Product target sets (#402): reading what comes from outside, the verdict of an applied set against the same limits typed, the
// fail-safe rules (missing column or value, another scale, uncalibrated file, other statistic, mask partly outside the curve),
// applying to the flow and saving what is on screen. Run: node dev-tests/test_target_sets.js
const { loadTs, check, done } = require('./ts_load')
const T = loadTs('utils/targetSets.ts')
const L = loadTs('utils/batchLimits.ts')
const BF = loadTs('utils/batchFlow.ts')
const FB = loadTs('utils/flowBatch.ts')
const C = loadTs('utils/analysisConfig.ts')
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const refused = (input, key) => { try { T.parseTargetSet(input); return false } catch (e) { return e.message === key } }

const limit = (metric, o = {}) => ({ metric, stat: 'global', min: null, max: null, unit: { loudness_zwk: 'sone', sharpness_din: 'acum', level_laf: 'dB' }[metric] ?? 'AU', ...o })
const maskLimit = (o = {}) => ({ analysis: { type: 'octave', params: { weighting: 'Z' } }, limit: { limit_mode: 'mask', mask: '100; 60\n1000; 60', unit: 'dB SPL', x_unit: 'Hz', need_cal: true, min_cover: 95, ...o } })
const raw = (o = {}) => ({ format: 'pysqa-targets', version: 1, name: 'Fan V1', description: 'one product', savedAt: '2026-12-31T12:00:00.000Z',
  limits: [limit('loudness_zwk', { stat: 'n5', max: 5 }), limit('sharpness_din', { min: 1, max: 2 })], flow: [], ...o })

// ── reading ──
const set = T.parseTargetSet(raw())
check('a good set is read', set.name === 'Fan V1' && set.limits.length === 2 && set.limits[0].stat === 'n5')
check('file round trip', same(T.parseTargetSet(T.serializeTargetSet(set)), set) && T.setFileName('Ventilador ç/1') === 'Ventilador-c-1.pysqa-metas')
check('a newer version is refused with its own message', refused(raw({ version: 2 }), 'tg.err.newer'))
check('not JSON, too big', refused('{', 'tg.err.json') && refused('x'.repeat(T.MAX_TARGETS_BYTES + 1), 'tg.err.size'))
const hostile = {
  'another format': { format: 'pysqa-batch-flow' }, 'no name': { name: ' ' }, 'nothing': { limits: [], flow: [] }, 'limits not a list': { limits: {} },
  'unknown metric': { limits: [limit('__proto__', { max: 1 })] }, 'unknown stat': { limits: [limit('loudness_zwk', { stat: 'n99', max: 1 })] },
  'statistic of an annoyance model': { limits: [limit('annoyance_zwk', { stat: 'n5', max: 1 })] }, 'no bound': { limits: [limit('loudness_zwk')] },
  'text bound': { limits: [limit('loudness_zwk', { max: '5' })] }, 'repeated metric': { limits: [limit('loudness_zwk', { max: 1 }), limit('loudness_zwk', { min: 0 })] },
  'long unit': { limits: [limit('loudness_zwk', { max: 1, unit: 'u'.repeat(99) })] }, 'flow without unit': { flow: [maskLimit({ unit: '' })] },
  'empty mask': { flow: [maskLimit({ mask: 'x' })] }, 'relative limit': { flow: [maskLimit({ limit_mode: 'mean' })] },
  'unknown analysis': { flow: [{ analysis: { type: 'gain', params: {} }, limit: maskLimit().limit }] },
}
for (const [what, bad] of Object.entries(hostile)) check(`refused whole: ${what}`, refused(raw(bad), 'tg.err.format'))
const dirty = T.parseTargetSet(raw({ name: 'a\u202eb' + 'c'.repeat(200), extra: '<img>', flow: [maskLimit({ golden: 'x.wav', set_id: 'z' })] }))
check('text is cleaned and cut; unknown fields and settings are dropped', dirty.name.length === 80 && !/\u202e/.test(dirty.name) && !('extra' in dirty)
  && !('golden' in dirty.flow[0].limit) && !('set_id' in dirty.flow[0].limit))
check('parseTargetSet of an account item that is not one', T.readTargetSet(null) === null && T.readTargetSet({ format: 'x' }) === null)

// ── the table: the same verdict typed or applied ──
const units = { loudness_zwk: 'sone', sharpness_din: 'acum', level_laf: 'dB' }
const unitOf = (k) => units[k] ?? 'AU'
const columns = new Set(['loudness_zwk', 'sharpness_din'])
const statsOf = (s) => (k) => s[k] ?? (k === 'loudness_zwk' ? 'n5' : 'global')
const row = (n, s, o = {}) => ({ audio_id: 'a', name: 'f', uncalibrated: false, loudness_zwk: n, sharpness_din: s,
  raw: { loudness_zwk: { global: n, n5: n }, sharpness_din: { global: s } }, ...o })
const plan = T.planApply(set, {}, {}, statsOf({}), columns, BF.defaultFlow())
const typed = { loudness_zwk: { min: null, max: 5 }, sharpness_din: { min: 1, max: 2 } }
check('applying fills the same fields as typing', same(plan.limits, typed) && plan.stats.loudness_zwk === 'n5' && plan.stats.sharpness_din === 'global')
// the table of the Batch page: `rows` = every file in it (a typed limit is on the scale of its column), the row itself by default
const guard = (s, r, lim, cols, stats = {}, o = {}) => T.guardRow(r, { set: s, limits: lim, columns: cols, rows: [r], statOf: statsOf(stats), unitOf, ...o })
const verdict = (s, r, lim = plan.limits, cols = columns, stats = {}, o = {}) => {
  const g = guard(s, r, lim, cols, stats, o)
  return L.judgeRow(g.row, [...new Set([...cols, ...(s ? s.limits.map((x) => x.metric) : [])])], lim, g.blocked)
}
for (const [what, r, want] of [['pass', row(4, 1.5), 'pass'], ['fail at the maximum', row(5.01, 1.5), 'fail'], ['fail at the minimum', row(4, 0.99), 'fail'],
  ['value equal to the maximum passes', row(5, 2), 'pass'], ['value equal to the minimum passes', row(4, 1), 'pass'], ['missing value', row(4, null), 'missing']]) {
  check(`${what}: applied = typed = ${want}`, verdict(set, r) === want && verdict(null, r, typed) === want, `${verdict(set, r)} ${verdict(null, r, typed)}`)
}
check('a metric with no column: never passed', verdict(set, row(4, 1.5), plan.limits, new Set(['loudness_zwk'])) === 'unjudged'
  && same(T.missingColumns(set, ['loudness_zwk']).map((x) => x.metric), ['sharpness_din']))
check('... but a failure elsewhere still fails', verdict(set, row(9, 1.5), plan.limits, new Set(['loudness_zwk'])) === 'fail')
check('uncalibrated file: a set never passes nor fails it', verdict(set, row(4, 1.5, { uncalibrated: true })) === 'unjudged' && verdict(set, row(9, 1.5, { uncalibrated: true })) === 'unjudged')
check('... and neither do the same limits typed (#409)', verdict(null, row(4, 1.5, { uncalibrated: true }), typed) === 'unjudged' && verdict(null, row(9, 1.5, { uncalibrated: true }), typed) === 'unjudged')
const spl = T.parseTargetSet(raw({ limits: [limit('level_laf', { max: 60 })] }))
const level = (v, o) => ({ audio_id: 'a', name: 'f', uncalibrated: false, level_laf: v, raw: { level_laf: { global: v } }, ...o })
const splLim = { level_laf: { min: null, max: 60 } }, lc = new Set(['level_laf'])
check('a dB SPL target: a calibrated level is judged', verdict(spl, level(50), splLim, lc) === 'pass' && verdict(spl, level(61), splLim, lc) === 'fail')
const dbfs = level(-20, { uncalibrated: true, dbfs: true })
check('a dB SPL target is never compared with dBFS', verdict(spl, dbfs, splLim, lc) === 'unjudged' && guard(spl, dbfs, splLim, lc).blocked.level_laf === 'uncal')
const fsSet = T.parseTargetSet(raw({ limits: [limit('level_laf', { max: -10, unit: 'dBFS' })] }))
check('a dBFS target judges dBFS values and not dB SPL ones', verdict(fsSet, dbfs, { level_laf: { min: null, max: -10 } }, lc) === 'pass'
  && verdict(fsSet, level(-20), { level_laf: { min: null, max: -10 } }, lc) === 'unjudged'
  && guard(fsSet, level(-20), { level_laf: { min: null, max: -10 } }, lc).blocked.level_laf === 'unit')
const noN5 = row(4, 1.5, { raw: { loudness_zwk: { global: 4 }, sharpness_din: { global: 1.5 } } })
check('a statistic the metric does not have is not replaced by the global value', verdict(set, noN5) === 'unjudged'
  && guard(set, noN5, plan.limits, columns).blocked.loudness_zwk === 'stat')

// ── modified, planning ──
check('just applied: not modified', !T.setModified(set, plan.limits, statsOf(plan.stats), BF.defaultFlow()))
for (const [what, lim, stats] of [['a number changed', { ...typed, loudness_zwk: { min: null, max: 6 } }, {}], ['a limit removed', { loudness_zwk: typed.loudness_zwk }, {}],
  ['a limit added', { ...typed, level_laf: { min: null, max: 1 } }, {}], ['the statistic changed', typed, { loudness_zwk: 'global' }]]) {
  check(`modified: ${what}`, T.setModified(set, lim, statsOf(stats), BF.defaultFlow()))
}
const over = T.planApply(set, { loudness_zwk: { min: null, max: 9 }, level_laf: { min: 1, max: null } }, { loudness_zwk: 'global' }, statsOf({ loudness_zwk: 'global' }), ['loudness_zwk'], BF.defaultFlow())
check('the preview says what is replaced, removed, changes statistic and has no column', over.table[0].old.max === 9 && over.table[0].oldStat === 'global'
  && !over.table[1].inTable && same(over.dropped, ['level_laf']) && !('level_laf' in over.limits))

// ── the flow ──
const block = (type, params) => BF.newBlock(type, params)
const flowWith = (...blocks) => ({ tacho: null, trunk: [], branches: [{ id: 'r1', name: '', blocks }] })
const octave = () => block('octave', { weighting: 'Z' })
const fset = T.parseTargetSet(raw({ limits: [], flow: [maskLimit()] }))
const applied = T.applyToFlow(fset, flowWith(octave()))
const lb = applied.flow.branches[0].blocks[1]
check('applying adds a limit block after its analysis', applied.steps[0].kind === 'add' && lb.type === 'limit' && lb.params.set_name === 'Fan V1' && !T.blockModified(lb))
check('applying again replaces it', T.applyToFlow(fset, applied.flow).steps[0].kind === 'replace' && T.applyToFlow(fset, applied.flow).flow.branches[0].blocks.length === 2)
check('a changed block is modified', T.blockModified({ ...lb, params: { ...lb.params, mask: '100; 70' } }) && T.setModified(fset, {}, statsOf({}), BF.updateBlock(applied.flow, lb.id, { mask: '100; 70' })))
const other = flowWith(block('metric', { key: 'loudness_zwk' }))
check('an analysis the flow does not have leaves the limit out', T.applyToFlow(fset, other).steps[0].kind === 'left' && same(T.missingFlow(fset, other), [0]))
const added = T.applyToFlow(fset, other, true)
check('... until it is added, on a branch of its own', added.steps[0].kind === 'branch' && added.flow.branches.length === 2 && same(T.missingFlow(fset, added.flow), []))
const set2 = T.parseTargetSet(raw({ name: 'Fan V2', limits: [], flow: [maskLimit({ mask: '100; 50\n1000; 50' })] }))
check("another set's blocks go", T.applyToFlow(set2, applied.flow).removed === 1 && T.applyToFlow(set2, applied.flow).flow.branches[0].blocks.length === 2)
check('the set survives the flow file (save, account, project)', same(BF.parseFlow(BF.serializeFlow(applied.flow)).branches[0].blocks[1].params, lb.params))

const files = [{ audio_id: 'a', name: 'a.wav' }]
const result = (flow, unit, y, o = {}) => ({ flow, files, jobs: [{ id: flow.branches[0].blocks[0].id, branchIndex: 0, type: 'octave', label: 'Octave', steps: [] }],
  cells: { [flow.branches[0].blocks[0].id]: { a: { ok: true, answer: { audio_id: 'a', name: 'a', analysis: 'octave', calibrated: unit !== 'dBFS', steps: [], scalars: [],
    curves: [{ key: 'octave', label: '1/3 octave', x: [100, 250, 500, 1000], y, x_label: 'Frequency (Hz)', y_label: 'Band level', unit, x_scale: 'log', kind: 'bands', delta: 'diff' }], ...o } } } } })
const judgeFlow = (flow, unit, y, s = fset) => {
  const fb = FB.flowBatch(result(flow, unit, y), flow)
  return { fb, lf: fb.limits[0]?.files[0], part: T.flowPart(s, fb.limits, 'a'), all: fb.verdicts.a?.pass }
}
const typedBlock = block('limit', { mask: '100; 60\n1000; 60' })
const typedFlow = { ...applied.flow, branches: [{ ...applied.flow.branches[0], blocks: [applied.flow.branches[0].blocks[0], typedBlock] }] }
for (const [what, y, want] of [['mask pass', [50, 50, 50, 50], true], ['mask fail', [50, 61, 50, 50], false], ['on the limit passes', [60, 60, 60, 60], true]]) {
  const a = judgeFlow(applied.flow, 'dB SPL', y), b = judgeFlow(typedFlow, 'dB SPL', y)
  check(`flow ${what}: applied = typed`, a.lf.pass === want && b.lf.pass === want && a.lf.margin === b.lf.margin && a.all === want && b.all === want)
  check(`flow ${what}: the set's verdict`, a.part === (want ? 'pass' : 'fail'))
}
const fs1 = judgeFlow(applied.flow, 'dBFS', [-9, -9, -9, -9])
check('a mask in dB SPL is not compared with dBFS', fs1.lf.pass === null && fs1.lf.reason === 'unit' && fs1.part === 'unjudged' && fs1.all === null)
const wa = judgeFlow(applied.flow, 'dB(A)', [50, 50, 50, 50])
check('... nor with dB(A)', wa.lf.reason === 'unit' && wa.part === 'unjudged')
const short = T.parseTargetSet(raw({ limits: [], flow: [maskLimit({ mask: '100; 60\n8000; 60' })] }))
const shortFlow = T.applyToFlow(short, flowWith(applied.flow.branches[0].blocks[0])).flow
const cov = judgeFlow(shortFlow, 'dB SPL', [50, 50, 50, 50], short)
check('a mask partly outside the curve does not pass', cov.lf.reason === 'cover' && cov.part === 'unjudged', JSON.stringify(cov.lf))
const both = T.parseTargetSet(raw({ limits: [], flow: [maskLimit(), { analysis: { type: 'metric', params: { key: 'loudness_zwk' } }, limit: { limit_mode: 'value', v_ref: 'abs', on_value: 'n5', v_up: '5', unit: 'sone' } }] }))
const half = T.applyToFlow(both, flowWith(applied.flow.branches[0].blocks[0]))
const h = judgeFlow(half.flow, 'dB SPL', [50, 50, 50, 50], both)
check('a flow limit of the set left out: no file is passed', half.steps[1].kind === 'left' && h.lf.pass === true && h.part === 'unjudged' && h.all === null && h.fb.verdicts.a.open.includes('set-pending'))
check('... and the typed flow is judged as before', judgeFlow(typedFlow, 'dB SPL', [50, 50, 50, 50]).all === true)
check('a set with no flow limit says nothing about the flow; one not run is not judged', T.flowPart(set, [], 'a') === 'none' && T.flowPart(fset, [], 'a') === 'unjudged')
check('table and flow parts together', T.bothParts('pass', 'unjudged') === 'unjudged' && T.bothParts('missing', 'unjudged') === 'unjudged' && T.bothParts('missing', 'pass') === 'missing' && T.bothParts('unjudged', 'fail') === 'fail' && T.bothParts('none', 'pass') === 'pass' && T.bothParts('pass', 'none') === 'pass')

// ── typed limits and a set: one guard (#409) ──
const ids = ['loudness_zwk', 'sharpness_din', 'level_laf', 'tonal_audibility', 'modulation_spectrum', 'ipm', 'tnr_ecma', 'pr_ecma', 'annoyance_zwk', 'model_a', 'model_r', 'jury']
const free = ['tonal_audibility', 'modulation_spectrum', 'ipm']
check('the metrics judged without calibration', same(L.LEVEL_INDEPENDENT_METRICS, free))
const batchUnits = { loudness_zwk: 'sone', sharpness_din: 'acum', tonal_audibility: 'dB', modulation_spectrum: '', ipm: 'dB', tnr_ecma: 'dB', pr_ecma: 'dB' }
const models = [{ id: 'a', name: 'a', on: true, intercept: 0, unit: '', weights: { loudness_zwk: 1 } }, { id: 'r', name: 'r', on: true, intercept: 0, unit: '', weights: { ipm: 2 } }]
const all = Object.fromEntries(ids.map((k) => [k, { min: null, max: k === 'level_laf' ? 5 : 100 }]))
const file = (cal) => ({ audio_id: cal ? 'c' : 'u', name: 'f', uncalibrated: !cal, ...(cal ? {} : { dbfs: true }), ...Object.fromEntries(ids.map((k) => [k, k === 'level_laf' && !cal ? -30 : 1])) })
const table = (rows, limits = all, set_ = null) => rows.map((r) => {
  const g = T.guardRow(r, { set: set_, limits, columns: new Set(ids), rows, statOf: () => 'global', unitOf: (k) => batchUnits[k] ?? 'AU', models })
  return { blocked: g.blocked, verdict: L.judgeRow(g.row, ids, limits, g.blocked) }
})
const names = (b) => Object.keys(b).sort()
const absolute = ['annoyance_zwk', 'loudness_zwk', 'model_a', 'pr_ecma', 'sharpness_din', 'tnr_ecma']
const calibrated = table([file(true), file(true)])
check('all calibrated: nothing is taken out and the verdict is the plain one', calibrated.every((x) => names(x.blocked).length === 0 && x.verdict === 'pass')
  && L.judgeRow(file(true), ids, all) === 'pass')
const none = table([file(false), file(false)])
check('none calibrated: the level column is in dBFS and judged, absolute metrics and their models are not', none.every((x) => same(names(x.blocked), absolute) && x.verdict === 'unjudged'))
const mixed = table([file(true), file(false)])
check('mixed: the calibrated file as before, the other one is not judged, its level included', mixed[0].verdict === 'pass' && same(names(mixed[1].blocked), [...absolute, 'level_laf'].sort()) && mixed[1].verdict === 'unjudged')
const only = (keys) => Object.fromEntries(keys.map((k) => [k, all[k]]))
check('level-independent metrics, their models and the jury are judged without calibration', table([file(false)], only([...free, 'model_r', 'jury']))[0].verdict === 'pass')
check('a dBFS limit typed with every file uncalibrated passes and fails', table([file(false)], { level_laf: { min: null, max: -20 } })[0].verdict === 'pass'
  && table([file(false)], { level_laf: { min: null, max: -40 } })[0].verdict === 'fail')
check('the number of the issue: 66.6 typed on a mixed batch never passes a file in dBFS', table([file(true), file(false)], { level_laf: { min: null, max: 66.6 } })[1].verdict === 'unjudged')
check('... nor with every file uncalibrated: above full scale the number is dB SPL, as a maximum or a minimum',
  [{ min: null, max: 66.6 }, { min: 40, max: null }].every((l) => table([file(false)], { level_laf: l })[0].verdict === 'unjudged'))
check('a failure that can be judged still fails', table([{ ...file(false), ipm: 101 }])[0].verdict === 'fail')
const empty = table([{ ...file(false), loudness_zwk: null }], only(['loudness_zwk']))[0]
check('nothing computed is "missing", not "not judged"', empty.verdict === 'missing' && names(empty.blocked).length === 0)
check('a level that failed to compute does not change the scale of its column', T.dbfsColumn('level_laf', { rows: [file(false), { audio_id: 'x', uncalibrated: false, level_laf: null }] }) === 'dBFS')
// the same numbers from a set: the same verdict, file by file, on the three kinds of batch
for (const [what, rows] of [['all calibrated', [file(true), file(true)]], ['none calibrated', [file(false), file(false)]], ['mixed', [file(true), file(false)]]]) {
  for (const k of ['loudness_zwk', 'level_laf', 'tonal_audibility', 'ipm', 'annoyance_zwk']) {
    for (const max of [-40, 100]) {
      const lim = { [k]: { min: null, max } }
      const unit = k === 'level_laf' ? T.unitOfColumn(k, rows) : batchUnits[k] ?? 'AU'
      const s = T.parseTargetSet(raw({ limits: [limit(k, { max, unit })] }))
      const a = table(rows, lim).map((x) => x.verdict), b = table(rows, lim, s).map((x) => x.verdict)
      check(`${what}, ${k} <= ${max}: typed = applied (${a})`, same(a, b), `${a} / ${b}`)
    }
  }
}
// flow columns carry their own calibration
const answer = (calibrated_, unit) => ({ ok: true, answer: { calibrated: calibrated_, scalars: [{ key: 'total_db', unit, value: -30 }, { key: 'peak_hz', unit: 'Hz', value: 100 }, { key: 'global', unit: 'sone', value: 3 }] } })
const fres = { cells: { j: { c: answer(true, 'dB SPL'), u: answer(false, 'dBFS') }, m: { u: answer(false, 'dBFS') } },
  flow: { branches: [{ blocks: [{ id: 'm', type: 'metric', params: { key: 'ipm' } }] }] } }
const fkeys = ['flow:j:total_db', 'flow:j:peak_hz', 'flow:j:global', 'flow:m:global', 'flow:limit:pass']
const flim = Object.fromEntries(fkeys.map((k) => [k, { min: null, max: k.endsWith('total_db') ? 5 : 1000 }]))
const frow = (id) => ({ audio_id: id, name: id, uncalibrated: id === 'u', ...Object.fromEntries(fkeys.map((k) => [k, 1])) })
const fguard = (ids_) => ids_.map((id) => T.guardRow(frow(id), { set: null, limits: flim, columns: new Set(fkeys), rows: ids_.map(frow), statOf: () => 'global', unitOf: () => '', flow: fres }))
const [fc, fu] = fguard(['c', 'u'])
check('flow columns, mixed: calibrated judged; frequencies, level-independent metrics and limit blocks too', same(names(fc.blocked), []) && same(names(fu.blocked), ['flow:j:global', 'flow:j:total_db']))
check('flow columns, none calibrated: a level column in dBFS is judged', same(names(fguard(['u'])[0].blocked), ['flow:j:global']))

// ── saving what is on screen ──
const flowUnits = { [typedBlock.id]: { unit: 'dB SPL', x_unit: 'Hz' } }
const limits = { loudness_zwk: { min: null, max: 5 }, 'flow:x:global': { min: null, max: 1 }, model_m: { min: 0, max: null } }
const relative = block('limit', { limit_mode: 'mean' })
const screen = { ...typedFlow, branches: [{ ...typedFlow.branches[0], blocks: [...typedFlow.branches[0].blocks, relative] }] }
const draft = T.draftFromScreen(limits, statsOf({}), (k) => T.unitOfColumn(k, null), screen, flowUnits)
check('table limits keep statistic and unit', same(draft.limits, [{ metric: 'loudness_zwk', stat: 'n5', min: null, max: 5, unit: 'sone' }]))
check('flow masks keep their axis and unit', draft.flow.length === 1 && draft.flow[0].limit.unit === 'dB SPL' && draft.flow[0].limit.x_unit === 'Hz' && draft.flow[0].analysis.type === 'octave')
check('what cannot be kept is listed', same(draft.left.map((x) => x.reason).sort(), ['column', 'column', 'relative']))
check('without a run the unit of a typed mask is unknown', T.draftFromScreen({}, statsOf({}), () => '', typedFlow, {}).left[0].reason === 'unit')
const saved = T.readTargetSet(T.targetsPayload({ name: 'x', description: '', savedAt: '2026-12-31T12:00:00.000Z', limits: draft.limits, flow: draft.flow }))
check('saved from the screen and applied again: same limits and mask', saved && same(T.planApply(saved, {}, {}, statsOf({}), [], BF.defaultFlow()).limits, { loudness_zwk: limits.loudness_zwk })
  && saved.flow[0].limit.mask === typedBlock.params.mask)
check('levels: dBFS only when every file is', T.unitOfColumn('level_laf', [{ dbfs: true }]) === 'dBFS' && T.unitOfColumn('level_laf', [{ dbfs: true }, {}]) === 'dB')

// ── set-up and project files ──
const state = { viewMode: 'normal', selectedMetric: 'none', fieldType: 'free', precision: 'exact', octaveWeighting: 'Z', loudnessMethod: 'timevarying', spectrogramParams: {}, spectrumParams: {}, envelopeParams: {},
  files: [], calibrations: {}, fsVoltages: {}, sections: {}, channelSel: {}, compareIds: [], selectedId: null, deltaMode: false,
  batchMetrics: ['loudness_zwk'], batchAnnoyance: [], batchLimits: typed, batchModels: [], batchStats: plan.stats, batchTargets: set }
const cfg = C.buildConfig(state, {})
const back = C.parseConfig(JSON.stringify(cfg), { spectrogram: {}, spectrum: {}, envelope: {} })
check('the set-up (and project) file carries the applied set, checked on the way in', same(T.readTargetSet(back.batch.targets), set))
const evil = C.parseConfig(JSON.stringify({ ...cfg, batch: { ...cfg.batch, targets: { format: 'pysqa-targets', version: 9 } } }), { spectrogram: {}, spectrum: {}, envelope: {} })
check('a set it cannot read is left out of a set-up', evil.batch.targets === undefined && same(evil.batch.limits, typed))
done()
